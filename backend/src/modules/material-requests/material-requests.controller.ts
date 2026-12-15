import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  UseGuards,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { MaterialRequestsService } from './material-requests.service';

@Controller(['material-requests', 'production/material-requests'])
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class MaterialRequestsController {
  constructor(private readonly service: MaterialRequestsService) {}

  @RequirePermissions(
    'admin.materialrequests.read',
    'materialrequests.read',
    'production.materialrequests.read',
    'production.materialrequest.read',
    'store.materialrequests.read',
    'production.productionworkflow.read',
    'production.workorder.read',
  )
  @Get()
  findAll(@Req() req: any) {
    return this.service.findAll(
      req.user.companyId,
      req.user.sub,
      req.user.role,
    );
  }

  @RequirePermissions(
    'admin.materialrequests.create',
    'materialrequests.create',
    'production.materialrequests.create',
    'production.materialrequest.create',
    'store.materialrequests.create',
    'production.floor.create',
    'production.work_orders.manage',
  )
  @Post()
  create(@Body() dto: any, @Req() req: any) {
    return this.service.create(
      dto,
      req.user.sub ?? req.user.id,
      req.user.companyId,
    );
  }

  @RequirePermissions(
    'admin.materialrequests.approve',
    'materialrequests.approve',
    'store.materialrequests.approve',
    'production.materialrequests.approve',
  )
  @Patch(':id/approve')
  approve(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.service.decide(
      id,
      'PLANT_HEAD_APPROVED',
      dto,
      req.user.sub ?? req.user.id,
      req.user.companyId,
    );
  }

  @RequirePermissions(
    'admin.materialrequests.reject',
    'materialrequests.reject',
    'store.materialrequests.reject',
    'production.materialrequests.reject',
  )
  @Patch(':id/reject')
  reject(@Param('id') id: string, @Req() req: any) {
    return this.service.decide(
      id,
      'PLANT_HEAD_REJECTED',
      {},
      req.user.sub ?? req.user.id,
      req.user.companyId,
    );
  }

  @RequirePermissions(
    'admin.materialrequests.update',
    'materialrequests.update',
    'store.materialrequests.update',
    'store.materialrequests.approve',
    'store.materialrequests.reject',
    'production.materialrequests.update',
  )
  @Patch(':id/status')
  updateStatus(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    return this.service.updateStatus(
      id,
      dto,
      req.user.sub ?? req.user.id,
      req.user.companyId,
    );
  }

  @RequirePermissions(
    'admin.materialrequests.update',
    'materialrequests.update',
    'store.materialrequests.update',
    'store.materialrequests.approve',
    'production.materialrequests.update',
  )
  @Post(':id/issue')
  issueMaterials(@Param('id') id: string, @Body() dto: any, @Req() req: any) {
    const rawItems = Array.isArray(dto?.items)
      ? dto.items
      : Array.isArray(dto?.materialsIssued)
        ? dto.materialsIssued.map((m: any) => ({
            id: m.id,
            materialId: m.materialId || m.productId,
            materialName: m.materialName,
            issuedQty: Number(m.quantityIssued ?? m.issuedQty ?? 0),
          }))
        : [];
    return this.service.updateStatus(
      id,
      { ...dto, status: 'ISSUED_TO_PRODUCTION', items: rawItems },
      req.user.sub ?? req.user.id,
      req.user.companyId,
    );
  }
}
