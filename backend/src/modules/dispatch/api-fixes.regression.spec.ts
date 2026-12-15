import { BadRequestException, ConflictException } from '@nestjs/common';
import { DispatchService } from './dispatch.service';
import { LeadsService } from '../crm/leads.service';
import { FinanceReportsService } from '../finance/finance-reports.service';
import { SuperAdminService } from '../super-admin/super-admin.service';

describe('API Fixes Regression Suite (Mocked Prisma, Zero DB)', () => {
  describe('DispatchService workflow stage transitions', () => {
    it('advances dispatch through submit, approve, complete-loading, gate-out, and close', async () => {
      let currentStatus = 'DISPATCH_DRAFT';
      let isSubmitted = false;
      let loadingCompletedAt: Date | null = null;
      let dispatchedAt: Date | null = null;

      const prisma = {
        user: { findUnique: jest.fn().mockResolvedValue(null) },
        dispatch: {
          findFirst: jest.fn().mockImplementation(async () => ({
            id: 'disp-1',
            dispatchNo: 'DSP-001',
            salesOrderId: 'so-1',
            status: currentStatus,
            isSubmitted,
            loadingCompletedAt,
            dispatchedAt,
            transitLogs: [],
            items: [],
            salesOrder: {
              id: 'so-1',
              customer: { companyId: 'comp-1', companyName: 'Test Customer' },
              salesExecutive: { id: 'u-1', name: 'Rep', email: 'rep@test.com' },
            },
          })),
          update: jest.fn().mockImplementation(async ({ data }: any) => {
            if (data.status !== undefined) currentStatus = data.status;
            if (data.isSubmitted !== undefined) isSubmitted = data.isSubmitted;
            if (data.loadingCompletedAt !== undefined) loadingCompletedAt = data.loadingCompletedAt;
            if (data.dispatchedAt !== undefined) dispatchedAt = data.dispatchedAt;
            return { id: 'disp-1', status: currentStatus, isSubmitted };
          }),
        },
      };

      const service = new DispatchService(
        prisma as any,
        {} as any,
        {} as any,
        {} as any,
      );

      await service.executeWorkflowStage('disp-1', 'submit', {}, 'user-1', 'SUPER_ADMIN');
      expect(currentStatus).toBe('DISPATCH_DRAFT');
      expect(isSubmitted).toBe(true);

      await service.executeWorkflowStage('disp-1', 'approve', {}, 'user-1', 'SUPER_ADMIN');
      expect(currentStatus).toBe('DISPATCH_APPROVED');

      await service.executeWorkflowStage('disp-1', 'complete-loading', { sealNumber: 'S1', loadedQuantity: 10 }, 'user-1', 'SUPER_ADMIN');
      expect(currentStatus).toBe('LOADING_IN_PROGRESS');
      expect(loadingCompletedAt).toBeInstanceOf(Date);

      await service.executeWorkflowStage('disp-1', 'gate-out', { gatePassNumber: 'GP-1', gateSecurityConfirmed: true }, 'user-1', 'SUPER_ADMIN');
      expect(currentStatus).toBe('IN_TRANSIT');
      expect(dispatchedAt).toBeInstanceOf(Date);

      await expect(
        service.executeWorkflowStage('disp-1', 'unknown-stage', {}, 'user-1', 'SUPER_ADMIN'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('LeadsService customer binding, reminder clear & duplicate check', () => {
    it('enforces optimistic version check on assignCustomer and clears reminder', async () => {
      const leadRecord = {
        id: 'lead-1',
        companyId: 'comp-1',
        version: 3,
        deletedAt: null,
        workflowState: { code: 'NEW' },
      };
      const prisma = {
        lead: {
          findFirst: jest.fn().mockResolvedValue(leadRecord),
          findMany: jest.fn().mockResolvedValue([{ id: 'lead-1', companyName: 'ABC' }]),
          update: jest.fn().mockResolvedValue({ ...leadRecord, customerId: 'cust-1', version: 4 }),
        },
        customer: {
          findFirst: jest.fn().mockResolvedValue({ id: 'cust-1' }),
        },
      };

      const service = new LeadsService(prisma as any, {} as any, {} as any);

      await expect(
        service.assignCustomer('lead-1', { customerId: 'cust-1', expectedVersion: 2 }, 'u-1', 'comp-1', 'SUPER_ADMIN'),
      ).rejects.toThrow(ConflictException);

      const updated = await service.assignCustomer(
        'lead-1',
        { customerId: 'cust-1', expectedVersion: 3 },
        'u-1',
        'comp-1',
        'SUPER_ADMIN',
      );
      expect(updated.customerId).toBe('cust-1');

      await service.clearReminder('lead-1', { expectedVersion: 3 }, 'u-1', 'comp-1', 'SUPER_ADMIN');
      expect(prisma.lead.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ nextReminder: null }),
        }),
      );

      const dup = await service.checkDuplicates({ email: 'a@b.com', companyId: 'comp-1' }, 'u-1', 'SUPER_ADMIN');
      expect(dup.hasDuplicates).toBe(true);
    });
  });

  describe('FinanceReportsService aging report', () => {
    it('aggregates outstanding AR invoices into aging buckets', async () => {
      const prisma = {
        backOfficeArInvoice: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'inv-1',
              invoiceNumber: 'INV-001',
              invoiceDate: new Date('2026-10-01'),
              dueDate: new Date('2026-10-15'),
              companyName: 'Alpha Co',
              outstanding: 1500,
              ageingDays: 20,
            },
            {
              id: 'inv-2',
              invoiceNumber: 'INV-002',
              invoiceDate: new Date('2026-06-01'),
              dueDate: new Date('2026-06-15'),
              companyName: 'Beta Co',
              outstanding: 3500,
              ageingDays: 110,
            },
          ]),
        },
      };

      const service = new FinanceReportsService(prisma as any);
      const report = await service.getAgingReport();

      expect(report.success).toBe(true);
      expect(report.data.details).toHaveLength(2);
      expect(report.data.summary['0-30 Days']).toEqual({ total: 1500, count: 1 });
      expect(report.data.summary['90+ Days']).toEqual({ total: 3500, count: 1 });
    });
  });

  describe('SuperAdminService role safety, modules & settings', () => {
    it('blocks deleting roles with assigned users and toggles modules persistently', async () => {
      const auditRows: any[] = [];
      const prisma = {
        role: {
          findFirst: jest.fn().mockResolvedValue({ id: 'r-1', name: 'Sales', _count: { users: 4 } }),
        },
        auditLog: {
          findFirst: jest.fn().mockImplementation(async ({ where }: any) =>
            auditRows.filter((r) => r.entityType === where.entityType && r.entityId === where.entityId).pop() || null,
          ),
          create: jest.fn().mockImplementation(async ({ data }: any) => {
            auditRows.push(data);
            return data;
          }),
        },
      };

      const service = new SuperAdminService(prisma as any);

      await expect(service.deleteRole('r-1', 'admin-1')).rejects.toThrow(BadRequestException);

      const toggled = await service.toggleModule('sales', 'comp-1', 'admin-1');
      const salesMod = toggled.data.find((m) => m.module_name === 'sales');
      expect(salesMod?.is_enabled).toBe(0);
    });
  });
});
