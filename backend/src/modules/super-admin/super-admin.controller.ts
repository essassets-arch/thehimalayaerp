import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Res,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { SuperAdminService } from './super-admin.service';
import { CentralizedReportQueryDto } from './dto/centralized-report-query.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { LocationService } from '../location/location.service';
import { SessionSecurityService } from '../../common/security/session-security.service';

@Controller(['admin', 'super-admin', 'backend/admin', 'backend/super-admin'])
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('Super Admin', 'Admin', 'SUPER_ADMIN', 'ADMIN')
export class SuperAdminController {
  constructor(
    private readonly superAdminService: SuperAdminService,
    private readonly locationService: LocationService,
    private readonly sessionSecurityService: SessionSecurityService,
  ) {}

  @Get('live-users')
  @Roles(
    'Super Admin',
    'Admin',
    'SUPER_ADMIN',
    'ADMIN',
    'HR',
    'HR_MANAGER',
    'HR_EXECUTIVE',
    'Plant Head',
    'PLANT_HEAD',
    'PLANTHEAD',
    'Director',
    'DIRECTOR',
  )
  async getLiveUsers(@CurrentUser() user: any) {
    const hasAccess = await this.locationService.hasMapPermission(user.sub);
    if (!hasAccess) {
      throw new ForbiddenException(
        'Access Denied: Insufficient permissions to view the Live User Map.',
      );
    }

    const normalizedRole = String(user.role || '')
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    const isSuperAdmin =
      normalizedRole === 'SUPER_ADMIN' ||
      normalizedRole === 'SUPER_ADMIN_ROLE' ||
      normalizedRole === 'SUPER_ADMIN_PORTAL';

    if (isSuperAdmin) {
      return this.locationService.getLiveUsers();
    }

    return this.locationService.getLiveUsers(user.companyId);
  }

  @Get('live-users/:userId/location-history')
  @Roles(
    'Super Admin',
    'Admin',
    'SUPER_ADMIN',
    'ADMIN',
    'HR',
    'HR_MANAGER',
    'HR_EXECUTIVE',
    'Plant Head',
    'PLANT_HEAD',
    'PLANTHEAD',
    'Director',
    'DIRECTOR',
  )
  async getLocationHistory(
    @Param('userId') targetUserId: string,
    @Query('deviceSessionId') deviceSessionId?: string,
    @Query('date') dateQuery?: string,
    @Query('from') fromQuery?: string,
    @Query('to') toQuery?: string,
    @CurrentUser() user?: any,
  ) {
    const hasAccess = await this.locationService.hasHistoryPermission(user.sub);
    if (!hasAccess) {
      throw new ForbiddenException(
        'Access Denied: Insufficient permissions to view location history.',
      );
    }

    const hasDate = !!dateQuery;
    const hasRange = !!fromQuery && !!toQuery;

    if (hasDate && hasRange) {
      throw new BadRequestException(
        'Provide either "date" OR ("from" and "to") parameters, not both.',
      );
    }
    if ((fromQuery && !toQuery) || (!fromQuery && toQuery)) {
      throw new BadRequestException(
        'Both "from" and "to" parameters must be provided for a custom date range.',
      );
    }
    if (!hasDate && !hasRange) {
      throw new BadRequestException(
        'Provide either "date" OR ("from" and "to") parameters.',
      );
    }

    const normalizedRole = String(user?.role || '')
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    const isSuperAdmin =
      normalizedRole.includes('SUPER_ADMIN') || normalizedRole === 'ADMIN';

    return this.locationService.getLocationHistory(
      isSuperAdmin ? undefined : user?.companyId,
      targetUserId,
      deviceSessionId,
      dateQuery,
      fromQuery,
      toQuery,
    );
  }

  @Get('dashboard')
  async getDashboard(@Query() query: any) {
    return this.superAdminService.getDashboardStats(query);
  }

  @Get('dashboard-stats')
  async getDashboardStats(@Query() query: any) {
    return this.superAdminService.getDashboardStats(query);
  }

