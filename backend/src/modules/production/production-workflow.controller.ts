import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  UseGuards,
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ProductionWorkflowService } from './production-workflow.service';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { resolveTenantId } from '../../common/utils/tenant.util';
import { QcPassDto } from './dto/qc-pass.dto';

@Controller()
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ProductionWorkflowController {
  constructor(private readonly workflowService: ProductionWorkflowService) {}

  // ==========================================
  // INCOMING ORDERS
  // ==========================================
  @Get('production/incoming-orders')
  @RequirePermissions(
    'production.floor.read',
    'production.plan.read',
    'production.productionworkflow.read',
    'production.view',
    'production.read',
    'admin.planthead.read',
    'planthead.read',
    'plant-head.read',
    'sales.orders.read',
    'superadmin.read',
  )
  async getIncomingOrders(
    @Query('tab') tab: string,
    @Req() req: any,
    @Res({ passthrough: true }) res: any,
  ) {
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
      'Pragma': 'no-cache',
      'Expires': '0',
      'Vary': 'Cookie, Authorization',
    });
    const companyId = resolveTenantId(req) || undefined;
    const result = await this.workflowService.getIncomingOrders(tab, companyId);
    return { success: true, ...result };
  }

  @Post('production/incoming-orders/decision')
  @RequirePermissions(
    'production.floor.create',
    'production.floor.start',
    'production.workorder.start',
    'production.workorder.create',
    'production.productionworkflow.read',
    'production.productionworkflow.create',
    'production.view',
    'production.read',
    'admin.planthead.create',
    'admin.planthead.read',
    'planthead.create',
    'planthead.read',
    'superadmin.create',
    'superadmin.read',
  )
  async handleIncomingOrderDecision(
    @Body()
    dto: {
      orderId?: string;
      orderNo?: string;
      productionPlanId?: string;
      workOrderIds?: string[];
      action: string;
      remarks?: string;
    },
    @Req() req: any,
  ) {
    const companyId = resolveTenantId(req) || undefined;
    const data = await this.workflowService.handleIncomingOrderDecision(
      dto.orderId || dto.orderNo || dto.productionPlanId || '',
      dto.action,
      dto.remarks,
      req.user?.sub || 'system',
      Array.isArray(dto.workOrderIds) ? dto.workOrderIds : undefined,
      companyId,
    );
    return data;
  }

  // ==========================================
  // DASHBOARD
  // ==========================================
  @Get('production/dashboard')
  @RequirePermissions(
    'production.floor.read',
    'production.qc.read',
    'production.productionworkflow.read',
    'production.reports.read',
    'production.dashboard.read',
    'production.plan.read',
    'production.workorders.read',
    'admin.planthead.read',
    'planthead.read',
    'plant-head.read',
    'production.view',
    'production.read',
    'production.all',
    'superadmin.read',
    'super_admin',
  )
  async getDashboard(
    @Query() query: any,
    @Req() req: any,
    @Res({ passthrough: true }) res: any,
  ) {
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
      'Pragma': 'no-cache',
      'Expires': '0',
    });
    return this.workflowService.getGlobalSummaryReport(query, req?.user?.companyId);
  }

  @Get('production-workflow/dashboard')
  @RequirePermissions(
    'production.floor.read',
    'production.qc.read',
    'production.productionworkflow.read',
    'production.reports.read',
    'production.dashboard.read',
    'production.plan.read',
    'production.workorders.read',
    'admin.planthead.read',
    'planthead.read',
    'plant-head.read',
    'production.view',
    'production.read',
    'production.all',
    'superadmin.read',
    'super_admin',
  )
  async getDashboardWorkflowAlias(
    @Query() query: any,
    @Req() req: any,
    @Res({ passthrough: true }) res: any,
  ) {
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
      'Pragma': 'no-cache',
      'Expires': '0',
    });
    return this.workflowService.getGlobalSummaryReport(query, req?.user?.companyId);
  }

  @Get('production/reports/summary')
  @RequirePermissions(
    'production.floor.read',
    'production.qc.read',
    'production.productionworkflow.read',
    'production.reports.read',
    'production.dashboard.read',
    'production.plan.read',
    'production.workorders.read',
    'admin.planthead.read',
    'planthead.read',
    'plant-head.read',
    'production.view',
    'production.read',
    'production.all',
    'superadmin.read',
    'super_admin',
  )
  async getReportsSummary(
    @Query() query: any,
    @Req() req: any,
    @Res({ passthrough: true }) res: any,
  ) {
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
      'Pragma': 'no-cache',
      'Expires': '0',
    });
    return this.workflowService.getGlobalSummaryReport(query, req?.user?.companyId);
  }

  // ==========================================
  // SHIFT & SCRAP ENTRIES
  // ==========================================
  @Post('production/shift-entries')
  @RequirePermissions('production.floor.create') // Adjust permissions as needed
  async createShiftEntry(@Body() dto: any, @Req() req: any) {
    const data = await this.workflowService.createShiftEntry(
      dto,
      req.user?.sub || 'system',
    );
    return { success: true, data };
  }

  @Post('production/scrap-entries')
  @RequirePermissions('production.floor.create')
  async createScrapEntry(@Body() dto: any, @Req() req: any) {
    const data = await this.workflowService.createScrapEntry(
      dto,
      req.user?.sub || 'system',
    );
    return { success: true, data };
  }

  // ==========================================
  // ALL STOCK (Canonical Product Master + Stock View)
  // ==========================================
  @RequirePermissions(
    'production.productionworkflow.read',
    'production.floor.read',
    'admin.products.read',
    'products.read',
    'planthead.read',
    'plant-head.read',
    'admin.planthead.read',
  )
  @Get('production/all-stock')
  async getAllStock(
    @Req() req: any,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
  ) {
    try {
      const companyId = resolveTenantId(req, 'COMP-000001');
      const userId = req.user?.sub || req.user?.id;
      const role = req.user?.role;
      const hasPagination = page !== undefined && page !== '';
      const result = await this.workflowService.getAllStock(
        companyId,
        userId,
        role,
        undefined,
        undefined,
        hasPagination || limit || search || status
          ? {
              page: hasPagination ? Math.max(1, parseInt(page!, 10) || 1) : undefined,
              limit:
                limit && limit !== 'all'
                  ? Math.min(500, Math.max(1, parseInt(limit, 10) || 25))
                  : undefined,
              search: search?.trim() || undefined,
              status: status?.trim() || undefined,
            }
          : undefined,
      );
      return {
        success: true,
        data: result.items,
        items: result.items,
        total: result.total,
        ...(result.pagination ? { pagination: result.pagination } : {}),
        ...(result.summary ? { summary: result.summary } : {}),
      };
    } catch (err: any) {
      console.error('[getAllStock Error]', err);
      return { success: false, data: [], items: [], total: 0, error: err.message };
    }
  }

  @RequirePermissions(
    'production.productionworkflow.read',
    'production.floor.read',
    'admin.products.read',
    'products.read',
    'planthead.read',
    'plant-head.read',
    'admin.planthead.read',
  )
  @Get('production/all-stock/logs')
  async getAllStockLogs(@Req() req: any, @Query() query: any) {
    try {
      const companyId =
        resolveTenantId(req, 'COMP-000001');
      const data = await this.workflowService.getStockLogs(companyId, query);
      return { success: true, ...data };
    } catch (err: any) {
      console.error('[getAllStockLogs Error]', err);
      return { success: false, items: [], total: 0, error: err.message };
    }
  }

  // ==========================================
  // FINISHED GOODS
  // ==========================================
  @RequirePermissions(
    'production.productionworkflow.read',
    'production.finishedgoods.read',
    'logistics.dispatches.read',
  )
  @Get('production/finished-goods')
  async getFinishedGoods(
    @Req() req: any,
    @Query('scope') scope?: string,
    @Query('includeCatalog') includeCatalog?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    try {
      const companyId = resolveTenantId(req, 'COMP-000001');
      const userId = req.user?.sub || req.user?.id;
      const role = req.user?.role;
      if (scope === 'all-stock') {
        const hasPagination = page !== undefined && page !== '';
        const result = await this.workflowService.getAllStock(
          companyId,
          userId,
          role,
          undefined,
          undefined,
          hasPagination || limit || search
            ? {
                page: hasPagination ? Math.max(1, parseInt(page!, 10) || 1) : undefined,
                limit: limit && limit !== 'all' ? Math.min(500, Math.max(1, parseInt(limit, 10) || 25)) : undefined,
                search: search?.trim() || undefined,
              }
            : undefined,
        );
        return {
          success: true,
          data: result.items,
          items: result.items,
          total: result.total,
          ...(result.pagination ? { pagination: result.pagination } : {}),
        };
      }
      const hasPagination = page !== undefined && page !== '';
      const result = await this.workflowService.getFinishedGoods(
        companyId,
        userId,
        role,
        {
          includeCatalog: includeCatalog === 'true' || includeCatalog === '1',
          page: hasPagination ? Math.max(1, parseInt(page!, 10) || 1) : undefined,
          limit: limit ? Math.min(500, Math.max(1, parseInt(limit, 10) || 25)) : undefined,
          search: search?.trim() || undefined,
        },
      );
      if (Array.isArray(result)) {
        return { success: true, data: result };
      }
      return { success: true, ...result };
    } catch (err: any) {
      console.error('[getFinishedGoods Error]', err);
      return { success: true, data: [] };
    }
  }

  @Post('production/finished-goods')
  @RequirePermissions(
    'production.productionworkflow.read',
    'production.productionworkflow.create',
    'production.floor.create',
  )
  async createFinishedGoods(@Body() dto: any, @Req() req: any) {
    const data = await this.workflowService.createFinishedGoods(
      dto,
      req.user?.sub || 'system',
    );
    return { success: true, data };
  }

  @Post('production/finished-goods/stock-in')
  @RequirePermissions(
    'production.productionworkflow.read',
    'production.productionworkflow.create',
    'production.floor.create',
  )
  async stockInFinishedGoods(@Body() dto: any, @Req() req: any) {
    const data = await this.workflowService.stockInFinishedGoods(
      dto,
      req.user?.sub || 'system',
    );
    return { success: true, data };
  }

  @Post('production/finished-goods/stock-out')
  @RequirePermissions(
    'production.productionworkflow.read',
    'production.productionworkflow.create',
    'production.floor.create',
  )
  async stockOutFinishedGoods(@Body() dto: any, @Req() req: any) {
    const data = await this.workflowService.stockOutFinishedGoods(
      dto,
      req.user?.sub || 'system',
    );
    return { success: true, data };
  }

  @Post('production/finished-goods/adjust')
  @RequirePermissions(
    'production.productionworkflow.read',
    'production.productionworkflow.create',
    'production.floor.create',
  )
  async adjustFinishedGoods(@Body() dto: any, @Req() req: any) {
    const data = await this.workflowService.adjustFinishedGoods(
      dto,
      req.user?.sub || 'system',
    );
    return { success: true, data };
  }

  @Get('production/finished-goods/:productId/history')
  @RequirePermissions('production.productionworkflow.read')
  async getFinishedGoodsHistory(
    @Param('productId') productId: string,
    @Req() req: any,
  ) {
    const companyId =
      resolveTenantId(req, 'COMP-000001');
    const data = await this.workflowService.getFinishedGoodsHistory(
      companyId,
      productId,
    );
    return { success: true, data };
  }

  // ==========================================
  // PRODUCTION FLOOR
  // ==========================================
  @Get('production/floor')
  @RequirePermissions('production.floor.read')
  async getFloorJobs() {
    const data = await this.workflowService.getJobsByStatus([
      'IN_PRODUCTION',
      'REWORK_IN_PROGRESS',
    ]);
    return { success: true, data };
  }

  @Post('production/:id/start')
  @RequirePermissions(
    'production.floor.start',
    'production.floor.create',
    'production.workorder.start',
    'production.workorder.create',
    'production.productionworkflow.read',
    'production.productionworkflow.create',
    'production.floor.read',
    'admin.planthead.create',
    'planthead.create',
  )
  async startJob(@Param('id') id: string, @Req() req: any) {
    return this.workflowService.startJob(id, req.user?.sub || 'system');
  }

  @Post('production-workflow/work-orders/:id/start')
  @RequirePermissions(
    'production.floor.start',
    'production.floor.create',
    'production.workorder.start',
    'production.workorder.create',
    'production.productionworkflow.read',
    'production.productionworkflow.create',
    'production.floor.read',
    'admin.planthead.create',
    'planthead.create',
  )
  async startJobWorkflowAlias(@Param('id') id: string, @Req() req: any) {
    return this.workflowService.startJob(id, req.user?.sub || 'system');
  }

  @Post('production/:id/complete')
  @RequirePermissions(
    'production.floor.complete',
    'production.floor.create',
    'production.workorder.complete',
    'production.productionworkflow.read',
    'production.productionworkflow.create',
    'production.floor.read',
    'admin.planthead.create',
    'planthead.create',
  )
  async completeJob(@Param('id') id: string, @Req() req: any) {
    return this.workflowService.completeWork(id, req.user?.sub || 'system');
  }

  @Post('production-workflow/work-orders/:id/finish-run')
  @RequirePermissions(
    'production.floor.complete',
    'production.floor.create',
    'production.workorder.complete',
    'production.productionworkflow.read',
    'production.productionworkflow.create',
    'production.floor.read',
    'admin.planthead.create',
    'planthead.create',
  )
  async completeJobWorkflowAlias(@Param('id') id: string, @Req() req: any) {
    return this.workflowService.completeWork(id, req.user?.sub || 'system');
  }

  // ==========================================
  // QC PENDING
  // ==========================================
  @Get('production/qc-history')
  @RequirePermissions('production.qc.read')
  async getQCHistory() {
    const data = await this.workflowService.getQcHistoryInspections();
    return { success: true, data };
  }

  @Get('production/qc-pending')
  @RequirePermissions('production.qc.read')
  async getQCPending() {
    const data = await this.workflowService.getQcPendingInspections();
    return { success: true, data };
  }

  @Post('production/:id/qc-pass')
  @RequirePermissions(
    'production.qc.approve',
    'production.qc.pass',
    'production.floor.read',
    'production.qc.read',
    'production.productionworkflow.read',
    'production.productionworkflow.create',
    'admin.planthead.create',
    'planthead.create',
  )
  async qcPass(
    @Param('id') id: string,
    @Body() dto: QcPassDto,
    @Req() req: any,
  ) {
    return this.workflowService.passQC(id, req.user?.sub || 'system', dto);
  }

  @Post('production-workflow/qc-pass')
  @RequirePermissions(
    'production.qc.approve',
    'production.qc.pass',
    'production.floor.read',
    'production.qc.read',
    'production.productionworkflow.read',
    'production.productionworkflow.create',
    'admin.planthead.create',
    'planthead.create',
  )
  async qcPassBatch(
    @Body() body: any,
    @Req() req: any,
  ) {
    const ids: string[] = Array.isArray(body?.workOrderIds)
      ? body.workOrderIds
      : body?.workOrderId
      ? [body.workOrderId]
      : [];
    const userId = req.user?.sub || 'system';
    const isFail = body?.result === 'FAILED' || body?.status === 'FAILED';

    const results: any[] = [];
    for (const id of ids) {
      if (isFail) {
        const res = await this.workflowService.failQC(
          id,
          userId,
          body?.failureReason || body?.defectCategory || 'Defect noted',
          body?.notes || body?.remarks || '',
        );
        results.push(res);
      } else {
        const approvedQty = Number(body?.approvedQuantity || body?.quantity || 1);
        const res = await this.workflowService.passQC(id, userId, {
          approvedQuantity: approvedQty > 0 ? approvedQty : 1,
          remarks: body?.notes || body?.remarks,
        });
        results.push(res);
      }
    }
    return { success: true, count: results.length, data: results };
  }

  @Post('production/:id/qc-fail')
  @RequirePermissions(
    'production.qc.reject',
    'production.qc.fail',
    'production.floor.read',
    'production.qc.read',
    'production.productionworkflow.read',
    'production.productionworkflow.create',
    'admin.planthead.create',
    'planthead.create',
  )
  async qcFail(
    @Param('id') id: string,
    @Body() dto: { failureReason: string; remarks?: string },
    @Req() req: any,
  ) {
    return this.workflowService.failQC(
      id,
      req.user?.sub || 'system',
      dto.failureReason,
      dto.remarks,
    );
  }

  // ==========================================
  // QC FAILED
  // ==========================================
  @Get('production/qc-failed')
  @RequirePermissions(
    'production.floor.read',
    'production.qc.read',
    'production.productionworkflow.read',
    'plant-head.qc.read',
    'plant-head.qcfailures.read',
    'planthead.qcfailures.read',
  )
  async getQCFailed() {
    const data = await this.workflowService.getJobsByStatus(['QC_FAILED']);
    return { success: true, data };
  }

  @Get('production/qc-failed-history')
  @RequirePermissions(
    'production.floor.read',
    'production.qc.read',
    'production.productionworkflow.read',
    'plant-head.qc.read',
    'plant-head.qcfailures.read',
    'planthead.qcfailures.read',
  )
  async getQCFailedHistory() {
    const data = await this.workflowService.getQcFailedHistory();
    return { success: true, data };
  }

  @Post('production/:id/start-rework')
  @RequirePermissions(
    'production.floor.rework',
    'production.floor.start',
    'production.floor.create',
    'production.floor.read',
    'production.productionworkflow.read',
    'admin.planthead.create',
    'planthead.create',
  )
  async startRework(@Param('id') id: string, @Req() req: any) {
    return this.workflowService.startRework(id, req.user?.sub || 'system');
  }

  @Post('production/:id/complete-rework')
  @RequirePermissions(
    'production.floor.rework',
    'production.floor.read',
    'production.floor.create',
    'production.productionworkflow.read',
    'admin.planthead.create',
    'planthead.create',
  )
  async completeRework(@Param('id') id: string, @Req() req: any) {
    return this.workflowService.completeRework(id, req.user?.sub || 'system');
  }

  // ==========================================
  // READY FOR DISPATCH
  // ==========================================
  @Get('production/ready-for-dispatch')
  @RequirePermissions(
    'production.floor.read',
    'production.qc.read',
    'production.productionworkflow.read',
    'logistics.dispatches.read',
  )
  async getReadyForDispatch(@Req() req: any) {
    const data = await this.workflowService.getJobsByStatus([
      'READY_FOR_DISPATCH',
    ], this.getDispatchTenant(req));
    return { success: true, data };
  }

  @Get('production/ready-for-dispatch-history')
  @RequirePermissions(
    'production.floor.read',
    'production.qc.read',
    'production.productionworkflow.read',
    'logistics.dispatches.read',
    'finance.read',
    'finance.invoices.read',
    'sales.orders.read',
  )
  async getReadyForDispatchHistory(
    @Req() req: any,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    const hasPagination = page !== undefined && page !== '';
    const result = await this.workflowService.getReadyForDispatchHistory(
      this.getDispatchTenant(req),
      hasPagination || limit || search
        ? {
            page: hasPagination ? Math.max(1, parseInt(page!, 10) || 1) : undefined,
            limit: limit ? Math.min(500, Math.max(1, parseInt(limit, 10) || 50)) : undefined,
            search: search?.trim() || undefined,
          }
        : undefined,
    );
    if (Array.isArray(result)) {
      return { success: true, data: result };
    }
    return { success: true, ...result };
  }

  @Post('production/send-to-dispatch')
  @RequirePermissions(
    'production.dispatch.create',
    'logistics.dispatches.create',
    'production.workorder.dispatch',
  )
  async sendToDispatch(@Body() body: any, @Req() req: any) {
    const ids = Array.isArray(body?.workOrderIds)
      ? body.workOrderIds
      : body?.id
      ? [body.id]
      : [];
    return this.workflowService.sendToDispatch(
      ids,
      req.user?.sub || 'system',
      this.getDispatchTenant(req),
    );
  }

  @Post('production-workflow/send-to-dispatch')
  @RequirePermissions(
    'production.dispatch.create',
    'logistics.dispatches.create',
    'production.workorder.dispatch',
  )
  async sendToDispatchAlias(@Body() body: any, @Req() req: any) {
    const ids = Array.isArray(body?.workOrderIds)
      ? body.workOrderIds
      : body?.id
      ? [body.id]
      : [];
    return this.workflowService.sendToDispatch(
      ids,
      req.user?.sub || 'system',
      this.getDispatchTenant(req),
    );
  }

  @Post('production/:id/send-to-dispatch')
  @RequirePermissions(
    'production.dispatch.create',
    'logistics.dispatches.create',
    'production.workorder.dispatch',
  )
  async sendSingleToDispatch(@Param('id') id: string, @Req() req: any) {
    return this.workflowService.sendToDispatch(
      [id],
      req.user?.sub || 'system',
      this.getDispatchTenant(req),
    );
  }

  /**
   * Super admins can switch the active tenant with x-company-id. For regular
   * users the authenticated tenant remains authoritative, so a client header
   * cannot be used to cross tenant boundaries.
   */
  private getDispatchTenant(req: any): string {
    const role = String(req.user?.role || '').toUpperCase();
    const isSuperAdmin = role === 'SUPER_ADMIN' || role === 'SUPERADMIN';
    const requestedTenant = req.headers?.['x-company-id'];
    const companyId = isSuperAdmin && typeof requestedTenant === 'string'
      ? requestedTenant
      : req.user?.companyId;
    if (typeof companyId !== 'string' || !companyId.trim()) {
      throw new UnauthorizedException('An authenticated tenant context is required for dispatch.');
    }
    return companyId;
  }

  // ==========================================
  // PLANT HEAD (READ ONLY)
  // ==========================================
  @Get('plant-head/qc-failures')
  @RequirePermissions('plant-head.qc-failures.read')
  async getPlantHeadQCFailures() {
    const data = await this.workflowService.getJobsByStatus(['QC_FAILED']);
    return { success: true, data };
  }
}
