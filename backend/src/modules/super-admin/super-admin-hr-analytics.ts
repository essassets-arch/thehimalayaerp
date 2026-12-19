import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { hrPeriod, hrDay, hrTime, hrCelebrations, attendanceCounts, employedStatuses } from './hr-analytics';

export async function computeSuperAdminHrAnalytics(
  prisma: PrismaService,
  query: any,
  companyId: string,
) {
    if (!companyId || companyId === 'null' || companyId === 'undefined') throw new BadRequestException('Company context is required');
    const now = new Date();
    const { start, end, allTime, today: targetDateStr, todayStart, todayEnd } = hrPeriod(query, now);
    const dateRange = allTime ? undefined : { gte: start, lte: end };
    const isCompanyScoped = true;
    const hasEmployeeFilter = ['departmentId', 'location', 'employmentType', 'employeeId'].some(key => query?.[key] && query[key] !== 'All');
    // Analytics is read-only. Never seed departments or modify employee assignments.

    const employeeWhere: any = {};
    if (isCompanyScoped) {
      employeeWhere.companyId = companyId;
    }
    if (query?.departmentId && query.departmentId !== 'All') {
      employeeWhere.departmentId = query.departmentId;
    }
    if (query?.location && query.location !== 'All') {
      employeeWhere.workLocationId = query.location;
    }
    if (query?.employmentType && query.employmentType !== 'All') {
      employeeWhere.employmentType = query.employmentType; // e.g. PERMANENT, CONTRACT, INTERN
    }
    if (query?.employeeId && query.employeeId !== 'All') {
      employeeWhere.id = query.employeeId;
    }

    const employees = await prisma.employee.findMany({
      where: employeeWhere,
      include: {
        department: true,
        workLocation: true,
        reportingManager: true,
      },
    });
    const employeeIds = employees.map((e) => e.id);

    const filterEmployees = await prisma.employee.findMany({
      where: { companyId },
      select: { id: true, fullName: true, employmentType: true, workLocation: { select: { id: true, name: true } } },
    });
    const { birthdays: birthdaysList, anniversaries: anniversariesList } = hrCelebrations(employees, start, end, allTime, now);

    // 2. Fetch related data scoped to matched employees or date range
    // Attendance
    const attendanceWhere: any = {
      attendanceDate: dateRange,
    };
    if (isCompanyScoped) {
      attendanceWhere.companyId = companyId;
    }
    attendanceWhere.employeeId = { in: employeeIds };
    const attendances = await prisma.attendance.findMany({
      where: attendanceWhere,
      include: {
        employee: {
          include: { department: true },
        },
      },
    });

    const todayAttendance = await prisma.attendance.findMany({
      where: { companyId, employeeId: { in: employeeIds }, attendanceDate: { gte: todayStart, lte: todayEnd } },
      include: { employee: { include: { department: true } } },
    });
    const manualRequests = await prisma.manualAttendanceRequest.findMany({
      where: { employee: { companyId }, employeeId: { in: employeeIds }, date: dateRange },
      include: { employee: { select: { fullName: true } } },
    });

    // Leave Requests
    const leaveWhere: any = {
      ...(allTime ? {} : { fromDate: { lte: end }, toDate: { gte: start } }),
    };
    if (isCompanyScoped) {
      leaveWhere.companyId = companyId;
    }
    leaveWhere.employeeId = { in: employeeIds };
    const leaveRequests = await prisma.leaveRequest.findMany({
      where: leaveWhere,
      include: {
        employee: {
          include: { department: true },
        },
      },
    });

    // Recruitment requisitions & candidates
    const recruitmentWhere: any = {};
    if (isCompanyScoped) {
      recruitmentWhere.companyId = companyId;
    }
    if (query?.departmentId && query.departmentId !== 'All') {
      const dept = await prisma.department.findFirst({
        where: { id: query.departmentId, companyId },
      });
      recruitmentWhere.department = dept?.name || '__no_matching_department__';
    }
    if (query?.employmentType && query.employmentType !== 'All') recruitmentWhere.employmentType = query.employmentType;
    const recruitmentRequests = await prisma.recruitmentRequest.findMany({
      where: recruitmentWhere,
      include: {
        candidates: true,
      },
    });

    // Payroll Period & Records
    const activePayrollPeriodWhere: any = allTime ? {} : { startDate: { lte: end }, endDate: { gte: start } };
    if (isCompanyScoped) {
      activePayrollPeriodWhere.companyId = companyId;
    }
    const payrollPeriods = await prisma.payrollPeriod.findMany({
      where: activePayrollPeriodWhere,
      include: {
        payrollRecords: {
          where: { companyId, employeeId: { in: employeeIds }, status: { notIn: ['CANCELLED', 'REJECTED'] } },
          include: {
            employee: {
              include: { department: true },
            },
          },
        },
      },
    });

    const activePayrollRecords = payrollPeriods.flatMap(
      (p) => p.payrollRecords,
    );

    // Current expense-claim workflow, scoped to the selected employees.
    const expenseWhere: any = {
      expenseDate: dateRange,
    };
    if (isCompanyScoped) {
      expenseWhere.companyId = companyId;
    }
    expenseWhere.employeeId = { in: employeeIds };
    const expenses = await prisma.expenseClaim.findMany({
      where: expenseWhere,
    });

    // ERP Users for Audit
    const userWhere: any = {};
    if (isCompanyScoped) {
      userWhere.companyId = companyId;
    }
    if (hasEmployeeFilter) userWhere.employee = { id: { in: employeeIds } };
    userWhere.deletedAt = null;
    const retiredEmails = new Set([
      'sana.r@himalayaerp.com',
      'moksha.n@himalayaerp.com',
    ]);
    const usersList = (
      await prisma.user.findMany({
        where: userWhere,
        include: {
          role: true,
          employee: {
            include: { department: true },
          },
        },
      })
    ).filter((u) => !retiredEmails.has(String(u.email || '').trim().toLowerCase()));

    const userList = usersList.map((u) => ({
      username: u.email,
      employeeName: u.employee?.fullName || u.name,
      role: u.role?.name || 'User',
      department: u.employee?.department?.name || 'Unassigned',
      status: u.isActive
        ? u.lockedUntil && u.lockedUntil > now
          ? 'Locked'
          : 'Active'
        : 'Inactive',
      lastLogin: null,
    }));

    // Notifications
    const notifications = await prisma.notification.findMany({
      where: {
        companyId: isCompanyScoped ? companyId : undefined,
        route: { startsWith: '/hr/' },
        createdAt: dateRange,
      },
      orderBy: { createdAt: 'desc' },

    });

    const importantNotifications = notifications.map((n) => ({
      time: hrTime(n.createdAt),
      type: n.type,
      message: n.message,
      status: n.isRead ? 'Read' : 'Unread',
    }));
    const unreadCount = notifications.filter((n) => !n.isRead).length;

    // Data Quality Checklist
    let incompleteRecordsCount = 0;
    const incompleteRecordsList: any[] = [];
    let missingPanCount = 0;
    let missingAadhaarCount = 0;
    let missingBankCount = 0;
    let missingIfscCount = 0;
    let missingEmergencyCount = 0;
    let missingManagerCount = 0;
    let missingDeptCount = 0;

    for (const emp of employees) {
      const missingFields: string[] = [];
      if (!emp.panNumber || emp.panNumber.trim() === '') {
        missingFields.push('PAN');
        missingPanCount++;
      }
      if (
        !emp.aadhaarNumberEncrypted ||
        emp.aadhaarNumberEncrypted.trim() === ''
      ) {
        missingFields.push('Aadhaar');
        missingAadhaarCount++;
      }
      if (!emp.bankAccountEncrypted || emp.bankAccountEncrypted.trim() === '') {
        missingFields.push('Bank Account');
        missingBankCount++;
      }
      if (!emp.ifscCode || emp.ifscCode.trim() === '') {
        missingFields.push('IFSC Code');
        missingIfscCount++;
      }
      if (
        !emp.emergencyContactName ||
        emp.emergencyContactName.trim() === '' ||
        !emp.emergencyContactPhone ||
        emp.emergencyContactPhone.trim() === ''
      ) {
        missingFields.push('Emergency Contact');
        missingEmergencyCount++;
      }
      if (!emp.reportingManagerId) {
        missingFields.push('Manager');
        missingManagerCount++;
      }
      if (!emp.departmentId) {
        missingFields.push('Department');
        missingDeptCount++;
      }

      if (missingFields.length > 0) {
        incompleteRecordsCount++;
        incompleteRecordsList.push({
          id: emp.id,
          name: emp.fullName,
          code: emp.employeeCode,
          department: emp.department?.name || 'Unassigned',
          missingFields,
          joined: emp.joiningDate
            ? hrDay(emp.joiningDate)
            : '',
        });
      }
    }

    const completionRate =
      employees.length > 0
        ? Math.round(
            ((employees.length - incompleteRecordsCount) / employees.length) *
              100,
          )
        : null;

    // Today is independent of the selected historical period; no substitution of old records.
    const expectedStaff = employees.filter(e => employedStatuses.includes(e.status) && e.joiningDate <= todayEnd).length;
    const todayCounts = attendanceCounts(todayAttendance);
    const presentTodayCount = todayCounts.present;
    const onLeaveTodayCount = todayCounts.leave;
    const absentTodayCount = todayCounts.absent;
    const lateTodayCount = todayCounts.late;
    const earlyExitTodayCount = todayAttendance.filter(a => a.earlyExitMinutes > 0).length;
    const clockedInCount = todayAttendance.filter(a => a.punchInAt && !a.punchOutAt).length;
    const completedShiftCount = todayAttendance.filter(a => a.punchOutAt).length;
    const attendanceRateToday = todayCounts.rate;
    const trendsMap = new Map<string, any[]>();
    for (const record of attendances) {
      const day = hrDay(record.attendanceDate);
      if (!trendsMap.has(day)) trendsMap.set(day, []);
      trendsMap.get(day)!.push(record);
    }
    const trends = [...trendsMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, records]) => ({ date, ...attendanceCounts(records) }));
    const departments = await prisma.department.findMany({ where: { companyId } });
    const reportDepartments = departments.filter(d => employees.some(e => e.departmentId === d.id));
    const departmentWiseAttendance = reportDepartments.map(d => ({
      department: d.name,
      employees: employees.filter(e => e.departmentId === d.id && employedStatuses.includes(e.status) && e.joiningDate <= todayEnd).length,
      ...attendanceCounts(todayAttendance.filter(a => a.employee?.departmentId === d.id)),
    }));

    // Working Hours
    const presentRecords = attendances.filter(
      (a) => a.punchInAt != null && a.punchOutAt != null && a.workedMinutes >= 0,
    );
    const avgWorkMinutes =
      presentRecords.length > 0
        ? presentRecords.reduce((sum, a) => sum + a.workedMinutes, 0) /
          presentRecords.length
        : null;
    const avgWorkHoursStr = avgWorkMinutes == null ? null : `${Math.floor(Math.round(avgWorkMinutes) / 60)}h ${Math.round(avgWorkMinutes) % 60}m`;

    const overtimeMinutesTotal = presentRecords.reduce(
      (sum, a) => sum + a.overtimeMinutes,
      0,
    );
    const overtimeHoursTotal = Math.round(overtimeMinutesTotal / 60);

    const shortHoursTotal = null; // No recorded employee shift target in this model.
    const todayPunches = todayAttendance.filter(a => a.punchInAt).map(a => ({
      name: a.employee?.fullName || 'Not recorded', department: a.employee?.department?.name || 'Unassigned',
      date: hrDay(a.attendanceDate), lateMinutes: a.lateMinutes, time: hrTime(a.punchInAt), punchOut: hrTime(a.punchOutAt),
    }));
    const lateArrivalsList = attendances.filter(a => a.lateMinutes > 0).map(a => ({
      name: a.employee?.fullName || 'Not recorded', department: a.employee?.department?.name || 'Unassigned',
      date: hrDay(a.attendanceDate), lateMinutes: a.lateMinutes, time: hrTime(a.punchInAt), punchOut: hrTime(a.punchOutAt),
    }));

    // Group repeated late arrivals
    const lateCounts = new Map<
      string,
      { name: string; dept: string; count: number; totalMinutes: number }
    >();
    for (const a of attendances.filter((a) => a.lateMinutes > 0)) {
      const empId = a.employeeId || '';
      if (!lateCounts.has(empId)) {
        lateCounts.set(empId, {
          name: a.employee?.fullName || 'Employee',
          dept: a.employee?.department?.name || 'Unassigned',
          count: 0,
          totalMinutes: 0,
        });
      }
      const item = lateCounts.get(empId)!;
      item.count++;
      item.totalMinutes += a.lateMinutes;
    }
    const repeatedLateList = Array.from(lateCounts.values())
      .filter((x) => x.count > 1)
      .map((x) => ({
        employee: x.name,
        department: x.dept,
        lateDays: x.count,
        avgLate: `${Math.round(x.totalMinutes / x.count)} min`,
      }));

    const missingPunchOutCount = attendances.filter(
      (a) =>
        a.punchInAt != null &&
        a.punchOutAt == null &&
        a.attendanceDate.getTime() < todayStart.getTime(),
    ).length;

    // No leave-policy ledger exists; do not invent entitlements or remaining balances.
    const leaveBalances = employees.map(emp => ({
      employee: emp.fullName, code: emp.employeeCode, casual: null, sick: null, earned: null, remaining: null,
      used: leaveRequests.filter(l => l.employeeId === emp.id && l.status === 'APPROVED').reduce((sum, l) => sum + l.totalDays, 0),
    }));

    const leaveTypesMap = new Map<string, number>();
    for (const req of leaveRequests.filter((l) => l.status === 'APPROVED')) {
      const type = req.leaveType || 'Other';
      leaveTypesMap.set(type, (leaveTypesMap.get(type) || 0) + req.totalDays);
    }
    const leaveTypesBreakdown = Array.from(leaveTypesMap.entries()).map(
      ([type, days]) => ({
        name: type,
        value: days,
      }),
    );

    const leaveSummary = {
      onLeaveToday: onLeaveTodayCount,
      upcomingLeave: leaveRequests.filter(
        (l) => l.fromDate > now && l.status === 'APPROVED',
      ).length,
      pendingApproval: leaveRequests.filter(
        (l) =>
          l.status === 'PENDING_HR' ||
          l.status === 'PENDING_PLANT_HEAD' ||
          l.status === 'PENDING_SUPER_ADMIN',
      ).length,
      approvedThisMonth: leaveRequests.filter((l) => l.status === 'APPROVED')
        .length,
      rejectedThisMonth: leaveRequests.filter((l) => l.status === 'REJECTED')
        .length,
    };

    const leaveDays = new Map<string, Map<string, string>>();
    for (const request of leaveRequests.filter(l => l.status === 'APPROVED')) {
      const first = allTime ? request.fromDate : new Date(Math.max(start.getTime(), request.fromDate.getTime()));
      const last = allTime ? request.toDate : new Date(Math.min(end.getTime(), request.toDate.getTime()));
      for (let day = hrDay(first); day <= hrDay(last); day = hrDay(new Date(new Date(day + 'T00:00:00+05:30').getTime() + 86400000))) {
        if (!leaveDays.has(day)) leaveDays.set(day, new Map());
        leaveDays.get(day)!.set(request.employeeId, request.employee?.department?.name || 'Unassigned');
      }
    }
    const leaveCalendarList = [...leaveDays.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, people]) => {
      const breakdown: Record<string, number> = {};
      for (const department of people.values()) breakdown[department] = (breakdown[department] || 0) + 1;
      return { date, leaves: people.size, breakdown };
    });

    const isOpenRequisition = (r: any) => ['OPEN', 'HR_PROCESSING', 'CANDIDATES_SOURCED', 'INTERVIEWS_SCHEDULED', 'CANDIDATES_SELECTED', 'OFFER_IN_PROGRESS', 'PARTIALLY_FULFILLED'].includes(r.status);

    // 5. Recruitment Requisitions & candidate pipeline
    const recruitmentSummary = {
      openRequisitions: recruitmentRequests.filter(isOpenRequisition).length,
      totalVacancies: recruitmentRequests.filter(isOpenRequisition).reduce((sum, r) => sum + Math.max(0, r.vacancies - r.positionsFilled), 0),
      positionsFilled: recruitmentRequests.reduce(
        (sum, r) => sum + r.positionsFilled,
        0,
      ),
      pendingApproval: recruitmentRequests.filter((r) => r.status === 'PENDING')
        .length,
      closed: recruitmentRequests.filter((r) => r.status === 'FULFILLED')
        .length,
    };

    const recruitmentDeptPerformance = departments.map((d) => {
      const deptRequests = recruitmentRequests.filter(
        (r) => r.department === d.name,
      );
      return {
        department: d.name,
        openRoles: deptRequests.filter(isOpenRequisition).length,
        vacancies: deptRequests.filter(isOpenRequisition).reduce((sum, r) => sum + Math.max(0, r.vacancies - r.positionsFilled), 0),
        filled: deptRequests.reduce((sum, r) => sum + r.positionsFilled, 0),
      };
    });

    const candidates = recruitmentRequests.flatMap((r) => r.candidates);
    const candidatePipeline = {
      sourced: candidates.filter((c) => c.status === 'SOURCED').length,
      screening: candidates.filter(
        (c) => c.status === 'SCREENING' || c.status === 'SHORTLISTED',
      ).length,
      interview: candidates.filter(
        (c) => c.status === 'INTERVIEW_SCHEDULED' || c.status === 'INTERVIEWED',
      ).length,
      selected: candidates.filter(
        (c) =>
          c.status === 'SELECTED' ||
          c.status === 'OFFERED' ||
          c.status === 'OFFER_ACCEPTED',
      ).length,
      joined: candidates.filter((c) => c.status === 'JOINED').length,
    };

    // Calculate time-to-fill and closures
    const fulfilledReqs = recruitmentRequests.filter(
      (r) => r.status === 'FULFILLED' && r.fulfilledAt && r.submittedAt,
    );
    const avgTimeToFill =
      fulfilledReqs.length > 0
        ? Math.round(
            fulfilledReqs.reduce(
              (sum, r) =>
                sum +
                (r.fulfilledAt!.getTime() - r.submittedAt.getTime()) /
                  (1000 * 3600 * 24),
              0,
            ) / fulfilledReqs.length,
          )
        : null;

    const openDaysCount = recruitmentRequests.filter(r => isOpenRequisition(r) && (now.getTime() - r.submittedAt.getTime()) / 86400000 > 30).length;

    const recruitmentMetrics = {
      candidatesCount: candidates.length,
      timeToFill: avgTimeToFill,
      offerAcceptanceRate: candidates.some(c => ['OFFERED', 'OFFER_ACCEPTED', 'OFFER_REJECTED', 'JOINED'].includes(c.status))
        ? Number((100 * candidates.filter(c => ['OFFER_ACCEPTED', 'JOINED'].includes(c.status)).length / candidates.filter(c => ['OFFERED', 'OFFER_ACCEPTED', 'OFFER_REJECTED', 'JOINED'].includes(c.status)).length).toFixed(1)) : null,
      positionsOpenOver30Days: openDaysCount,
    };

    // 6. Payroll
    const payableEmployeesCount = new Set(activePayrollRecords.map(r => r.employeeId)).size;
    const grossPayrollTotal = activePayrollRecords.reduce(
      (sum, r) => sum + Number(r.grossEarnings),
      0,
    );
    const deductionsTotal = activePayrollRecords.reduce(
      (sum, r) => sum + Number(r.totalDeductions),
      0,
    );
    const netPayrollTotal = activePayrollRecords.reduce(
      (sum, r) => sum + Number(r.netPayable),
      0,
    );
    const overtimePayout = activePayrollRecords.reduce(
      (sum, r) => sum + Number(r.overtimeAmount),
      0,
    );
    const leaveDeductionsTotal = activePayrollRecords.reduce(
      (sum, r) => sum + Number(r.leaveDeduction),
      0,
    );

    const payrollSummary = {
      payableEmployees: payableEmployeesCount,
      grossPayroll: grossPayrollTotal,
      deductions: deductionsTotal,
      netPayroll: netPayrollTotal,
      overtime: overtimePayout,
      leaveDeductions: leaveDeductionsTotal,
      prepared: activePayrollRecords.filter(
        (r) => r.status === 'DRAFT' || r.status === 'HR_VERIFIED',
      ).length,
      pending: payrollPeriods.length ? payrollPeriods.reduce((sum, period) => sum + employees.filter(e => employedStatuses.includes(e.status) && e.joiningDate <= period.endDate && !period.payrollRecords.some(r => r.employeeId === e.id)).length, 0) : null,
      approved: activePayrollRecords.filter(
        (r) => ['SUPER_ADMIN_APPROVED', 'PENDING_FINANCE', 'PROCESSING', 'PAID'].includes(r.status),
      ).length,
      paymentPending: activePayrollRecords.filter(
        (r) => ['SUPER_ADMIN_APPROVED', 'PENDING_FINANCE', 'PROCESSING'].includes(r.status),
      ).length,
    };

    const departmentPayrollCosts = reportDepartments.filter(d => activePayrollRecords.some(r => r.employee?.departmentId === d.id)).map((d) => {
      const deptRecords = activePayrollRecords.filter(
        (r) => r.employee?.departmentId === d.id,
      );
      return {
        department: d.name,
        employees: new Set(deptRecords.map(r => r.employeeId)).size,
        gross: deptRecords.reduce((sum, r) => sum + Number(r.grossEarnings), 0),
        deductions: deptRecords.reduce(
          (sum, r) => sum + Number(r.totalDeductions),
          0,
        ),
        net: deptRecords.reduce((sum, r) => sum + Number(r.netPayable), 0),
      };
    });

    // 7. Expenses
    const expenseSubmitted = expenses.reduce(
      (sum, e) => sum + Number(e.amount),
      0,
    );
    const expenseApproved = expenses
      .filter((e) => ['PENDING_FINANCE', 'FINANCE_PROCESSED'].includes(e.status))
      .reduce((sum, e) => sum + Number(e.amount), 0);
    const expensePending = expenses
      .filter(
        (e) => e.status === 'PENDING_HR' || e.status === 'PENDING_SUPERADMIN',
      )
      .reduce((sum, e) => sum + Number(e.amount), 0);
    const expenseRejected = expenses
      .filter((e) => e.status === 'REJECTED')
      .reduce((sum, e) => sum + Number(e.amount), 0);

    const expenseClaimsPendingCount = expenses.filter(
      (e) => e.status === 'PENDING_HR' || e.status === 'PENDING_SUPERADMIN',
    ).length;
    const expenseClaimsApprovedCount = expenses.filter(
      (e) => ['PENDING_FINANCE', 'FINANCE_PROCESSED'].includes(e.status),
    ).length;
    const expenseClaimsRejectedCount = expenses.filter(
      (e) => e.status === 'REJECTED',
    ).length;

    // Group by recorded expense names rather than guessed keyword categories.
    const expenseCategoriesMap = new Map<string, number>();
    for (const expense of expenses) {
      const name = expense.expenseName || 'Not recorded';
      expenseCategoriesMap.set(name, (expenseCategoriesMap.get(name) || 0) + Number(expense.amount));
    }
    const expenseCategories = Array.from(expenseCategoriesMap.entries()).map(
      ([name, value]) => ({
        name,
        value,
      }),
    );

    const expenseDepartmentCosts = reportDepartments.map((d) => {
      const deptExpenses = expenses.filter((e) => {
        const emp = employees.find((empItem) => empItem.id === e.employeeId);
        return emp?.departmentId === d.id;
      });
      return {
        department: d.name,
        amount: deptExpenses.reduce((sum, e) => sum + Number(e.amount), 0),
      };
    });

    // Status alone does not establish an exit date, notice period, or clearance progress.
    const exitsCount = employees.filter(e => ['RESIGNED', 'TERMINATED', 'RETIRED'].includes(e.status)).length;
    const newJoinersThisMonth = employees.filter(e => e.joiningDate && (allTime || (e.joiningDate >= start && e.joiningDate <= end))).length;
    const exitsClearancesList: any[] = [];
    const attritionSummary = { notice: null, clearancePending: null, exited: exitsCount, attritionRate: null, newHireRate: null, netGrowth: null };

    // 9. HR Notifications summary & latest items
    // (already computed at the top)

    // 10. Dynamic Risk Exception alerts list
    const alerts: string[] = [];
    if (absentTodayCount > 0) {
      alerts.push(`⚠ ${absentTodayCount} employees have recorded absence today`);
    }
    if (lateTodayCount > 0) {
      alerts.push(`⚠ ${lateTodayCount} employees arrived late today`);
    }
    if (missingPunchOutCount > 0) {
      alerts.push(
        `⚠ ${missingPunchOutCount} attendance records have no punch-out`,
      );
    }
    if (leaveSummary.pendingApproval > 0) {
      alerts.push(
        `⚠ ${leaveSummary.pendingApproval} leave requests awaiting approval`,
      );
    }
    if (incompleteRecordsCount > 0) {
      alerts.push(
        `⚠ ${incompleteRecordsCount} employee records have incomplete statutory information`,
      );
    }
    if (expenseClaimsPendingCount > 0) {
      alerts.push(
        `⚠ ${expenseClaimsPendingCount} expense claims are awaiting approval`,
      );
    }
    if (recruitmentSummary.openRequisitions > 0) {
      alerts.push(
        `⚠ ${recruitmentSummary.openRequisitions} open recruitment requisitions`,
      );
    }
    if (openDaysCount > 0) {
      alerts.push(
        `⚠ ${openDaysCount} requisitions have remained open for more than 30 days`,
      );
    }

    // Return payload
    return {
      period: {
        from: allTime ? null : hrDay(start),
        to: allTime ? null : hrDay(end),
        allTime,
      },
      filters: {
        departments: departments.map((d) => ({ id: d.id, name: d.name })),
        locations: [...new Map(filterEmployees.filter(e => e.workLocation).map(e => [e.workLocation.id, e.workLocation])).values()],
        employmentTypes: [...new Set(filterEmployees.map(e => e.employmentType))].sort(),
        employees: filterEmployees.map(e => ({ id: e.id, name: e.fullName })),
      },
      workforce: {
        total: employees.length,
        active: employees.filter((e) => employedStatuses.includes(e.status)).length,
        inactive: employees.filter((e) => !employedStatuses.includes(e.status)).length,
        permanent: employees.filter(
          (e) => (e.employmentType as string) === 'PERMANENT',
        ).length,
        contract: employees.filter(
          (e) => (e.employmentType as string) === 'CONTRACT',
        ).length,
        intern: employees.filter(
          (e) => (e.employmentType as string) === 'INTERN',
        ).length,
        newJoiners: newJoinersThisMonth,
        birthdaysCount: birthdaysList.length,
        anniversariesCount: anniversariesList.length,
      },
      celebrations: {
        birthdays: birthdaysList,
        anniversaries: anniversariesList,
      },
      attendance: {
        today: {
          targetDate: targetDateStr,
          expected: expectedStaff,
          present: presentTodayCount,
          absent: absentTodayCount,
          leave: onLeaveTodayCount,
          late: lateTodayCount,
          earlyExit: earlyExitTodayCount,
          clockedIn: clockedInCount,
          completed: completedShiftCount,
          rate: attendanceRateToday,
          recorded: todayCounts.recorded,
          unrecorded: employees.filter(e => employedStatuses.includes(e.status) && e.joiningDate <= todayEnd && !todayAttendance.some(a => a.employeeId === e.id && a.status !== 'NOT_PUNCHED_IN')).length,
        },
        punches: todayPunches,
        trends,
        departmentWise: departmentWiseAttendance,
        workingHours: {
          avgHours: avgWorkHoursStr,
          overtime: overtimeHoursTotal,
          shortHours: shortHoursTotal,
          missingPunchOuts: missingPunchOutCount,
        },
        lateArrivals: {
          todayCount: lateTodayCount,
          repeated: repeatedLateList,
          list: lateArrivalsList,
        },
      },
      attendanceRequests: {
        summary: {
          pending: manualRequests.filter(r => r.status === 'PENDING').length,
          approved: manualRequests.filter(r => r.status === 'APPROVED').length,
          rejected: manualRequests.filter(r => r.status === 'REJECTED').length,
        },
        pending: manualRequests.filter(r => r.status === 'PENDING').map(r => ({ id: r.id, employee: r.employee.fullName, date: hrDay(r.date), reason: r.reason })),
      },
      leave: {
        summary: leaveSummary,
        balances: leaveBalances,
        types: leaveTypesBreakdown,
        trends: leaveCalendarList,
        upcoming: leaveRequests
          .filter((l) => l.fromDate > now && l.status === 'APPROVED')
          .map((l) => ({
            employee: l.employee?.fullName,
            department: l.employee?.department?.name,
            from: hrDay(l.fromDate),
            to: hrDay(l.toDate),
            days: l.totalDays,
          })),
      },
      recruitment: {
        summary: recruitmentSummary,
        requisitions: recruitmentDeptPerformance,
        pipeline: candidatePipeline,
        metrics: recruitmentMetrics,
      },
      payroll: {
        summary: payrollSummary,
        departmentWise: departmentPayrollCosts,
        trends: [],
      },
      expenses: {
        summary: {
          submitted: expenseSubmitted,
          approved: expenseApproved,
          pending: expensePending,
          rejected: expenseRejected,
          pendingCount: expenseClaimsPendingCount,
          approvedCount: expenseClaimsApprovedCount,
          rejectedCount: expenseClaimsRejectedCount,
        },
        categories: expenseCategories,
        departmentWise: expenseDepartmentCosts,
        trends: [],
      },
      exits: {
        summary: attritionSummary,
        clearances: exitsClearancesList,
        attrition: attritionSummary,
      },
      users: {
        summary: {
          totalUsers: usersList.length,
          active: usersList.filter((u) => u.isActive).length,
          inactive: usersList.filter((u) => !u.isActive).length,
          noLogin: employees.filter((e) => !e.userId).length,
          locked: usersList.filter((u) => u.lockedUntil && u.lockedUntil > now)
            .length,
        },
        list: userList,
      },
      employeeDataQuality: {
        completionRate,
        incompleteRecords: incompleteRecordsList,
        missingFieldCounts: {
          pan: missingPanCount,
          aadhaar: missingAadhaarCount,
          bank: missingBankCount,
          ifsc: missingIfscCount,
          emergency: missingEmergencyCount,
          manager: missingManagerCount,
          department: missingDeptCount,
        },
      },
      notifications: {
        unread: unreadCount,
        important: importantNotifications,
      },
      employees: employees.map((emp) => ({
        id: emp.id,
        fullName: emp.fullName,
        employeeCode: emp.employeeCode,
        department: emp.department ? { name: emp.department.name } : null,
        jobTitle: emp.jobTitle,
        workLocation: emp.workLocation ? { name: emp.workLocation.name } : null,
        reportingManager: emp.reportingManager
          ? { fullName: emp.reportingManager.fullName }
          : null,
        joiningDate: emp.joiningDate ? emp.joiningDate.toISOString() : null,
        status: emp.status,
        baseSalary: emp.baseSalary == null ? null : Number(emp.baseSalary),
        panNumber: emp.panNumber ? `${emp.panNumber.slice(0, 4)}XXXXX` : '',
        bankAccountLastFour: emp.bankAccountLastFour || '',
        bankName: emp.bankName || '',
        ifscCode: emp.ifscCode || '',
        emergencyRelationship: emp.emergencyRelationship || '',
        emergencyContactName: emp.emergencyContactName || '',
        emergencyContactPhone: emp.emergencyContactPhone || '',
        probationEndDate: emp.probationEndDate
          ? emp.probationEndDate.toISOString()
          : null,
      })),
      generatedAt: now.toISOString(),
      scope: {
        attendance: 'Today is a current snapshot. Trends show recorded days in the selected period. Missing records are not absences. Rates exclude holidays and weekly offs.',
        payroll: 'Full payroll periods overlapping the selected dates; includes prepared records, excludes rejected and cancelled records. Amounts are not prorated.',
        leave: 'Approved requests overlapping the selected dates; breakdown uses full requested days. Balances are unavailable without a policy ledger.',
        recruitment: 'Current requisitions and candidate statuses, filtered by department and employment type. Employee and location filters do not apply.',
        exits: 'Exit dates, notice periods and clearance records are not recorded; period attrition is unavailable.',
        celebrations: allTime ? 'Current calendar year' : 'Selected period',
        expenses: 'Expense claims in the selected period for matching employees.',
      },
      alerts,
    };
}