  @Get('executive-command-center')
  async getExecutiveCommandCenter(
    @Query() query: any,
    @CurrentUser() user: any,
  ) {
    return this.superAdminService.getExecutiveCommandCenter(
      query,
      user.companyId,
    );
  }

  @Get('analytics/production')
  async getProductionAnalytics(@Query() query: any, @CurrentUser() user: any) {
    return this.superAdminService.getProductionAnalytics(query, user.companyId);
  }

  @Get('analytics/dispatch')
  async getDispatchAnalytics(@Query() query: any, @CurrentUser() user: any) {
    return this.superAdminService.getDispatchAnalytics(query, user.companyId);
  }

  @Get('analytics/sales')
  async getSalesAnalytics(@Query() query: any, @CurrentUser() user: any) {
    return this.superAdminService.getSalesAnalytics(query, user.companyId);
  }

  @Get('analytics/finance')
  async getFinanceAnalytics(@Query() query: any, @CurrentUser() user: any) {
    return this.superAdminService.getFinanceAnalytics(query, user.companyId);
  }

  @Get('analytics/inventory')
  async getInventoryAnalytics(@Query() query: any, @CurrentUser() user: any) {
    return this.superAdminService.getInventoryAnalytics(query, user.companyId);
  }

  @Get('analytics/hr')
  @Roles(
    'Super Admin',
    'Admin',
    'SUPER_ADMIN',
    'ADMIN',
    'HR',
    'HR_MANAGER',
    'HR_EXECUTIVE',
    'Director',
    'DIRECTOR',
    'Plant Head',
    'PLANT_HEAD',
  )
  async getHrAnalytics(@Query() query: any, @CurrentUser() user: any) {
    return this.superAdminService.getHrAnalytics(query, user.companyId);
  }

  @Get('reports')
  async getCentralizedReports(
    @Query() query: CentralizedReportQueryDto,
    @CurrentUser() user: any,
  ) {
    return this.superAdminService.getCentralizedReports(query, user.companyId);
  }

