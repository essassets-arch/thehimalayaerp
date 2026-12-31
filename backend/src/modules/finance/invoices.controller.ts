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
  UnauthorizedException,
} from '@nestjs/common';
import { resolveTenantId } from '../../common/utils/tenant.util';
import {
  InvoiceActor,
  InvoicesService,
  isInvoiceAdmin,
} from './invoices.service';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';

@Controller('finance/invoices')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class InvoicesController {
  constructor(private readonly invoicesService: InvoicesService) {}

  private invoiceActor(req: any): InvoiceActor {
    const user = req.user;
    const rawRole =
      typeof user?.role === 'object' && user.role
        ? user.role.code || user.role.name
        : user?.role;
    const role = String(rawRole ?? '')
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    if (!user?.sub || !role) {
      throw new UnauthorizedException('Authentication required');
    }
    const requestedCompany = req.headers?.['x-company-id'];
    const companyId = isInvoiceAdmin(role)
      ? typeof requestedCompany === 'string' && requestedCompany.trim()
        ? resolveTenantId(req)
        : undefined
      : resolveTenantId({ user });
    return { userId: user.sub, role, companyId };
  }

  @Get()
  @RequirePermissions('finance.invoice.read')
  async listInvoices(
    @Req() req: any,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status') status?: string,
    @Query('dispatchOnly') dispatchOnly?: string,
    @Query('search') search?: string,
  ) {
    return this.invoicesService.listInvoices(this.invoiceActor(req), {
      page,
      limit,
      pageSize,
      status,
      dispatchOnly: dispatchOnly === 'true',
      search,
    });
  }

  @Get(':id')
  @RequirePermissions('finance.invoice.read')
  async getInvoice(@Param('id') id: string, @Req() req: any) {
    return this.invoicesService.getInvoice(id, this.invoiceActor(req));
  }

  @Post(':id/action')
  @RequirePermissions('finance.invoice.update')
  async processAction(
    @Param('id') id: string,
    @Body() dto: { action: string; remarks?: string },
    @Req() req: any,
  ) {
    return this.invoicesService.processAction(
      id,
      dto.action,
      this.invoiceActor(req),
      dto.remarks,
    );
  }

  @Post(':id/post')
  @RequirePermissions('finance.invoice.update')
  async postInvoice(
    @Param('id') id: string,
    @Body() dto: { remarks?: string },
    @Req() req: any,
  ) {
    return this.invoicesService.processAction(
      id,
      'POST',
      this.invoiceActor(req),
      dto.remarks,
    );
  }

  @Post(':id/cancel')
  @RequirePermissions('finance.invoice.update')
  async cancelInvoice(
    @Param('id') id: string,
    @Body() dto: { remarks?: string },
    @Req() req: any,
  ) {
    return this.invoicesService.processAction(
      id,
      'CANCEL',
      this.invoiceActor(req),
      dto.remarks,
    );
  }

  @Post(':id/void')
  @RequirePermissions('finance.invoice.update')
  async voidInvoice(
    @Param('id') id: string,
    @Body() dto: { remarks?: string },
    @Req() req: any,
  ) {
    return this.invoicesService.processAction(
      id,
      'VOID',
      this.invoiceActor(req),
      dto.remarks,
    );
  }
}
