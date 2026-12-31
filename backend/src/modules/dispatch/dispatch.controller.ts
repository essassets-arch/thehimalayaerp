import * as fs from 'fs';
import * as path from 'path';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  UseGuards,
  Controller,
  Get,
  Patch,
  Post,
  Body,
  Param,
  Req,
  Res,
  Query,
  Headers,
  UseInterceptors,
  UploadedFile,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { DispatchService } from './dispatch.service';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { CreateDispatchDto } from './dto/create-dispatch.dto';
import { ConfirmDeliveryDto } from './dto/confirm-delivery.dto';
import { resolveTenantId } from '../../common/utils/tenant.util';

@Controller('logistics/dispatches')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class DispatchController {
  constructor(private readonly dispatchService: DispatchService) {}

  private extractAuthData(req: any, headers: Record<string, string>) {
    const userId = req.user?.sub || 'a6605e65-beca-40f2-a19f-8e451e270867';
    const companyId = resolveTenantId(req, '88c57ebc-b3b7-49e3-8d5d-6321a0e89015');
    return { userId, companyId };
  }

  private extractAuthorizedTenant(req: any, headers: Record<string, string>): string {
    return resolveTenantId(req, '88c57ebc-b3b7-49e3-8d5d-6321a0e89015');
  }

  @Get()
  @RequirePermissions('logistics.dispatches.read')
  async listDispatches(
    @Req() req: any,
    @Headers() headers: Record<string, string>,
    @Query('status') status?: string,
    @Query('category') category?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('salesOrderId') salesOrderId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('compact') compact?: string,
    @Query('sort') sort?: string,
  ) {
    const { userId } = this.extractAuthData(req, headers);
    const hasPagination = page !== undefined && page !== '';
    const options: Parameters<DispatchService['listDispatches']>[4] =
      hasPagination || limit || search || salesOrderId || dateFrom || dateTo || compact || sort
        ? {
            page: hasPagination ? Math.max(1, parseInt(page!, 10) || 1) : undefined,
            limit: limit ? Math.min(2000, Math.max(1, parseInt(limit, 10) || 25)) : undefined,
            search: search?.trim() || undefined,
            salesOrderId: salesOrderId?.trim() || undefined,
            dateFrom: dateFrom?.trim() || undefined,
            dateTo: dateTo?.trim() || undefined,
            compact: compact !== 'false',
            sort: sort === 'delivered' ? 'delivered' : undefined,
          }
        : undefined;
    const dispatches = await this.dispatchService.listDispatches(
      userId,
      req.user?.role,
      status,
      category,
      options,
    );
    return dispatches;
  }

  @Get('dashboard-summary')
  @RequirePermissions('logistics.dispatches.read')
  async getDashboardSummary(
    @Req() req: any,
    @Headers() headers: Record<string, string>,
    @Query('category') category?: string,
  ) {
    const { userId } = this.extractAuthData(req, headers);
    const companyId = this.extractAuthorizedTenant(req, headers);
    return this.dispatchService.getDashboardSummary(
      userId,
      req.user?.role,
      companyId,
      category,
    );
  }

  @Get('create-context')
  @RequirePermissions('logistics.dispatches.read')
  async getCreateContext(
    @Req() req: any,
    @Headers() headers: Record<string, string>,
    @Query('category') category?: string,
    @Query('salesOrderId') salesOrderId?: string,
    @Query('orderNumber') orderNumber?: string,
    @Query('workOrderId') workOrderId?: string,
    @Query('workOrderIds') workOrderIds?: string,
  ) {
    const userId = req.user?.sub;
    const companyId = this.extractAuthorizedTenant(req, headers);
    return this.dispatchService.getCreateContext(
      userId,
      req.user?.role,
      companyId,
      {
        category,
        salesOrderId,
        orderNumber,
        workOrderId,
        workOrderIds: workOrderIds
          ? workOrderIds.split(',').map((s) => s.trim()).filter(Boolean)
          : undefined,
      },
    );
  }

  @Get('queue')
  @RequirePermissions('logistics.dispatches.read')
  async getDispatchQueue(
    @Req() req: any,
    @Headers() headers: Record<string, string>,
    @Query('category') category?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('onlyRemaining') onlyRemaining?: string,
    @Query('view') view?: string,
  ) {
    const userId = req.user?.sub;
    const companyId = this.extractAuthorizedTenant(req, headers);
    const hasPagination = page !== undefined && page !== '';
    const options: Parameters<DispatchService['getDispatchQueue']>[4] =
      hasPagination || limit || search || onlyRemaining
        ? {
            page: hasPagination ? Math.max(1, parseInt(page!, 10) || 1) : undefined,
            limit: limit ? Math.min(500, Math.max(1, parseInt(limit, 10) || 25)) : undefined,
            search: search?.trim() || undefined,
            onlyRemaining: onlyRemaining === 'true' || onlyRemaining === '1',
            view: view === 'pending' || view === 'remaining' ? view : undefined,
          }
        : undefined;
    const queue = await this.dispatchService.getDispatchQueue(
      userId,
      req.user?.role,
      companyId,
      category,
      options,
    );
    return queue;
  }

  @Get('finished-goods-history')
  @RequirePermissions('logistics.dispatches.read')
  async getFinishedGoodsHistory(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    const hasPagination = page !== undefined && page !== '';
    const options =
      hasPagination || limit || search
        ? {
            page: hasPagination ? Math.max(1, parseInt(page!, 10) || 1) : undefined,
            limit: limit ? Math.min(500, Math.max(1, parseInt(limit, 10) || 25)) : undefined,
            search: search?.trim() || undefined,
          }
        : undefined;
    const result = await this.dispatchService.getFinishedGoodsHistory(options);
    if (Array.isArray(result)) {
      return { success: true, data: result };
    }
    return { success: true, ...result };
  }

  @Get('next-invoice-number')
  @RequirePermissions('logistics.dispatches.read')
  async getNextInvoiceNumber() {
    return this.dispatchService.getNextInvoiceNumber();
  }

  @Get(':id/media/:field')
  async getDispatchMedia(
    @Param('id') id: string,
    @Param('field') field: string,
    @Res() res: Response,
  ) {
    const media = await this.dispatchService.getDispatchMedia(id, field);
    if ('redirectUrl' in media) {
      return res.redirect(media.redirectUrl);
    }
    res.setHeader('Content-Type', media.contentType);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    return res.send(media.buffer);
  }

  @Get(':id')
  @RequirePermissions('logistics.dispatches.read')
  async getDispatch(
    @Param('id') id: string,
    @Req() req: any,
    @Headers() headers: Record<string, string>,
  ) {
    const { userId } = this.extractAuthData(req, headers);
    return this.dispatchService.getDispatch(id, userId, req.user?.role);
  }

  @Post()
  @RequirePermissions('logistics.dispatches.create')
  async createDispatch(
    @Body() dto: CreateDispatchDto,
    @Req() req: any,
    @Headers() headers: Record<string, string>,
  ) {
    const { userId } = this.extractAuthData(req, headers);
    try {
      return await this.dispatchService.createDispatch(dto, userId);
    } catch (e: any) {
      console.error('[DISPATCH_CREATE_ERROR]', e);
      throw e;
    }
  }

  @Post(':id/start-delivery')
  @RequirePermissions('logistics.dispatches.start-delivery')
  async startDelivery(@Param('id') id: string) {
    return this.dispatchService.startDelivery(id);
  }

  @Post(':id/confirm-delivery')
  @RequirePermissions('logistics.dispatches.confirm-delivery')
  async confirmDelivery(
    @Param('id') id: string,
    @Body() dto: ConfirmDeliveryDto,
    @Req() req: any,
    @Headers() headers: Record<string, string>,
  ) {
    const { userId } = this.extractAuthData(req, headers);
    return this.dispatchService.confirmDelivery(id, dto, userId);
  }

  @Post(':id/deliver')
  @RequirePermissions(
    'logistics.dispatches.confirm-delivery',
    'logistics.dispatches.create',
    'logistics.dispatches.read',
  )
  @UseInterceptors(
    FileInterceptor('pod', {
      limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB max
    }),
  )
  async deliverDispatch(
    @Param('id') id: string,
    @Body() body: any,
    @UploadedFile() file: any,
    @Req() req: any,
    @Headers() headers: Record<string, string>,
  ) {
    const { userId } = this.extractAuthData(req, headers);
    let podUrl = body.podUrl || body.podImageUrl;
    if (file) {
      const uploadDir = path.join(process.cwd(), 'uploads', 'pod');
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }
      const filename = `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
      const filePath = path.join(uploadDir, filename);
      fs.writeFileSync(filePath, file.buffer);
      podUrl = `/uploads/pod/${filename}`;
    }

    const dto: ConfirmDeliveryDto = {
      receiverName: body.receivedBy || body.receiverName || 'Authorized Receiver',
      receiverPhone: body.receiverPhone || '',
      receiverDesignation: body.receiverDesignation || undefined,
      deliveryRemarks: body.deliveryRemarks || body.remarks || '',
      podImageUrl: podUrl || '/uploads/pod/default-pod.png',
      deliveredAt: body.deliveredAt ? String(body.deliveredAt) : new Date().toISOString(),
      deliveredQuantity:
        body.deliveredQuantity !== undefined ? Number(body.deliveredQuantity) : undefined,
      shortQuantity:
        body.shortQuantity !== undefined ? Number(body.shortQuantity) : undefined,
      damagedQuantity:
        body.damagedQuantity !== undefined ? Number(body.damagedQuantity) : undefined,
    };

    return this.dispatchService.confirmDelivery(id, dto, userId);
  }

  @Post(':id')
  @Patch(':id')
  @RequirePermissions(
    'logistics.dispatches.create',
    'logistics.dispatches.update',
    'logistics.dispatches.confirm-delivery',
  )
  async updateDispatchDraft(
    @Param('id') id: string,
    @Body() body: any,
    @Req() req: any,
    @Headers() headers: Record<string, string>,
  ) {
    const { userId } = this.extractAuthData(req, headers);
    return this.dispatchService.updateDraft(id, body, userId, req.user?.role);
  }

  @Post(':id/:stage')
  @RequirePermissions(
    'logistics.dispatches.create',
    'logistics.dispatches.update',
    'logistics.dispatches.start-delivery',
    'logistics.dispatches.confirm-delivery',
    'logistics.dispatches.read',
  )
  async executeDispatchStage(
    @Param('id') id: string,
    @Param('stage') stage: string,
    @Body() body: any,
    @Req() req: any,
    @Headers() headers: Record<string, string>,
  ) {
    const { userId } = this.extractAuthData(req, headers);
    return this.dispatchService.executeWorkflowStage(
      id,
      stage,
      body,
      userId,
      req.user?.role,
    );
  }
}
