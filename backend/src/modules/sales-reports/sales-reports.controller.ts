import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { SalesReportsService } from './sales-reports.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';

@Controller('reports/sales')
@UseGuards(JwtAuthGuard)
export class SalesReportsController {
  constructor(private readonly salesReportsService: SalesReportsService) {}

  private extractRoleCode(req: any): string {
    const rawRole = req?.user?.role;
    if (typeof rawRole === 'object' && rawRole !== null) {
      return String(rawRole.code || rawRole.name || '');
    }
    return String(req?.user?.roleCode || rawRole || '');
  }

  @RequirePermissions('sales.salesreports.read')
  @Get('summary')
  async getSummary(
    @Query('date_from') dateFrom: string,
    @Query('date_to') dateTo: string,
    @Query('company_id') companyIdQuery: string,
    @Req() req: any,
  ) {
    const companyId = companyIdQuery || req.user?.companyId;
    return this.salesReportsService.getSalesSummary(
      dateFrom,
      dateTo,
      req.user?.sub,
      this.extractRoleCode(req),
      companyId,
    );
  }

  @RequirePermissions('sales.salesreports.read')
  @Get('top-products')
  async getTopProducts(
    @Query('date_from') dateFrom: string,
    @Query('date_to') dateTo: string,
    @Query('limit') limit: string,
    @Query('company_id') companyIdQuery: string,
    @Req() req: any,
  ) {
    const companyId = companyIdQuery || req.user?.companyId;
    return this.salesReportsService.getTopProducts(
      dateFrom,
      dateTo,
      parseInt(limit, 10) || 10,
      req.user?.sub,
      this.extractRoleCode(req),
      companyId,
    );
  }

  @RequirePermissions('sales.salesreports.read')
  @Get('customer-performance')
  async getCustomerPerformance(
    @Query('date_from') dateFrom: string,
    @Query('date_to') dateTo: string,
    @Query('company_id') companyIdQuery: string,
    @Req() req: any,
  ) {
    const companyId = companyIdQuery || req.user?.companyId;
    return this.salesReportsService.getCustomerPerformance(
      dateFrom,
      dateTo,
      req.user?.sub,
      this.extractRoleCode(req),
      companyId,
    );
  }
}
