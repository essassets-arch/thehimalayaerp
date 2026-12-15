import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  UseGuards,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
} from '@nestjs/common';
import { LeadsService } from './leads.service';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { resolveTenantId } from '../../common/utils/tenant.util';

@Controller(['crm/leads', 'sales/leads', 'leads'])
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class LeadsController {
  constructor(private readonly leadsService: LeadsService) {}

  @RequirePermissions('sales.leads.read')
  @Get()
  async listLeads(
    @Req() req: any,
    @Query('search') search?: string,
    @Query('includeDeleted') includeDeleted?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const resolvedCompanyId = resolveTenantId(req);
    return this.leadsService.listLeads(
      resolvedCompanyId,
      search,
      req.user?.sub || req.user?.id,
      req.user?.role,
      includeDeleted === 'true' || includeDeleted === '1',
      { page, limit, pageSize },
    );
  }

  @RequirePermissions('sales.leads.read')
  @Get('check-duplicates')
  async checkDuplicatesQuery(@Query() query: any, @Req() req: any) {
    return this.leadsService.checkDuplicates(
      {
        companyId: resolveTenantId(req),
        email: query?.email,
        phone: query?.phone,
        companyName: query?.companyName,
        gstNumber: query?.gstNumber,
        excludeId: query?.excludeId,
      },
      req.user?.sub || req.user?.id,
      req.user?.role,
    );
  }

  @RequirePermissions('sales.leads.read')
  @Post('check-duplicates')
  async checkDuplicatesBody(@Body() dto: any, @Req() req: any) {
    return this.leadsService.checkDuplicates(
      {
        companyId: resolveTenantId(req),
        email: dto?.email,
        phone: dto?.phone,
        companyName: dto?.companyName,
        gstNumber: dto?.gstNumber,
        excludeId: dto?.excludeId,
      },
      req.user?.sub || req.user?.id,
      req.user?.role,
    );
  }

  @RequirePermissions('sales.leads.read')
  @Get(':id')
  // @RequirePermissions('sales.leads.read')
  async getLead(@Param('id') id: string, @Req() req: any) {
    const resolvedCompanyId = resolveTenantId(req);
    return this.leadsService.getLead(
      id,
      resolvedCompanyId,
      req.user?.sub || req.user?.id,
      req.user?.role,
    );
  }

  @RequirePermissions('sales.leads.create')
  @Post()
  // @RequirePermissions('sales.leads.create')
  async createLead(@Body() dto: any, @Req() req: any) {
    return this.leadsService.createLead(
      dto,
      req.user?.id || req.user?.sub,
      resolveTenantId(req),
      req.user?.role,
    );
  }

  @RequirePermissions('sales.leads.update')
  @Patch(':id')
  // @RequirePermissions('sales.leads.update')
  async updateLead(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.leadsService.updateLead(
      id,
      dto,
      req.user?.sub || req.user?.id,
      resolveTenantId(req),
      req.user?.role,
    );
  }

  @Post(':id/activities')
  @RequirePermissions('sales.leads.update')
  async addActivity(
    @Param('id') id: string,
    @Body() dto: { activityType: string; notes?: string; scheduledAt?: string },
    @Req() req: any,
  ) {
    return this.leadsService.addActivity(
      id,
      dto,
      req.user?.sub || 'SYSTEM',
      req.user?.role,
    );
  }

  @Post(':id/activity')
  @RequirePermissions('sales.leads.update')
  async addActivityAlias(
    @Param('id') id: string,
    @Body() dto: { activityType: string; notes?: string; scheduledAt?: string },
    @Req() req: any,
  ) {
    return this.leadsService.addActivity(
      id,
      dto,
      req.user?.sub || 'SYSTEM',
      req.user?.role,
    );
  }

  @Post(':id/action')
  @RequirePermissions('sales.leads.update')
  async processAction(
    @Param('id') id: string,
    @Body() dto: { action: string; remarks?: string },
    @Req() req: any,
  ) {
    return this.leadsService.processAction(
      id,
      dto.action,
      dto.remarks,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Get(':id/timeline')
  @RequirePermissions('sales.leads.read')
  async timeline(@Param('id') id: string, @Req() req: any) {
    return this.leadsService.getTimeline(id, req.user?.sub, req.user?.role);
  }

  @Post(':id/followups')
  @RequirePermissions('sales.leads.update')
  async addFollowup(
    @Param('id') id: string,
    @Body() dto: any,
    @Req() req: any,
  ) {
    return this.leadsService.addActivity(
      id,
      {
        activityType: dto.activityType || 'FOLLOW_UP',
        notes: dto.notes,
        scheduledAt: dto.scheduledAt || dto.reminderAt,
      },
      req.user?.sub || 'SYSTEM',
      req.user?.role,
    );
  }

  @Post(':id/reminders')
  @RequirePermissions('sales.leads.update')
  async addReminder(
    @Param('id') id: string,
    @Body() dto: any,
    @Req() req: any,
  ) {
    return this.leadsService.updateLead(
      id,
      {
        nextReminder: dto.reminderAt || dto.nextReminderAt || dto.nextReminder,
      },
      req.user?.sub || 'SYSTEM',
      req.user?.companyId,
      req.user?.role,
    );
  }

  @Post(':id/qualify')
  @RequirePermissions('sales.leads.update')
  async qualify(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.leadsService.processAction(
      id,
      dto.action || 'IDENTIFY_REQ',
      dto.remarks,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Post(':id/mark-lost')
  @RequirePermissions('sales.leads.update')
  async markLost(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    await this.leadsService.updateLead(
      id,
      { lostReason: dto.reason || dto.lostReason },
      req.user?.sub || 'SYSTEM',
      req.user?.companyId,
      req.user?.role,
    );
    return this.leadsService.processAction(
      id,
      'LOST',
      dto.remarks,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Post(':id/restore')
  @RequirePermissions('sales.leads.update')
  async restore(@Param('id') id: string, @Req() req: any) {
    return this.leadsService.restoreLead(
      id,
      req.user?.sub || 'SYSTEM',
      resolveTenantId(req),
      req.user?.role,
    );
  }

  @Post(':id/assign-customer')
  @RequirePermissions('sales.leads.update')
  async assignCustomer(
    @Param('id') id: string,
    @Body() dto: { customerId: string; expectedVersion?: number },
    @Req() req: any,
  ) {
    return this.leadsService.assignCustomer(
      id,
      dto,
      req.user?.sub || req.user?.id || 'SYSTEM',
      resolveTenantId(req),
      req.user?.role,
    );
  }

  @Post(':id/unassign-customer')
  @RequirePermissions('sales.leads.update')
  async unassignCustomer(
    @Param('id') id: string,
    @Body() dto: { expectedVersion?: number; reason?: string },
    @Req() req: any,
  ) {
    return this.leadsService.unassignCustomer(
      id,
      dto,
      req.user?.sub || req.user?.id || 'SYSTEM',
      resolveTenantId(req),
      req.user?.role,
    );
  }

  @Post(':id/reminder/clear')
  @RequirePermissions('sales.leads.update')
  async clearReminder(
    @Param('id') id: string,
    @Body() dto: { expectedVersion?: number },
    @Req() req: any,
  ) {
    return this.leadsService.clearReminder(
      id,
      dto,
      req.user?.sub || req.user?.id || 'SYSTEM',
      resolveTenantId(req),
      req.user?.role,
    );
  }

  @Delete(':id')
  @Post(':id/delete')
  @RequirePermissions('sales.leads.update')
  async deleteLead(
    @Param('id') id: string,
    @Body() dto: any,
    @Query('reason') queryReason: string,
    @Req() req: any,
  ) {
    const reason = dto?.reason || queryReason;
    return this.leadsService.deleteLead(
      id,
      reason,
      req.user?.sub || req.user?.id,
      resolveTenantId(req),
      req.user?.role,
    );
  }
}