  @Get('reports/export/csv')
  async exportCentralizedReportsCsv(
    @Query() query: CentralizedReportQueryDto,
    @CurrentUser() user: any,
    @Res() res: any,
  ) {
    const result = await this.superAdminService.exportCentralizedReportsCsv(
      query,
      user.companyId,
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.filename}"`,
    );
    return res.send(result.content);
  }

  @Get('reports/records')
  async getBusinessRegister(@Query() query: any, @CurrentUser() user: any) {
    return this.superAdminService.getBusinessRegister(query, user.companyId);
  }

  @Get('reports/records/export')
  async exportBusinessRegister(@Query() query: any, @CurrentUser() user: any) {
    return this.superAdminService.getBusinessRegister(query, user.companyId, true);
  }

  @Get('reports/workbook')
  async exportBusinessWorkbook(@Query() query: any, @CurrentUser() user: any) {
    return this.superAdminService.exportBusinessWorkbook(query, user.companyId);
  }

  @Get('user-types')
  async getUserTypes() {
    return this.superAdminService.getUserTypes();
  }

  @Get('permissions/catalog')
  async getPermissionsCatalog() {
    return this.superAdminService.getPermissionsCatalog();
  }

  @Get('companies')
  async getCompanies() {
    return this.superAdminService.getCompanies();
  }

  @Post('companies')
  async createCompany(@Body() body: any) {
    return this.superAdminService.createCompany(body);
  }

  @Put('companies/:id')
  async updateCompany(@Param('id') id: string, @Body() body: any) {
    return this.superAdminService.updateCompany(id, body);
  }

  @Delete('companies/:id')
  async deleteCompany(@Param('id') id: string) {
    return this.superAdminService.deleteCompany(id);
  }

  @Get('roles')
  async getRoles() {
    return this.superAdminService.getRoles();
  }

  @Post('roles')
  async createRole(@Body() body: any, @CurrentUser() user: any) {
    return this.superAdminService.createRole(body, user?.sub);
  }

  @Put('roles/:id')
  async updateRole(
    @Param('id') id: string,
    @Body() body: any,
    @CurrentUser() user: any,
  ) {
    return this.superAdminService.updateRole(id, body, user?.sub);
  }

  @Delete('roles/:id')
  async deleteRole(@Param('id') id: string, @CurrentUser() user: any) {
    return this.superAdminService.deleteRole(id, user?.sub);
  }

  @Get('stats')
  async getStats(@Query() query: any) {
    return this.superAdminService.getDashboardStats(query);
  }

  @Get('workspaces')
  async getWorkspaces(@CurrentUser() user: any) {
    return this.superAdminService.getWorkspaces(user?.companyId);
  }

  @Get('modules')
  async getModules(@Query('company_id') companyId?: string, @CurrentUser() user?: any) {
    return this.superAdminService.getModules(companyId || user?.companyId);
  }

  @Post('modules/toggle')
  async toggleModule(
    @Body() body: { module_id?: string; moduleId?: string; company_id?: string },
    @CurrentUser() user?: any,
  ) {
    return this.superAdminService.toggleModule(
      body?.module_id || body?.moduleId || '',
      body?.company_id || user?.companyId,
      user?.sub,
    );
  }

  @Get('settings')
  async getSettings(@Query('company_id') companyId?: string, @CurrentUser() user?: any) {
    return this.superAdminService.getSettings(companyId || user?.companyId);
  }

  @Put('settings')
  async updateSettings(
    @Body() body: any,
    @CurrentUser() user?: any,
  ) {
    return this.superAdminService.updateSettings(body, user?.companyId, user?.sub);
  }

  @Get('employees')
  async getEmployees() {
    return this.superAdminService.getEmployees();
  }

  @Post('reconcile-merged-customers')
  async reconcileMergedCustomers() {
    return this.superAdminService.reconcileMismatchedCustomers();
  }

  // ── Live Active Sessions & Instant Kill-Switch (Super Admin Only) ──────────

  private assertSuperAdminOnly(user: any) {
    const rawRole =
      typeof user?.role === 'object' && user?.role !== null
        ? user.role.code || user.role.name || ''
        : user?.role || '';
    const norm = String(rawRole)
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    if (norm !== 'SUPER_ADMIN') {
      throw new ForbiddenException(
        'Only Super Admin can view or terminate active user sessions.',
      );
    }
  }

  @Get('sessions/active')
  @Roles('Super Admin', 'SUPER_ADMIN')
  async getActiveSessions(
    @CurrentUser() user: any,
    @Query('search') search?: string,
    @Query('role') role?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    this.assertSuperAdminOnly(user);
    return this.sessionSecurityService.listActiveSessions(user?.sid, {
      search,
      role,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 25,
    });
  }

  @Delete('sessions/:sessionId')
  @Roles('Super Admin', 'SUPER_ADMIN')
  async revokeSession(
    @Param('sessionId') sessionId: string,
    @CurrentUser() user: any,
    @Body() body?: { reason?: string },
  ) {
    this.assertSuperAdminOnly(user);
    return this.sessionSecurityService.revokeSessionById(
      sessionId,
      user?.sub,
      body?.reason,
    );
  }

  @Post('sessions/user/:userId/revoke-all')
  @Roles('Super Admin', 'SUPER_ADMIN')
  async revokeAllUserSessions(
    @Param('userId') targetUserId: string,
    @CurrentUser() user: any,
    @Body() body?: { reason?: string },
  ) {
    this.assertSuperAdminOnly(user);
    return this.sessionSecurityService.revokeAllUserSessions(
      targetUserId,
      user?.sub,
      body?.reason,
    );
  }

  @Post('sessions/revoke-all-others')
  @Roles('Super Admin', 'SUPER_ADMIN')
  async revokeAllOtherSessions(
    @CurrentUser() user: any,
    @Body() body?: { reason?: string },
  ) {
    this.assertSuperAdminOnly(user);
    return this.sessionSecurityService.revokeAllOtherSessions(
      user?.sid,
      user?.sub,
      body?.reason,
    );
  }
}
