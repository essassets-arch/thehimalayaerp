import { PrismaService } from '../../database/prisma.service';

export async function computeSuperAdminInventoryAnalytics(
  prisma: PrismaService,
  query: any,
  companyId: string,
) {
    const toNumber = (val: any) => Number(val ?? 0);
    const now = new Date();
    const end = query?.to ? new Date(`${query.to}T23:59:59.999Z`) : now;
    const start = query?.from
      ? new Date(`${query.from}T00:00:00.000Z`)
      : new Date(end.getFullYear(), end.getMonth(), 1);
    const inRange = { gte: start, lte: end };

    const rawMaterialWhere: any = { companyId };
    if (query?.category && query.category !== 'All') {
      rawMaterialWhere.category = query.category;
    }
    if (query?.unit && query.unit !== 'All') {
      rawMaterialWhere.unit = query.unit;
    }
    if (query?.search) {
      const lower = String(query.search).trim();
      rawMaterialWhere.OR = [
        { name: { contains: lower, mode: 'insensitive' } },
        { sku: { contains: lower, mode: 'insensitive' } },
        { category: { contains: lower, mode: 'insensitive' } },
      ];
    }

    const inventoryTransactionWhere: any = {
      companyId,
      ...(query?.branchId && query.branchId !== 'All'
        ? { warehouse: { branchId: query.branchId } }
        : {}),
    };

    const [
      rawMaterials,
      allBranches,
      allTransactions,
      inRangeTransactions,
      purchaseIndents,
    ] = (await Promise.all([
      prisma.rawMaterial.findMany({
        where: rawMaterialWhere,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.branch.findMany({
        where: { companyId, deletedAt: null },
        select: { id: true, name: true },
      }),
      prisma.inventoryTransaction.findMany({
        where: inventoryTransactionWhere,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.inventoryTransaction.findMany({
        where: { ...inventoryTransactionWhere, createdAt: inRange },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.purchaseIndent
        .findMany({
          where: { companyId },
          include: { items: true },
          orderBy: { createdAt: 'desc' },
        })
        .catch(() => []),
    ])) as any[];

    const totalStockMap = new Map<string, number>();
    const lastInTxMap = new Map<string, Date>();
    const lastOutTxMap = new Map<string, Date>();
    const lastMovementMap = new Map<string, Date>();

    for (const tx of allTransactions) {
      const id = tx.rawMaterialId || tx.productId;
      if (!id) continue;

      const current = totalStockMap.get(id) || 0;
      const qty = toNumber(tx.quantity);
      const type = (tx.type || '').toUpperCase().trim();

      if (
        [
          'IN',
          'PURCHASE_RECEIPT',
          'OPENING_STOCK',
          'QUICK_STOCK_IN',
          'STOCK IN',
          'STOCK_IN',
        ].includes(type)
      ) {
        totalStockMap.set(id, current + qty);
        if (!lastInTxMap.has(id)) lastInTxMap.set(id, tx.createdAt);
      } else if (
        ['OUT', 'QUICK_STOCK_OUT', 'STOCK OUT', 'STOCK_OUT'].includes(type)
      ) {
        totalStockMap.set(id, current - qty);
        if (!lastOutTxMap.has(id)) lastOutTxMap.set(id, tx.createdAt);
      } else if (type === 'ADJUSTMENT') {
        totalStockMap.set(id, current + qty);
      }

      if (!lastMovementMap.has(id)) {
        lastMovementMap.set(id, tx.createdAt);
      }
    }

    const materialIndentMap = new Map<string, string>();
    for (const indent of purchaseIndents || []) {
      for (const item of indent.items || []) {
        if (item.productId && !materialIndentMap.has(item.productId)) {
          materialIndentMap.set(item.productId, indent.status || 'PENDING');
        }
      }
    }

    const totalMaterialsCount = rawMaterials.length;
    let totalStockQty = 0;
    let inStockCount = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let totalValuation = 0;
    let fastCount = 0;
    let slowCount = 0;
    let nonMovingCount = 0;

    const unitMap = new Map<
      string,
      { unit: string; materials: number; quantity: number }
    >();
    const categoryMap = new Map<
      string,
      {
        category: string;
        totalMaterials: number;
        inStock: number;
        lowStock: number;
        outOfStock: number;
        quantity: number;
        inventoryValue: number;
      }
    >();

    const processedMaterials = rawMaterials
      .map((m) => {
        const currentStock = totalStockMap.get(m.id) ?? 0;
        const minStock = toNumber(m.minimumStock);
        const unitCost = toNumber(m.unitPrice || m.effectiveCost || 0);
        const value = currentStock > 0 ? currentStock * unitCost : 0;
        totalValuation += value;
        totalStockQty += currentStock;

        const shortage = Math.max(minStock - currentStock, 0);

        let stockStatus: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
        if (currentStock <= 0) {
          stockStatus = 'OUT_OF_STOCK';
          outOfStockCount++;
        } else if (currentStock < minStock) {
          stockStatus = 'LOW_STOCK';
          lowStockCount++;
        } else {
          stockStatus = 'IN_STOCK';
          inStockCount++;
        }

        const lastTxDate = lastMovementMap.get(m.id);
        let daysSinceLastMovement: number | null = null;
        let movementStatus: 'FAST' | 'SLOW' | 'NON_MOVING';

        if (lastTxDate) {
          daysSinceLastMovement = Math.max(
            0,
            Math.floor((now.getTime() - lastTxDate.getTime()) / 86400000),
          );
          if (daysSinceLastMovement <= 30) {
            movementStatus = 'FAST';
            fastCount++;
          } else if (daysSinceLastMovement <= 180) {
            movementStatus = 'SLOW';
            slowCount++;
          } else {
            movementStatus = 'NON_MOVING';
            nonMovingCount++;
          }
        } else {
          movementStatus = 'NON_MOVING';
          nonMovingCount++;
        }

        if (query?.stockStatus && query.stockStatus !== 'All') {
          const queryStatus = query.stockStatus
            .toUpperCase()
            .replace(/\s+/g, '_');
          if (stockStatus !== queryStatus) return null;
        }
        if (query?.movementStatus && query.movementStatus !== 'All') {
          const queryMovement = query.movementStatus
            .toUpperCase()
            .replace(/\s+/g, '_');
          if (movementStatus !== queryMovement) return null;
        }

        const uKey = (m.unit || 'PCS').toUpperCase();
        const uRow = unitMap.get(uKey) || {
          unit: uKey,
          materials: 0,
          quantity: 0,
        };
        uRow.materials += 1;
        uRow.quantity += currentStock;
        unitMap.set(uKey, uRow);

        const cKey = m.category || 'Raw Material';
        const cRow = categoryMap.get(cKey) || {
          category: cKey,
          totalMaterials: 0,
          inStock: 0,
          lowStock: 0,
          outOfStock: 0,
          quantity: 0,
          inventoryValue: 0,
        };
        cRow.totalMaterials += 1;
        if (stockStatus === 'IN_STOCK') cRow.inStock += 1;
        else if (stockStatus === 'LOW_STOCK') cRow.lowStock += 1;
        else cRow.outOfStock += 1;
        cRow.quantity += currentStock;
        cRow.inventoryValue += value;
        categoryMap.set(cKey, cRow);

        return {
          id: m.id,
          code: m.sku || m.publicId || 'N/A',
          name: m.name,
          category: m.category || 'Raw Material',
          unit: m.unit || 'PCS',
          currentStock,
          minimumStock: minStock,
          shortage,
          stockStatus,
          movementStatus,
          lastStockIn: lastInTxMap.get(m.id)?.toISOString() || null,
          lastStockOut: lastOutTxMap.get(m.id)?.toISOString() || null,
          lastMovement: lastTxDate ? lastTxDate.toISOString() : null,
          daysSinceLastMovement,
          inventoryValue: value,
          indentStatus: materialIndentMap.get(m.id) || 'No Indent',
        };
      })
      .filter(Boolean);

    let stockInQty = 0;
    let stockOutQty = 0;
    let adjustmentQty = 0;
    const txRangeCount = inRangeTransactions.length;

    const movementTrendMap = new Map<
      string,
      { date: string; stockIn: number; stockOut: number; adjustments: number }
    >();

    for (const tx of inRangeTransactions) {
      const qty = toNumber(tx.quantity);
      const type = (tx.type || '').toUpperCase().trim();
      const dateKey = tx.createdAt.toISOString().slice(0, 10);
      const tRow = movementTrendMap.get(dateKey) || {
        date: dateKey,
        stockIn: 0,
        stockOut: 0,
        adjustments: 0,
      };

      if (
        [
          'IN',
          'PURCHASE_RECEIPT',
          'OPENING_STOCK',
          'QUICK_STOCK_IN',
          'STOCK IN',
          'STOCK_IN',
        ].includes(type)
      ) {
        stockInQty += qty;
        tRow.stockIn += qty;
      } else if (
        ['OUT', 'QUICK_STOCK_OUT', 'STOCK OUT', 'STOCK_OUT'].includes(type)
      ) {
        stockOutQty += qty;
        tRow.stockOut += qty;
      } else if (type === 'ADJUSTMENT') {
        adjustmentQty += qty;
        tRow.adjustments += qty;
      }
      movementTrendMap.set(dateKey, tRow);
    }

    const netMovement = stockInQty - stockOutQty + adjustmentQty;
    const availabilityPercent =
      totalMaterialsCount > 0
        ? Number(((inStockCount / totalMaterialsCount) * 100).toFixed(2))
        : 0;
    const outOfStockPercent =
      totalMaterialsCount > 0
        ? Number(((outOfStockCount / totalMaterialsCount) * 100).toFixed(2))
        : 0;
    const lowStockPercent =
      totalMaterialsCount > 0
        ? Number(((lowStockCount / totalMaterialsCount) * 100).toFixed(2))
        : 0;

    const criticalMaterials = processedMaterials
      .filter(
        (m) =>
          m.stockStatus === 'OUT_OF_STOCK' || m.stockStatus === 'LOW_STOCK',
      )
      .sort((a, b) => b.shortage - a.shortage);

    const pendingIndentsCount = criticalMaterials.filter(
      (m) => m.indentStatus !== 'No Indent',
    ).length;

    const nonMovingMaterials = processedMaterials
      .filter((m) => m.movementStatus === 'NON_MOVING')
      .sort(
        (a, b) =>
          (b.daysSinceLastMovement ?? 9999) - (a.daysSinceLastMovement ?? 9999),
      );

    const highestStockMaterials = [...processedMaterials]
      .sort((a, b) => b.currentStock - a.currentStock)
      .slice(0, 10);

    const page = Math.max(1, parseInt(query?.page || '1', 10));
    const limit = Math.max(1, parseInt(query?.limit || '15', 10));
    const startIndex = (page - 1) * limit;
    const paginatedMaterials = processedMaterials.slice(
      startIndex,
      startIndex + limit,
    );

    return {
      generatedAt: now.toISOString(),
      period: {
        from: start.toISOString().slice(0, 10),
        to: end.toISOString().slice(0, 10),
      },
      filters: {
        branches: allBranches,
        categories: [
          ...new Set(rawMaterials.map((m) => m.category).filter(Boolean)),
        ],
        units: [...new Set(rawMaterials.map((m) => m.unit).filter(Boolean))],
        stockStatuses: ['All', 'In Stock', 'Low Stock', 'Out of Stock'],
        movementStatuses: ['All', 'Fast Moving', 'Slow Moving', 'Non-Moving'],
      },
      summary: {
        totalMaterials: totalMaterialsCount,
        totalStockQuantity: totalStockQty,
        inStock: inStockCount,
        lowStock: lowStockCount,
        outOfStock: outOfStockCount,
        totalInventoryValue: Number(totalValuation.toFixed(2)),
      },
      health: {
        availabilityPercent,
        outOfStockPercent,
        lowStockPercent,
        healthyStockPercent: availabilityPercent,
      },
      movement: {
        stockIn: stockInQty,
        stockOut: stockOutQty,
        adjustments: adjustmentQty,
        netMovement,
        transactionCount: txRangeCount,
      },
      movementClassification: {
        fast: fastCount,
        slow: slowCount,
        nonMoving: nonMovingCount,
      },
      alerts: {
        outOfStock: outOfStockCount,
        lowStock: lowStockCount,
        totalCritical: outOfStockCount + lowStockCount,
        pendingIndents: pendingIndentsCount,
      },
      unitBreakdown: Array.from(unitMap.values()),
      categoryBreakdown: Array.from(categoryMap.values()),
      movementTrend: Array.from(movementTrendMap.values()).sort((a, b) =>
        a.date.localeCompare(b.date),
      ),
      criticalMaterials: criticalMaterials.slice(0, 50),
      topMaterials: highestStockMaterials,
      nonMovingMaterials: nonMovingMaterials.slice(0, 50),
      materials: paginatedMaterials,
      pagination: {
        page,
        limit,
        total: processedMaterials.length,
        pages: Math.ceil(processedMaterials.length / limit) || 1,
      },
    };
}
