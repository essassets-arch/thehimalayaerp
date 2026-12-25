import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ProductionWorkflowService } from './production-workflow.service';

describe('ProductionWorkflowService incoming-orders & decision safety', () => {
  const mfgProduct = {
    id: 'prod-1',
    name: 'HIMALAYA FRP MHC 750X750 LD GRAY',
    sku: 'HIMALAYAFRPMHC750X750LDGRAY',
    category: 'FRP COVERS',
    productType: 'MANUFACTURING',
    dispatchCategory: 'D1',
    isTrading: false,
  };

  describe('getIncomingOrders', () => {
    it('classifies older RELEASED plans whose workOrders are already DISPATCHED/COMPLETED into history (never pending)', async () => {
      const workOrderFindMany = jest
        .fn()
        // Query 1: pendingWorkOrders (empty)
        .mockResolvedValueOnce([])
        // Query 2: historyWorkOrders (capped at 500, does NOT contain older Oct plan PP-0311)
        .mockResolvedValueOnce([]);

      const productionPlanFindMany = jest.fn().mockResolvedValue([
        {
          id: 'plan-0311',
          salesOrderId: 'so-0523',
          status: 'RELEASED',
          plannedEndDate: null,
          createdAt: new Date('2026-10-10T12:25:51.006Z'),
          updatedAt: new Date('2026-12-25T11:23:06.748Z'),
          workOrders: [
            {
              id: 'wo-633',
              status: 'DISPATCHED',
              productionStatus: 'DISPATCHED',
              startedAt: new Date('2026-10-12T05:37:48.325Z'),
              completedAt: new Date('2026-10-12T12:29:56.692Z'),
              sentToDispatchAt: new Date('2026-10-13T10:13:27.462Z'),
              dispatchedAt: null,
              updatedAt: new Date('2026-10-13T10:13:27.463Z'),
              workflowState: { code: 'COMPLETED' },
            },
          ],
          salesOrder: {
            id: 'so-0523',
            orderNumber: 'HCPPL/2627/0523',
            status: 'COMPLETED',
            remarks: null,
            quotationId: null,
            sourceQuotationId: null,
            requestedDeliveryDate: null,
            createdAt: new Date('2026-10-10T12:25:39.888Z'),
            updatedAt: new Date('2026-10-24T06:55:24.325Z'),
            workflowState: { code: 'COMPLETED' },
            customer: { companyName: 'Test Client', contactPerson: 'Buyer' },
            quotation: null,
            sourceQuotation: null,
            items: [
              {
                id: 'soi-1',
                productId: mfgProduct.id,
                productNameSnapshot: mfgProduct.name,
                productCodeSnapshot: mfgProduct.sku,
                specifications: null,
                orderedQuantity: 5,
                unit: 'SET',
                product: mfgProduct,
              },
            ],
          },
        },
        // Plan still awaiting Plant Head (0 WOs, status PENDING_PLANNING) must NOT appear in Production pending
        {
          id: 'plan-draft',
          salesOrderId: 'so-draft',
          status: 'PENDING_PLANNING',
          plannedEndDate: null,
          createdAt: new Date('2026-12-25T10:00:00.000Z'),
          updatedAt: new Date('2026-12-25T10:00:00.000Z'),
          workOrders: [],
          salesOrder: {
            id: 'so-draft',
            orderNumber: 'HCPPL/2627/1200',
            status: 'SENT_TO_PLANT_HEAD',
            remarks: null,
            quotationId: null,
            sourceQuotationId: null,
            requestedDeliveryDate: null,
            createdAt: new Date('2026-12-25T10:00:00.000Z'),
            updatedAt: new Date('2026-12-25T10:00:00.000Z'),
            workflowState: { code: 'SENT_TO_PLANT' },
            customer: { companyName: 'Test Client', contactPerson: 'Buyer' },
            quotation: null,
            sourceQuotation: null,
            items: [
              {
                id: 'soi-draft',
                productId: mfgProduct.id,
                productNameSnapshot: mfgProduct.name,
                productCodeSnapshot: mfgProduct.sku,
                specifications: null,
                orderedQuantity: 10,
                unit: 'SET',
                product: mfgProduct,
              },
            ],
          },
        },
      ]);

      const salesOrderFindMany = jest.fn().mockResolvedValue([]);

      const service = new ProductionWorkflowService(
        {
          workOrder: { findMany: workOrderFindMany },
          productionPlan: { findMany: productionPlanFindMany },
          salesOrder: { findMany: salesOrderFindMany },
        } as any,
        {} as any,
      );

      const result = await service.getIncomingOrders('pending', 'comp-1');

      expect(result.pending).toHaveLength(0);
      expect(result.history).toHaveLength(1);
      expect(result.history[0].orderNo).toBe('HCPPL/2627/0523');
      expect(result.history[0].status).toBe('COMPLETED');
    });

    it('keeps unaccepted CREATED work orders visible in pending even when another WO on the same order is already accepted', async () => {
      const sharedSo = {
        id: 'so-1092',
        orderNumber: 'HCPPL/2627/1092',
        status: 'PLANT_APPROVED',
        remarks: null,
        quotationId: null,
        sourceQuotationId: null,
        requestedDeliveryDate: null,
        createdAt: new Date('2026-12-25T10:00:00.000Z'),
        updatedAt: new Date('2026-12-25T10:33:00.000Z'),
        customer: { companyName: 'Infra Corp', contactPerson: 'Lead' },
        quotation: null,
        sourceQuotation: null,
        items: [
          {
            id: 'soi-accepted',
            productId: mfgProduct.id,
            productNameSnapshot: 'HIMALAYA FRP DMHC 300X300 ELD',
            productCodeSnapshot: 'DMHC300',
            specifications: null,
            orderedQuantity: 21,
            unit: 'SET',
            product: mfgProduct,
          },
          {
            id: 'soi-pending',
            productId: mfgProduct.id,
            productNameSnapshot: 'HIMALAYA FRP DMHC 600MM DIA ELD',
            productCodeSnapshot: 'DMHC600',
            specifications: null,
            orderedQuantity: 6,
            unit: 'SET',
            product: mfgProduct,
          },
        ],
      };

      const workOrderFindMany = jest
        .fn()
        // Query 1: pendingWorkOrders (CREATED WO with default productionStatus IN_PRODUCTION)
        .mockResolvedValueOnce([
          {
            id: 'wo-817',
            status: 'CREATED',
            productionStatus: 'IN_PRODUCTION',
            quantity: 6,
            startedAt: null,
            completedAt: null,
            sentToDispatchAt: null,
            dispatchedAt: null,
            createdAt: new Date('2026-12-25T10:28:16.000Z'),
            updatedAt: new Date('2026-12-25T10:28:16.000Z'),
            workflowState: { code: 'CREATED' },
            FinishedGoods: null,
            salesOrderItemId: 'soi-pending',
            salesOrderItem: sharedSo.items[1],
            productionPlan: {
              id: 'plan-430',
              salesOrderId: 'so-1092',
              status: 'RELEASED',
              plannedEndDate: null,
              createdAt: new Date('2026-12-25T10:00:00.000Z'),
              updatedAt: new Date('2026-12-25T10:28:16.000Z'),
              salesOrder: sharedSo,
            },
          },
        ])
        // Query 2: historyWorkOrders (READY WO already accepted)
        .mockResolvedValueOnce([
          {
            id: 'wo-810',
            status: 'READY',
            productionStatus: 'IN_PRODUCTION',
            quantity: 21,
            startedAt: null,
            completedAt: null,
            sentToDispatchAt: null,
            dispatchedAt: null,
            createdAt: new Date('2026-12-25T10:00:00.000Z'),
            updatedAt: new Date('2026-12-25T10:33:00.000Z'),
            workflowState: { code: 'READY' },
            FinishedGoods: null,
            salesOrderItemId: 'soi-accepted',
            salesOrderItem: sharedSo.items[0],
            productionPlan: {
              id: 'plan-430',
              salesOrderId: 'so-1092',
              status: 'RELEASED',
              plannedEndDate: null,
              createdAt: new Date('2026-12-25T10:00:00.000Z'),
              updatedAt: new Date('2026-12-25T10:33:00.000Z'),
              salesOrder: sharedSo,
            },
          },
        ]);

      const service = new ProductionWorkflowService(
        {
          workOrder: { findMany: workOrderFindMany },
          productionPlan: { findMany: jest.fn().mockResolvedValue([]) },
          salesOrder: { findMany: jest.fn().mockResolvedValue([]) },
        } as any,
        {} as any,
      );

      const result = await service.getIncomingOrders('pending', 'comp-1');

      expect(result.pending).toHaveLength(1);
      expect(result.pending[0].orderNo).toBe('HCPPL/2627/1092');
      expect(result.pending[0].workOrderIds).toEqual(['wo-817']);
      expect(result.pending[0].totalQuantity).toBe(6);

      expect(result.history).toHaveLength(1);
      expect(result.history[0].orderNo).toBe('HCPPL/2627/1092');
      expect(result.history[0].workOrderIds).toEqual(['wo-810']);
    });
  });

  describe('handleIncomingOrderDecision', () => {
    it('accepts pending CREATED and MATERIAL_PENDING work orders without touching already DISPATCHED/STARTED work orders or duplicating FG items', async () => {
      const workOrderUpdate = jest.fn().mockImplementation(async ({ where, data }) => ({
        id: where.id,
        ...data,
      }));
      const workOrderCreate = jest.fn();
      const salesOrderUpdate = jest.fn();
      const productionPlanUpdate = jest.fn().mockImplementation(async () => planObj);

      const planObj = {
        id: 'plan-430',
        status: 'RELEASED',
        workOrders: [
          {
            id: 'wo-dispatched',
            status: 'DISPATCHED',
            productionStatus: 'DISPATCHED',
            salesOrderItemId: 'soi-1',
            startedAt: new Date('2026-10-12T05:37:00.000Z'),
            completedAt: new Date('2026-10-12T12:00:00.000Z'),
            sentToDispatchAt: new Date('2026-10-13T10:00:00.000Z'),
            dispatchedAt: null,
            workflowStateId: 'wf-completed',
            workflowState: { code: 'COMPLETED' },
          },
          {
            id: 'wo-created',
            status: 'CREATED',
            productionStatus: 'IN_PRODUCTION',
            salesOrderItemId: 'soi-2',
            startedAt: null,
            completedAt: null,
            sentToDispatchAt: null,
            dispatchedAt: null,
            workflowStateId: 'wf-created',
            workflowState: { code: 'CREATED' },
          },
          {
            id: 'wo-mat-pending',
            status: 'MATERIAL_PENDING',
            productionStatus: 'IN_PRODUCTION',
            salesOrderItemId: 'soi-3',
            startedAt: null,
            completedAt: null,
            sentToDispatchAt: null,
            dispatchedAt: null,
            workflowStateId: 'wf-mat-pending',
            workflowState: { code: 'MATERIAL_PENDING' },
          },
        ],
      };

      const tx = {
        salesOrder: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'so-1092',
            orderNumber: 'HCPPL/2627/1092',
            status: 'PLANT_APPROVED',
            deletedAt: null,
            customer: { companyId: 'comp-1' },
            allocations: [
              {
                salesOrderItemId: 'soi-fg-only',
                allocationType: 'FINISHED_GOODS_RESERVATION',
                reservedQuantity: 10,
              },
            ],
            items: [
              { id: 'soi-1', orderedQuantity: 5, product: mfgProduct },
              { id: 'soi-2', orderedQuantity: 6, product: mfgProduct },
              { id: 'soi-3', orderedQuantity: 4, product: mfgProduct },
              { id: 'soi-fg-only', orderedQuantity: 10, product: mfgProduct },
            ],
            productionPlans: [planObj],
          }),
          update: salesOrderUpdate,
        },
        workflowState: {
          findFirst: jest.fn().mockImplementation(async ({ where }) => {
            if (where?.workflow?.code === 'PRODUCTION_PLAN' && where?.code === 'RELEASED') {
              return { id: 'wf-plan-released', code: 'RELEASED' };
            }
            if (where?.workflow?.code === 'WORK_ORDER' && where?.code === 'READY') {
              return { id: 'wf-wo-ready', code: 'READY' };
            }
            return null;
          }),
        },
        productionPlan: { update: productionPlanUpdate },
        workOrder: { update: workOrderUpdate, create: workOrderCreate },
        salesOrderAllocation: { create: jest.fn() },
      };

      const prisma = {
        $transaction: jest.fn((cb: (client: typeof tx) => unknown) => cb(tx)),
      };

      const service = new ProductionWorkflowService(prisma as any, {} as any);
      const res = await service.handleIncomingOrderDecision(
        'so-1092',
        'ACCEPT',
        'Accepted by Production',
        'user-1',
        ['wo-created', 'wo-mat-pending'],
        'comp-1',
      );

      expect(res.success).toBe(true);
      expect(workOrderUpdate).toHaveBeenCalledTimes(2);
      expect(workOrderUpdate).toHaveBeenCalledWith({
        where: { id: 'wo-created' },
        data: { status: 'READY', workflowStateId: 'wf-wo-ready' },
      });
      expect(workOrderUpdate).toHaveBeenCalledWith({
        where: { id: 'wo-mat-pending' },
        data: { status: 'READY', workflowStateId: 'wf-wo-ready' },
      });
      // Must NEVER overwrite already-dispatched WO or spawn duplicate WO for FG-fulfilled item!
      expect(workOrderUpdate).not.toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'wo-dispatched' } }),
      );
      expect(workOrderCreate).not.toHaveBeenCalled();
    });

    it('is a zero-mutation no-op when ACCEPT is called on an already-COMPLETED order with no pending WOs', async () => {
      const workOrderUpdate = jest.fn();
      const workOrderCreate = jest.fn();
      const salesOrderUpdate = jest.fn();
      const productionPlanUpdate = jest.fn();

      const tx = {
        salesOrder: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'so-0523',
            orderNumber: 'HCPPL/2627/0523',
            status: 'COMPLETED',
            deletedAt: null,
            customer: { companyId: 'comp-1' },
            allocations: [],
            items: [{ id: 'soi-1', orderedQuantity: 5, product: mfgProduct }],
            productionPlans: [
              {
                id: 'plan-0311',
                status: 'RELEASED',
                workOrders: [
                  {
                    id: 'wo-633',
                    status: 'DISPATCHED',
                    productionStatus: 'DISPATCHED',
                    startedAt: new Date('2026-10-12T05:37:00.000Z'),
                    completedAt: new Date('2026-10-12T12:00:00.000Z'),
                    sentToDispatchAt: new Date('2026-10-13T10:00:00.000Z'),
                    dispatchedAt: null,
                    workflowState: { code: 'COMPLETED' },
                  },
                ],
              },
            ],
          }),
          update: salesOrderUpdate,
        },
        workOrder: { update: workOrderUpdate, create: workOrderCreate },
        productionPlan: { update: productionPlanUpdate },
      };

      const prisma = {
        $transaction: jest.fn((cb: (client: typeof tx) => unknown) => cb(tx)),
      };

      const service = new ProductionWorkflowService(prisma as any, {} as any);
      const res = await service.handleIncomingOrderDecision('so-0523', 'ACCEPT', undefined, 'user-1', undefined, 'comp-1');

      expect(res.success).toBe(true);
      expect((res as any).alreadyAccepted).toBe(true);
      expect(workOrderUpdate).not.toHaveBeenCalled();
      expect(workOrderCreate).not.toHaveBeenCalled();
      expect(salesOrderUpdate).not.toHaveBeenCalled();
      expect(productionPlanUpdate).not.toHaveBeenCalled();
    });

    it('on REJECT never writes invalid productionStatus CANCELLED and preserves already-active work orders', async () => {
      const workOrderUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
      const salesOrderUpdate = jest.fn();
      const productionPlanUpdateMany = jest.fn();

      const tx = {
        salesOrder: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'so-mixed',
            orderNumber: 'HCPPL/2627/1099',
            status: 'PLANT_APPROVED',
            deletedAt: null,
            customer: { companyId: 'comp-1' },
            allocations: [],
            items: [],
            productionPlans: [
              {
                id: 'plan-1',
                status: 'RELEASED',
                workOrders: [
                  {
                    id: 'wo-active',
                    status: 'STARTED',
                    productionStatus: 'IN_PRODUCTION',
                    startedAt: new Date(),
                    completedAt: null,
                    sentToDispatchAt: null,
                    dispatchedAt: null,
                    workflowState: { code: 'STARTED' },
                  },
                  {
                    id: 'wo-pending',
                    status: 'CREATED',
                    productionStatus: 'IN_PRODUCTION',
                    startedAt: null,
                    completedAt: null,
                    sentToDispatchAt: null,
                    dispatchedAt: null,
                    workflowState: { code: 'CREATED' },
                  },
                ],
              },
            ],
          }),
          update: salesOrderUpdate,
        },
        workflowState: {
          findFirst: jest.fn().mockResolvedValue({ id: 'wf-wo-cancelled', code: 'CANCELLED' }),
        },
        workOrder: { updateMany: workOrderUpdateMany },
        productionPlan: { updateMany: productionPlanUpdateMany },
      };

      const prisma = {
        $transaction: jest.fn((cb: (client: typeof tx) => unknown) => cb(tx)),
      };

      const service = new ProductionWorkflowService(prisma as any, {} as any);
      const res = await service.handleIncomingOrderDecision(
        'so-mixed',
        'REJECT',
        'Out of mould capacity',
        'user-1',
        ['wo-pending'],
        'comp-1',
      );

      expect(res.success).toBe(true);
      expect(workOrderUpdateMany).toHaveBeenCalledWith({
        where: { id: { in: ['wo-pending'] } },
        data: { status: 'CANCELLED', workflowStateId: 'wf-wo-cancelled' },
      });
      // Must NOT pass invalid productionStatus: 'CANCELLED' and must NOT cancel the order/plan with active WOs!
      expect(workOrderUpdateMany.mock.calls[0][0].data).not.toHaveProperty('productionStatus');
      expect(productionPlanUpdateMany).not.toHaveBeenCalled();
      expect(salesOrderUpdate).not.toHaveBeenCalled();
    });

    it('rejects cross-tenant mutation attempts with ForbiddenException and invalid actions with BadRequestException', async () => {
      const tx = {
        salesOrder: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'so-other',
            orderNumber: 'HCPPL/2627/9999',
            status: 'PLANT_APPROVED',
            deletedAt: null,
            customer: { companyId: 'comp-other' },
            allocations: [],
            items: [],
            productionPlans: [],
          }),
        },
      };
      const prisma = {
        $transaction: jest.fn((cb: (client: typeof tx) => unknown) => cb(tx)),
      };
      const service = new ProductionWorkflowService(prisma as any, {} as any);

      await expect(
        service.handleIncomingOrderDecision('so-other', 'ACCEPT', undefined, 'user-1', undefined, 'comp-1'),
      ).rejects.toBeInstanceOf(ForbiddenException);

      await expect(
        service.handleIncomingOrderDecision('so-other', 'DELETE_ALL', undefined, 'user-1', undefined, 'comp-1'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
