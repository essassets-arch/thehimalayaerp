import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  UseGuards,
  Controller,
  Get,
  Post,
  Patch,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseInterceptors,
  Req,
} from '@nestjs/common';
import { SalesService } from './sales.service';
import { ListSalesOrdersQueryDto } from './dto/list-sales-orders-query.dto';
import { SalesOrderListResponseDto } from './dto/sales-order-list-response.dto';
import { SalesOrderResponseDto } from './dto/sales-order-response.dto';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { IdempotencyInterceptor } from '../../common/interceptors/idempotency.interceptor';
import { CreateSalesOrderDto } from './dto/create-sales-order.dto';
import { UpdateSalesOrderDto } from './dto/update-sales-order.dto';
import { ConvertQuotationToOrderDto } from './dto/convert-quotation-to-order.dto';
import { IsOptional, IsString, IsNumber } from 'class-validator';

export class WorkflowActionDto {
  @IsOptional()
  @IsString()
  action?: string;

  @IsOptional()
  @IsString()
  remarks?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  orderId?: string;

  @IsOptional()
  @IsString()
  id?: string;

  @IsOptional()
  @IsString()
  actor?: string;

  @IsOptional()
  @IsNumber()
  expectedVersion?: number;
}

@Controller('sales/orders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  @Get()
  @RequirePermissions(
    'sales.orders.read',
    'logistics.dispatches.read',
    'store.read',
    'store.view',
    'store.materials.read',
    'admin.planthead.read',
    'planthead.read',
    'plant-head.read',
    'finance.sales-analytics.read',
    'finance.invoice.read',
    'finance.payment.read',
  )
  async listOrders(
    @Query() query: ListSalesOrdersQueryDto,
    @Req() req: any,
  ): Promise<SalesOrderListResponseDto> {
    return this.salesService.listOrders(
      query,
      req.user?.sub,
      req.user?.role,
      req.user?.companyId,
    );
  }

  @Get('delivered/pending-payment')
  @RequirePermissions('sales.orders.read')
  async listDeliveredPendingPayment(@Req() req: any) {
    return this.salesService.listDeliveredPendingPayment(
      req.user?.sub,
      req.user?.role,
    );
  }

  @Patch(':id/invoice-number')
  @RequirePermissions(
    'sales.orders.read',
    'sales.orders.update',
    'sales.orders.create',
    'logistics.dispatches.create',
  )
  async updateInvoiceNumber(
    @Param('id') id: string,
    @Body('invoiceNumber') invoiceNumber: string,
    @Req() req: any,
  ) {
    return this.salesService.updateInvoiceNumber(
      id,
      invoiceNumber,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Post(':id/invoice-number')
  @RequirePermissions(
    'sales.orders.read',
    'sales.orders.update',
    'sales.orders.create',
    'logistics.dispatches.create',
  )
  async updateInvoiceNumberPost(
    @Param('id') id: string,
    @Body('invoiceNumber') invoiceNumber: string,
    @Req() req: any,
  ) {
    return this.salesService.updateInvoiceNumber(
      id,
      invoiceNumber,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Get('lookup/by-number')
  @RequirePermissions(
    'sales.orders.read',
    'logistics.dispatches.read',
    'store.read',
    'store.view',
    'store.materials.read',
    'admin.planthead.read',
    'planthead.read', 
    'plant-head.read',
    'production.floor.read',
    'production.plan.read',
    'production.workorder.read',
    'production.productionworkflow.read',
    'production.read',
  )
  async lookupOrder(
    @Query('orderNumber') orderNumber: string,
    @Query('id') id: string,
    @Req() req: any,
  ): Promise<any> {
    const target = orderNumber || id || '';
    return this.salesService.getOrder(target, req.user?.sub, req.user?.role);
  }

  @Get(':id/timeline')
  @RequirePermissions('sales.orders.read')
  async getOrderTimeline(@Param('id') id: string, @Req() req: any): Promise<any> {
    return this.salesService.getOrderTimeline(id, req.user?.sub, req.user?.role);
  }

  @Get(':id')
  @RequirePermissions(
    'sales.orders.read',
    'logistics.dispatches.read',
    'store.read',
    'store.view',
    'store.materials.read',
    'admin.planthead.read',
    'planthead.read',
    'plant-head.read',
  )
  async getOrder(@Param('id') id: string, @Req() req: any): Promise<any> {
    return this.salesService.getOrder(id, req.user?.sub, req.user?.role);
  }

  @Post()
  @RequirePermissions('sales.orders.create')
  @UseInterceptors(IdempotencyInterceptor)
  async createOrder(
    @Body() dto: CreateSalesOrderDto,
    @Req() req: any,
  ): Promise<SalesOrderResponseDto> {
    return this.salesService.createOrder(dto, req.user?.sub, req.user?.role);
  }

  @Patch(':id')
  @Put(':id')
  @RequirePermissions('sales.orders.update')
  async updateOrder(
    @Param('id') id: string,
    @Body() dto: UpdateSalesOrderDto,
    @Req() req: any,
  ): Promise<any> {
    return this.salesService.updateOrder(id, dto, req.user?.sub, req.user?.role);
  }

  @Post('from-quotation')
  @RequirePermissions('sales.orders.create')
  @UseInterceptors(IdempotencyInterceptor)
  async convertQuotationToOrder(
    @Body() dto: ConvertQuotationToOrderDto,
    @Req() req: any,
  ): Promise<SalesOrderResponseDto> {
    return this.salesService.convertQuotationToOrder(
      dto,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Post('action')
  @RequirePermissions('sales.orders.update')
  @UseInterceptors(IdempotencyInterceptor)
  async processActionDirect(
    @Body() dto: WorkflowActionDto & { orderId?: string; id?: string },
    @Query('orderId') orderIdQuery: string,
    @Req() req: any,
  ) {
    const targetId = dto.orderId || dto.id || orderIdQuery || '';
    return this.salesService.processAction(
      targetId,
      dto,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Post(':id/action')
  @RequirePermissions('sales.orders.update')
  @UseInterceptors(IdempotencyInterceptor)
  async processAction(
    @Param('id') id: string,
    @Body() dto: WorkflowActionDto,
    @Req() req: any,
  ) {
    return this.salesService.processAction(
      id,
      dto,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Post(':id/submit')
  @RequirePermissions('sales.orders.update')
  async submitOrder(
    @Param('id') id: string,
    @Body() dto: WorkflowActionDto,
    @Req() req: any,
  ) {
    dto.action = 'SUBMIT';
    return this.salesService.processAction(
      id,
      dto,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Post(':id/confirm')
  @RequirePermissions('sales.orders.update')
  @UseInterceptors(IdempotencyInterceptor)
  async confirmOrder(
    @Param('id') id: string,
    @Body() dto: WorkflowActionDto,
    @Req() req: any,
  ) {
    dto.action = 'CONFIRM';
    return this.salesService.processAction(
      id,
      dto,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Post(':id/approve')
  @RequirePermissions('sales.orders.approve')
  async approveOrder(
    @Param('id') id: string,
    @Body() dto: WorkflowActionDto,
    @Req() req: any,
  ) {
    dto.action = 'CONFIRM';
    return this.salesService.processAction(
      id,
      dto,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Post(':id/reject')
  @RequirePermissions('sales.orders.approve')
  async rejectOrder(
    @Param('id') id: string,
    @Body() dto: WorkflowActionDto,
    @Req() req: any,
  ) {
    dto.action = 'REJECT';
    return this.salesService.processAction(
      id,
      dto,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Post('send-to-plant-head')
  @RequirePermissions('sales.orders.update')
  @UseInterceptors(IdempotencyInterceptor)
  async sendToPlantHeadDirect(
    @Body() dto: WorkflowActionDto & { orderId?: string; id?: string },
    @Query('orderId') orderIdQuery: string,
    @Req() req: any,
  ) {
    const targetId = dto.orderId || dto.id || orderIdQuery || '';
    dto.action = 'SEND_TO_PLANT';
    return this.salesService.processAction(
      targetId,
      dto,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Post('action/send-to-plant-head')
  @RequirePermissions('sales.orders.update')
  @UseInterceptors(IdempotencyInterceptor)
  async sendToPlantHeadAction(
    @Body() dto: WorkflowActionDto & { orderId?: string; id?: string },
    @Query('orderId') orderIdQuery: string,
    @Req() req: any,
  ) {
    const targetId = dto.orderId || dto.id || orderIdQuery || '';
    dto.action = 'SEND_TO_PLANT';
    return this.salesService.processAction(
      targetId,
      dto,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Post(':id/send-to-plant')
  @RequirePermissions('sales.orders.update')
  async sendToPlant(
    @Param('id') id: string,
    @Body() dto: WorkflowActionDto,
    @Req() req: any,
  ) {
    dto.action = 'SEND_TO_PLANT';
    return this.salesService.processAction(
      id,
      dto,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Post(':id/send-to-plant-head')
  @RequirePermissions('sales.orders.update')
  @UseInterceptors(IdempotencyInterceptor)
  async sendToPlantHead(
    @Param('id') id: string,
    @Body() dto: WorkflowActionDto,
    @Req() req: any,
  ) {
    dto.action = 'SEND_TO_PLANT';
    return this.salesService.processAction(
      id,
      dto,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Delete(':id')
  @Post(':id/delete')
  @RequirePermissions('sales.orders.update')
  async deleteOrder(
    @Param('id') id: string,
    @Query('reason') reason?: string,
    @Body('reason') bodyReason?: string,
  ) {
    return this.salesService.deleteOrder(id, reason || bodyReason || 'Deleted by user');
  }

  @Post(':id/restore')
  @RequirePermissions('sales.orders.update')
  async restoreOrder(@Param('id') id: string) {
    return this.salesService.restoreOrder(id);
  }

  @Post(':id/cancel')
  @RequirePermissions('sales.orders.update')
  @UseInterceptors(IdempotencyInterceptor)
  async cancelOrder(
    @Param('id') id: string,
    @Body() dto: WorkflowActionDto,
    @Req() req: any,
  ) {
    return this.salesService.processAction(
      id,
      { ...dto, action: 'CANCEL' },
      req.user?.sub,
      req.user?.role,
    );
  }

  @Post(':id/customer-po')
  @RequirePermissions('sales.orders.update')
  async attachCustomerPo(
    @Param('id') id: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    return this.salesService.attachCustomerPo(
      id,
      body,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Post(':id/credit-check')
  @RequirePermissions('sales.orders.update', 'finance.credit.read')
  async runCreditCheck(
    @Param('id') id: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    return this.salesService.runCreditCheck(
      id,
      body,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Post(':id/credit-exception/approve')
  @RequirePermissions('sales.orders.approve', 'finance.credit.approve')
  async approveCreditException(
    @Param('id') id: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    return this.salesService.approveCreditException(
      id,
      body,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Patch(':id/followup')
  @RequirePermissions('sales.orders.update')
  async saveFollowup(
    @Param('id') id: string,
    @Body() body: { text?: string; nextDate?: string; remarks?: string },
    @Req() req: any,
  ) {
    return this.salesService.saveFollowup(
      id,
      body,
      req.user?.sub,
      req.user?.role,
    );
  }

  @Patch(':id/status')
  @RequirePermissions('sales.orders.update', 'finance.invoice.update', 'finance.payment.update')
  async patchOrderStatus(
    @Param('id') id: string,
    @Body() body: { status?: string; remarks?: string },
    @Req() req: any,
  ) {
    const raw = String(body?.status || '').trim().toUpperCase();
    const actionMap: Record<string, string> = {
      CLOSED: 'COMPLETE',
      COMPLETED: 'COMPLETE',
      COMPLETE: 'COMPLETE',
      CANCELLED: 'CANCEL',
      CANCEL: 'CANCEL',
      CONFIRMED: 'CONFIRM',
    };
    const mappedAction = actionMap[raw] || raw || 'COMPLETE';
    return this.salesService.processAction(
      id,
      { action: mappedAction, remarks: body?.remarks },
      req.user?.sub,
      req.user?.role,
    );
  }
}

