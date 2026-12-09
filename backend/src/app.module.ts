import { Module, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR, APP_FILTER } from '@nestjs/core';
import configuration from './config/configuration';
import { validate } from './config/env.validation';
import { PrismaModule } from './database/prisma.module';
import { SessionSecurityModule } from './common/security/session-security.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { AuditModule } from './modules/audit/audit.module';
import { HealthModule } from './modules/health/health.module';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { HttpReadCacheInterceptor } from './common/interceptors/http-read-cache.interceptor';
import { IdempotencyInterceptor } from './common/interceptors/idempotency.interceptor';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ThrottlerModule } from '@nestjs/throttler';
import { CustomThrottlerGuard } from './common/guards/custom-throttler.guard';
import { CustomersModule } from './modules/customers/customers.module';
import { SalesModule } from './modules/sales/sales.module';
import { SequenceModule } from './common/sequence/sequence.module';
import { CustomerComplaintsModule } from './modules/customer-complaints/customer-complaints.module';
import { SalesReturnsModule } from './modules/sales-returns/sales-returns.module';
import { ReplacementsModule } from './modules/replacements/replacements.module';
import { CrmModule } from './modules/crm/crm.module';
import { QuotationsModule } from './modules/quotations/quotations.module';
import { SamplesModule } from './modules/samples/samples.module';
import { ProductsModule } from './modules/products/products.module';
import { WarehousesModule } from './modules/warehouses/warehouses.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { SuppliersModule } from './modules/suppliers/suppliers.module';
import { ProcurementModule } from './modules/procurement/procurement.module';
import { FinanceModule } from './modules/finance/finance.module';
import { WorkflowModule } from './modules/workflow/workflow.module';
import { AttachmentsModule } from './modules/attachments/attachments.module';
import { CommentsModule } from './modules/comments/comments.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { ProductionModule } from './modules/production/production.module';
import { WorkOrdersModule } from './modules/work-orders/work-orders.module';
import { QcModule } from './modules/qc/qc.module';
import { DispatchModule } from './modules/dispatch/dispatch.module';
import { MaterialRequestsModule } from './modules/material-requests/material-requests.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { RecruitmentModule } from './modules/recruitment/recruitment.module';
import { EmployeesModule } from './modules/employees/employees.module';
import { PayrollModule } from './modules/payroll/payroll.module';
import { BrandAnalysisModule } from './modules/brand-analysis/brand-analysis.module';
import { SalesReportsModule } from './modules/sales-reports/sales-reports.module';
import { SalesTargetModule } from './modules/sales-target/sales-target.module';
import { ProductionTargetModule } from './modules/production-target/production-target.module';
import { DispatchTargetModule } from './modules/dispatch-target/dispatch-target.module';
import { PlantHeadModule } from './modules/plant-head/plant-head.module';
import { StoreReportsModule } from './modules/store-reports/store-reports.module';
import { SuperAdminModule } from './modules/super-admin/super-admin.module';
import { DatabaseBackupModule } from './modules/database-backup/database-backup.module';
import { ProfileModule } from './modules/profile/profile.module';
import { ExpenseModule } from './modules/expense/expense.module';
import { LeaveModule } from './modules/leave/leave.module';
import { AttendanceRequestModule } from './modules/attendance-request/attendance-request.module';
import { AttendanceModule } from './modules/attendance/attendance.module';
import { SearchModule } from './modules/search/search.module';
import { LocationModule } from './modules/location/location.module';
import { FilesModule } from './modules/files/files.module';
import { BackOfficeModule } from './modules/back-office/back-office.module';
import { ComplaintsModule } from './modules/complaints/complaints.module';
import { SalesDownloadRequestsModule } from './modules/sales-download-requests/sales-download-requests.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validate,
    }),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          ttl: config.get('THROTTLE_TTL', 60000),
          limit: config.get('THROTTLE_LIMIT', 100),
        },
      ],
    }),
    PrismaModule,
    SessionSecurityModule,
    AuthModule,
    UsersModule,
    AuditModule,
    HealthModule,
    BrandAnalysisModule,
    SalesTargetModule,
    ProductionTargetModule,
    DispatchTargetModule,
    CustomersModule,
    SalesModule,
    SequenceModule,
    CustomerComplaintsModule,
    SalesReturnsModule,
    ReplacementsModule,
    CrmModule,
    QuotationsModule,
    SamplesModule,
    ProductsModule,
    WarehousesModule,
    InventoryModule,
    SuppliersModule,
    ProcurementModule,
    FinanceModule,
    WorkflowModule,
    AttachmentsModule,
    CommentsModule,
    NotificationsModule,
    ProductionModule,
    WorkOrdersModule,
    QcModule,
    DispatchModule,
    MaterialRequestsModule,
    RecruitmentModule,
    EmployeesModule,
    PayrollModule,
    SalesReportsModule,
    PlantHeadModule,
    StoreReportsModule,
    SuperAdminModule,
    DatabaseBackupModule,
    ProfileModule,
    ExpenseModule,
    LeaveModule,
    AttendanceRequestModule,
    AttendanceModule,
    SearchModule,
    LocationModule,
    FilesModule,
    BackOfficeModule,
    ComplaintsModule,
    SalesDownloadRequestsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard, // Authenticate first so throttler keys by userId on authed routes
    },
    {
      provide: APP_GUARD,
      useClass: CustomThrottlerGuard, // Per-user on authed routes, per-IP on @Public() routes
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PermissionsGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: IdempotencyInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ResponseInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: HttpReadCacheInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
