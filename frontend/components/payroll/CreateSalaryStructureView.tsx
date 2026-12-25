'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Swal from 'sweetalert2';
import {
  calculateSalaryStructure,
  SalaryInputData,
  CalculatedSalaryOutput,
} from '@/services/payroll/salaryCalculation';
import { payrollService } from '@/services/payroll/payrollService';
import { employeesService } from '@/services/hr/employeesService';
import './CreateSalaryWorkstation.css';

interface EmployeeOption {
  id: string;
  employeeCode: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  department?: any;
  jobTitle?: string;
  status?: string;
  baseSalary?: number;
}

interface CreateSalaryStructureViewProps {
  mode?: 'create' | 'edit' | 'view';
  structureId?: string;
}

const fmt = (val: unknown) =>
  `₹ ${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function CreateSalaryStructureView({
  mode = 'create',
  structureId,
}: CreateSalaryStructureViewProps) {
  const router = useRouter();

  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [existingStructures, setExistingStructures] = useState<any[]>([]);

  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('');
  const [employeeSearch, setEmployeeSearch] = useState<string>('');
  const [isEmployeeDropdownOpen, setIsEmployeeDropdownOpen] = useState<boolean>(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsEmployeeDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Selected payroll month (defaults to current month YYYY-MM)
  const [payrollMonth, setPayrollMonth] = useState<string>(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = (d.getMonth() + 1).toString().padStart(2, '0');
    return `${y}-${m}`;
  });

  // Complete attendance & leave records fetched from backend
  const [attendanceData, setAttendanceData] = useState<any>(null);
  const [loadingAttendance, setLoadingAttendance] = useState<boolean>(false);
  const [attendanceError, setAttendanceError] = useState<string | null>(null);
  const [isMatrixExpanded, setIsMatrixExpanded] = useState<boolean>(false);

  const [effectiveFrom, setEffectiveFrom] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });
  const [wef, setWef] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });

  // Salary Inputs
  const [basicSalary, setBasicSalary] = useState<number>(30000);
  const [hraPct, setHraPct] = useState<number>(10);
  const [ltaPct, setLtaPct] = useState<number>(5);
  const [eduPct, setEduPct] = useState<number>(5);
  const [convPct, setConvPct] = useState<number>(5);
  const [specialAllowanceAmount, setSpecialAllowanceAmount] = useState<number>(0);

  const [empEpfPct, setEmpEpfPct] = useState<number>(12);
  const [empEsicPct, setEmpEsicPct] = useState<number>(0.75);
  const [ptPct, setPtPct] = useState<number>(0);
  const [ptAmountOverride, setPtAmountOverride] = useState<number | undefined>(undefined);
  const [tdsPct, setTdsPct] = useState<number>(0);

  const [compEpfPct, setCompEpfPct] = useState<number>(12);
  const [compEsicPct, setCompEsicPct] = useState<number>(3.25);
  const [gratuityPct, setGratuityPct] = useState<number>(4.81);

  const [allowOverride, setAllowOverride] = useState<boolean>(false);
  const [loadedStructure, setLoadedStructure] = useState<any>(null);

  // Load initial employees & salary structures
  useEffect(() => {
    let isMounted = true;
    async function initData() {
      setLoading(true);
      try {
        const [empRes, structRes] = await Promise.all([
          employeesService.listEmployees({ page: 1, limit: 100 }).catch(() => ({ items: [] })),
          payrollService.getSalaryStructures().catch(() => []),
        ]);

        if (!isMounted) return;

        const empList = Array.isArray(empRes) ? empRes : (empRes as any)?.items || [];
        const structList = Array.isArray(structRes) ? structRes : (structRes as any)?.items || [];

        setEmployees(empList);
        setExistingStructures(structList);

        // If in edit or view mode with structureId, load that structure
        if (structureId && (mode === 'edit' || mode === 'view')) {
          let rawStruct: any = await payrollService.getSalaryStructure(structureId).catch(() => null);
          if (!rawStruct) {
            const foundInExisting = structList.find((s: any) => s.id === structureId || s.employeeId === structureId);
            if (foundInExisting) {
              rawStruct = foundInExisting;
            } else {
              rawStruct = await payrollService.getEmployeeSalaryStructure(structureId).catch(() => null);
            }
          }

          const struct = rawStruct?.data || rawStruct;
          if (struct) {
            setLoadedStructure(struct);
            const empId = struct.employeeId || struct.employee?.id || struct.id;
            setSelectedEmployeeId(empId);

            if (struct.employee) {
              setEmployees((prev) => {
                if (prev.some((e) => e.id === struct.employee.id)) return prev;
                return [struct.employee, ...prev];
              });
            }

            const basic = Number(struct.basicSalary) || 0;
            setBasicSalary(basic);

            // If allowances exist in currency amounts but percentages are 0, compute percentages dynamically
            const hra = Number(struct.hraAmount ?? struct.hra ?? 0);
            const lta = Number(struct.ltaAmount ?? struct.lta ?? 0);
            const edu = Number(struct.educationAllowanceAmount ?? struct.educationAllowance ?? struct.otherAllowance ?? 0);
            const conv = Number(struct.conveyanceAllowance ?? struct.conveyanceAmount ?? 0);
            const sp = Number(struct.specialAllowance ?? struct.specialAllowanceAmount ?? 0);

            const hraPercentage = struct.hraPercentage !== undefined && struct.hraPercentage !== null
              ? Number(struct.hraPercentage)
              : (basic > 0 && hra > 0 ? Math.round((hra / basic) * 100) : 10);
            const ltaPercentage = struct.ltaPercentage !== undefined && struct.ltaPercentage !== null
              ? Number(struct.ltaPercentage)
              : (basic > 0 && lta > 0 ? Math.round((lta / basic) * 100) : 5);
            const eduPercentage = struct.educationAllowancePercentage !== undefined && struct.educationAllowancePercentage !== null
              ? Number(struct.educationAllowancePercentage)
              : (basic > 0 && edu > 0 ? Math.round((edu / basic) * 100) : 5);
            const convPercentage = struct.conveyancePercentage !== undefined && struct.conveyancePercentage !== null
              ? Number(struct.conveyancePercentage)
              : (basic > 0 && conv > 0 ? Math.round((conv / basic) * 100) : 5);

            setHraPct(hraPercentage);
            setLtaPct(ltaPercentage);
            setEduPct(eduPercentage);
            setConvPct(convPercentage);
            setSpecialAllowanceAmount(sp);

            const epfPct = struct.employeeEpfPercentage !== undefined && struct.employeeEpfPercentage !== null
              ? Number(struct.employeeEpfPercentage)
              : (struct.employeeEpfAmount > 0 ? 12 : 12);
            setEmpEpfPct(epfPct);
            setEmpEsicPct(struct.employeeEsicPercentage !== undefined && struct.employeeEsicPercentage !== null ? Number(struct.employeeEsicPercentage) : 0.75);
            setPtPct(struct.professionalTaxPercentage !== undefined && struct.professionalTaxPercentage !== null ? Number(struct.professionalTaxPercentage) : 0);
            if (struct.professionalTaxAmount !== undefined && struct.professionalTaxAmount !== null) {
              setPtAmountOverride(Number(struct.professionalTaxAmount));
            }
            setTdsPct(struct.tdsPercentage !== undefined && struct.tdsPercentage !== null ? Number(struct.tdsPercentage) : 0);
            setCompEpfPct(struct.companyEpfPercentage !== undefined && struct.companyEpfPercentage !== null ? Number(struct.companyEpfPercentage) : 12);
            setCompEsicPct(struct.companyEsicPercentage !== undefined && struct.companyEsicPercentage !== null ? Number(struct.companyEsicPercentage) : 3.25);
            setGratuityPct(struct.gratuityPercentage !== undefined && struct.gratuityPercentage !== null ? Number(struct.gratuityPercentage) : 4.81);
            if (struct.wef) setWef(struct.wef);
            if (struct.effectiveFrom) {
              try {
                setEffectiveFrom(new Date(struct.effectiveFrom).toISOString().split('T')[0]);
              } catch {
                // keep current date
              }
            }
          }
        }
      } catch (err) {
        console.error('Failed to load salary preparation data:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    void initData();
    return () => {
      isMounted = false;
    };
  }, [structureId, mode]);

  // Selected employee master object with robust fallbacks from loadedStructure
  const selectedEmployee = useMemo(() => {
    const found = employees.find((e) => e.id === selectedEmployeeId);
    if (found) return found;
    if (loadedStructure?.employee) return loadedStructure.employee;
    if (loadedStructure && (loadedStructure.employeeId === selectedEmployeeId || !selectedEmployeeId)) {
      return {
        id: loadedStructure.employeeId || selectedEmployeeId,
        employeeCode: loadedStructure.employee?.employeeCode || loadedStructure.employeeCode || 'EMP',
        fullName: loadedStructure.employeeNameSnapshot || loadedStructure.employee?.fullName || 'Staff Member',
        jobTitle: loadedStructure.designationSnapshot || loadedStructure.employee?.jobTitle || 'Executive',
        department: loadedStructure.departmentSnapshot || loadedStructure.employee?.department || 'Operations',
        status: 'ACTIVE',
      };
    }
    return null;
  }, [employees, selectedEmployeeId, loadedStructure]);

  // Check if an active salary structure already exists for the selected employee
  const existingActiveStructure = useMemo(() => {
    if (!selectedEmployeeId) return null;
    return existingStructures.find(
      (s) => s.employeeId === selectedEmployeeId && s.isActive && s.id !== structureId
    );
  }, [selectedEmployeeId, existingStructures, structureId]);

  // Refetch attendance helper
  const fetchAttendance = useCallback(async (customEff?: string) => {
    if (!selectedEmployeeId) return;
    setLoadingAttendance(true);
    setAttendanceError(null);
    try {
      const eff = customEff ?? effectiveFrom;
      const res = await payrollService.getPayrollAttendanceSummary(selectedEmployeeId, payrollMonth, eff);
      setAttendanceData(res);
    } catch (err: any) {
      console.error('Failed to fetch attendance summary:', err);
      setAttendanceError(err?.message || 'Could not fetch attendance & leave data from HR system.');
    } finally {
      setLoadingAttendance(false);
    }
  }, [selectedEmployeeId, payrollMonth, effectiveFrom]);

  // AUTOMATIC ATTENDANCE & LEAVE FETCHING ON EMPLOYEE / MONTH SELECTION
  useEffect(() => {
    if (!selectedEmployeeId) {
      setAttendanceData(null);
      setAttendanceError(null);
      setLoadingAttendance(false);
      return;
    }
    void fetchAttendance();
  }, [selectedEmployeeId, payrollMonth, effectiveFrom, fetchAttendance]);

  // Auto-fill basic salary from employee master if starting fresh
  const handleSelectEmployee = (emp: EmployeeOption) => {
    setSelectedEmployeeId(emp.id);
    setEmployeeSearch('');
    setIsEmployeeDropdownOpen(false);

    if (mode === 'create') {
      const existing = existingStructures.find((s) => s.employeeId === emp.id && s.isActive);
      if (existing) {
        setBasicSalary(Number(existing.basicSalary) || 30000);
        setHraPct(existing.hraPercentage !== undefined ? Number(existing.hraPercentage) : 10);
        setLtaPct(existing.ltaPercentage !== undefined ? Number(existing.ltaPercentage) : 5);
        setEduPct(existing.educationAllowancePercentage !== undefined ? Number(existing.educationAllowancePercentage) : 5);
        setConvPct(existing.conveyancePercentage !== undefined ? Number(existing.conveyancePercentage) : 5);
        setSpecialAllowanceAmount(Number(existing.specialAllowance ?? existing.specialAllowanceAmount ?? 0));
        setEmpEpfPct(existing.employeeEpfPercentage !== undefined ? Number(existing.employeeEpfPercentage) : 12);
        setEmpEsicPct(existing.employeeEsicPercentage !== undefined ? Number(existing.employeeEsicPercentage) : 0.75);
        setPtPct(existing.professionalTaxPercentage !== undefined ? Number(existing.professionalTaxPercentage) : 0);
        if (existing.professionalTaxAmount !== undefined && existing.professionalTaxAmount !== null) {
          setPtAmountOverride(Number(existing.professionalTaxAmount));
        }
        setTdsPct(existing.tdsPercentage !== undefined ? Number(existing.tdsPercentage) : 0);
        setCompEpfPct(existing.companyEpfPercentage !== undefined ? Number(existing.companyEpfPercentage) : 12);
        setCompEsicPct(existing.companyEsicPercentage !== undefined ? Number(existing.companyEsicPercentage) : 3.25);
        setGratuityPct(existing.gratuityPercentage !== undefined ? Number(existing.gratuityPercentage) : 4.81);
        if (existing.wef) setWef(existing.wef);
        if (existing.effectiveFrom) {
          try {
            setEffectiveFrom(new Date(existing.effectiveFrom).toISOString().split('T')[0]);
          } catch {}
        }
      } else if (emp.baseSalary && Number(emp.baseSalary) > 0) {
        const grossTarget = Number(emp.baseSalary);
        // Formulate 50% Basic + 40% HRA + 10% LTA + 10% Education + 10% Conveyance + Special Allowance remainder
        const basic = Math.round(grossTarget * 0.5);
        const hra = Math.round(basic * 0.4);
        const lta = Math.round(basic * 0.1);
        const edu = Math.round(basic * 0.1);
        const conv = Math.round(basic * 0.1);
        const remainderSpecial = Math.max(0, grossTarget - (basic + hra + lta + edu + conv));

        setBasicSalary(basic);
        setHraPct(40);
        setLtaPct(10);
        setEduPct(10);
        setConvPct(10);
        setSpecialAllowanceAmount(remainderSpecial);
        setPtAmountOverride(200);
      }
    }
  };

  // Preset 50/30/20 Standard Rule
  const applyStandardPreset = () => {
    const currentGross = calculation.grossTotalA > 0 ? calculation.grossTotalA : 45000;
    const newBasic = Math.round(currentGross * 0.5);
    setBasicSalary(newBasic);
    setHraPct(40);
    setLtaPct(10);
    setEduPct(10);
    setConvPct(10);
    const subAllow = Math.round(newBasic * 0.7);
    const remSpecial = Math.max(0, currentGross - (newBasic + subAllow));
    setSpecialAllowanceAmount(remSpecial);
    setEmpEpfPct(12);
    setEmpEsicPct(0.75);
    setPtPct(0);
    setPtAmountOverride(200);
    setTdsPct(0);
    setCompEpfPct(12);
    setCompEsicPct(3.25);
    setGratuityPct(4.81);
  };

  // Filtered employees for search
  const filteredEmployees = useMemo(() => {
    if (!employeeSearch.trim()) return employees;
    const q = employeeSearch.toLowerCase();
    return employees.filter((emp) => {
      const name = emp.fullName || `${emp.firstName || ''} ${emp.lastName || ''}`.trim();
      const code = emp.employeeCode || '';
      const dept = typeof emp.department === 'object' ? emp.department?.name : emp.department;
      return (
        name.toLowerCase().includes(q) ||
        code.toLowerCase().includes(q) ||
        (dept && dept.toLowerCase().includes(q))
      );
    });
  }, [employees, employeeSearch]);

  // Live calculation output for Base Full Month
  const calculation: CalculatedSalaryOutput = useMemo(() => {
    const input: SalaryInputData = {
      basicSalary: Number(basicSalary) || 0,
      hraPercentage: Number(hraPct) || 0,
      ltaPercentage: Number(ltaPct) || 0,
      educationAllowancePercentage: Number(eduPct) || 0,
      conveyancePercentage: Number(convPct) || 0,
      specialAllowance: Number(specialAllowanceAmount) || 0,
      employeeEpfPercentage: Number(empEpfPct) || 0,
      employeeEsicPercentage: Number(empEsicPct) || 0,
      professionalTaxPercentage: Number(ptPct) || 0,
      professionalTaxAmount: ptAmountOverride,
      tdsPercentage: Number(tdsPct) || 0,
      companyEpfPercentage: Number(compEpfPct) || 0,
      companyEsicPercentage: Number(compEsicPct) || 0,
      gratuityPercentage: Number(gratuityPct) || 0,
    };
    return calculateSalaryStructure(input);
  }, [
    basicSalary,
    hraPct,
    ltaPct,
    eduPct,
    convPct,
    specialAllowanceAmount,
    empEpfPct,
    empEsicPct,
    ptPct,
    ptAmountOverride,
    tdsPct,
    compEpfPct,
    compEsicPct,
    gratuityPct,
  ]);

  // Attendance Proration & Per-Day Salary / Leave Cut Metrics
  const calendarDays = attendanceData?.calendarDays ?? 30;
  const payableDays = attendanceData?.payableDays ?? 30;
  const unpaidDays = attendanceData?.unpaidDays ?? Math.max(0, calendarDays - payableDays);
  const prorationRatio = attendanceData?.prorationRatio ?? (calendarDays > 0 ? payableDays / calendarDays : 1.0);

  // Exact Per Day Rates
  const perDaySalary = calendarDays > 0 ? calculation.grossTotalA / calendarDays : 0;

  // Exact Leave Salary Cut = Per Day Salary * Unpaid/Absent Leave Days
  const leaveDeductionAmount = perDaySalary * unpaidDays;

  // Actual Earned Figures
  const proratedGross = Math.max(0, calculation.grossTotalA - leaveDeductionAmount);
  const proratedDeduction = calculation.totalDeductionB * prorationRatio;
  const proratedNet = Math.max(0, proratedGross - proratedDeduction);
  const proratedCompanyCost = calculation.totalCompanyContributionD * prorationRatio;
  const proratedCtc = proratedGross + proratedCompanyCost;

  // Visual Breakdown Percentages for Stacked Bar Meter
  const breakdownStats = useMemo(() => {
    const total = calculation.ctcPerMonthE || 1;
    const basicPart = calculation.basicSalary;
    const allowPart = Math.max(0, calculation.grossTotalA - calculation.basicSalary);
    const deductPart = calculation.totalDeductionB;
    const compPart = calculation.totalCompanyContributionD;

    return {
      basicPct: Math.round((basicPart / total) * 100),
      allowPct: Math.round((allowPart / total) * 100),
      deductPct: Math.round((deductPart / total) * 100),
      compPct: Math.round((compPart / total) * 100),
    };
  }, [calculation]);

  // Handle Save / Update
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedEmployeeId) {
      await Swal.fire({
        icon: 'warning',
        title: 'Employee Required',
        text: 'Please select an employee before proceeding.',
        confirmButtonColor: '#0f172a',
      });
      return;
    }

    if (loadingAttendance) {
      await Swal.fire({
        icon: 'info',
        title: 'Attendance Syncing',
        text: 'Please wait until attendance and leave data has finished syncing.',
        confirmButtonColor: '#0f172a',
      });
      return;
    }

    if (basicSalary <= 0) {
      await Swal.fire({
        icon: 'warning',
        title: 'Invalid Basic Salary',
        text: 'Please enter a valid Basic Salary greater than ₹ 0.',
        confirmButtonColor: '#0f172a',
      });
      return;
    }

    const payload = {
      employeeId: selectedEmployeeId,
      effectiveFrom,
      wef,
      employeeNameSnapshot:
        selectedEmployee?.fullName ||
        `${selectedEmployee?.firstName || ''} ${selectedEmployee?.lastName || ''}`.trim() ||
        loadedStructure?.employeeNameSnapshot ||
        'Staff Member',
      designationSnapshot:
        selectedEmployee?.jobTitle || loadedStructure?.designationSnapshot || 'Staff Member',
      departmentSnapshot:
        (typeof selectedEmployee?.department === 'object'
          ? selectedEmployee?.department?.name
          : selectedEmployee?.department) ||
        loadedStructure?.departmentSnapshot ||
        'Operations',
      basicSalary: calculation.basicSalary,
      hraPercentage: calculation.hraPercentage,
      hraAmount: calculation.hraAmount,
      ltaPercentage: calculation.ltaPercentage,
      ltaAmount: calculation.ltaAmount,
      educationAllowancePercentage: calculation.educationAllowancePercentage,
      educationAllowanceAmount: calculation.educationAllowanceAmount,
      conveyancePercentage: calculation.conveyancePercentage,
      conveyanceAllowance: calculation.conveyanceAmount,
      specialAllowance: calculation.specialAllowanceAmount || specialAllowanceAmount,
      grossSalary: calculation.grossTotalA,
      employeeEpfPercentage: calculation.employeeEpfPercentage,
      employeeEpfAmount: calculation.employeeEpfAmount,
      employeeEsicPercentage: calculation.employeeEsicPercentage,
      employeeEsicAmount: calculation.employeeEsicAmount,
      professionalTaxPercentage: calculation.professionalTaxPercentage,
      professionalTaxAmount: calculation.professionalTaxAmount,
      tdsPercentage: calculation.tdsPercentage,
      tdsAmount: calculation.tdsAmount,
      tdsApplicable: calculation.tdsAmount > 0 || calculation.tdsPercentage > 0,
      totalDeduction: calculation.totalDeductionB,
      netTakeHome: calculation.netTakeHomeC,
      companyEpfPercentage: calculation.companyEpfPercentage,
      companyEpfAmount: calculation.companyEpfAmount,
      companyEsicPercentage: calculation.companyEsicPercentage,
      companyEsicAmount: calculation.companyEsicAmount,
      gratuityPercentage: calculation.gratuityPercentage,
      gratuityAmount: calculation.gratuityAmount,
      totalCompanyContribution: calculation.totalCompanyContributionD,
      ctcPerMonth: calculation.ctcPerMonthE,
      allowOverride: allowOverride || Boolean(existingActiveStructure),
    };

    setSubmitting(true);
    try {
      if (mode === 'edit' && structureId) {
        try {
          await payrollService.updateSalaryStructure(structureId, payload);
        } catch (updateErr: any) {
          if (updateErr?.status === 404 || updateErr?.response?.status === 404 || updateErr?.message?.includes('not found')) {
            await payrollService.createSalaryStructure({ ...payload, allowOverride: true });
          } else {
            throw updateErr;
          }
        }
        await Swal.fire({
          icon: 'success',
          title: 'Salary Structure Updated',
          text: `Salary structure for ${payload.employeeNameSnapshot} has been updated successfully!`,
          confirmButtonColor: '#0f172a',
        });
      } else {
        await payrollService.createSalaryStructure(payload);
        await Swal.fire({
          icon: 'success',
          title: 'Salary Structure Created',
          text: `Salary structure for ${payload.employeeNameSnapshot} (CTC: ₹${calculation.ctcPerMonthE.toLocaleString('en-IN')}) saved successfully!`,
          confirmButtonColor: '#0f172a',
        });
      }
      router.refresh();
      router.push('/hr/salary/prepare');
    } catch (err: any) {
      console.error('Failed to save salary structure:', err);
      const isConflict = err?.status === 409 || err?.response?.status === 409;
      if (isConflict && !allowOverride) {
        const result = await Swal.fire({
          icon: 'warning',
          title: 'Active Structure Exists',
          text:
            err?.response?.data?.error?.message ||
            'An active salary structure already exists for this employee. Do you want to supersede it with this new revision?',
          showCancelButton: true,
          confirmButtonText: 'Yes, supersede & save',
          cancelButtonText: 'Cancel',
          confirmButtonColor: '#0f172a',
        });
        if (result.isConfirmed) {
          setAllowOverride(true);
          try {
            await payrollService.createSalaryStructure({ ...payload, allowOverride: true });
            await Swal.fire({
              icon: 'success',
              title: 'Salary Structure Saved',
              text: 'New active salary structure revision created successfully!',
              confirmButtonColor: '#0f172a',
            });
            router.push('/hr/salary/prepare');
          } catch (retryErr: any) {
            await Swal.fire({
              icon: 'error',
              title: 'Save Failed',
              text: retryErr?.message || 'Unable to supersede salary structure.',
              confirmButtonColor: '#ef4444',
            });
          }
        }
      } else {
        await Swal.fire({
          icon: 'error',
          title: 'Save Failed',
          text: err?.message || 'Unable to save salary structure.',
          confirmButtonColor: '#ef4444',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const isReadOnly = mode === 'view';

  if (loading) {
    return (
      <div style={{ minHeight: '60vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '16px' }}>
        <div style={{ width: '40px', height: '40px', border: '3.5px solid #0f172a', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 1s linear infinite' }}></div>
        <p style={{ fontSize: '14px', fontWeight: 700, color: '#475569' }}>Loading Salary Preparation Workstation...</p>
      </div>
    );
  }

  const employeeDisplayName =
    selectedEmployee?.fullName ||
    `${selectedEmployee?.firstName || ''} ${selectedEmployee?.lastName || ''}`.trim() ||
    loadedStructure?.employeeNameSnapshot ||
    'Select an Employee';

  const employeeDisplayJob =
    selectedEmployee?.jobTitle || loadedStructure?.designationSnapshot || 'Designation Pending';

  const employeeDisplayDept =
    (typeof selectedEmployee?.department === 'object'
      ? selectedEmployee?.department?.name
      : selectedEmployee?.department) ||
    loadedStructure?.departmentSnapshot ||
    'Department Pending';

  const employeeDisplayCode = selectedEmployee?.employeeCode || 'EMP-CODE';

  return (
    <div className="ctc-workstation-container">
      {/* ── Top Executive Header Bar ── */}
      <div className="ctc-header-bar">
        <div className="ctc-header-left">
          <div className="ctc-breadcrumb">
            <Link href="/hr/salary/prepare">Salary Preparation</Link>
            <span className="ctc-breadcrumb-sep">/</span>
            <span className="ctc-breadcrumb-current">
              {mode === 'view' ? 'View Statement' : mode === 'edit' ? 'Edit Structure' : 'Create Salary & CTC Structure'}
            </span>
          </div>
          <div className="ctc-header-title-wrap">
            <h1 className="ctc-header-title">
              {mode === 'view'
                ? 'Employee Salary & CTC Statement'
                : mode === 'edit'
                ? 'Edit Employee Salary Structure & CTC'
                : 'Create Employee Salary Structure & CTC'}
            </h1>
            <span className="ctc-live-badge">
              <span className="ctc-live-badge-dot"></span>
              {selectedEmployeeId ? 'Active Workstation' : 'Draft Session'}
            </span>
          </div>
          <p className="ctc-header-subtitle">
            Authoritative compensation structure synchronized with live HR attendance, approved leave consumption &amp; company calendar.
          </p>
        </div>

        <div className="ctc-header-actions">
          <Link href="/hr/salary/prepare" className="btn-ctc-outline">
            ← Back to Register
          </Link>

          {!isReadOnly && (
            <>
              <button
                type="button"
                onClick={applyStandardPreset}
                className="btn-ctc-outline"
                title="Apply standard 40% HRA, 5% LTA, 5% Education, 5% Conveyance package"
              >
                ✨ Standard Preset
              </button>

              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting || !selectedEmployeeId || loadingAttendance}
                className="btn-ctc-primary"
              >
                {submitting
                  ? 'Saving Structure...'
                  : loadingAttendance
                  ? 'Syncing Attendance...'
                  : mode === 'edit'
                  ? 'Update Salary Record'
                  : 'Save & Publish CTC'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* ── Top Executive KPI Overview Ribbon (4 Cards) ── */}
      <div className="ctc-quick-kpi-ribbon">
        <div className="ctc-kpi-top-card card-basic">
          <div className="ctc-kpi-top-info">
            <span className="ctc-kpi-top-label">Monthly Basic</span>
            <span className="ctc-kpi-top-val">{fmt(calculation.basicSalary)}</span>
            <span className="ctc-kpi-top-sub">Foundation Base Rate</span>
          </div>
          <div className="ctc-kpi-top-icon">🏛️</div>
        </div>

        <div className="ctc-kpi-top-card card-gross">
          <div className="ctc-kpi-top-info">
            <span className="ctc-kpi-top-label">Gross Earnings (A)</span>
            <span className="ctc-kpi-top-val gross">{fmt(calculation.grossTotalA)}</span>
            <span className="ctc-kpi-top-sub">{fmt(perDaySalary)} / Day ({calendarDays}d)</span>
          </div>
          <div className="ctc-kpi-top-icon">💼</div>
        </div>

        <div className="ctc-kpi-top-card card-net">
          <div className="ctc-kpi-top-info">
            <span className="ctc-kpi-top-label">Net Take-Home (C)</span>
            <span className="ctc-kpi-top-val net">{fmt(calculation.netTakeHomeC)}</span>
            <span className="ctc-kpi-top-sub">In-Hand Salary</span>
          </div>
          <div className="ctc-kpi-top-icon">💵</div>
        </div>

        <div className="ctc-kpi-top-card card-ctc">
          <div className="ctc-kpi-top-info">
            <span className="ctc-kpi-top-label">Total Monthly CTC (E)</span>
            <span className="ctc-kpi-top-val ctc">{fmt(calculation.ctcPerMonthE)}</span>
            <span className="ctc-kpi-top-sub">Annual: {fmt(calculation.ctcPerAnnum)} / yr</span>
          </div>
          <div className="ctc-kpi-top-icon">🏢</div>
        </div>
      </div>

      {/* ── Active Structure Warning Alert ── */}
      {existingActiveStructure && mode === 'create' && (
        <div className="ctc-alert-warning">
          <div className="ctc-alert-warning-left">
            <span style={{ fontSize: '20px' }}>⚠️</span>
            <div>
              <div className="ctc-alert-warning-title">Active Salary Structure Already Exists</div>
              <div className="ctc-alert-warning-desc">
                {employeeDisplayName} currently has an active monthly CTC of{' '}
                <strong>₹{Number(existingActiveStructure.ctcPerMonth || 0).toLocaleString('en-IN')}</strong>. Saving this form will supersede the previous record with this new revision.
              </div>
            </div>
          </div>
          <Link
            href={`/hr/salary/prepare/edit/${existingActiveStructure.id}`}
            className="ctc-alert-warning-btn"
          >
            Edit Existing Record →
          </Link>
        </div>
      )}

      {/* ── Main Workstation 2-Column Grid (Left Form + Right Sticky Sidebar) ── */}
      <form onSubmit={handleSubmit} className="ctc-workstation-grid">
        {/* LEFT COLUMN: Input Steps and Breakup Cards */}
        <div>
          {/* STEP 1: Employee Master Selection & Payroll Month Card */}
          <div className="ctc-card">
            <div className="ctc-card-header">
              <div className="ctc-card-title">
                <span className="step-badge">1</span>
                <div>
                  <h3>Employee Master &amp; Payroll Month Selection</h3>
                  <p>Choose the employee and payroll month to automatically fetch attendance and leave records.</p>
                </div>
              </div>

              {/* Month Selector in Header */}
              <div className="ctc-month-select-wrap">
                <label htmlFor="payrollMonthInput">Payroll Month:</label>
                <input
                  id="payrollMonthInput"
                  type="month"
                  className="ctc-month-input"
                  value={payrollMonth}
                  onChange={(e) => setPayrollMonth(e.target.value)}
                />
              </div>
            </div>

            <div className="ctc-form-grid">
              {/* Custom Searchable Employee Picker */}
              <div className="form-group span-2" ref={dropdownRef}>
                <label className="form-label">
                  <span>Select Employee <span className="req">*</span></span>
                  <span className="form-label-hint">Search by Name, Code or Department</span>
                </label>
                <div className="ctc-dropdown-container">
                  <button
                    type="button"
                    disabled={mode !== 'create'}
                    onClick={() => setIsEmployeeDropdownOpen(!isEmployeeDropdownOpen)}
                    className="ctc-dropdown-trigger-btn"
                  >
                    <span>
                      {selectedEmployee
                        ? `👤 ${selectedEmployee.fullName || selectedEmployee.firstName} (${selectedEmployee.employeeCode}) — ${typeof selectedEmployee.department === 'object' ? selectedEmployee.department?.name : selectedEmployee.department || 'Operations'}`
                        : '🔍 Search & Select Staff Member...'}
                    </span>
                    {mode === 'create' && <span style={{ fontSize: '11px', color: '#64748b' }}>▼</span>}
                  </button>

                  {isEmployeeDropdownOpen && mode === 'create' && (
                    <div className="ctc-dropdown-menu">
                      <div className="ctc-dropdown-search-wrap">
                        <input
                          type="text"
                          placeholder="Type name, employee code or department..."
                          value={employeeSearch}
                          onChange={(e) => setEmployeeSearch(e.target.value)}
                          autoFocus
                          className="ctc-dropdown-search-input"
                        />
                      </div>

                      <div className="ctc-dropdown-list">
                        {filteredEmployees.length === 0 ? (
                          <div style={{ padding: '16px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
                            No employees found matching "{employeeSearch}"
                          </div>
                        ) : (
                          filteredEmployees.map((emp) => {
                            const isSelected = emp.id === selectedEmployeeId;
                            const hasActive = existingStructures.some(
                              (s) => s.employeeId === emp.id && s.isActive
                            );
                            return (
                              <div
                                key={emp.id}
                                onClick={() => handleSelectEmployee(emp)}
                                className={`ctc-dropdown-item ${isSelected ? 'is-selected' : ''}`}
                              >
                                <div>
                                  <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0f172a' }}>
                                    {emp.fullName || `${emp.firstName || ''} ${emp.lastName || ''}`.trim()}
                                  </div>
                                  <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
                                    Code: <strong>{emp.employeeCode}</strong> • Dept:{' '}
                                    {typeof emp.department === 'object' ? emp.department?.name : emp.department || 'Operations'} • Role:{' '}
                                    {emp.jobTitle || 'Executive'}
                                  </div>
                                </div>
                                {hasActive && (
                                  <span
                                    style={{
                                      fontSize: '10.5px',
                                      fontWeight: 700,
                                      color: '#15803d',
                                      background: '#dcfce7',
                                      padding: '3px 8px',
                                      borderRadius: '4px',
                                      border: '1px solid #bbf7d0',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    Active CTC
                                  </span>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Effective From Date */}
              <div className="form-group">
                <label className="form-label">
                  <span>Effective From <span className="req">*</span></span>
                  <span className="form-label-hint">Structure Start Date</span>
                </label>
                <input
                  type="date"
                  disabled={isReadOnly}
                  value={effectiveFrom}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEffectiveFrom(val);
                    setWef(val);
                  }}
                  className="form-input"
                />
              </div>

              {/* W.E.F. Reference Date */}
              <div className="form-group">
                <label className="form-label">
                  <span>W.E.F. Date (With Effect From) <span className="req">*</span></span>
                  <span className="form-label-hint">Statutory Cutoff</span>
                </label>
                <input
                  type="date"
                  disabled={isReadOnly}
                  value={wef}
                  onChange={(e) => setWef(e.target.value)}
                  className="form-input"
                />
              </div>
            </div>

            {/* Selected Employee Snapshot Preview Ribbon */}
            {selectedEmployee && (
              <div className="ctc-emp-snapshot-card">
                <div className="ctc-emp-avatar">
                  {selectedEmployee.firstName?.[0] || 'E'}
                </div>
                <div className="ctc-emp-details">
                  <div className="ctc-emp-name">
                    {selectedEmployee.fullName || `${selectedEmployee.firstName || ''} ${selectedEmployee.lastName || ''}`.trim()}
                  </div>
                  <div className="ctc-emp-meta">
                    <span>Code: <strong>{selectedEmployee.employeeCode}</strong></span>
                    <span>•</span>
                    <span>Dept: <strong>{typeof selectedEmployee.department === 'object' ? selectedEmployee.department?.name : selectedEmployee.department || 'Operations'}</strong></span>
                    <span>•</span>
                    <span>Role: <strong>{selectedEmployee.jobTitle || 'Executive'}</strong></span>
                  </div>
                </div>
                <span className="ctc-emp-status-badge">
                  ● Verified Master
                </span>
              </div>
            )}
          </div>

          {/* =========================================================================
              STEP 2: ATTENDANCE & LEAVE INTEGRATION DETAILS SECTION
             ========================================================================= */}
          {selectedEmployeeId && (
            <div className="ctc-attendance-section">
              {/* Header Bar */}
              <div className="ctc-attendance-header-bar">
                <div className="ctc-attendance-header-title">
                  <span>📊 Attendance &amp; Leave Consumption</span>
                  <span className="ctc-attendance-badge-live">
                    ⚡ Live HR Sync
                  </span>
                </div>

                <div className="ctc-attendance-controls">
                  <span style={{ fontSize: '12px', color: '#64748b' }}>
                    Period: <strong>{attendanceData?.period?.from || `${payrollMonth}-01`}</strong> → <strong>{attendanceData?.period?.to || `${payrollMonth}-31`}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => fetchAttendance()}
                    disabled={loadingAttendance}
                    className="ctc-btn-toggle-matrix"
                    title="Refresh attendance records from HR roster"
                  >
                    🔄 {loadingAttendance ? 'Syncing...' : 'Re-sync'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsMatrixExpanded(!isMatrixExpanded)}
                    className="ctc-btn-toggle-matrix"
                  >
                    {isMatrixExpanded ? '▲ Collapse Daily Matrix' : '▼ View 31-Day Matrix'}
                  </button>
                </div>
              </div>

              {/* Loading State */}
              {loadingAttendance && (
                <div style={{ padding: '24px', textAlign: 'center', background: '#f8fafc' }}>
                  <div style={{ width: '28px', height: '28px', border: '3px solid #0f172a', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 1s linear infinite', margin: '0 auto 10px' }}></div>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b' }}>
                    Fetching attendance punches &amp; leave records from HR system...
                  </div>
                  <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '3px' }}>
                    Resolving calendar days, working schedule, approved leaves, weekly offs &amp; holidays.
                  </div>
                </div>
              )}

              {/* Error State */}
              {!loadingAttendance && attendanceError && (
                <div style={{ padding: '14px 18px', background: '#fef2f2', borderBottom: '1px solid #fee2e2', color: '#991b1b', fontSize: '12.5px' }}>
                  ⚠️ <strong>Attendance Sync Warning:</strong> {attendanceError}
                </div>
              )}

              {/* KPI Summary Metrics Grid */}
              {!loadingAttendance && attendanceData && (
                <>
                  <div className="ctc-attendance-kpis-grid">
                    <div className="ctc-attendance-kpi-card">
                      <div className="ctc-kpi-label">💼 Working Days</div>
                      <div className="ctc-kpi-value">{attendanceData.workingDays}</div>
                      <div className="ctc-kpi-sub">Scheduled Roster</div>
                    </div>

                    <div className="ctc-attendance-kpi-card">
                      <div className="ctc-kpi-label" style={{ color: '#15803d' }}>✅ Present Days</div>
                      <div className="ctc-kpi-value" style={{ color: '#15803d' }}>{attendanceData.presentDays}</div>
                      <div className="ctc-kpi-sub">Punched In &amp; Valid</div>
                    </div>

                    <div className="ctc-attendance-kpi-card">
                      <div className="ctc-kpi-label" style={{ color: '#dc2626' }}>❌ Absent / LOP</div>
                      <div className="ctc-kpi-value" style={{ color: '#dc2626' }}>{attendanceData.absentDays}</div>
                      <div className="ctc-kpi-sub">Unpaid Absence</div>
                    </div>

                    <div className="ctc-attendance-kpi-card highlight-payable">
                      <div className="ctc-kpi-label">⭐ Total Payable</div>
                      <div className="ctc-kpi-value">{attendanceData.payableDays}</div>
                      <div className="ctc-kpi-sub" style={{ color: '#166534' }}>
                        {(prorationRatio * 100).toFixed(1)}% of Month ({attendanceData.calendarDays}d)
                      </div>
                    </div>
                  </div>

                  {/* Proration Ratio & Leave Salary Cut Banner */}
                  <div className="ctc-proration-banner">
                    <div>
                      <span className="ctc-proration-formula">
                        Salary Proration Factor: <strong>{attendanceData.payableDays} / {attendanceData.calendarDays} Days = {(prorationRatio * 100).toFixed(2)}%</strong>
                      </span>
                      <div style={{ fontSize: '11.5px', color: '#1e40af', marginTop: '3px' }}>
                        {unpaidDays > 0 ? (
                          <span>
                            ✂️ <strong>Leave / LOP Salary Cut:</strong> −{fmt(leaveDeductionAmount)} ({unpaidDays} absent/unpaid days @ {fmt(perDaySalary)}/day). Full base structure is preserved below.
                          </span>
                        ) : (
                          <span>✅ 100% full attendance recorded for this period. No leave salary deduction.</span>
                        )}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      {leaveDeductionAmount > 0 && (
                        <span style={{ background: '#fef2f2', color: '#991b1b', border: '1px solid #fecaca', padding: '3px 9px', borderRadius: '100px', fontSize: '11px', fontWeight: 700 }}>
                          Leave Cut: −{fmt(leaveDeductionAmount)}
                        </span>
                      )}
                      <span className="ctc-proration-badge">
                        Actual Earned: {fmt(proratedGross)} Gross
                      </span>
                    </div>
                  </div>

                  {/* Per Day Salary & Leave Cut Breakdown Grid */}
                  <div className="ctc-leave-calc-box">
                    <div className="ctc-leave-calc-item">
                      <span className="ctc-leave-calc-title">💵 Per Day Gross Rate</span>
                      <span className="ctc-leave-calc-val">{fmt(perDaySalary)} / day</span>
                      <span className="ctc-leave-calc-sub">₹{Math.round(calculation.grossTotalA).toLocaleString('en-IN')} ÷ {calendarDays} Days</span>
                    </div>

                    <div className="ctc-leave-calc-item">
                      <span className="ctc-leave-calc-title">📅 Payable Factor</span>
                      <span className="ctc-leave-calc-val" style={{ color: '#15803d' }}>{payableDays} Days</span>
                      <span className="ctc-leave-calc-sub">{(prorationRatio * 100).toFixed(1)}% of {calendarDays} Days</span>
                    </div>

                    <div className={`ctc-leave-calc-item ${unpaidDays > 0 ? 'highlight-cut' : ''}`}>
                      <span className="ctc-leave-calc-title">✂️ Leave Cut ({unpaidDays} Days)</span>
                      <span className="ctc-leave-calc-val">{unpaidDays > 0 ? `− ${fmt(leaveDeductionAmount)}` : '₹ 0.00'}</span>
                      <span className="ctc-leave-calc-sub">{unpaidDays} Days × {fmt(perDaySalary)}/d</span>
                    </div>

                    <div className="ctc-leave-calc-item highlight-earned">
                      <span className="ctc-leave-calc-title">💰 Actual Earned Gross</span>
                      <span className="ctc-leave-calc-val">{fmt(proratedGross)}</span>
                      <span className="ctc-leave-calc-sub">{payableDays} Days × {fmt(perDaySalary)}/d</span>
                    </div>
                  </div>

                  {/* Expandable Daily Matrix Table */}
                  {isMatrixExpanded && attendanceData.days && (
                    <div className="ctc-matrix-container">
                      <div className="ctc-matrix-table-wrap">
                        <table className="ctc-matrix-table">
                          <thead>
                            <tr>
                              <th>Date</th>
                              <th>Calendar Type</th>
                              <th>Punch In</th>
                              <th>Punch Out</th>
                              <th>Worked Time</th>
                              <th>Attendance</th>
                              <th>Leave Record</th>
                              <th>Final Status</th>
                              <th style={{ textAlign: 'right' }}>Payable Factor</th>
                            </tr>
                          </thead>
                          <tbody>
                            {attendanceData.days.map((day: any, idx: number) => {
                              let rowClass = '';
                              if (day.calendarType === 'WEEKLY_OFF') rowClass = 'row-weekly-off';
                              else if (day.calendarType === 'HOLIDAY') rowClass = 'row-holiday';
                              else if (day.finalStatus === 'ABSENT') rowClass = 'row-absent';

                              let statusPillClass = 'pill-scheduled';
                              if (day.finalStatus === 'PRESENT') statusPillClass = 'pill-present';
                              else if (day.finalStatus === 'PAID_LEAVE') statusPillClass = 'pill-paid-leave';
                              else if (day.finalStatus === 'UNPAID_LEAVE') statusPillClass = 'pill-unpaid-leave';
                              else if (day.finalStatus === 'WEEKLY_OFF') statusPillClass = 'pill-weekly-off';
                              else if (day.finalStatus === 'HOLIDAY') statusPillClass = 'pill-holiday';
                              else if (day.finalStatus === 'ABSENT') statusPillClass = 'pill-absent';
                              else if (day.finalStatus === 'HALF_DAY') statusPillClass = 'pill-half-day';

                              return (
                                <tr key={idx} className={rowClass}>
                                  <td>
                                    <strong>{day.date}</strong> <small style={{ color: '#64748b' }}>({day.dayName})</small>
                                  </td>
                                  <td>
                                    {day.holidayName ? (
                                      <span style={{ color: '#b45309', fontWeight: 600 }}>🎉 {day.holidayName}</span>
                                    ) : day.calendarType === 'WEEKLY_OFF' ? (
                                      <span style={{ color: '#64748b' }}>Weekly Off</span>
                                    ) : (
                                      <span style={{ color: '#0f172a' }}>Working Day</span>
                                    )}
                                  </td>
                                  <td style={{ fontFamily: 'monospace' }}>{day.punchIn}</td>
                                  <td style={{ fontFamily: 'monospace' }}>{day.punchOut}</td>
                                  <td>{day.workedHours}</td>
                                  <td>
                                    {day.attendanceStatus !== '—' ? (
                                      <span style={{ fontWeight: 600 }}>{day.attendanceStatus}</span>
                                    ) : (
                                      <span style={{ color: '#94a3b8' }}>—</span>
                                    )}
                                  </td>
                                  <td>
                                    {day.leave ? (
                                      <span
                                        style={{
                                          fontSize: '11px',
                                          fontWeight: 600,
                                          color: day.leave.isApproved ? '#0284c7' : '#d97706',
                                          background: day.leave.isApproved ? '#e0f2fe' : '#fef3c7',
                                          padding: '2px 6px',
                                          borderRadius: '4px',
                                        }}
                                      >
                                        {day.leave.leaveType} ({day.leave.status})
                                      </span>
                                    ) : (
                                      <span style={{ color: '#94a3b8' }}>—</span>
                                    )}
                                  </td>
                                  <td>
                                    <span className={`pill-status ${statusPillClass}`}>
                                      {day.finalStatus.replace(/_/g, ' ')}
                                    </span>
                                  </td>
                                  <td style={{ textAlign: 'right', fontWeight: 700, color: day.payableFactor > 0 ? '#15803d' : '#dc2626' }}>
                                    {day.payableFactor.toFixed(1)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* STEP 3: Basic Salary Hero & Allowances (A) */}
          <div className="ctc-card">
            <div className="ctc-card-header">
              <div className="ctc-card-title">
                <span className="step-badge">2</span>
                <div>
                  <h3>A. Basic Salary &amp; Allowances (Gross Earnings)</h3>
                  <p>All percentage allowances are dynamically calculated from the Basic Salary.</p>
                </div>
              </div>
            </div>

            {/* Basic Salary Hero Card */}
            <div className="ctc-basic-hero-card">
              <div className="ctc-basic-hero-content">
                <div className="ctc-basic-hero-left">
                  <div className="ctc-basic-hero-label">ENTER MONTHLY BASIC SALARY</div>
                  <div className="ctc-basic-hero-input-wrap">
                    <span className="ctc-basic-currency-prefix">₹</span>
                    <input
                      type="number"
                      min={1}
                      step="any"
                      disabled={isReadOnly}
                      value={basicSalary || ''}
                      onChange={(e) => setBasicSalary(parseFloat(e.target.value) || 0)}
                      placeholder="30000"
                      className="ctc-basic-input"
                    />
                  </div>

                  {/* Quick Preset Buttons for Basic Salary */}
                  {!isReadOnly && (
                    <div className="ctc-basic-presets">
                      <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>Quick Presets:</span>
                      {[25000, 35000, 50000, 75000, 100000].map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setBasicSalary(amt)}
                          className={`ctc-preset-btn ${basicSalary === amt ? 'active' : ''}`}
                        >
                          ₹{(amt / 1000).toFixed(0)}k
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="ctc-basic-hero-hint">
                    Foundation component for HRA, LTA, Education, Conveyance, EPF &amp; Gratuity.
                  </div>
                </div>

                <div className="ctc-basic-hero-right">
                  <span className="ctc-basic-hero-pill-label">Gross Earnings Total (A)</span>
                  <div className="ctc-basic-hero-total">{fmt(calculation.grossTotalA)}</div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>
                    Per Day Rate: <strong>{fmt(perDaySalary)} / day</strong> ({calendarDays} Days)
                  </div>
                </div>
              </div>
            </div>

            {/* Dynamic Allowances Grid */}
            <div className="ctc-allowances-grid">
              {/* HRA */}
              <div className="ctc-allowance-card">
                <div className="ctc-allowance-title">
                  <span>House Rent Allowance (HRA)</span>
                  <span className="ctc-allowance-tag">Tax Exempt Eligible</span>
                </div>
                <div className="ctc-allowance-control">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    disabled={isReadOnly}
                    value={hraPct}
                    onChange={(e) => setHraPct(parseFloat(e.target.value) || 0)}
                    className="ctc-pct-input"
                  />
                  <span className="ctc-pct-symbol">% of Basic</span>

                  {!isReadOnly && (
                    <div className="ctc-allowance-quick-presets" style={{ marginLeft: 'auto' }}>
                      <button type="button" onClick={() => setHraPct(50)} className="ctc-allowance-preset-btn">50%</button>
                      <button type="button" onClick={() => setHraPct(40)} className="ctc-allowance-preset-btn">40%</button>
                      <button type="button" onClick={() => setHraPct(10)} className="ctc-allowance-preset-btn">10%</button>
                    </div>
                  )}
                </div>
                <div className="ctc-allowance-result">{fmt(calculation.hraAmount)}</div>
              </div>

              {/* LTA */}
              <div className="ctc-allowance-card">
                <div className="ctc-allowance-title">
                  <span>Leave Travel Allowance (LTA)</span>
                  <span className="ctc-allowance-tag">Travel Support</span>
                </div>
                <div className="ctc-allowance-control">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    disabled={isReadOnly}
                    value={ltaPct}
                    onChange={(e) => setLtaPct(parseFloat(e.target.value) || 0)}
                    className="ctc-pct-input"
                  />
                  <span className="ctc-pct-symbol">% of Basic</span>

                  {!isReadOnly && (
                    <div className="ctc-allowance-quick-presets" style={{ marginLeft: 'auto' }}>
                      <button type="button" onClick={() => setLtaPct(5)} className="ctc-allowance-preset-btn">5%</button>
                      <button type="button" onClick={() => setLtaPct(10)} className="ctc-allowance-preset-btn">10%</button>
                    </div>
                  )}
                </div>
                <div className="ctc-allowance-result">{fmt(calculation.ltaAmount)}</div>
              </div>

              {/* Education */}
              <div className="ctc-allowance-card">
                <div className="ctc-allowance-title">
                  <span>Education Allowance</span>
                  <span className="ctc-allowance-tag">Skill &amp; Child Edu</span>
                </div>
                <div className="ctc-allowance-control">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    disabled={isReadOnly}
                    value={eduPct}
                    onChange={(e) => setEduPct(parseFloat(e.target.value) || 0)}
                    className="ctc-pct-input"
                  />
                  <span className="ctc-pct-symbol">% of Basic</span>

                  {!isReadOnly && (
                    <div className="ctc-allowance-quick-presets" style={{ marginLeft: 'auto' }}>
                      <button type="button" onClick={() => setEduPct(5)} className="ctc-allowance-preset-btn">5%</button>
                      <button type="button" onClick={() => setEduPct(10)} className="ctc-allowance-preset-btn">10%</button>
                    </div>
                  )}
                </div>
                <div className="ctc-allowance-result">{fmt(calculation.educationAllowanceAmount)}</div>
              </div>

              {/* Conveyance */}
              <div className="ctc-allowance-card">
                <div className="ctc-allowance-title">
                  <span>Conveyance Allowance</span>
                  <span className="ctc-allowance-tag">Commute Support</span>
                </div>
                <div className="ctc-allowance-control">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    disabled={isReadOnly}
                    value={convPct}
                    onChange={(e) => setConvPct(parseFloat(e.target.value) || 0)}
                    className="ctc-pct-input"
                  />
                  <span className="ctc-pct-symbol">% of Basic</span>

                  {!isReadOnly && (
                    <div className="ctc-allowance-quick-presets" style={{ marginLeft: 'auto' }}>
                      <button type="button" onClick={() => setConvPct(5)} className="ctc-allowance-preset-btn">5%</button>
                      <button type="button" onClick={() => setConvPct(10)} className="ctc-allowance-preset-btn">10%</button>
                    </div>
                  )}
                </div>
                <div className="ctc-allowance-result">{fmt(calculation.conveyanceAmount)}</div>
              </div>

              {/* Special Allowance */}
              <div className="ctc-allowance-card">
                <div className="ctc-allowance-title">
                  <span>Special Allowance</span>
                  <span className="ctc-allowance-tag">Flexible Balancing</span>
                </div>
                <div className="ctc-allowance-control">
                  <span className="ctc-pct-symbol" style={{ marginRight: '6px' }}>₹</span>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    disabled={isReadOnly}
                    value={specialAllowanceAmount || ''}
                    onChange={(e) => setSpecialAllowanceAmount(parseFloat(e.target.value) || 0)}
                    placeholder="0"
                    className="ctc-pct-input"
                    style={{ width: '130px' }}
                  />
                </div>
                <div className="ctc-allowance-result">{fmt(calculation.specialAllowanceAmount || specialAllowanceAmount)}</div>
              </div>
            </div>
          </div>

          {/* STEP 4: Employee Statutory Deductions (B) */}
          <div className="ctc-card">
            <div className="ctc-card-header">
              <div className="ctc-card-title">
                <span className="step-badge">3</span>
                <div>
                  <h3>B. Employee Statutory Deductions</h3>
                  <p>Statutory employee deductions subtracted from gross salary to arrive at in-hand take-home pay.</p>
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 700 }}>TOTAL DEDUCTIONS (B)</span>
                <div style={{ fontSize: '18px', fontWeight: 800, color: '#be123c' }}>
                  {fmt(calculation.totalDeductionB)}
                </div>
              </div>
            </div>

            <div className="ctc-allowances-grid">
              {/* Employee EPF */}
              <div className="ctc-allowance-card">
                <div className="ctc-allowance-title">
                  <span style={{ color: '#be123c' }}>EPF Employee (PF)</span>
                  <span className="ctc-allowance-tag">12% Standard (₹15k max)</span>
                </div>
                <div className="ctc-allowance-control">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    disabled={isReadOnly}
                    value={empEpfPct}
                    onChange={(e) => setEmpEpfPct(parseFloat(e.target.value) || 0)}
                    className="ctc-pct-input"
                  />
                  <span className="ctc-pct-symbol">% of Basic</span>
                </div>
                <div className="ctc-allowance-result" style={{ color: '#be123c' }}>
                  {fmt(calculation.employeeEpfAmount)}
                </div>
              </div>

              {/* Employee ESIC */}
              <div className="ctc-allowance-card">
                <div className="ctc-allowance-title">
                  <span style={{ color: '#be123c' }}>ESIC Employee</span>
                  <span className="ctc-allowance-tag">0.75% of Gross (₹21k max)</span>
                </div>
                <div className="ctc-allowance-control">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    disabled={isReadOnly}
                    value={empEsicPct}
                    onChange={(e) => setEmpEsicPct(parseFloat(e.target.value) || 0)}
                    className="ctc-pct-input"
                  />
                  <span className="ctc-pct-symbol">% of Gross</span>
                </div>
                <div className="ctc-allowance-result" style={{ color: '#be123c' }}>
                  {fmt(calculation.employeeEsicAmount)}
                </div>
              </div>

              {/* Professional Tax */}
              <div className="ctc-allowance-card">
                <div className="ctc-allowance-title">
                  <span style={{ color: '#be123c' }}>Professional Tax (PT)</span>
                  <span className="ctc-allowance-tag">
                    {calculation.professionalTaxAmount === 0
                      ? 'Exempt / Nil (₹0)'
                      : ptPct > 0
                        ? `${ptPct}% of Gross`
                        : 'Standard Slab (₹200)'}
                  </span>
                </div>
                <div className="ctc-allowance-control">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    disabled={isReadOnly}
                    value={ptPct}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value) || 0;
                      setPtPct(v);
                      if (v > 0) setPtAmountOverride(undefined);
                    }}
                    className="ctc-pct-input"
                  />
                  <span className="ctc-pct-symbol">{ptPct > 0 ? '% of Gross' : 'Standard Slab'}</span>

                  {!isReadOnly && (
                    <div className="ctc-allowance-quick-presets" style={{ marginLeft: 'auto' }}>
                      <button
                        type="button"
                        onClick={() => {
                          setPtPct(0);
                          setPtAmountOverride(200);
                        }}
                        className={`ctc-allowance-preset-btn ${calculation.professionalTaxAmount === 200 && ptPct === 0 ? 'active' : ''}`}
                      >
                        ₹200
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPtPct(0);
                          setPtAmountOverride(0);
                        }}
                        className={`ctc-allowance-preset-btn ${calculation.professionalTaxAmount === 0 ? 'active' : ''}`}
                      >
                        ₹0
                      </button>
                    </div>
                  )}
                </div>
                <div className="ctc-allowance-result" style={{ color: '#be123c' }}>
                  {fmt(calculation.professionalTaxAmount)}
                </div>
              </div>

              {/* Tax Deducted at Source (TDS) */}
              <div className="ctc-allowance-card">
                <div className="ctc-allowance-title">
                  <span style={{ color: '#be123c' }}>Tax Deducted at Source (TDS)</span>
                  <span className="ctc-allowance-tag">
                    {tdsPct > 0 ? `${tdsPct}% of Gross` : 'Income Tax (0%)'}
                  </span>
                </div>
                <div className="ctc-allowance-control">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    disabled={isReadOnly}
                    value={tdsPct}
                    onChange={(e) => setTdsPct(parseFloat(e.target.value) || 0)}
                    className="ctc-pct-input"
                  />
                  <span className="ctc-pct-symbol">% of Gross</span>

                  {!isReadOnly && (
                    <div className="ctc-allowance-quick-presets" style={{ marginLeft: 'auto' }}>
                      <button type="button" onClick={() => setTdsPct(0)} className="ctc-allowance-preset-btn">0%</button>
                      <button type="button" onClick={() => setTdsPct(5)} className="ctc-allowance-preset-btn">5%</button>
                      <button type="button" onClick={() => setTdsPct(10)} className="ctc-allowance-preset-btn">10%</button>
                    </div>
                  )}
                </div>
                <div className="ctc-allowance-result" style={{ color: '#be123c' }}>
                  {fmt(calculation.tdsAmount)}
                </div>
              </div>
            </div>
          </div>

          {/* NET TAKE-HOME HERO BANNER (C = A - B) */}
          <div className="ctc-net-hero-card">
            <div className="ctc-net-hero-left">
              <span>Net Take Home Pay (C = A - B)</span>
              <strong>MONTHLY IN-HAND SALARY:</strong>
              <div className="ctc-net-hero-sub">
                Gross ({fmt(calculation.grossTotalA)})
                {leaveDeductionAmount > 0 && (
                  <span style={{ color: '#dc2626', fontWeight: 600 }}> − Leave Cut ({fmt(leaveDeductionAmount)})</span>
                )}
                <span> − Deductions ({fmt(calculation.totalDeductionB)})</span>
              </div>
            </div>

            <div className="ctc-net-hero-right">
              <strong>{fmt(prorationRatio < 1 ? proratedNet : calculation.netTakeHomeC)}</strong>
              <small>{prorationRatio < 1 ? `Prorated Actual (${(prorationRatio * 100).toFixed(1)}%)` : 'Full Monthly Net'}</small>
            </div>
          </div>

          {/* STEP 5: Employer Statutory Contributions (D) */}
          <div className="ctc-card">
            <div className="ctc-card-header">
              <div className="ctc-card-title">
                <span className="step-badge">4</span>
                <div>
                  <h3>D. Employer Statutory Contributions (Company Cost)</h3>
                  <p>Direct contributions paid by the company in addition to gross earnings.</p>
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 700 }}>TOTAL COMPANY CONTRIBUTION (D)</span>
                <div style={{ fontSize: '18px', fontWeight: 800, color: '#0f172a' }}>
                  {fmt(calculation.totalCompanyContributionD)}
                </div>
              </div>
            </div>

            <div className="ctc-allowances-grid">
              {/* Employer EPF */}
              <div className="ctc-allowance-card">
                <div className="ctc-allowance-title">
                  <span style={{ color: '#1e40af' }}>Company EPF (PF)</span>
                  <span className="ctc-allowance-tag">12% Standard</span>
                </div>
                <div className="ctc-allowance-control">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    disabled={isReadOnly}
                    value={compEpfPct}
                    onChange={(e) => setCompEpfPct(parseFloat(e.target.value) || 0)}
                    className="ctc-pct-input"
                  />
                  <span className="ctc-pct-symbol">% of Basic</span>
                </div>
                <div className="ctc-allowance-result" style={{ color: '#1e40af' }}>
                  {fmt(calculation.companyEpfAmount)}
                </div>
              </div>

              {/* Employer ESIC */}
              <div className="ctc-allowance-card">
                <div className="ctc-allowance-title">
                  <span style={{ color: '#1e40af' }}>Company ESIC</span>
                  <span className="ctc-allowance-tag">3.25% of Gross</span>
                </div>
                <div className="ctc-allowance-control">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    disabled={isReadOnly}
                    value={compEsicPct}
                    onChange={(e) => setCompEsicPct(parseFloat(e.target.value) || 0)}
                    className="ctc-pct-input"
                  />
                  <span className="ctc-pct-symbol">% of Gross</span>
                </div>
                <div className="ctc-allowance-result" style={{ color: '#1e40af' }}>
                  {fmt(calculation.companyEsicAmount)}
                </div>
              </div>

              {/* Gratuity */}
              <div className="ctc-allowance-card">
                <div className="ctc-allowance-title">
                  <span style={{ color: '#1e40af' }}>Gratuity Provision</span>
                  <span className="ctc-allowance-tag">4.81% (15/26 Days)</span>
                </div>
                <div className="ctc-allowance-control">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    disabled={isReadOnly}
                    value={gratuityPct}
                    onChange={(e) => setGratuityPct(parseFloat(e.target.value) || 0)}
                    className="ctc-pct-input"
                  />
                  <span className="ctc-pct-symbol">% of Basic</span>
                </div>
                <div className="ctc-allowance-result" style={{ color: '#1e40af' }}>
                  {fmt(calculation.gratuityAmount)}
                </div>
              </div>
            </div>
          </div>

          {/* TOTAL CTC HERO BANNER (E = A + D) */}
          <div className="ctc-ctc-hero-card">
            <div className="ctc-ctc-hero-left">
              <span>Total Cost To Company (E = A + D)</span>
              <strong>TOTAL MONTHLY CTC:</strong>
              <div className="ctc-ctc-hero-sub">
                Gross Earnings ({fmt(calculation.grossTotalA)}) + Company Contribution ({fmt(calculation.totalCompanyContributionD)})
              </div>
            </div>

            <div className="ctc-ctc-hero-right">
              <strong>{fmt(calculation.ctcPerMonthE)}</strong>
              <small>Annual CTC: {fmt(calculation.ctcPerAnnum)} / Yr</small>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Sticky Executive Summary & Action Card */}
        <div>
          <div className="ctc-sidebar-sticky">
            <div className="ctc-sidebar-header">
              <h3>Executive Financial Summary</h3>
              <p>Real-time compensation analytics &amp; attendance breakdown.</p>
            </div>

            {/* Profile Snapshot */}
            <div className="ctc-sidebar-profile">
              <h4>{employeeDisplayName}</h4>
              <p>
                <strong>{employeeDisplayCode}</strong> • {employeeDisplayDept}
              </p>
              <div style={{ fontSize: '11px', color: '#15803d', fontWeight: 700, marginTop: '4px' }}>
                ● W.E.F: {wef} • Month: {payrollMonth}
              </div>
            </div>

            {/* Salary Composition Meter */}
            <div className="ctc-breakdown-bar-container">
              <div className="ctc-breakdown-bar-title">
                <span>Salary Composition</span>
                <span>{fmt(calculation.ctcPerMonthE)}</span>
              </div>
              <div className="ctc-breakdown-bar-track">
                <div className="ctc-bar-segment ctc-bar-basic" style={{ width: `${breakdownStats.basicPct}%` }} title={`Basic: ${breakdownStats.basicPct}%`} />
                <div className="ctc-bar-segment ctc-bar-allowances" style={{ width: `${breakdownStats.allowPct}%` }} title={`Allowances: ${breakdownStats.allowPct}%`} />
                <div className="ctc-bar-segment ctc-bar-employer" style={{ width: `${breakdownStats.compPct}%` }} title={`Employer Cost: ${breakdownStats.compPct}%`} />
              </div>
              <div className="ctc-breakdown-legend">
                <div className="ctc-legend-item">
                  <span className="ctc-legend-dot" style={{ background: '#3b82f6' }}></span>
                  <span>Basic ({breakdownStats.basicPct}%)</span>
                </div>
                <div className="ctc-legend-item">
                  <span className="ctc-legend-dot" style={{ background: '#06b6d4' }}></span>
                  <span>Allowances ({breakdownStats.allowPct}%)</span>
                </div>
                <div className="ctc-legend-item">
                  <span className="ctc-legend-dot" style={{ background: '#0f172a' }}></span>
                  <span>Company Cost ({breakdownStats.compPct}%)</span>
                </div>
              </div>
            </div>

            {/* Block 1: FULL MONTH ENTITLEMENT */}
            <div className="sidebar-block">
              <div className="sidebar-block-title">
                <span>1. Full Month Entitlement</span>
                <span>Base Structure</span>
              </div>
              <div className="sidebar-row">
                <span>Gross Earnings (A)</span>
                <strong>{fmt(calculation.grossTotalA)}</strong>
              </div>
              <div className="sidebar-row">
                <span>Employee Deductions (B)</span>
                <span style={{ color: '#be123c' }}>−{fmt(calculation.totalDeductionB)}</span>
              </div>
              <div className="sidebar-row total">
                <span>Net Take-Home (C = A - B)</span>
                <strong>{fmt(calculation.netTakeHomeC)}</strong>
              </div>
              <div className="sidebar-row">
                <span>Employer Cost (D)</span>
                <span style={{ color: '#1e40af' }}>+{fmt(calculation.totalCompanyContributionD)}</span>
              </div>
              <div className="sidebar-row total" style={{ color: '#0f172a' }}>
                <span>Monthly CTC (E = A + D)</span>
                <strong>{fmt(calculation.ctcPerMonthE)}</strong>
              </div>
              <div className="sidebar-row" style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
                <span>Annual CTC</span>
                <strong style={{ color: '#4f46e5' }}>{fmt(calculation.ctcPerAnnum)} / yr</strong>
              </div>
            </div>

            {/* Block 2: ATTENDANCE & LOP */}
            <div className="sidebar-block block-attendance">
              <div className="sidebar-block-title">
                <span>2. Attendance &amp; LOP</span>
                <span>{attendanceData?.calendarDays ?? 30} Calendar Days</span>
              </div>
              <div className="sidebar-row">
                <span>Working Days</span>
                <span>{attendanceData?.workingDays ?? 0}</span>
              </div>
              <div className="sidebar-row">
                <span>Present Days</span>
                <span style={{ color: '#15803d', fontWeight: 700 }}>{attendanceData?.presentDays ?? 0}</span>
              </div>
              <div className="sidebar-row">
                <span>Absent / Unpaid Days</span>
                <span style={{ color: '#dc2626', fontWeight: 700 }}>{unpaidDays}</span>
              </div>
              <div className="sidebar-row">
                <span>Total Payable Days</span>
                <strong style={{ color: '#15803d' }}>{payableDays} Days</strong>
              </div>
              <div className="sidebar-row">
                <span>Per Day Salary Rate</span>
                <span>{fmt(perDaySalary)} / d</span>
              </div>
              {leaveDeductionAmount > 0 && (
                <div className="sidebar-row cut total">
                  <span>✂️ Loss of Pay (LOP)</span>
                  <strong>− {fmt(leaveDeductionAmount)}</strong>
                </div>
              )}
            </div>

            {/* Block 3: ACTUAL PAYROLL */}
            <div className="sidebar-block block-payroll">
              <div className="sidebar-block-title">
                <span>3. Actual Payroll Payable</span>
                <span>Prorated</span>
              </div>
              <div className="sidebar-row">
                <span>Actual Earned Gross</span>
                <strong>{fmt(proratedGross)}</strong>
              </div>
              <div className="sidebar-row">
                <span>Actual Deductions</span>
                <span style={{ color: '#be123c' }}>−{fmt(proratedDeduction)}</span>
              </div>
              <div className="sidebar-row highlight-net">
                <span>Net Payable In-Hand</span>
                <span>{fmt(proratedNet)}</span>
              </div>
              <div className="sidebar-row" style={{ marginTop: '2px' }}>
                <span>Actual Employer Cost</span>
                <span style={{ color: '#1e40af' }}>+{fmt(proratedCompanyCost)}</span>
              </div>
              <div className="sidebar-row highlight-ctc">
                <span>Actual Month CTC</span>
                <span>{fmt(proratedCtc)}</span>
              </div>
            </div>

            {/* Form Actions */}
            {!isReadOnly && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px' }}>
                <button
                  type="submit"
                  disabled={submitting || !selectedEmployeeId || loadingAttendance}
                  className="btn-ctc-primary"
                  style={{ width: '100%', justifyContent: 'center' }}
                >
                  {submitting
                    ? 'Saving Structure...'
                    : loadingAttendance
                    ? 'Syncing Attendance...'
                    : mode === 'edit'
                    ? 'Update Salary Structure'
                    : 'Save & Publish CTC'}
                </button>

                <Link
                  href="/hr/salary/prepare"
                  className="btn-ctc-outline"
                  style={{ width: '100%', justifyContent: 'center', textAlign: 'center' }}
                >
                  Cancel
                </Link>
              </div>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}

export default CreateSalaryStructureView;
