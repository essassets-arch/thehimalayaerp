import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { PayrollService } from './payroll.service';

const HR_AND_ADMIN_ROLES = [
  'Super Admin',
  'Admin',
  'SUPER_ADMIN',
  'ADMIN',
  'HR',
  'HR_MANAGER',
  'HR_EXECUTIVE',
];

const FINANCE_AND_ADMIN_ROLES = [
  'Super Admin',
  'Admin',
  'SUPER_ADMIN',
  'ADMIN',
  'Finance',
  'FINANCE',
  'FINANCE_MANAGER',
  'FINANCE_EXECUTIVE',
];

const SUPER_ADMIN_ONLY = ['Super Admin', 'SUPER_ADMIN', 'Admin', 'ADMIN'];

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class PayrollController {
  constructor(private readonly service: PayrollService) {}

  // ==========================================
  // HR PAYROLL ENDPOINTS
  // ==========================================

  @Post(['hr/payroll/generate', 'hr/payroll/generate-bulk'])
  @Roles(...HR_AND_ADMIN_ROLES)
  generate(@Body() body: any, @Req() req: any) {
    return this.service.generate(body, req.user);
  }

  @Get(['hr/payroll', 'payroll'])
  @Roles(...HR_AND_ADMIN_ROLES, ...FINANCE_AND_ADMIN_ROLES)
  listHrPayroll(@Query() query: any, @Req() req: any) {
    return this.service.list(query, req.user);
  }

  @Get(['hr/payroll/status', 'payroll/status'])
  @Roles(...HR_AND_ADMIN_ROLES, ...FINANCE_AND_ADMIN_ROLES)
  listHrPayrollStatus(@Query() query: any, @Req() req: any) {
    return this.service.list(query, req.user);
  }

  @Get([
    'finance/payroll/paid',
    'hr/payroll/finance/history',
    'hr/payroll/history',
    'hr/payroll/paid',
    'payroll/history',
  ])
  @Roles(...FINANCE_AND_ADMIN_ROLES)
  listFinancePaidHistory(@Query() query: any, @Req() req: any) {
    return this.service.list(query, req.user, ['PAID']);
  }

  @Get(['finance/payroll/pending', 'hr/payroll/finance/pending'])
  @Roles(...FINANCE_AND_ADMIN_ROLES)
  listFinancePending(@Query() query: any, @Req() req: any) {
    return this.service.list(query, req.user, ['PENDING_FINANCE']);
  }

  @Get(['finance/payroll/processing', 'hr/payroll/finance/processing'])
  @Roles(...FINANCE_AND_ADMIN_ROLES)
  listFinanceProcessing(@Query() query: any, @Req() req: any) {
    return this.service.list(query, req.user, ['PROCESSING']);
  }

  @Get(['super-admin/payroll/pending', 'hr/payroll/approvals/pending'])
  @Roles(...SUPER_ADMIN_ONLY)
  listSuperAdminPending(@Query() query: any, @Req() req: any) {
    return this.service.list(query, req.user, [
      'PENDING_SUPER_ADMIN_APPROVAL',
      'ON_HOLD',
    ]);
  }

  @Get('hr/payroll/submissions/summary')
  @Roles(...HR_AND_ADMIN_ROLES, ...SUPER_ADMIN_ONLY)
  getSubmissionSummary(@Query() query: any, @Req() req: any) {
    return this.service.getSubmissionSummary(query, req.user);
  }

  @Get([
    'hr/payroll/attendance-summary/:employeeId',
    'payroll/attendance-summary/:employeeId',
  ])
  getPayrollAttendanceSummary(
    @Param('employeeId') employeeId: string,
    @Query('month') month: string,
    @Query('effectiveFrom') effectiveFrom: string,
    @Req() req: any,
  ) {
    return this.service.getPayrollAttendanceSummary(
      employeeId,
      month,
      req.user,
      effectiveFrom,
    );
  }

  @Get('hr/payroll/:id/history')
  getPayrollRecordHistory(
    @Param('id') id: string,
    @Query() query: any,
    @Req() req: any,
  ) {
    if (id === 'finance' || id === 'all') {
      return this.service.list(query, req.user, ['PAID']);
    }
    return this.service.getRecordHistory(id, req.user);
  }

  @Get('hr/payroll/:id')
  getPayrollRecord(
    @Param('id') id: string,
    @Query() query: any,
    @Req() req: any,
  ) {
    if (id === 'status' || id === 'history' || id === 'all') {
      return this.service.list(query, req.user);
    }
    return this.service.get(id, req.user);
  }

  @Post('hr/payroll/:id/verify')
  @Roles(...HR_AND_ADMIN_ROLES)
  verifyRecord(@Param('id') id: string, @Req() req: any) {
    return this.service.verify(id, req.user);
  }

  @Post('hr/payroll/:id/edit-returned')
  @Roles(...HR_AND_ADMIN_ROLES)
  editReturnedRecord(@Param('id') id: string, @Req() req: any) {
    return this.service.editReturned(id, req.user);
  }

  @Post([
    'hr/payroll/send-to-super-admin',
    'hr/payroll/:id/submit',
    'hr/payroll/submit-bulk',
  ])
  @Roles(...HR_AND_ADMIN_ROLES)
  sendToSuperAdmin(
    @Param('id') idParam: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    const ids =
      body?.ids ||
      body?.records?.map((r: any) => r?.id || r) ||
      (idParam ? [idParam] : []);
    return this.service.submitToSuperAdmin(ids, req.user);
  }

  @Post(['super-admin/payroll/:id/approve', 'hr/payroll/:id/approve'])
  @Roles(...SUPER_ADMIN_ONLY)
  approveRecord(@Param('id') id: string, @Req() req: any) {
    return this.service.approve(id, req.user);
  }

  @Post(['super-admin/payroll/:id/hold', 'hr/payroll/:id/hold'])
  @Roles(...SUPER_ADMIN_ONLY)
  holdRecord(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    return this.service.hold(id, body, req.user);
  }

  @Post([
    'super-admin/payroll/:id/return',
    'hr/payroll/:id/return',
    'hr/payroll/:id/return-for-correction',
  ])
  @Roles(...SUPER_ADMIN_ONLY, ...FINANCE_AND_ADMIN_ROLES)
  returnRecordToHr(
    @Param('id') id: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    return this.service.returnToHr(id, body, req.user);
  }

  @Post(['super-admin/payroll/:id/reject', 'hr/payroll/:id/reject'])
  @Roles(...SUPER_ADMIN_ONLY)
  rejectRecord(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    return this.service.reject(id, body, req.user);
  }

  @Post(['super-admin/payroll/send-to-finance', 'hr/payroll/send-to-finance'])
  @Roles(...SUPER_ADMIN_ONLY)
  sendToFinance(@Body() body: any, @Req() req: any) {
    const ids = body?.ids || body?.records?.map((r: any) => r?.id || r) || [];
    return this.service.sendToFinance(ids, req.user);
  }

  @Post([
    'finance/payroll/start-processing',
    'hr/payroll/:id/start-processing',
    'hr/payroll/start-processing-bulk',
  ])
  @Roles(...FINANCE_AND_ADMIN_ROLES)
  startProcessing(
    @Param('id') idParam: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    const ids =
      body?.ids ||
      body?.records?.map((r: any) => r?.id || r) ||
      (idParam ? [idParam] : []);
    return this.service.startProcessing(ids, req.user);
  }

  @Post(['finance/payroll/:id/mark-paid', 'hr/payroll/:id/mark-paid'])
  @Roles(...FINANCE_AND_ADMIN_ROLES)
  markPaid(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    return this.service.markPaid(id, body, req.user);
  }

  // ==========================================
  // EMPLOYEE PROFILE SELF-SERVICE ENDPOINTS
  // ==========================================

  @Get(['payroll/me', 'hr/salary-slips/mine'])
  getOwnSalarySlips(@Req() req: any) {
    return this.service.getOwnSalarySlips(req.user);
  }

  @Get(['payroll/me/:id/slip', 'payroll/me/:id', 'profile/salary-slips/:id', 'hr/salary-slips/own/:id'])
  getOwnSalarySlipDetail(@Param('id') id: string, @Req() req: any) {
    return this.service.getSalarySlipPdf(id, req.user);
  }

  @Get([
    'salary-slips/payroll/:payrollRecordId',
    'hr/salary-slips/payroll/:payrollRecordId',
  ])
  getSalarySlipByPayrollId(
    @Param('payrollRecordId') payrollRecordId: string,
    @Req() req: any,
  ) {
    return this.service.getSalarySlipByPayrollId(payrollRecordId, req.user);
  }

  @Get(['salary-slips/:id', 'hr/salary-slips/:id'])
  getSalarySlipDetail(@Param('id') id: string, @Req() req: any) {
    return this.service.getSalarySlipPdf(id, req.user);
  }

  @Get([
    'payroll/me/:id/pdf',
    'payroll/salary-slips/:id/pdf',
    'salary-slips/:id/pdf',
    'hr/salary-slips/:id/pdf',
    'profile/salary-slips/:id/pdf',
  ])
  async getSalarySlipPdfFile(
    @Param('id') id: string,
    @Req() req: any,
    @Res() res: any,
  ) {
    const result = await this.service.getSalarySlipPdfBuffer(id, req.user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.filename}"`,
    );
    return res.send(result.buffer);
  }

  @Post(['salary-slips/:id/share', 'hr/salary-slips/:id/share'])
  createSalarySlipShare(
    @Param('id') id: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    return this.service.createSalarySlipShare(id, body, req.user);
  }

  @Delete(['salary-slips/shares/:shareId', 'hr/salary-slips/shares/:shareId'])
  revokeSalarySlipShare(@Param('shareId') shareId: string) {
    return this.service.revokeSalarySlipShare(shareId);
  }

  @Get(['salary-slips/shared/:token', 'hr/salary-slips/shared/:token'])
  getPublicSharedSalarySlip(@Param('token') token: string) {
    return this.service.getPublicSharedSalarySlip(token);
  }

  // ==========================================
  // SALARY STRUCTURE / CTC ENDPOINTS
  // ==========================================

  @Get('salary-structures')
  @Roles(...HR_AND_ADMIN_ROLES, ...FINANCE_AND_ADMIN_ROLES)
  listSalaryStructures(@Req() req: any) {
    return this.service.listSalaryStructures(req.user);
  }

  @Get('salary-structures/:id')
  @Roles(...HR_AND_ADMIN_ROLES, ...FINANCE_AND_ADMIN_ROLES)
  getSalaryStructure(@Param('id') id: string, @Req() req: any) {
    return this.service.getSalaryStructure(id, req.user);
  }

  @Get('salary-structures/employee/:employeeId')
  @Roles(...HR_AND_ADMIN_ROLES, ...FINANCE_AND_ADMIN_ROLES)
  getEmployeeSalaryStructure(
    @Param('employeeId') employeeId: string,
    @Req() req: any,
  ) {
    return this.service.getEmployeeSalaryStructure(employeeId, req.user);
  }

  @Post('salary-structures')
  @Roles(...HR_AND_ADMIN_ROLES)
  createSalaryStructure(@Body() body: any, @Req() req: any) {
    return this.service.createSalaryStructure(body, req.user);
  }

  @Put('salary-structures/:id')
  @Roles(...HR_AND_ADMIN_ROLES)
  updateSalaryStructure(
    @Param('id') id: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    return this.service.updateSalaryStructure(id, body, req.user);
  }

  @Patch('salary-structures/:id')
  @Roles(...HR_AND_ADMIN_ROLES)
  patchSalaryStructure(
    @Param('id') id: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    return this.service.updateSalaryStructure(id, body, req.user);
  }

  @Delete('salary-structures/:id')
  @Roles(...HR_AND_ADMIN_ROLES)
  deleteSalaryStructure(@Param('id') id: string, @Req() req: any) {
    return this.service.deleteSalaryStructure(id, req.user);
  }
}
