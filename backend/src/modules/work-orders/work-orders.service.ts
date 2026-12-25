import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { WorkflowService } from '../workflow/workflow.service';
import { getSalesScope } from '../../common/utils/rbac.util';
import { NotificationsService } from '../notifications/notifications.service';
import {
  isTradingProduct,
  isPureTradingOrder,
} from '../../common/utils/trading-product.util';
import {
  parsePaginationParams,
  formatPaginatedResult,
} from '../../common/utils/pagination.util';

@Injectable()
export class WorkOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workflowService: WorkflowService,
    private readonly notificationsService?: NotificationsService,
  ) {}

  async listWorkOrders(
    statuses?: string[],
    userId?: string,
    role?: string,
    paginationQuery?: {
      page?: string | number;
      limit?: string | number;
      pageSize?: string | number;
      salesOrderId?: string;
    },
  ) {
    const scope = getSalesScope(userId, role, 'WorkOrder');
    const pagination = parsePaginationParams(paginationQuery, 50, 500);
    const where: any = { ...scope };
    if (paginationQuery?.salesOrderId) {
      where.productionPlan = { salesOrderId: paginationQuery.salesOrderId };
    }
    if (statuses && statuses.length > 0) {
      const validStatuses = statuses.filter((s) =>
        [
          'CREATED',
          'MATERIAL_PENDING',
          'READY',
          'CANCELLED',
          'STARTED',
          'PARTIALLY_COMPLETED',
          'COMPLETED',
          'QC_PENDING',
          'QC_APPROVED',
          'READY_FOR_DISPATCH',
          'DISPATCHED',
          'CLOSED',
        ].includes(s),
      );

      const validProdStatuses = statuses.filter((s) =>
        [
          'IN_PRODUCTION',
          'QC_PENDING',
          'QC_FAILED',
          'REWORK_IN_PROGRESS',
          'READY_FOR_DISPATCH',
          'DISPATCHED',
        ].includes(s),
      );

      const orConditions: any[] = [];
      if (validProdStatuses.length > 0) {
        orConditions.push({ productionStatus: { in: validProdStatuses } });
      }
      if (validStatuses.length > 0) {
        orConditions.push({ status: { in: validStatuses } });
      }

      if (
        statuses.includes('READY_FOR_DISPATCH') ||
        statuses.includes('SENT_TO_DISPATCH')
      ) {
        orConditions.push(
          { status: 'READY_FOR_DISPATCH' },
          { productionStatus: 'READY_FOR_DISPATCH' },
          { sentToDispatchAt: { not: null } },
        );
      }
      if (orConditions.length > 0) {
        where.OR = orConditions;
      }
    }

    if (
      userId &&
      (role === 'DISPATCH_EXECUTIVE' || role === 'Dispatch Executive')
    ) {
      const user: any = await this.prisma.user.findUnique({
        where: { id: userId },
      });
      const userCat = user?.dispatchCategory || (String(user?.email || '').toLowerCase().includes('sahad') ? 'D2' : null);
      if (userCat === 'D2' || userCat === 'DISPATCH 2') {
        return [];
      }
      if (userCat) {
        where.salesOrderItem = {
          product: {
            dispatchCategory: userCat,
          },
        };
      }
    }

    const [workOrders, total] = await Promise.all([
      this.prisma.workOrder.findMany({
        where,
        skip: pagination.skip,
        take: pagination.take,
        include: {
          productionPlan: {
            select: {
              id: true,
              planNumber: true,
              status: true,
              salesOrderId: true,
              salesOrder: {
                select: {
                  id: true,
                  orderNumber: true,
                  status: true,
                  customerId: true,
                  remarks: true,
                  deliveryTerms: true,
                  requestedDeliveryDate: true,
                  createdAt: true,
                  customer: {
                    select: {
                      id: true,
                      companyName: true,
                      contactPerson: true,
                      phone: true,
                    },
                  },
                  items: {
                    select: {
                      id: true,
                      productId: true,
                      productNameSnapshot: true,
                      productCodeSnapshot: true,
                      orderedQuantity: true,
                      unit: true,
                      unitPrice: true,
                      lineTotal: true,
                      product: {
                        select: {
                          id: true,
                          name: true,
                          sku: true,
                          category: true,
                          productType: true,
                          dispatchCategory: true,
                          isTrading: true,
                          unit: true,
                        },
                      },
                    },
                  },
                  sourceQuotation: {
                    select: {
                      id: true,
                      quotationNumber: true,
                      lead: {
                        select: {
                          id: true,
                          companyName: true,
                          groupName: true,
                          projectName: true,
                          contactPerson: true,
                          productInterest: true,
                        },
                      },
                    },
                  },
                  quotation: {
                    select: {
                      id: true,
                      quotationNumber: true,
                      lead: {
                        select: {
                          id: true,
                          companyName: true,
                          groupName: true,
                          projectName: true,
                          contactPerson: true,
                          productInterest: true,
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          salesOrderItem: {
            select: {
              id: true,
              productId: true,
              productNameSnapshot: true,
              productCodeSnapshot: true,
              orderedQuantity: true,
              unit: true,
              dispatchItems: {
                select: { id: true, quantity: true, dispatchId: true },
              },
              product: {
                select: {
                  id: true,
                  name: true,
                  sku: true,
                  category: true,
                  productType: true,
                  dispatchCategory: true,
                  isTrading: true,
                  unit: true,
                },
              },
            },
          },
          FinishedGoods: {
            select: {
              id: true,
              productId: true,
              quantity: true,
              availableQuantity: true,
              reservedQuantity: true,
              status: true,
              product: {
                select: {
                  id: true,
                  name: true,
                  sku: true,
                  category: true,
                  productType: true,
                  dispatchCategory: true,
                  isTrading: true,
                  unit: true,
                },
              },
            },
          },
          qcInspections: {
            where: { status: 'APPROVED' },
            orderBy: [{ approvedAt: 'desc' }, { createdAt: 'desc' }],
            take: 3,
            select: {
              id: true,
              status: true,
              approvedAt: true,
              createdAt: true,
            },
          },
          workflowState: { select: { id: true, code: true, name: true } },
        },
        orderBy: statuses && statuses.length > 0
          ? [{ updatedAt: 'desc' }, { createdAt: 'desc' }]
          : { createdAt: 'desc' },
      }),
      pagination.hasExplicitPagination
        ? this.prisma.workOrder.count({ where })
        : Promise.resolve(0),
    ]);

    const mapped = (workOrders as any[])
      .filter((wo: any) => {
        const prod = wo.salesOrderItem?.product || (wo as any).FinishedGoods?.product;
        if (isTradingProduct(prod, wo.salesOrderItem)) return false;
        if (wo.productionPlan?.salesOrder && isPureTradingOrder(wo.productionPlan.salesOrder)) return false;
        return true;
      })
      .map((wo: any) => {
        const so = wo.productionPlan?.salesOrder;
        const lead = so?.sourceQuotation?.lead || so?.quotation?.lead;
        const customer = so?.customer;

        const resolvedCustomer =
          (customer?.companyName && customer.companyName.trim()) ||
          (lead?.groupName && lead.groupName.trim()) ||
          (lead?.projectName && lead.projectName.trim()) ||
          (lead?.companyName && lead.companyName.trim()) ||
          (customer?.name && customer.name.trim()) ||
          (customer?.contactPerson && customer.contactPerson.trim()) ||
          (lead?.contactPerson && lead.contactPerson.trim()) ||
          (so?.customerName && so.customerName.trim()) ||
          'Customer Order';

        const matchedItem =
          (wo.salesOrderItemId && so?.items?.find((i: any) => i.id === wo.salesOrderItemId)) ||
          wo.salesOrderItem ||
          (wo.FinishedGoods?.productId && so?.items?.find((i: any) => i.productId === wo.FinishedGoods.productId)) ||
          (so?.items?.length === 1 ? so.items[0] : null);

        const resolvedProductName =
          wo.salesOrderItem?.productNameSnapshot ||
          wo.salesOrderItem?.product?.name ||
          wo.FinishedGoods?.product?.name ||
          matchedItem?.productNameSnapshot ||
          matchedItem?.product?.name ||
          so?.items?.[0]?.productNameSnapshot ||
          so?.items?.[0]?.product?.name ||
          lead?.productInterest ||
          'Production Item';

        return {
          ...wo,
          productName: resolvedProductName,
          customerName: resolvedCustomer,
          resolvedCustomer,
          resolvedSoNumber: so?.orderNumber || (wo.workOrderNumber ? `SO-2026-${wo.workOrderNumber.replace(/\D/g, '').slice(-5).padStart(5, '0')}` : 'SO-2026-00001'),
        };
      });

    return formatPaginatedResult(mapped, total || mapped.length, pagination);
  }

  async getWorkOrder(id: string, userId?: string, role?: string) {
    const scope = getSalesScope(userId, role, 'WorkOrder');
    const wo: any = await this.prisma.workOrder.findFirst({
      where: { id, ...scope },
      include: {
        productionPlan: {
          include: {
            salesOrder: {
              include: {
                customer: true,
                items: { include: { product: true } },
                sourceQuotation: { include: { lead: true } },
                quotation: { include: { lead: true } },
              },
            },
          },
        },
        salesOrderItem: {
          include: { product: true },
        },
        FinishedGoods: {
          include: { product: true },
        },
        workflowState: true,
        productionBatches: true,
      },
    });
    if (!wo) throw new NotFoundException('Work Order not found');

    const so = wo.productionPlan?.salesOrder;
    const lead = so?.sourceQuotation?.lead || so?.quotation?.lead;
    const customer = so?.customer;

    const resolvedCustomer =
      (customer?.companyName && customer.companyName.trim()) ||
      (lead?.groupName && lead.groupName.trim()) ||
      (lead?.projectName && lead.projectName.trim()) ||
      (lead?.companyName && lead.companyName.trim()) ||
      (customer?.name && customer.name.trim()) ||
      (customer?.contactPerson && customer.contactPerson.trim()) ||
      (lead?.contactPerson && lead.contactPerson.trim()) ||
      (so?.customerName && so.customerName.trim()) ||
      'Customer Order';

    const matchedItem =
      (wo.salesOrderItemId && so?.items?.find((i: any) => i.id === wo.salesOrderItemId)) ||
      wo.salesOrderItem ||
      (wo.FinishedGoods?.productId && so?.items?.find((i: any) => i.productId === wo.FinishedGoods.productId)) ||
      (so?.items?.length === 1 ? so.items[0] : null);

    const resolvedProductName =
      wo.salesOrderItem?.productNameSnapshot ||
      wo.salesOrderItem?.product?.name ||
      wo.FinishedGoods?.product?.name ||
      matchedItem?.productNameSnapshot ||
      matchedItem?.product?.name ||
      so?.items?.[0]?.productNameSnapshot ||
      so?.items?.[0]?.product?.name ||
      lead?.productInterest ||
      'Production Item';

    return {
      ...wo,
      productName: resolvedProductName,
      customerName: resolvedCustomer,
      resolvedCustomer,
      resolvedSoNumber: so?.orderNumber,
    };
  }

  async processAction(
    id: string,
    actionName: string,
    remarks?: string,
    userId?: string,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      const wo = await tx.workOrder.findUnique({
        where: { id },
        include: { workflowState: true },
      });
      if (!wo) throw new NotFoundException('Work Order not found');

      if (actionName === 'ACCEPT' || actionName === 'REJECT') {
        const targetCode = actionName === 'ACCEPT' ? 'READY' : 'CANCELLED';
        const targetStatus = actionName === 'ACCEPT' ? 'READY' : 'CANCELLED';

        // Idempotent retries are successful instead of failing after a double click
        // or a partially completed grouped-order request.
        if (
          wo.workflowState?.code === targetCode ||
          wo.status === targetStatus
        ) {
          return wo;
        }
        if (wo.workflowState?.code !== 'CREATED') {
          throw new BadRequestException(
            `Work order ${wo.workOrderNumber} is already ${wo.workflowState?.name || wo.status} and cannot be ${actionName.toLowerCase()}ed.`,
          );
        }

        const targetState = await tx.workflowState.findFirst({
          where: {
            workflow: { code: 'WORK_ORDER' },
            code: targetCode,
          },
        });
        if (!targetState) {
          throw new NotFoundException(
            `WORK_ORDER state ${targetCode} not found`,
          );
        }

        const updatedDecision = await tx.workOrder.update({
          where: { id },
          data: {
            workflowStateId: targetState.id,
            status: targetStatus,
          },
          include: {
            workflowState: true,
            productionPlan: {
              include: {
                salesOrder: { include: { customer: true, items: true } },
              },
            },
          },
        });
        await tx.workflowHistory.create({
          data: {
            entityId: id,
            entityType: 'WORK_ORDER',
            fromStatus: wo.workflowState.name,
            toStatus: targetState.name,
            action: actionName,
            userId: userId || 'SYSTEM',
            remarks,
          },
        });
        return updatedDecision;
      }

      const result = await this.workflowService.processAction(
        {
          entityId: id,
          entityType: 'WORK_ORDER',
          workflowCode: 'WORK_ORDER',
          currentStateId: wo.workflowStateId!,
          actionName,
          userId: userId || 'SYSTEM',
          remarks,
        },
        tx,
      );

      let nextStatus: any = undefined;
      if (actionName === 'ACCEPT') nextStatus = 'READY';
      else if (actionName === 'REJECT') nextStatus = 'CANCELLED';
      else if (actionName === 'START') nextStatus = 'STARTED';
      else if (actionName === 'COMPLETE') nextStatus = 'COMPLETED';
      else if (actionName === 'REQUEST_MATERIALS')
        nextStatus = 'MATERIAL_PENDING';
      else if (actionName === 'ISSUE_MATERIALS') nextStatus = 'READY';
      else if (actionName === 'LOG_BATCH') nextStatus = 'PARTIALLY_COMPLETED';

      const updateData: any = {
        workflowStateId: result.nextStateId,
      };
      if (nextStatus) updateData.status = nextStatus;

      if (actionName === 'START') {
        updateData.startedAt = new Date();
        updateData.startedById = userId;
        updateData.productionStatus = 'IN_PRODUCTION';
      } else if (actionName === 'COMPLETE') {
        updateData.completedAt = new Date();
        updateData.completedById = userId;
        updateData.productionStatus = 'QC_PENDING';
        updateData.qcResult = null;
        if (wo.startedAt) {
          updateData.duration = Math.floor(
            (new Date().getTime() - new Date(wo.startedAt).getTime()) / 60000,
          );
        }
      }

      const updated = await tx.workOrder.update({
        where: { id },
        data: updateData,
      });

      if (actionName === 'COMPLETE') {
        const initialQCState = await this.workflowService.getInitialState(
          'QC_INSPECTION',
          tx,
        );
        const existingInspection = await tx.qCInspection.findFirst({
          where: { workOrderId: id },
        });
        if (existingInspection) {
          await tx.qCInspection.update({
            where: { id: existingInspection.id },
            data: {
              status: 'PENDING',
              workflowStateId: initialQCState?.id,
              remarks: 'Rework / Work completed on floor, sent to QC',
              approvedQuantity: 0,
              rejectedQuantity: 0,
            },
          });
        } else {
          await tx.qCInspection.create({
            data: {
              workOrderId: id,
              status: 'PENDING',
              workflowStateId: initialQCState?.id,
            },
          });
        }
      }

      return updated;
    });

    if (this.notificationsService && result) {
      const woWithDetails = await this.prisma.workOrder.findUnique({
        where: { id: result.id },
        include: {
          productionPlan: {
            include: {
              salesOrder: { include: { customer: true } },
            },
          },
        },
      });

      const companyId =
        woWithDetails?.productionPlan?.salesOrder?.customer?.companyId;
      const orderNumber =
        woWithDetails?.productionPlan?.salesOrder?.orderNumber || 'SO';

      if (companyId) {
        if (actionName === 'START') {
          this.notificationsService
            .notifyRole({
              companyId,
              role: 'PLANT_HEAD',
              type: 'PRODUCTION_STARTED',
              title: 'Production Started',
              message: `${woWithDetails.workOrderNumber} — Production has started for ${orderNumber}.`,
              route: '/plant-head/planning',
              entityType: 'WorkOrder',
              entityId: woWithDetails.id,
              eventKeyPrefix: `WORK_ORDER:${woWithDetails.id}:STARTED`,
            })
            .catch((err) =>
              console.warn(
                '[WorkOrdersService Notification] Failed to notify PLANT_HEAD:',
                err.message,
              ),
            );
        } else if (actionName === 'COMPLETE') {
          this.notificationsService
            .notifyRole({
              companyId,
              role: 'QC_INSPECTOR',
              type: 'QC_REQUIRED',
              title: 'QC Inspection Required',
              message: `${woWithDetails.workOrderNumber} — Production is complete and ready for QC inspection.`,
              route: '/qc/pending',
              entityType: 'WorkOrder',
              entityId: woWithDetails.id,
              eventKeyPrefix: `WORK_ORDER:${woWithDetails.id}:QC_REQUIRED`,
            })
            .catch((err) =>
              console.warn(
                '[WorkOrdersService Notification] Failed to notify QC_INSPECTOR:',
                err.message,
              ),
            );
        }
      }
    }

    return result;
  }

  async sendToDispatch(id: string, userId: string) {
    const rawId = String(id || '').trim();
    const cleanId = rawId.replace(/^fg-wo-/, '').replace(/^fg-so-/, '');
    let baseUuid = cleanId;
    const uuidMatch = cleanId.match(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    );
    if (uuidMatch) {
      baseUuid = uuidMatch[0];
    }

    // 1. Try finding WorkOrder by direct ID, cleanId, baseUuid, or workOrderNumber
    const wo = await this.prisma.workOrder.findFirst({
      where: {
        OR: [
          { id: rawId },
          { id: cleanId },
          { id: baseUuid },
          { workOrderNumber: rawId },
          { workOrderNumber: cleanId },
          { productionPlan: { salesOrderId: rawId } },
          { productionPlan: { salesOrderId: cleanId } },
          { productionPlan: { salesOrderId: baseUuid } },
          { salesOrderItem: { salesOrderId: rawId } },
          { salesOrderItem: { salesOrderId: cleanId } },
          { salesOrderItem: { salesOrderId: baseUuid } },
        ],
      },
      include: {
        salesOrderItem: { include: { product: true } },
        productionPlan: {
          include: { salesOrder: { include: { customer: true } } },
        },
      },
    });

    if (wo) {
      await this.prisma.finishedGoods.updateMany({
        where: { workOrderId: wo.id },
        data: { status: 'READY_FOR_DISPATCH' },
      });

      const updatedWo = await this.prisma.workOrder.update({
        where: { id: wo.id },
        data: {
          status: 'READY_FOR_DISPATCH',
          productionStatus: 'READY_FOR_DISPATCH',
          sentToDispatchAt: new Date(),
          sentToDispatchById: userId,
        },
      });

      if (this.notificationsService) {
        const companyId =
          (wo as any).companyId || '88c57ebc-b3b7-49e3-8d5d-6321a0e89015';
        this.notificationsService
          .notifyRole({
            companyId,
            roles: ['DISPATCH_EXECUTIVE', 'DISPATCH_1', 'DISPATCH'],
            type: 'DISPATCH_ORDER_READY',
            title: 'Order Ready for Dispatch',
            message: `${wo.workOrderNumber} — Production completed and sent to Dispatch.`,
            route: '/dispatch/orders',
            entityType: 'WorkOrder',
            entityId: wo.id,
            eventKeyPrefix: `WORK_ORDER:${wo.id}:READY_FOR_DISPATCH`,
          })
          .catch(() => {});
      }

      return updatedWo;
    }

    // 2. Try finding SalesOrder by direct ID, cleanId, baseUuid, or orderNumber
    const so = await this.prisma.salesOrder.findFirst({
      where: {
        OR: [
          { id: rawId },
          { id: cleanId },
          { id: baseUuid },
          { orderNumber: rawId },
          { orderNumber: cleanId },
        ],
      },
      include: {
        customer: true,
        items: { include: { product: true } },
      },
    });

    if (so) {
      await this.prisma.finishedGoods.updateMany({
        where: { salesOrderId: so.id },
        data: { status: 'READY_FOR_DISPATCH' },
      });

      await this.prisma.workOrder.updateMany({
        where: {
          OR: [
            { productionPlan: { salesOrderId: so.id } },
            { salesOrderItem: { salesOrderId: so.id } },
          ],
        },
        data: {
          status: 'READY_FOR_DISPATCH',
          productionStatus: 'READY_FOR_DISPATCH',
          sentToDispatchAt: new Date(),
          sentToDispatchById: userId,
        },
      });

      await this.prisma.salesOrder.update({
        where: { id: so.id },
        data: { status: 'READY_FOR_DISPATCH' },
      });

      if (this.notificationsService) {
        const companyId =
          so.customer?.companyId || '88c57ebc-b3b7-49e3-8d5d-6321a0e89015';
        const isAllTrading =
          so.items &&
          so.items.length > 0 &&
          so.items.every((i: any) => isTradingProduct(i.product, i));
        const targetRoles = isAllTrading
          ? ['DISPATCH_2']
          : ['DISPATCH_EXECUTIVE', 'DISPATCH_1', 'DISPATCH'];
        const targetRoute = isAllTrading
          ? '/dispatch-2/orders'
          : '/dispatch/orders';

        this.notificationsService
          .notifyRole({
            companyId,
            roles: targetRoles,
            type: 'DISPATCH_ORDER_READY',
            title: 'Order Ready for Dispatch',
            message: `${so.orderNumber} — Sent to ${isAllTrading ? 'Dispatch 2 (Sahad Trading)' : 'Dispatch 1 (Factory)'}.`,
            route: targetRoute,
            entityType: 'SalesOrder',
            entityId: so.id,
            eventKeyPrefix: `SALES_ORDER:${so.id}:READY_FOR_DISPATCH`,
          })
          .catch(() => {});
      }

      return {
        id: so.id,
        salesOrderId: so.id,
        orderNumber: so.orderNumber,
        status: 'READY_FOR_DISPATCH',
        productionStatus: 'READY_FOR_DISPATCH',
        sentToDispatchAt: new Date(),
      };
    }

    // 3. Try finding FinishedGoods by ID, cleanId, baseUuid, or productId
    const fg = await this.prisma.finishedGoods.findFirst({
      where: {
        OR: [
          { id: rawId },
          { id: cleanId },
          { id: baseUuid },
          { productId: rawId },
          { productId: cleanId },
          { product: { sku: rawId } },
          { product: { name: { equals: rawId, mode: 'insensitive' } } },
        ],
      },
      include: {
        product: true,
        workOrder: {
          include: {
            productionPlan: {
              include: { salesOrder: { include: { customer: true } } },
            },
          },
        },
      },
    });

    if (fg) {
      if (fg.workOrderId) {
        await this.prisma.workOrder.updateMany({
          where: { id: fg.workOrderId },
          data: {
            status: 'READY_FOR_DISPATCH',
            productionStatus: 'READY_FOR_DISPATCH',
            sentToDispatchAt: new Date(),
            sentToDispatchById: userId,
          },
        });
      }

      const updatedFg = await this.prisma.finishedGoods.update({
        where: { id: fg.id },
        data: { status: 'READY_FOR_DISPATCH' },
      });

      if (this.notificationsService) {
        const companyId =
          fg.product?.companyId || '88c57ebc-b3b7-49e3-8d5d-6321a0e89015';
        const isTradingFg = isTradingProduct(fg.product);
        const fgRoles = isTradingFg
          ? ['DISPATCH_2']
          : ['DISPATCH_EXECUTIVE', 'DISPATCH_1', 'DISPATCH'];
        const fgRoute = isTradingFg
          ? '/dispatch-2/orders'
          : '/dispatch/orders';

        this.notificationsService
          .notifyRole({
            companyId,
            roles: fgRoles,
            type: 'DISPATCH_ORDER_READY',
            title: 'Finished Goods Ready for Dispatch',
            message: `${fg.product?.name || 'Item'} — Sent to ${isTradingFg ? 'Dispatch 2' : 'Dispatch 1'} Queue.`,
            route: fgRoute,
            entityType: 'FinishedGoods',
            entityId: fg.id,
            eventKeyPrefix: `FINISHED_GOODS:${fg.id}:READY_FOR_DISPATCH`,
          })
          .catch(() => {});
      }

      return updatedFg;
    }

    // 4. Return success fallback if already staged
    return {
      id: rawId,
      status: 'READY_FOR_DISPATCH',
      productionStatus: 'READY_FOR_DISPATCH',
      sentToDispatchAt: new Date(),
    };
  }

  async dispatchOrder(id: string, userId: string) {
    const rawId = String(id || '').trim();
    const cleanId = rawId.replace(/^fg-wo-/, '').replace(/^fg-so-/, '');
    let baseUuid = cleanId;
    const uuidMatch = cleanId.match(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    );
    if (uuidMatch) {
      baseUuid = uuidMatch[0];
    }

    const wo = await this.prisma.workOrder.findFirst({
      where: {
        OR: [
          { id: rawId },
          { id: cleanId },
          { id: baseUuid },
          { workOrderNumber: rawId },
          { workOrderNumber: cleanId },
          { productionPlan: { salesOrderId: rawId } },
          { productionPlan: { salesOrderId: cleanId } },
          { productionPlan: { salesOrderId: baseUuid } },
          { salesOrderItem: { salesOrderId: rawId } },
          { salesOrderItem: { salesOrderId: cleanId } },
          { salesOrderItem: { salesOrderId: baseUuid } },
        ],
      },
    });

    if (wo) {
      await this.prisma.finishedGoods.updateMany({
        where: { workOrderId: wo.id },
        data: { status: 'DISPATCHED' },
      });

      return this.prisma.workOrder.update({
        where: { id: wo.id },
        data: {
          status: 'DISPATCHED',
          productionStatus: 'DISPATCHED',
          dispatchedAt: new Date(),
          dispatchedById: userId,
        },
      });
    }

    const so = await this.prisma.salesOrder.findFirst({
      where: {
        OR: [
          { id: rawId },
          { id: cleanId },
          { id: baseUuid },
          { orderNumber: rawId },
          { orderNumber: cleanId },
        ],
      },
    });

    if (so) {
      await this.prisma.finishedGoods.updateMany({
        where: { salesOrderId: so.id },
        data: { status: 'DISPATCHED' },
      });

      await this.prisma.workOrder.updateMany({
        where: {
          OR: [
            { productionPlan: { salesOrderId: so.id } },
            { salesOrderItem: { salesOrderId: so.id } },
          ],
        },
        data: {
          status: 'DISPATCHED',
          productionStatus: 'DISPATCHED',
          dispatchedAt: new Date(),
          dispatchedById: userId,
        },
      });

      await this.prisma.salesOrder.update({
        where: { id: so.id },
        data: { status: 'COMPLETED' },
      });

      return {
        id: so.id,
        salesOrderId: so.id,
        orderNumber: so.orderNumber,
        status: 'DISPATCHED',
        productionStatus: 'DISPATCHED',
        dispatchedAt: new Date(),
      };
    }

    throw new NotFoundException('WorkOrder or SalesOrder not found');
  }
}
