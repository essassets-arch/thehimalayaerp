import { PrismaService } from '../../database/prisma.service';
import { isPlantHeadManufacturingOrder } from './plant-head-helpers';

export async function computePlantHeadDailySummary(
  prisma: PrismaService,
  companyId: string,
  dateStr?: string,
  currentUser?: any,
) {
    // ── Timezone Aware Date Boundaries (Asia/Kolkata UTC+5:30) ──
    const now = new Date();
    let targetDate = new Date();

    if (dateStr === 'yesterday') {
      targetDate.setDate(targetDate.getDate() - 1);
    } else if (dateStr && dateStr !== 'today') {
      const parts = dateStr.split('-');
      if (parts.length === 3) {
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const day = parseInt(parts[2], 10);
        if (!isNaN(year) && !isNaN(month) && !isNaN(day)) {
          targetDate = new Date(year, month, day);
        }
      } else {
        const parsed = new Date(dateStr);
        if (!isNaN(parsed.getTime())) targetDate = parsed;
      }
    }

    const yyyy = targetDate.getFullYear();
    const mm = targetDate.getMonth();
    const dd = targetDate.getDate();

    // Start & End of Target Date in UTC for Asia/Kolkata (00:00:00 IST to 23:59:59.999 IST)
    const todayStart = new Date(
      Date.UTC(yyyy, mm, dd, 0, 0, 0) - 5.5 * 60 * 60 * 1000,
    );
    const todayEnd = new Date(
      Date.UTC(yyyy, mm, dd, 23, 59, 59, 999) - 5.5 * 60 * 60 * 1000,
    );

    // Previous Day boundaries (for comparison)
    const prevDate = new Date(targetDate);
    prevDate.setDate(prevDate.getDate() - 1);
    const pYyyy = prevDate.getFullYear();
    const pMm = prevDate.getMonth();
    const pDd = prevDate.getDate();

    const yesterdayStart = new Date(
      Date.UTC(pYyyy, pMm, pDd, 0, 0, 0) - 5.5 * 60 * 60 * 1000,
    );
    const yesterdayEnd = new Date(
      Date.UTC(pYyyy, pMm, pDd, 23, 59, 59, 999) - 5.5 * 60 * 60 * 1000,
    );

    const companyFilter = companyId ? { companyId } : {};
    const salesCompanyFilter = companyId ? { customer: { companyId } } : {};

    // ── 0. Dynamic Plant Head Identity ──
    let plantHeadName = currentUser?.name || '';
    if (currentUser?.id && !plantHeadName) {
      const u = await prisma.user.findUnique({
        where: { id: currentUser.id },
        select: { name: true },
      });
      if (u?.name) plantHeadName = u.name;
    }
    if (!plantHeadName) {
      const phUser = await prisma.user.findFirst({
        where: {
          ...(companyId ? { companyId } : {}),
          role: {
            name: { in: ['PLANT_HEAD', 'ADMIN', 'SUPER_ADMIN'] },
          },
        },
        select: { name: true },
      });
      plantHeadName = phUser?.name || 'Authorized Plant Head';
    }

    // ── 1. Fetch Sales Orders (Incoming & Production Planning) ──
    const allSalesOrders = await prisma.salesOrder.findMany({
      where: { ...salesCompanyFilter, deletedAt: null },
      include: {
        customer: true,
        items: { include: { product: true } },
        workflowState: true,
        productionPlans: {
          include: { workOrders: true },
        },
        dispatches: {
          include: { items: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const targetDateOrders = allSalesOrders.filter(
      (o) =>
        isPlantHeadManufacturingOrder(o) &&
        o.createdAt >= todayStart &&
        o.createdAt <= todayEnd,
    );
    const receivedToday = targetDateOrders.length;
    const receivedYesterday = allSalesOrders.filter(
      (o) =>
        isPlantHeadManufacturingOrder(o) &&
        o.createdAt >= yesterdayStart &&
        o.createdAt <= yesterdayEnd,
    ).length;

    // Awaiting Acceptance: Exact logic matching Incoming Confirmed Orders Board (Pending Acceptance tab)
    const awaitingPlantHeadOrders = allSalesOrders.filter((o) => {
      if (!isPlantHeadManufacturingOrder(o)) return false;
      const st = (o.status || '').toUpperCase();
      const wf = (o.workflowState?.code || '').toUpperCase();
      const isAccepted =
        ['PLANT_APPROVED', 'READY_FOR_PRODUCTION', 'IN_PRODUCTION', 'COMPLETED', 'READY_FOR_DISPATCH', 'DELIVERED'].includes(st) ||
        ['PLANT_APPROVED', 'READY_FOR_PRODUCTION', 'IN_PRODUCTION', 'COMPLETED', 'READY_FOR_DISPATCH', 'DELIVERED'].includes(wf);
      const isTerminated =
        ['CANCELLED', 'REJECTED', 'CLOSED'].includes(st) ||
        ['CANCELLED', 'REJECTED', 'CLOSED'].includes(wf);
      const isSentToPlant =
        st === 'SENT_TO_PLANT_HEAD' ||
        wf === 'SENT_TO_PLANT_HEAD' ||
        st === 'PENDING_APPROVAL' ||
        st === 'SUBMITTED' ||
        (st === 'SENT_TO_PLANT' && !isAccepted) ||
        (wf === 'SENT_TO_PLANT' && !isAccepted);

      return !isAccepted && !isTerminated && isSentToPlant;
    });
    const awaitingPlantHead = awaitingPlantHeadOrders.length;

    const approvedToday = allSalesOrders.filter(
      (o) =>
        isPlantHeadManufacturingOrder(o) &&
        (o.status === 'PLANT_APPROVED' ||
          o.status === 'READY_FOR_PRODUCTION' ||
          o.status === 'IN_PRODUCTION') &&
        o.updatedAt >= todayStart &&
        o.updatedAt <= todayEnd,
    ).length;
    const rejectedToday = allSalesOrders.filter(
      (o) =>
        isPlantHeadManufacturingOrder(o) &&
        o.status === 'CANCELLED' &&
        o.updatedAt >= todayStart &&
        o.updatedAt <= todayEnd,
    ).length;

    const overdueOrders = allSalesOrders.filter((o) => {
      if (!isPlantHeadManufacturingOrder(o)) return false;
      if (!o.requestedDeliveryDate) return false;
      return (
        o.requestedDeliveryDate < todayEnd &&
        !['COMPLETED', 'READY_FOR_DISPATCH', 'CANCELLED', 'DELIVERED'].includes(o.status)
      );
    }).length;

    // Incoming Orders Table: Show orders currently awaiting Plant Head review first, plus target date received orders
    const incomingDisplayOrdersMap = new Map<string, any>();
    for (const o of awaitingPlantHeadOrders) incomingDisplayOrdersMap.set(o.id, o);
    for (const o of targetDateOrders) {
      if (!incomingDisplayOrdersMap.has(o.id)) incomingDisplayOrdersMap.set(o.id, o);
    }
    const incomingDisplayOrders = incomingDisplayOrdersMap.size > 0 
      ? Array.from(incomingDisplayOrdersMap.values()) 
      : allSalesOrders.slice(0, 10);

    const incomingOrdersTable = incomingDisplayOrders.slice(0, 50).map((o) => {
      const firstItem = o.items?.[0];
      const itemsCount = o.items?.length || 0;
      const prodName = firstItem
        ? itemsCount > 1
          ? `${firstItem.productNameSnapshot || firstItem.product?.name || 'Standard Product'} (+${itemsCount - 1} items)`
          : firstItem.productNameSnapshot ||
            firstItem.product?.name ||
            'Standard Product'
        : o.totalAmount
          ? 'Custom Assembly'
          : 'Standard Industrial Product';
      const totalQty =
        o.items?.reduce((s, it) => s + Number(it.orderedQuantity || 0), 0) ||
        (firstItem ? Number(firstItem.orderedQuantity || 1) : 1);
      const ageHours = Math.round(
        (now.getTime() - new Date(o.createdAt).getTime()) / (1000 * 60 * 60),
      );
      const isStillPending = awaitingPlantHeadOrders.some((ao) => ao.id === o.id);
      const displayStatus = isStillPending
        ? 'Pending Review'
        : o.status === 'PLANT_APPROVED'
          ? 'Plant Approved'
          : o.status;

      return {
        id: o.id,
        orderNo: o.orderNumber,
        customerName:
          o.customer?.companyName ||
          (o.customer as any)?.name ||
          'Authorized Client',
        productName: prodName,
        quantity: totalQty,
        status: displayStatus,
        targetDate: o.requestedDeliveryDate
          ? o.requestedDeliveryDate.toISOString().slice(0, 10)
          : 'N/A',
        age:
          ageHours > 24
            ? `${Math.floor(ageHours / 24)}d ${ageHours % 24}h`
            : `${ageHours}h`,
      };
    });

    // ── 2. Production Planning & Live FG Allocation ──
    const allProductionPlans = await prisma.productionPlan.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        salesOrder: {
          include: { customer: true, items: { include: { product: true } } },
        },
        workOrders: true,
      },
    });

    const plansCreatedToday = allProductionPlans.filter(
      (p) => p.createdAt >= todayStart && p.createdAt <= todayEnd,
    ).length;
    const plansCreatedYesterday = allProductionPlans.filter(
      (p) => p.createdAt >= yesterdayStart && p.createdAt <= yesterdayEnd,
    ).length;

    const scheduledPlans = allProductionPlans.filter(
      (p) =>
        p.status === 'APPROVED' ||
        p.status === 'RELEASED' ||
        p.status === 'IN_PROGRESS',
    ).length;
    const delayedPlans = allProductionPlans.filter(
      (p) =>
        p.plannedEndDate && p.plannedEndDate < now && p.status !== 'COMPLETED',
    ).length;

    // Live FG stock calculation
    const fgRecords = await prisma.finishedGoods.findMany({
      include: { product: true, salesOrder: true, workOrder: true },
    });

    const fgStockMap = new Map<string, { available: number; reserved: number }>();
    for (const fg of fgRecords) {
      if (!fg.productId) continue;
      const current = fgStockMap.get(fg.productId) || { available: 0, reserved: 0 };
      current.available += Number(fg.availableQuantity || 0);
      current.reserved += Number(fg.reservedQuantity || 0);
      fgStockMap.set(fg.productId, current);
    }

    const allOrderItems = allSalesOrders.flatMap((o) => o.items || []);
    const allOrderItemIds = allOrderItems.map((i) => i.id);

    const salesAllocations = allOrderItemIds.length > 0
      ? await prisma.salesOrderAllocation.findMany({
          where: { salesOrderItemId: { in: allOrderItemIds } },
        })
      : [];

    const itemAllocationMap = new Map<string, { reserved: number; production: number }>();
    for (const a of salesAllocations) {
      const current = itemAllocationMap.get(a.salesOrderItemId) || { reserved: 0, production: 0 };
      if (a.allocationType === 'FINISHED_GOODS_RESERVATION') {
        current.reserved += Number(a.reservedQuantity || 0);
      } else if (a.allocationType === 'PRODUCTION_REQUIRED') {
        current.production += Number(a.productionQuantity || 0);
      }
      itemAllocationMap.set(a.salesOrderItemId, current);
    }

    const itemDispatchMap = new Map<string, number>();
    for (const o of allSalesOrders) {
      for (const d of o.dispatches || []) {
        for (const it of d.items || []) {
          if (it.salesOrderItemId) {
            const prev = itemDispatchMap.get(it.salesOrderItemId) || 0;
            itemDispatchMap.set(it.salesOrderItemId, prev + Number(it.quantity || 0));
          }
        }
      }
    }

    // Pending Planning: Exact logic matching Production Planning Board (Pending Planning tab)
    const pendingPlanningOrders = allSalesOrders.filter((o) => {
      if (!isPlantHeadManufacturingOrder(o)) return false;
      const st = (o.status || '').toUpperCase();
      const wf = (o.workflowState?.code || '').toUpperCase();
      const isAccepted =
        st === 'PLANT_APPROVED' ||
        wf === 'PLANT_APPROVED' ||
        st === 'READY_FOR_PRODUCTION';
      const isTerminated =
        ['COMPLETED', 'DELIVERED', 'READY_FOR_DISPATCH', 'CANCELLED', 'CLOSED', 'REJECTED'].includes(st);

      if (!isAccepted || isTerminated) return false;

      // Check if order has active production plans / released work orders
      const hasActivePlans = (o.productionPlans || []).some(
        (p) =>
          ['APPROVED', 'RELEASED', 'IN_PROGRESS', 'COMPLETED'].includes(p.status) ||
          (p.workOrders && p.workOrders.length > 0)
      );
      if (hasActivePlans) return false;

      // Check item-level remaining unallocated quantities
      let hasUnplannedItems = false;
      for (const item of o.items || []) {
        const orderedQty = Number(item.orderedQuantity || 0);
        const alloc = itemAllocationMap.get(item.id) || { reserved: 0, production: 0 };
        const dispatchedQty = itemDispatchMap.get(item.id) || 0;
        const unallocated = Math.max(0, orderedQty - dispatchedQty - alloc.reserved - alloc.production);
        if (unallocated > 0) {
          hasUnplannedItems = true;
          break;
        }
      }

      return hasUnplannedItems || (o.productionPlans || []).length === 0;
    });

    const pendingPlanning = pendingPlanningOrders.length;

    let fgDirectFulfillmentCount = 0;
    let productionRequiredCount = 0;

    const planningTable = pendingPlanningOrders.slice(0, 50).map((o) => {
      const firstItem = o.items?.[0];
      const itemsCount = o.items?.length || 0;
      const prodName = firstItem
        ? itemsCount > 1
          ? `${firstItem.productNameSnapshot || firstItem.product?.name || 'Standard Product'} (+${itemsCount - 1} items)`
          : firstItem.productNameSnapshot ||
            firstItem.product?.name ||
            'Standard Product'
        : o.totalAmount
          ? 'Custom Assembly'
          : 'Standard Industrial Product';
      const ordered =
        o.items?.reduce(
          (sum, item) => sum + Number(item.orderedQuantity || 0),
          0,
        ) || (firstItem ? Number(firstItem.orderedQuantity || 1) : 1);

      let totalFgAvailable = 0;
      let totalReservedFg = 0;
      for (const item of o.items || []) {
        if (item.productId) {
          const fgInfo = fgStockMap.get(item.productId);
          if (fgInfo) totalFgAvailable += fgInfo.available;
        }
        const alloc = itemAllocationMap.get(item.id);
        if (alloc) totalReservedFg += alloc.reserved;
      }

      const produce = Math.max(0, ordered - totalReservedFg - totalFgAvailable);
      if (produce === 0) {
        fgDirectFulfillmentCount++;
      } else {
        productionRequiredCount++;
      }

      return {
        id: o.id,
        orderNo: o.orderNumber,
        customerName: o.customer?.companyName || (o.customer as any)?.name || 'Authorized Client',
        productName: prodName,
        ordered,
        fgAvailable: totalFgAvailable,
        reservedFg: totalReservedFg,
        produce,
        status: produce === 0 ? 'FG Ready (Direct Fulfillment)' : 'Production Required',
        canDirectFulfill: produce === 0,
      };
    });

    // ── 3. Production Status & Work Orders ──
    const allWorkOrders = await prisma.workOrder.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        salesOrderItem: { include: { product: true } },
        qcInspections: true,
      },
    });

    const woCreatedToday = allWorkOrders.filter(
      (w) => w.createdAt >= todayStart && w.createdAt <= todayEnd,
    ).length;

    const prodNotStarted = allWorkOrders.filter(
      (w) =>
        w.status === 'CREATED' ||
        w.status === 'MATERIAL_PENDING' ||
        w.status === 'READY',
    ).length;
    const prodRunning = allWorkOrders.filter(
      (w) =>
        w.status === 'STARTED' ||
        w.status === 'PARTIALLY_COMPLETED' ||
        (w.status as string) === 'IN_PROGRESS' ||
        w.productionStatus === 'IN_PRODUCTION',
    ).length;
    const completedToday = allWorkOrders.filter(
      (w) =>
        (w.status === 'COMPLETED' ||
          w.status === 'QC_APPROVED' ||
          w.status === 'READY_FOR_DISPATCH') &&
        w.updatedAt >= todayStart &&
        w.updatedAt <= todayEnd,
    ).length;
    const completedYesterday = allWorkOrders.filter(
      (w) =>
        (w.status === 'COMPLETED' ||
          w.status === 'QC_APPROVED' ||
          w.status === 'READY_FOR_DISPATCH') &&
        w.updatedAt >= yesterdayStart &&
        w.updatedAt <= yesterdayEnd,
    ).length;

    const prodDelayed = allWorkOrders.filter(
      (w) =>
        w.productionEndTime &&
        w.productionEndTime < now &&
        w.status !== 'COMPLETED',
    ).length;
    const pendingQuantity = allWorkOrders
      .filter(
        (w) =>
          w.status !== 'COMPLETED' &&
          w.status !== 'DISPATCHED' &&
          w.status !== 'CLOSED',
      )
      .reduce((acc, w) => acc + Number(w.quantity || 0), 0);

    // Workflow Pipeline Counts
    const pipelinePlanning = pendingPlanning;
    const pipelineWoCreated = allWorkOrders.filter(
      (w) => w.status === 'CREATED',
    ).length;
    const pipelineRunning = prodRunning;
    const pipelineCompleted = allWorkOrders.filter(
      (w) => w.status === 'COMPLETED',
    ).length;
    const pipelineQcPending = allWorkOrders.filter(
      (w) => w.status === 'QC_PENDING' || w.productionStatus === 'QC_PENDING',
    ).length;
    const pipelineQcApproved = allWorkOrders.filter(
      (w) => w.status === 'QC_APPROVED',
    ).length;
    const pipelineFg = await prisma.finishedGoods.count();

    // ── 4. Raw Material Inventory & Live Stock Tracking ──
    const dbRawMaterials = await prisma.rawMaterial.findMany({
      where: companyId ? { companyId, isActive: true } : { isActive: true },
      orderBy: { sku: 'asc' },
    });

    const stockLevels = await prisma.inventoryTransaction.groupBy({
      by: ['productId', 'rawMaterialId', 'type'],
      _sum: { quantity: true },
      where: companyId ? { companyId } : {},
    });

    const stockMap = new Map<string, number>();
    for (const row of stockLevels) {
      const targetId = row.productId || row.rawMaterialId;
      if (!targetId) continue;
      const current = stockMap.get(targetId) || 0;
      const qty = Number(row._sum.quantity || 0);
      const typeUpper = (row.type || '').toUpperCase().trim();
      if (
        [
          'IN',
          'PURCHASE_RECEIPT',
          'OPENING_STOCK',
          'QUICK_STOCK_IN',
          'STOCK IN',
          'STOCK_IN',
          'PURCHASE_DELIVERY',
        ].includes(typeUpper)
      ) {
        stockMap.set(targetId, current + qty);
      } else if (
        ['OUT', 'QUICK_STOCK_OUT', 'STOCK OUT', 'STOCK_OUT'].includes(typeUpper)
      ) {
        stockMap.set(targetId, current - qty);
      } else if (typeUpper === 'ADJUSTMENT') {
        stockMap.set(targetId, current + qty);
      }
    }

    const rawProducts = dbRawMaterials.map((rm) => {
      const stock = stockMap.get(rm.id) ?? 0;
      const min = Number(rm.minimumStock || 0);
      const isOutOfStock = stock <= 0;
      const isLowStock = stock > 0 && (min > 0 ? stock <= min : stock <= 20);
      return {
        id: rm.id,
        code: rm.sku || rm.publicId || rm.id.substring(0, 8),
        materialName: rm.name,
        available: stock,
        minimum: min || 20,
        status: isOutOfStock
          ? 'Out of Stock'
          : isLowStock
            ? 'Low Stock'
            : 'In Stock',
      };
    });

    const totalMaterials = rawProducts.length;
    const inStock = rawProducts.filter((p) => p.status === 'In Stock').length;
    const lowStock = rawProducts.filter((p) => p.status === 'Low Stock').length;
    const outOfStock = rawProducts.filter(
      (p) => p.status === 'Out of Stock',
    ).length;
    const belowMin = lowStock + outOfStock;
    const matReceivedToday = await prisma.goodsReceiptNote.count({
      where: {
        ...companyFilter,
        createdAt: { gte: todayStart, lte: todayEnd },
      },
    });

    const criticalStockTable = rawProducts.filter(
      (p) => p.status === 'Out of Stock' || p.status === 'Low Stock',
    );

    // ── 5. Material Requests with Real Inventory Stock ──
    const allMaterialRequests = await prisma.materialRequest.findMany({
      where: companyFilter,
      include: { requestedBy: true, items: { include: { product: true } } },
      orderBy: { createdAt: 'desc' },
    });

    const mrCreatedToday = allMaterialRequests.filter(
      (m) => m.createdAt >= todayStart && m.createdAt <= todayEnd,
    ).length;
    const mrCreatedYesterday = allMaterialRequests.filter(
      (m) => m.createdAt >= yesterdayStart && m.createdAt <= yesterdayEnd,
    ).length;

    const mrPendingApproval = allMaterialRequests.filter(
      (m) =>
        m.status === 'PENDING_PLANT_HEAD_APPROVAL' || m.status === 'PENDING',
    ).length;
    const mrApprovedToday = allMaterialRequests.filter(
      (m) =>
        m.status === 'APPROVED' &&
        m.updatedAt >= todayStart &&
        m.updatedAt <= todayEnd,
    ).length;
    const mrRejectedToday = allMaterialRequests.filter(
      (m) =>
        m.status === 'REJECTED' &&
        m.updatedAt >= todayStart &&
        m.updatedAt <= todayEnd,
    ).length;
    const mrPendingIssue = allMaterialRequests.filter(
      (m) => m.status === 'APPROVED' || m.status === 'PARTIALLY_ISSUED',
    ).length;

    const materialRequestsTable = allMaterialRequests.slice(0, 50).map((m) => {
      const firstItem = m.items?.[0];
      const matName = firstItem?.product?.name || 'Raw Material Item';
      const requested = firstItem ? Number(firstItem.quantity || 0) : 0;
      const realAvailable = firstItem?.productId
        ? (stockMap.get(firstItem.productId) ?? 0)
        : 0;
      const isShortage = requested > realAvailable;
      const shortageQty = isShortage ? requested - realAvailable : 0;
      const ageHours = Math.round(
        (now.getTime() - new Date(m.createdAt).getTime()) / (1000 * 60 * 60),
      );
      return {
        id: m.id,
        mrNo: m.publicId || m.id.substring(0, 8),
        workOrderNo: m.workOrderNo || 'N/A',
        materialName: matName,
        requested,
        available: Math.max(0, realAvailable),
        shortageQty,
        status: isShortage ? 'SHORTAGE' : m.status,
        isShortage,
        age:
          ageHours > 24
            ? `${Math.floor(ageHours / 24)}d ${ageHours % 24}h`
            : `${ageHours}h`,
      };
    });

    const mrMaterialShortage = materialRequestsTable.filter((m) => m.isShortage).length;
    const matConsumedToday = mrApprovedToday;

    // ── 6. Indent Approvals ──
    const allIndents = await prisma.purchaseIndent.findMany({
      where: companyFilter,
      include: { requestedBy: true, items: { include: { product: true } } },
      orderBy: { createdAt: 'desc' },
    });

    const indentNewToday = allIndents.filter(
      (i) => i.createdAt >= todayStart && i.createdAt <= todayEnd,
    ).length;
    const indentPendingPlantHead = allIndents.filter(
      (i) =>
        i.status === 'PENDING_PLANT_HEAD_APPROVAL' || i.status === 'PENDING',
    ).length;
    const indentApprovedToday = allIndents.filter(
      (i) =>
        (i.status === 'INDENT_APPROVED' || i.status === 'APPROVED') &&
        i.updatedAt >= todayStart &&
        i.updatedAt <= todayEnd,
    ).length;
    const indentRejected = allIndents.filter(
      (i) => i.status === 'PLANT_HEAD_REJECTED' || i.status === 'REJECTED',
    ).length;
    const indentProcurementPending = allIndents.filter(
      (i) => i.status === 'INDENT_APPROVED' || i.status === 'APPROVED',
    ).length;
    const indentPoCreated = allIndents.filter(
      (i) => i.status === 'PO_CREATED',
    ).length;

    const indentsTable = allIndents.slice(0, 50).map((i) => {
      const firstItem = i.items?.[0];
      const matName = firstItem?.product?.name || 'Material Item';
      const qty = firstItem ? Number(firstItem.quantity || 0) : 0;
      const ageHours = Math.round(
        (now.getTime() - new Date(i.createdAt).getTime()) / (1000 * 60 * 60),
      );
      return {
        id: i.id,
        indentNo: i.publicId || i.id.substring(0, 8),
        materialName: matName,
        quantity: qty,
        requestedBy: i.requestedBy?.name || 'Store User',
        currentStage: i.status,
        age:
          ageHours > 24
            ? `${Math.floor(ageHours / 24)}d ${ageHours % 24}h`
            : `${ageHours}h`,
      };
    });

    // ── 7. Finished Goods (Identical math source to /plant-head/finished-goods) ──
    const totalFgProducts =
      fgRecords.length > 0
        ? fgRecords.length
        : rawProducts.filter((p) => (p as any).productType === 'MANUFACTURING')
            .length;
    const availableFgQty = fgRecords.reduce(
      (s, f) => s + Number(f.availableQuantity || f.quantity || 0),
      0,
    );
    const reservedFgQty = fgRecords
      .filter((f) => f.salesOrderId)
      .reduce((s, f) => s + Number(f.quantity || 0), 0);
    const producedFgToday = completedToday;
    const readyForDispatchFg = allSalesOrders.filter(
      (o) => o.status === 'READY_FOR_DISPATCH',
    ).length;
    const dispatchedFgToday = await prisma.dispatch.count({
      where: {
        status: 'DISPATCHED',
        updatedAt: { gte: todayStart, lte: todayEnd },
      },
    });

    const fgTable = fgRecords.slice(0, 50).map((f) => ({
      id: f.id,
      productName: f.product?.name || 'Finished Product',
      available: Number(f.availableQuantity || 0),
      reserved: Number(f.quantity || 0) - Number(f.availableQuantity || 0),
      producedToday: f.receivedAt >= todayStart ? Number(f.quantity || 0) : 0,
      dispatchToday: f.status === 'DISPATCHED' ? Number(f.quantity || 0) : 0,
    }));

    // ── 8. Quality Control (QC Summary) ──
    const qcInspections = await prisma.qCInspection.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        workOrder: {
          include: { salesOrderItem: { include: { product: true } } },
        },
      },
    });

    const qcPending = qcInspections.filter(
      (q) => q.status === 'PENDING',
    ).length;
    const inspectedToday = qcInspections.filter(
      (q) => q.createdAt >= todayStart && q.createdAt <= todayEnd,
    ).length;
    const qcApprovedToday = qcInspections.filter(
      (q) =>
        (q.status === 'APPROVED' || q.status === 'PASSED') &&
        q.createdAt >= todayStart &&
        q.createdAt <= todayEnd,
    ).length;
    const qcFailedToday = qcInspections.filter(
      (q) =>
        (q.status === 'FAILED' || q.status === 'REWORK') &&
        q.createdAt >= todayStart &&
        q.createdAt <= todayEnd,
    ).length;
    const qcFailedYesterday = qcInspections.filter(
      (q) =>
        (q.status === 'FAILED' || q.status === 'REWORK') &&
        q.createdAt >= yesterdayStart &&
        q.createdAt <= yesterdayEnd,
    ).length;

    const qcRework = qcInspections.filter((q) => q.status === 'REWORK').length;
    const qcReTest = qcInspections.filter((q) => (q.status as string) === 'RE_TEST').length;
    const qcScrapPending = qcInspections.filter(
      (q) => q.status === 'FAILED',
    ).length;
    const qcDecisionPending = qcPending + qcScrapPending;

    const qcFailureTable = qcInspections
      .filter((q) => q.status === 'FAILED' || q.status === 'REWORK')
      .slice(0, 50)
      .map((q) => ({
        id: q.id,
        workOrderNo: q.workOrder?.workOrderNumber || 'WO-N/A',
        productName:
          q.workOrder?.salesOrderItem?.productNameSnapshot ||
          q.workOrder?.salesOrderItem?.product?.name ||
          'Product Item',
        batchNo: `BATCH-${q.id.substring(0, 6)}`,
        failedQty: Number(q.rejectedQuantity || 1),
        reason: q.remarks || q.notes || 'Dimensional deviation',
        decision: q.status,
      }));

    // ── 9. Dispatch Summary with Real Item Details & Accurate Delays ──
    const dispatches = await prisma.dispatch.findMany({
      where: companyId ? { salesOrder: { customer: { companyId } } } : {},
      orderBy: { createdAt: 'desc' },
      include: {
        salesOrder: {
          include: {
            customer: true,
            items: { include: { product: true } },
          },
        },
        items: {
          include: {
            salesOrderItem: { include: { product: true } },
          },
        },
      },
    });

    const dispatchReady = dispatches.filter(
      (d) =>
        d.status === 'READY_FOR_PICKUP' || d.status === 'DISPATCH_APPROVED',
    ).length;
    const dispatchCreatedToday = dispatches.filter(
      (d) => d.createdAt >= todayStart && d.createdAt <= todayEnd,
    ).length;
    const dispatchInTransit = dispatches.filter(
      (d) =>
        d.status === 'IN_TRANSIT' ||
        d.status === 'DISPATCHED' ||
        d.status === 'OUT_FOR_DELIVERY',
    ).length;
    const dispatchDeliveredToday = dispatches.filter(
      (d) =>
        d.status === 'DELIVERED' &&
        d.updatedAt >= todayStart &&
        d.updatedAt <= todayEnd,
    ).length;
    const dispatchCompletedYesterday = dispatches.filter(
      (d) =>
        d.status === 'DELIVERED' &&
        d.updatedAt >= yesterdayStart &&
        d.updatedAt <= yesterdayEnd,
    ).length;

    const dispatchRemaining = dispatches.filter(
      (d) => d.status !== 'DELIVERED' && d.status !== 'DISPATCH_CLOSED',
    ).length;

    const dispatchTable = dispatches.slice(0, 50).map((d) => {
      let prodName = 'Finished Consignment';
      if (d.items && d.items.length > 0) {
        const names = d.items
          .map((it) => it.salesOrderItem?.productNameSnapshot || it.salesOrderItem?.product?.name)
          .filter(Boolean);
        if (names.length > 0) {
          prodName = names.length > 1 ? `${names[0]} (+${names.length - 1} items)` : names[0];
        }
      } else if (d.salesOrder?.items && d.salesOrder.items.length > 0) {
        const names = d.salesOrder.items
          .map((it) => it.productNameSnapshot || it.product?.name)
          .filter(Boolean);
        if (names.length > 0) {
          prodName = names.length > 1 ? `${names[0]} (+${names.length - 1} items)` : names[0];
        }
      }

      const isDelayed =
        d.transitCondition === 'DELAYED' ||
        (d.eta && new Date(d.eta) < now && d.status !== 'DELIVERED' && d.status !== 'DISPATCH_CLOSED') ||
        (d.dispatchedAt && (now.getTime() - new Date(d.dispatchedAt).getTime()) > 3 * 24 * 3600 * 1000 && d.status !== 'DELIVERED');

      return {
        id: d.id,
        dispatchNo: d.dispatchNo || `DSP-${d.id.substring(0, 6)}`,
        orderNo: d.salesOrder?.orderNumber || 'SO-N/A',
        customerName: d.salesOrder?.customer?.companyName || 'Authorized Client',
        productName: prodName,
        quantity: Number(d.loadedQuantity || d.totalWeight || 1),
        dispatchStatus: isDelayed ? 'DELAYED' : d.status,
        isDelayed,
        vehicleNumber: d.vehicleNumber || '—',
        transporterName: d.transporterName || 'Self / Transport',
        targetDate: d.eta ? d.eta.toISOString().slice(0, 10) : 'Today',
      };
    });

    const dispatchDelayed = dispatchTable.filter((d) => d.isDelayed).length;

    // ── 9.1 Production Daily Floor Reports (Submitted via /production/daily-report) ──
    const prodDailyReports = await prisma.productionDailyReport.findMany({
      where: {
        ...companyFilter,
        OR: [
          { reportDate: { gte: todayStart, lte: todayEnd } },
          { createdAt: { gte: todayStart, lte: todayEnd } },
        ],
      },
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
        approvedBy: { select: { id: true, name: true, email: true } },
        items: {
          include: {
            product: { select: { id: true, name: true, sku: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const prodReportSubmittedCount = prodDailyReports.filter(
      (r) => r.status === 'SUBMITTED' || r.status === 'APPROVED',
    ).length;
    const prodReportTotalSets = prodDailyReports.reduce(
      (s, r) => s + Number(r.totalSets || 0),
      0,
    );
    const prodReportTotalCovers = prodDailyReports.reduce(
      (s, r) => s + Number(r.totalCovers || 0),
      0,
    );
    const prodReportTotalFrames = prodDailyReports.reduce(
      (s, r) => s + Number(r.totalFrames || 0),
      0,
    );
    const prodReportTotalWeight = prodDailyReports.reduce(
      (s, r) => s + Number(r.totalWeight || 0),
      0,
    );

    const productionReportsList = prodDailyReports.map((r) => ({
      id: r.id,
      reportNo: r.reportNo,
      reportDate: r.reportDate.toISOString().slice(0, 10),
      shift: r.shift || 'General Shift',
      supervisorName:
        r.supervisorName || r.createdBy?.name || 'Production Supervisor',
      status: r.status,
      totalSets: Number(r.totalSets || 0),
      totalCovers: Number(r.totalCovers || 0),
      totalFrames: Number(r.totalFrames || 0),
      totalWeight: Number(r.totalWeight || 0),
      itemsCount: r.items?.length || 0,
      submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
      items: r.items?.map((it) => ({
        id: it.id,
        productName: it.product?.name || it.customProductName || 'Product',
        size: it.size || '',
        type: it.type || '',
        coverQty: Number(it.coverQty || 0),
        frameQty: Number(it.frameQty || 0),
        setQty: Number(it.setQty || 0),
        totalWeight: Number(it.totalWeight || 0),
      })),
    }));

    // ── 9.2 Dispatch Daily Reports (Submitted via /dispatch/daily-report) ──
    const dispatchDailyReports = await prisma.dispatchDailyReport.findMany(
      {
        where: {
          ...companyFilter,
          OR: [
            { reportDate: { gte: todayStart, lte: todayEnd } },
            { createdAt: { gte: todayStart, lte: todayEnd } },
          ],
        },
        include: {
          createdBy: { select: { id: true, name: true, email: true } },
          items: {
            include: {
              product: { select: { id: true, name: true, sku: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      },
    );

    const dispatchReportSubmittedCount = dispatchDailyReports.filter(
      (r) => r.status === 'SUBMITTED' || r.status === 'APPROVED',
    ).length;
    const dispatchReportTotalSets = dispatchDailyReports.reduce(
      (s, r) => s + Number(r.totalSets || 0),
      0,
    );
    const dispatchReportTotalCovers = dispatchDailyReports.reduce(
      (s, r) => s + Number(r.totalCovers || 0),
      0,
    );
    const dispatchReportTotalFrames = dispatchDailyReports.reduce(
      (s, r) => s + Number(r.totalFrames || 0),
      0,
    );
    const dispatchReportTotalWeight = dispatchDailyReports.reduce(
      (s, r) => s + Number(r.totalWeight || 0),
      0,
    );

    const dispatchReportsList = dispatchDailyReports.map((r) => ({
      id: r.id,
      reportNo: r.reportNo,
      reportDate: r.reportDate.toISOString().slice(0, 10),
      shift: r.shift || 'General Shift',
      dispatchType:
        r.dispatchType === 'DISPATCH_2' ? 'Dispatch Unit 2' : 'Dispatch Unit 1',
      dispatchExecutive:
        r.dispatchExecutive || r.createdBy?.name || 'Dispatch Executive',
      status: r.status,
      totalSets: Number(r.totalSets || 0),
      totalCovers: Number(r.totalCovers || 0),
      totalFrames: Number(r.totalFrames || 0),
      totalWeight: Number(r.totalWeight || 0),
      itemsCount: r.items?.length || 0,
      submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
      items: r.items?.map((it) => ({
        id: it.id,
        productName: it.product?.name || it.customProductName || 'Product',
        size: it.size || '',
        type: it.type || '',
        coverQty: Number(it.coverQty || 0),
        frameQty: Number(it.frameQty || 0),
        setQty: Number(it.setQty || 0),
        totalWeight: Number(it.totalWeight || 0),
      })),
    }));

    // ── 10. Replacements & Returns ──
    const replacements = await prisma.replacementRequest.findMany({
      orderBy: { requestedAt: 'desc' },
    });
    const procReplacements =
      await prisma.procurementReplacementRequest.findMany({
        orderBy: { createdAt: 'desc' },
      });
    const allReplacementsCount = replacements.length + procReplacements.length;
    const replacementNew = replacements.filter(
      (r) => r.requestedAt >= todayStart && r.requestedAt <= todayEnd,
    ).length;
    const replacementPending = replacements.filter(
      (r) => r.status === 'REQUESTED' || r.status === 'UNDER_REVIEW',
    ).length;
    const replacementApproved = replacements.filter(
      (r) => r.status === 'APPROVED',
    ).length;

    const salesReturns = await prisma.salesReturn.findMany({
      orderBy: { requestedAt: 'desc' },
    });
    const vendorReturns = await prisma.vendorReturn.findMany({
      orderBy: { createdAt: 'desc' },
    });
    const returnsNew = salesReturns.filter(
      (r) => r.requestedAt >= todayStart && r.requestedAt <= todayEnd,
    ).length;
    const returnsPending = salesReturns.filter(
      (r) => r.status === 'REQUESTED' || r.status === 'UNDER_REVIEW',
    ).length;
    const returnsApproved = salesReturns.filter(
      (r) => r.status === 'APPROVED',
    ).length;

    // ── 11. Single Approval Inbox Summary ──
    const pendingLeaveApprovals = await prisma.leaveRequest.count({
      where: { status: 'PENDING_PLANT_HEAD' },
    });
    const approvalInbox = [
      {
        type: 'Incoming Orders',
        pending: awaitingPlantHead,
        link: '/plant-head/incoming-orders',
      },
      {
        type: 'Material Requests',
        pending: mrPendingApproval,
        link: '/plant-head/material-approvals',
      },
      {
        type: 'Purchase Indents',
        pending: indentPendingPlantHead,
        link: '/plant-head/indent-approvals',
      },
      {
        type: 'QC Failures',
        pending: qcDecisionPending,
        link: '/plant-head/qc-failures',
      },
      {
        type: 'Replacements',
        pending: replacementPending,
        link: '/plant-head/replacements',
      },
      { type: 'Returns', pending: returnsPending, link: '/plant-head/returns' },
      {
        type: 'Leave Requests',
        pending: pendingLeaveApprovals,
        link: '/plant-head/leave-approvals',
      },
    ];
    const totalPendingApprovals = approvalInbox.reduce(
      (s, i) => s + i.pending,
      0,
    );

    // ── 12. Attention Required Prioritized Issues Table ──
    const attentionRequired: any[] = [];

    // 1. Sales Order Overdue Issues
    const overdueList = allSalesOrders.filter(
      (o) =>
        o.requestedDeliveryDate &&
        o.requestedDeliveryDate < todayEnd &&
        !['COMPLETED', 'READY_FOR_DISPATCH', 'CANCELLED', 'DELIVERED'].includes(o.status),
    );
    for (const o of overdueList.slice(0, 5)) {
      const ageHours = Math.round(
        (now.getTime() - new Date(o.requestedDeliveryDate!).getTime()) / (1000 * 3600),
      );
      attentionRequired.push({
        priority: 'CRITICAL',
        type: 'Sales Order Overdue',
        materialCode: o.orderNumber,
        reference: o.orderNumber,
        problem: `Sales Order ${o.orderNumber} target delivery date expired (${o.requestedDeliveryDate?.toISOString().slice(0, 10)})`,
        age: ageHours > 24 ? `${Math.floor(ageHours / 24)}d overdue` : `${ageHours}h overdue`,
        actionLink: '/plant-head/incoming-orders',
      });
    }

    // 2. Material Shortages on Production Floor
    const shortageRequests = materialRequestsTable.filter((m) => m.isShortage);
    for (const m of shortageRequests.slice(0, 5)) {
      attentionRequired.push({
        priority: 'CRITICAL',
        type: 'Material Shortage',
        materialCode: m.mrNo,
        reference: m.mrNo,
        problem: `Shortage of ${m.shortageQty} units of ${m.materialName} for ${m.workOrderNo}`,
        age: m.age || 'Active',
        actionLink: '/plant-head/material-approvals',
      });
    }

    // 3. Delayed Dispatches (Real delays only!)
    const delayedDispatches = dispatchTable.filter((d) => d.isDelayed);
    for (const d of delayedDispatches.slice(0, 5)) {
      attentionRequired.push({
        priority: 'CRITICAL',
        type: 'Delayed Dispatch',
        materialCode: d.dispatchNo,
        reference: d.orderNo,
        problem: `Consignment ${d.dispatchNo} for Order ${d.orderNo} delayed in transit`,
        age: 'Action Required',
        actionLink: '/plant-head/dispatch-analytics',
      });
    }

    // 4. QC Failures Awaiting Decision
    for (const q of qcFailureTable.slice(0, 5)) {
      attentionRequired.push({
        priority: 'HIGH',
        type: 'QC Failure',
        materialCode: q.workOrderNo,
        reference: q.batchNo,
        problem: `Batch ${q.batchNo} for ${q.productName} rejected: ${q.reason}`,
        age: 'Awaiting Decision',
        actionLink: '/plant-head/qc-failures',
      });
    }

    // 5. Critical Raw Materials Out of Stock (individual items instead of 50 in 1 row)
    const outOfStockItems = rawProducts.filter((c) => c.status === 'Out of Stock');
    for (const item of outOfStockItems.slice(0, 5)) {
      attentionRequired.push({
        priority: 'HIGH',
        type: 'Raw Material Stockout',
        materialCode: item.code,
        reference: item.code,
        problem: `Material ${item.materialName} (${item.code}) completely out of stock in warehouse`,
        age: 'Zero Stock',
        actionLink: '/plant-head/raw-inventory',
      });
    }

    // 6. Purchase Indents Pending Sign-off
    const pendingIndents = indentsTable.filter(
      (i) =>
        i.currentStage === 'PENDING_PLANT_HEAD_APPROVAL' ||
        i.currentStage === 'PENDING',
    );
    for (const i of pendingIndents.slice(0, 5)) {
      attentionRequired.push({
        priority: 'WARNING',
        type: 'Purchase Indent',
        materialCode: i.indentNo,
        reference: i.indentNo,
        problem: `Purchase Indent ${i.indentNo} for ${i.materialName} (${i.quantity} units) awaiting sign-off`,
        age: i.age || '> 12 Hours',
        actionLink: '/plant-head/indent-approvals',
      });
    }

    const criticalAlertsCount = attentionRequired.filter((a) => a.priority === 'CRITICAL').length;

    // ── 13. Target Date Activity Timeline ──
    const workflowLogs = await prisma.workflowHistory.findMany({
      where: { createdAt: { gte: todayStart, lte: todayEnd } },
      orderBy: { createdAt: 'desc' },
      take: 12,
    });

    const auditLogs = await prisma.auditLog.findMany({
      where: { createdAt: { gte: todayStart, lte: todayEnd } },
      orderBy: { createdAt: 'desc' },
      take: 12,
    });

    let activityTimeline: any[] = [];
    if (workflowLogs.length > 0) {
      activityTimeline = workflowLogs.map((l) => ({
        id: l.id,
        time: new Date(l.createdAt).toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        description: `${l.entityType} ${l.entityId.substring(0, 8)} transition from ${l.fromStatus} to ${l.toStatus} (${l.action})`,
      }));
    } else if (auditLogs.length > 0) {
      activityTimeline = auditLogs.map((a) => ({
        id: a.id,
        time: new Date(a.createdAt).toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        description: `${a.action} performed on ${a.entityType} ${a.entityId.substring(0, 8)}`,
      }));
    } else {
      // Direct activity from target date records
      const targetDateActivities = [
        ...targetDateOrders.map((o) => ({
          id: `order-${o.id}`,
          time: new Date(o.createdAt).toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
          }),
          description: `Sales Order ${o.orderNumber} received from Sales (${o.customer?.companyName || 'Client'})`,
        })),
        ...allMaterialRequests.filter((m) => m.createdAt >= todayStart && m.createdAt <= todayEnd).map((m) => ({
          id: `mr-${m.id}`,
          time: new Date(m.createdAt).toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
          }),
          description: `Material Request ${m.publicId || m.id.substring(0, 8)} created for ${m.workOrderNo || 'Floor'}`,
        })),
        ...allWorkOrders.filter((w) => w.createdAt >= todayStart && w.createdAt <= todayEnd).map((w) => ({
          id: `wo-${w.id}`,
          time: new Date(w.createdAt).toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
          }),
          description: `Work Order ${w.workOrderNumber} status: ${w.status}`,
        })),
      ];
      activityTimeline = targetDateActivities.slice(0, 10);
    }

    // ── 14. Target Date vs Previous Day Comparison ──
    const comparison = [
      {
        kpi: 'Incoming Orders',
        today: receivedToday,
        yesterday: receivedYesterday,
        diff: receivedToday - receivedYesterday,
      },
      {
        kpi: 'Plans Created',
        today: plansCreatedToday,
        yesterday: plansCreatedYesterday,
        diff: plansCreatedToday - plansCreatedYesterday,
      },
      {
        kpi: 'Production Completed',
        today: completedToday,
        yesterday: completedYesterday,
        diff: completedToday - completedYesterday,
      },
      {
        kpi: 'Material Requests',
        today: mrCreatedToday,
        yesterday: mrCreatedYesterday,
        diff: mrCreatedToday - mrCreatedYesterday,
      },
      {
        kpi: 'QC Failures',
        today: qcFailedToday,
        yesterday: qcFailedYesterday,
        diff: qcFailedToday - qcFailedYesterday,
      },
      {
        kpi: 'Dispatch Delivered',
        today: dispatchDeliveredToday,
        yesterday: dispatchCompletedYesterday,
        diff: dispatchDeliveredToday - dispatchCompletedYesterday,
      },
    ];

    // ── 15. Automatic Daily Summary Narrative Text ──
    const formattedDateStr = targetDate.toLocaleDateString('en-IN', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    const summaryText = `For ${formattedDateStr}, the plant logged ${receivedToday} incoming orders, with ${awaitingPlantHead} orders awaiting Plant Head review. ${pendingPlanning} orders require production planning (${fgDirectFulfillmentCount} fulfillable directly from Finished Goods inventory). Active floor operations include ${prodRunning} running work orders and ${completedToday} completed today. Stores recorded ${mrPendingApproval} material requests pending approval with ${shortageRequests.length} stock shortages identified, and ${indentPendingPlantHead} purchase indents pending sign-off. QC reported ${qcDecisionPending} inspections requiring review, and ${dispatchReady} consignments are staged ready for dispatch.`;

    return {
      date: `${yyyy}-${String(mm + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`,
      formattedDate: formattedDateStr,
      lastUpdated: new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      plantHeadName,
      plantHeadDesignation: 'Plant Head',
      mainKpis: {
        incomingOrders: receivedToday,
        awaitingPlantHead,
        pendingPlanning,
        activeProduction: prodRunning,
        materialRequests: mrPendingApproval,
        materialShortages: shortageRequests.length,
        pendingIndents: indentPendingPlantHead,
        qcPending,
        readyDispatch: dispatchReady,
        criticalAlerts: criticalAlertsCount,
        totalAlerts: attentionRequired.length,
      },
      summaryText,
      attentionRequired,
      approvalInbox: {
        total: totalPendingApprovals,
        items: approvalInbox,
      },
      orders: {
        receivedToday,
        awaitingPlantHead,
        approvedToday,
        rejectedToday,
        pendingPlanning,
        overdueOrders,
        table: incomingOrdersTable,
      },
      planning: {
        pendingPlanning,
        plansCreatedToday,
        scheduledPlans,
        delayedPlans,
        fgDirectFulfillment: fgDirectFulfillmentCount,
        productionRequired: productionRequiredCount,
        table: planningTable,
      },
      production: {
        woCreatedToday,
        prodNotStarted,
        prodRunning,
        completedToday,
        prodDelayed,
        pendingQuantity,
        pipeline: {
          planning: pipelinePlanning,
          woCreated: pipelineWoCreated,
          running: pipelineRunning,
          completed: pipelineCompleted,
          qcPending: pipelineQcPending,
          qcApproved: pipelineQcApproved,
          fg: pipelineFg,
        },
      },
      materialRequests: {
        mrCreatedToday,
        mrPendingApproval,
        mrApprovedToday,
        mrRejectedToday,
        mrPendingIssue,
        mrMaterialShortage,
        table: materialRequestsTable,
      },
      indents: {
        indentNewToday,
        indentPendingPlantHead,
        indentApprovedToday,
        indentRejected,
        indentProcurementPending,
        indentPoCreated,
        table: indentsTable,
      },
      rawInventory: {
        totalMaterials,
        inStock,
        lowStock,
        outOfStock,
        belowMin,
        matReceivedToday,
        matConsumedToday,
        criticalTable: criticalStockTable,
      },
      finishedGoods: {
        totalFgProducts,
        availableFgQty,
        reservedFgQty,
        producedFgToday,
        readyForDispatchFg,
        dispatchedFgToday,
        table: fgTable,
      },
      qc: {
        qcPending,
        inspectedToday,
        qcApprovedToday,
        qcFailedToday,
        qcRework,
        qcReTest,
        qcScrapPending,
        qcDecisionPending,
        failureTable: qcFailureTable,
      },
      dispatch: {
        dispatchReady,
        dispatchCreatedToday,
        dispatchInTransit,
        dispatchDeliveredToday,
        dispatchRemaining,
        dispatchDelayed,
        table: dispatchTable,
      },
      replacements: {
        allReplacementsCount,
        replacementNew,
        replacementPending,
        replacementApproved,
      },
      returns: {
        returnsNew,
        returnsPending,
        returnsApproved,
      },
      productionDailyReports: {
        totalReports: prodDailyReports.length,
        submittedCount: prodReportSubmittedCount,
        totalSets: prodReportTotalSets,
        totalCovers: prodReportTotalCovers,
        totalFrames: prodReportTotalFrames,
        totalWeight: prodReportTotalWeight,
        list: productionReportsList,
      },
      dispatchDailyReports: {
        totalReports: dispatchDailyReports.length,
        submittedCount: dispatchReportSubmittedCount,
        totalSets: dispatchReportTotalSets,
        totalCovers: dispatchReportTotalCovers,
        totalFrames: dispatchReportTotalFrames,
        totalWeight: dispatchReportTotalWeight,
        list: dispatchReportsList,
      },
      activityTimeline,
      comparison,
    };
  }
