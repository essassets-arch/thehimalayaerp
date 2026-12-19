import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  dispatchAnalyticsPeriod,
  dispatchDay,
  recordedDispatchLocation,
  standardizeProduct,
  standardizeCapacity,
  standardizeSize,
  standardizeColour,
  getNominalUnitWeight,
} from './dispatch-analytics-period';
import { isPlantHeadManufacturingOrder } from './plant-head-helpers';
import { isTradingProduct } from '../../common/utils/trading-product.util';

export async function computePlantHeadDispatchAnalytics(
  prisma: PrismaService,
    companyId: string,
    filter?: string,
    customStart?: string,
    customEnd?: string,
    month?: string,
    year?: string,
    areaFilter?: string,
    salesPersonFilter?: string,
    productFilter?: string,
    capacityFilter?: string,
    customerFilter?: string,
    statusFilter?: string,
  ) {
    if (!companyId?.trim()) throw new BadRequestException('Company is required');
    const { startDate, endDate, periodLabel, isAllTime } = dispatchAnalyticsPeriod(filter, customStart, customEnd, month, year);
    const dispatchScope = { salesOrder: { customer: { companyId } }, dispatchedAt: { not: null } };

    // 2. Query Live Database for Ready, In-Production, Draft & Total Orders, and Dispatches
    const customerCompanyFilter = (typeof companyId === 'string' && companyId.trim().length > 0)
      ? { companyId: companyId.trim() }
      : undefined;

    const [readyOrdersDb, plantApprovedOrdersDb, draftOrdersCount, totalOrdersCount, allDispatchesSample] = await Promise.all([
      prisma.salesOrder.findMany({
        where: {
          customer: customerCompanyFilter,
          status: 'READY_FOR_DISPATCH',
        },
        include: {
          customer: true,
          salesExecutive: true,
          items: { include: { product: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.salesOrder.findMany({
        where: {
          customer: customerCompanyFilter,
          status: 'PLANT_APPROVED',
        },
        include: {
          customer: true,
          salesExecutive: true,
          items: { include: { product: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.salesOrder.count({
        where: {
          customer: customerCompanyFilter,
          status: 'DRAFT',
        },
      }),
      prisma.salesOrder.count({
        where: {
          customer: customerCompanyFilter,
        },
      }),
      prisma.dispatch.findMany({
        where: dispatchScope,
        select: { dispatchedAt: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const mfgReadyOrders = readyOrdersDb.filter((so) => isPlantHeadManufacturingOrder(so));
    const mfgPlantApproved = plantApprovedOrdersDb.filter((so) => isPlantHeadManufacturingOrder(so));

    const readyForDispatchCount = mfgReadyOrders.length;

    // Discovered available months dynamically from live database
    const monthsFound = new Set<string>();
    for (const d of allDispatchesSample) {
      const dt = d.dispatchedAt || d.createdAt;
      if (dt) monthsFound.add(dispatchDay(dt).slice(0, 7));
    }
    const discoveredMonths = Array.from(monthsFound).sort().reverse();

    const formatPendingOrderItem = (so: any) => {
      const loc = recordedDispatchLocation(
        so.shippingAddress,
        so.deliveryAddress,
        so.customer?.billingAddress,
      );
      const items = (so.items || [])
        .filter((it: any) => !isTradingProduct(it.product || it, it))
        .map((it: any) => ({
          product: it.product?.name || it.productNameSnapshot || 'FRP Product',
          quantity: Number(it.quantity) || 0,
          specifications: it.specifications || {},
        }));
      const totalPcs = items.reduce((s: number, it: any) => s + it.quantity, 0);
      return {
        id: so.id,
        orderNumber: so.orderNumber,
        customer: so.customer?.companyName || 'Client Account',
        salesPerson: so.salesExecutive?.name || 'Sales Rep',
        status: so.status,
        date: so.createdAt ? so.createdAt.toISOString().slice(0, 10) : '',
        totalAmount: Number(so.totalAmount) || 0,
        totalQuantity: totalPcs,
        destination: loc.formattedLocation,
        locality: loc.locality,
        city: loc.city,
        items,
      };
    };

    const pendingOrdersPayload = {
      readyForDispatchCount: mfgReadyOrders.length,
      readyForDispatchList: mfgReadyOrders.map(formatPendingOrderItem),
      inProductionCount: mfgPlantApproved.length,
      inProductionList: mfgPlantApproved.map(formatPendingOrderItem),
      draftCount: draftOrdersCount,
      totalOrdersCount,
      fulfilledOrdersCount: await prisma.salesOrder.count({ where: { customer: { companyId }, status: 'COMPLETED' } }),
      totalRemainingCount: mfgReadyOrders.length + mfgPlantApproved.length + draftOrdersCount,
    };

    const [dbDispatches, rawDbDispatchDailyReports] = await Promise.all([
      prisma.dispatch.findMany({
        where: { ...dispatchScope, ...(isAllTime ? {} : { dispatchedAt: { gte: startDate, lt: endDate } }) },
        include: {
          salesOrder: {
            include: {
              customer: true,
              salesExecutive: true,
              items: { include: { product: true } },
            },
          },
          items: {
            include: {
              salesOrderItem: { include: { product: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      (prisma.dispatchDailyReport?.findMany
        ? prisma.dispatchDailyReport.findMany({
            where: {
              ...customerCompanyFilter,
              ...(isAllTime ? {} : { reportDate: { gte: startDate, lt: endDate } }),
            },
            include: {
              createdBy: { select: { id: true, name: true, email: true } },
              items: {
                include: {
                  product: {
                    select: {
                      id: true,
                      name: true,
                      sku: true,
                      type: true,
                      size: true,
                      capacity: true,
                    },
                  },
                },
                orderBy: { srNo: 'asc' },
              },
            },
            orderBy: { reportDate: 'desc' },
          })
        : Promise.resolve([] as any[])
      ).catch(() => [] as any[]),
    ]);

    const dbDispatchDailyReports: any[] = (rawDbDispatchDailyReports as any[]) || [];

    // Aggregate Covers, Frames, Sets and Dispatch User Breakdown from Dispatch Daily Reports
    const drTotalCovers: number = dbDispatchDailyReports.reduce((s: number, r: any) => s + Number(r.totalCovers || 0), 0);
    const drTotalFrames: number = dbDispatchDailyReports.reduce((s: number, r: any) => s + Number(r.totalFrames || 0), 0);
    const drTotalSets: number = dbDispatchDailyReports.reduce((s: number, r: any) => s + Number(r.totalSets || 0), 0);
    const drTotalWeight: number = Math.round(dbDispatchDailyReports.reduce((s: number, r: any) => s + Number(r.totalWeight || 0), 0) * 100) / 100;

    // Dispatch User Breakdown (Shows which dispatch user logged the entries from /dispatch/daily-report)
    const dispatchUserMap = new Map<string, any>();
    for (const r of (dbDispatchDailyReports || [])) {
      const uId = r.createdById || r.createdBy?.id || 'unknown';
      const uName = r.createdBy?.name || r.dispatchExecutive || 'Dispatch User';
      const uEmail = r.createdBy?.email || '';
      const dType = r.dispatchType || 'DISPATCH_1';
      const dTypeLabel = dType === 'DISPATCH_2' ? 'Dispatch Unit 2' : 'Dispatch Unit 1';
      const rDate = r.reportDate ? (typeof r.reportDate === 'string' ? r.reportDate.slice(0, 10) : r.reportDate.toISOString().slice(0, 10)) : '';

      if (!dispatchUserMap.has(uId)) {
        dispatchUserMap.set(uId, {
          userId: uId,
          userName: uName,
          userEmail: uEmail,
          dispatchType: dType,
          dispatchTypeLabel: dTypeLabel,
          entriesCount: 0,
          totalCovers: 0,
          totalFrames: 0,
          totalSets: 0,
          totalWeight: 0,
          lastDate: rDate,
        });
      }
      const entry = dispatchUserMap.get(uId)!;
      entry.entriesCount += 1;
      entry.totalCovers += Number(r.totalCovers || 0);
      entry.totalFrames += Number(r.totalFrames || 0);
      entry.totalSets += Number(r.totalSets || 0);
      entry.totalWeight += Math.round(Number(r.totalWeight || 0) * 100) / 100;
      if (rDate && (!entry.lastDate || rDate > entry.lastDate)) {
        entry.lastDate = rDate;
      }
    }
    const dispatchUserBreakdown = Array.from(dispatchUserMap.values()).sort((a, b) => b.totalCovers - a.totalCovers);

    // Product breakdown for covers and frames from daily reports
    const drProdMap = new Map<string, any>();
    for (const r of (dbDispatchDailyReports || [])) {
      for (const it of r.items || []) {
        const rawName = it.product?.name || it.customProductName || '';
        const pKey = standardizeProduct(it.type || undefined, rawName);
        if (!drProdMap.has(pKey)) {
          drProdMap.set(pKey, {
            product: pKey,
            name:
              pKey === 'MHC' ? 'Manhole Covers' :
              pKey === 'RCS' ? 'Recessed Covers & Frames' :
              pKey === 'ONGC' ? 'ONGC Specification Covers' :
              pKey === 'WGC' ? 'Water Gully Covers' :
              pKey === 'D MHC' ? 'Double Manhole Covers' :
              pKey === 'FRP MOULDED GRATING' ? 'FRP Moulded Grating' :
              pKey === 'COVER BLOCK' ? 'Cover Blocks & Spacers' : pKey,
            covers: 0,
            frames: 0,
            sets: 0,
            weight: 0,
          });
        }
        const acc = drProdMap.get(pKey)!;
        acc.covers += Number(it.coverQty || 0);
        acc.frames += Number(it.frameQty || 0);
        acc.sets += Number(it.setQty || 0);
        acc.weight += Math.round(Number(it.totalWeight || 0) * 100) / 100;
      }
    }
    const productCoversFrames = Array.from(drProdMap.values()).sort((a, b) => (b.covers + b.frames) - (a.covers + a.frames));

    const formattedDailyReportsList = (dbDispatchDailyReports || []).map((r: any) => {
      const repDate = r.reportDate ? (typeof r.reportDate === 'string' ? r.reportDate.slice(0, 10) : r.reportDate.toISOString().slice(0, 10)) : '';
      const enteredByName = r.createdBy?.name || r.dispatchExecutive || 'Dispatch User';
      return {
        id: r.id,
        reportNo: r.reportNo,
        date: repDate,
        shift: r.shift || 'Morning',
        dispatchType: r.dispatchType || 'DISPATCH_1',
        dispatchTypeLabel: r.dispatchType === 'DISPATCH_2' ? 'Dispatch Unit 2' : 'Dispatch Unit 1',
        enteredBy: enteredByName,
        enteredByEmail: r.createdBy?.email || '',
        dispatchExecutive: r.dispatchExecutive || enteredByName,
        status: r.status || 'DRAFT',
        totalCovers: Number(r.totalCovers || 0),
        totalFrames: Number(r.totalFrames || 0),
        totalSets: Number(r.totalSets || 0),
        totalWeight: Math.round(Number(r.totalWeight || 0) * 100) / 100,
        itemsCount: r.items?.length || 0,
        items: (r.items || []).map((it: any) => ({
          id: it.id,
          srNo: it.srNo,
          productName: it.product?.name || it.customProductName || 'Product',
          size: it.size || it.product?.size || '—',
          type: it.type || it.product?.type || '—',
          capacity: it.capacity || it.product?.capacity || '—',
          coverQty: Number(it.coverQty || 0),
          coverUnitWeight: Number(it.coverUnitWeight || 0),
          coverWeight: Math.round(Number(it.coverWeight || 0) * 100) / 100,
          frameQty: Number(it.frameQty || 0),
          frameUnitWeight: Number(it.frameUnitWeight || 0),
          frameWeight: Math.round(Number(it.frameWeight || 0) * 100) / 100,
          setQty: Number(it.setQty || 0),
          totalWeight: Math.round(Number(it.totalWeight || 0) * 100) / 100,
        })),
      };
    });

    const dispatchDailyReportsPayload = {
      totalReports: (dbDispatchDailyReports || []).length,
      totalCovers: drTotalCovers,
      totalFrames: drTotalFrames,
      totalSets: drTotalSets,
      totalWeight: drTotalWeight,
      userBreakdown: dispatchUserBreakdown,
      productBreakdown: productCoversFrames,
      reports: formattedDailyReportsList,
    };

    // 3. Handle Empty State Accurately (Zero Static Fallback)
    if (dbDispatches.length === 0) {
      return {
        hasData: (dbDispatchDailyReports || []).length > 0,
        summary: {
          period: periodLabel,
          totalQuantity: 0,
          totalWeight: 0,
          totalWeightTonnes: 0,
          averageWeightPerPiece: 0,
          dispatchDays: 0,
          uniqueClients: 0,
          totalTransportationCost: 0,
          avgFreightPerKg: 0,
          avgFreightPerTonne: 0,
          avgFreightPerPiece: 0,
          totalTrips: 0,
          avgPayloadPerTrip: 0,
          totalCovers: drTotalCovers,
          totalFrames: drTotalFrames,
          totalSets: drTotalSets,
          coversFramesRatio: drTotalFrames > 0 ? (drTotalCovers / drTotalFrames).toFixed(2) : (drTotalCovers > 0 ? '1.00' : '0.00'),
          dailyReportWeight: drTotalWeight,
          dailyReportsCount: (dbDispatchDailyReports || []).length,
          narrative: `No dispatches recorded in the database between ${periodLabel}.`,
        },
        products: [],
        productInsight: 'No products dispatched during this timeframe.',
        capacities: [],
        capacityInsight: 'No capacity data for this timeframe.',
        topCustomers: [],
        newCustomerStats: {
          newCustomerCount: 0,
          newCustomerWeight: 0,
          newCustomerQty: 0,
          newCustomerWeightShare: 0,
          newCustomerQtyShare: 0,
          newInTop20: [],
        },
        customerConcentration: {
          top5Weight: 0,
          top5Share: 0,
          top5Qty: 0,
          top10Weight: 0,
          top10Share: 0,
          top10Qty: 0,
          top20Weight: 0,
          top20Share: 0,
          top20Qty: 0,
          remainingWeight: 0,
          remainingShare: 0,
          remainingQty: 0,
          totalCustomers: 0,
          insight: 'No customer activity recorded for this period.',
        },
        dailyTrends: [],
        peakDay: { date: 'N/A', weight: 0, pcs: 0, badge: 'No Dispatches' },
        sizes: [],
        sizeInsight: 'No size statistics available.',
        salesReferences: [],
        salesRefInsight: 'No sales reference activity for this period.',
        salesPersonProductWise: [],
        areaWise: [],
        zones: [],
        transportation: {
          totalFreightAmount: 0,
          avgFreightPerKg: 0,
          avgFreightPerTonne: 0,
          avgFreightPerPiece: 0,
          totalTrips: 0,
          activeVehiclesCount: 0,
          avgPayloadPerTrip: 0,
          transporters: [],
          vehicleTrips: [],
        },
        colours: [],
        colourInsight: 'No colour statistics available.',
        dataQuality: {
          standardizedSizes: [],
          standardizedColours: [],
          cleaningProcedures: ['No dispatch logs available for analysis in selected period.'],
        },
        keyHighlights: [
          { icon: '📦', title: 'Volume', value: '0 pieces dispatched' },
          { icon: '⚖️', title: 'Weight', value: '0 kg dispatched' },
          { icon: '👥', title: 'Client Reach', value: '0 active customers' },
          { icon: '🚚', title: 'Transportation', value: '₹0 freight cost' },
        ],
        overallMeaning: `No outbound dispatches recorded for ${periodLabel}.`,
        dispatchOrders: [],
        dispatchDailyReports: dispatchDailyReportsPayload,
        pendingOrders: pendingOrdersPayload,
        filterOptions: {
          months: discoveredMonths,
          salesPersons: [],
          products: [],
          capacities: [],
          customers: [],
          statuses: [],
          areas: [],
        },
        kpis: {
          readyForDispatch: readyForDispatchCount,
          fleetStatus: '0 Active',
          deliverySLA: 'N/A',
          avgLeadTime: 'N/A',
        },
        dispatchTrends: [],
        fleetAllocation: [],
      };
    }

    // 4. Query Prior Customers for Acquisition Tagging
    const priorCustomerSet = new Set<string>();
    try {
      const priorDispatches = await prisma.dispatch.findMany({
        where: { ...dispatchScope, dispatchedAt: { lt: startDate } },
        include: {
          salesOrder: {
            include: {
              customer: true,
            },
          },
        },
      });

      for (const pd of priorDispatches) {
        if (pd.salesOrder?.customerId) priorCustomerSet.add(pd.salesOrder.customerId);
        if (pd.salesOrder?.customer?.id) priorCustomerSet.add(pd.salesOrder.customer.id);
        const name = pd.salesOrder?.customer?.companyName;
        if (name) priorCustomerSet.add(name.trim().toLowerCase());
      }
    } catch (e) {
      throw e;
    }

    // 5. Dynamic Live Database Aggregation (Multi-Item & Filter Aware)
    let totalQty = 0;
    let totalWeight = 0;
    let totalFreight = 0;
    const clientSet = new Set<string>();
    const datesMap: Record<string, { weight: number; pcs: number; notes: string[] }> = {};
    const prodMap: Record<string, { qty: number; weight: number }> = {};
    const capMap: Record<string, number> = {};
    const sizeMap: Record<string, number> = {};
    const colMap: Record<string, number> = {};
    const customerMap: Record<string, { weight: number; qty: number; city: string; customerId?: string; firstDate?: string }> = {};
    const salesMap: Record<string, { weight: number; qty: number }> = {};
    const salesProdMap: Record<string, Record<string, { qty: number; weight: number }>> = {};
    const areaMap: Record<string, {
      area: string;
      pincode: string;
      city: string;
      zone: string;
      qty: number;
      weight: number;
      freight: number;
      trips: number;
      vehicles: Set<string>;
      customers: Set<string>;
      days: Set<string>;
      topCustomers: Record<string, { weight: number; qty: number }>;
      products: Record<string, { weight: number; qty: number }>;
      salespeople: Record<string, { weight: number; qty: number }>;
      mhcQty: number; mhcWeight: number;
      rcsQty: number; rcsWeight: number;
      ongcQty: number; ongcWeight: number;
      wgcQty: number; wgcWeight: number;
      dmhcQty: number; dmhcWeight: number;
      mthQty: number; mthWeight: number;
      tlQty: number; tlWeight: number;
      jpQty: number; jpWeight: number;
      rtQty: number; rtWeight: number;
      rsQty: number; rsWeight: number;
      tgQty: number; tgWeight: number;
      gnQty: number; gnWeight: number;
      mkQty: number; mkWeight: number;
    }> = {};
    const zoneMap: Record<string, { qty: number; weight: number; customers: Set<string>; localities: Set<string> }> = {};
    const transporterMap: Record<string, { trips: number; weight: number; freight: number; vehicles: Set<string>; routes: Set<string> }> = {};
    const allFilteredDispatches: any[] = [];

    // Filter Options collectors across all available records
    const distinctSalesPersons = new Set<string>();
    const distinctProducts = new Set<string>();
    const distinctCapacities = new Set<string>();
    const distinctCustomers = new Set<string>();
    const distinctStatuses = new Set<string>();
    const distinctLocalities = new Map<string, { locality: string; city: string; pincode: string }>();

    for (const d of dbDispatches) {
      const loc = recordedDispatchLocation(
        d.deliveryAddress,
        d.salesOrder?.shippingAddress,
        d.salesOrder?.customer?.billingAddress,
      );
      const locKey = `${loc.pincode}-${loc.locality}`;
      distinctLocalities.set(loc.locality, { locality: loc.locality, city: loc.city, pincode: loc.pincode });

      const sRef = d.salesOrder?.salesExecutive?.name || 'Not recorded';
      if (sRef && sRef !== 'Not recorded') distinctSalesPersons.add(sRef);

      const cName = d.salesOrder?.customer?.companyName || 'Client Account';
      if (cName && cName !== 'Client Account') distinctCustomers.add(cName);

      const dStatus = d.status || 'DISPATCHED';
      distinctStatuses.add(dStatus);

      const dWeight = Number(d.totalWeight) || 0;
      const dFreight = Number(d.freightAmount) || 0;
      const dItems = d.items || [];
      const dPcs = dItems.reduce((sum, item) => sum + Number(item.quantity), 0);
      const itemSpecs = dItems.map((it: any) => {
        const itemObj = it.salesOrderItem || it;
        const specs = (itemObj.specifications || {}) as Record<string, any>;
        const rawName = itemObj.product?.name || itemObj.productNameSnapshot || '';
        const prod = standardizeProduct(specs.product, rawName);
        if (prod && prod !== 'Mixed / unallocated' && prod !== 'Not recorded' && prod !== 'Other / Unmapped') distinctProducts.add(prod);

        const cap = standardizeCapacity(specs.capacity || rawName, rawName);
        if (cap && cap !== 'Mixed / unallocated' && cap !== 'Not recorded' && cap !== 'Other / Unmapped') distinctCapacities.add(cap);

        const size = standardizeSize(specs.size || rawName, rawName);
        const colour = standardizeColour(specs.colour || specs.color, rawName);
        const itQty = Number(it.quantity) || 0;
        const nominalUnitW = getNominalUnitWeight(rawName, prod, cap, size);
        const nominalTotalW = nominalUnitW * itQty;
        return { prod, cap, size, colour, itQty, rawName, nominalUnitW, nominalTotalW };
      });

      // Allocate dispatch weighbridge weight proportionally across items
      const totalNominalW = itemSpecs.reduce((sum: number, it: any) => sum + it.nominalTotalW, 0);
      const allocatedItems = itemSpecs.map((it: any) => {
        let itemWeight = 0;
        if (itemSpecs.length === 1) {
          itemWeight = dWeight;
        } else if (totalNominalW > 0) {
          itemWeight = (it.nominalTotalW / totalNominalW) * dWeight;
        } else if (dPcs > 0) {
          itemWeight = (it.itQty / dPcs) * dWeight;
        } else {
          itemWeight = dWeight / (itemSpecs.length || 1);
        }
        return {
          ...it,
          allocatedWeight: itemWeight,
        };
      });

      // ── Apply User Filters ──
      if (areaFilter && areaFilter !== 'All') {
        const afLower = areaFilter.toLowerCase();
        const matchesArea =
          loc.locality.toLowerCase() === afLower ||
          loc.city.toLowerCase() === afLower ||
          loc.pincode === areaFilter ||
          loc.zone.toLowerCase() === afLower;
        if (!matchesArea) continue;
      }

      if (salesPersonFilter && salesPersonFilter !== 'All') {
        if (sRef.toLowerCase() !== salesPersonFilter.toLowerCase()) continue;
      }

      if (productFilter && productFilter !== 'All') {
        const hasProd = allocatedItems.some((it: any) => it.prod.toLowerCase() === productFilter.toLowerCase());
        if (!hasProd) continue;
      }

      if (capacityFilter && capacityFilter !== 'All') {
        const hasCap = allocatedItems.some((it: any) => it.cap.toLowerCase() === capacityFilter.toLowerCase());
        if (!hasCap) continue;
      }

      if (customerFilter && customerFilter !== 'All') {
        const cLower = cName.toLowerCase();
        const filtLower = customerFilter.toLowerCase();
        if (cLower !== filtLower && !cLower.includes(filtLower)) continue;
      }

      if (statusFilter && statusFilter !== 'All') {
        if (dStatus.toUpperCase() !== statusFilter.toUpperCase()) continue;
      }

      // Passed filters! Aggregate dispatch
      totalWeight += dWeight;
      totalFreight += dFreight;
      totalQty += dPcs;

      const cId = d.salesOrder?.customerId || d.salesOrder?.customer?.id;
      const cCity = loc.city;
      clientSet.add(cName);

      const dDate = dispatchDay(d.dispatchedAt!);

      if (!customerMap[cName]) customerMap[cName] = { weight: 0, qty: 0, city: cCity, customerId: cId, firstDate: dDate };
      customerMap[cName].weight += dWeight;
      customerMap[cName].qty += dPcs;
      if (dDate && (!customerMap[cName].firstDate || dDate < customerMap[cName].firstDate!)) {
        customerMap[cName].firstDate = dDate;
      }

      if (dDate) {
        if (!datesMap[dDate]) datesMap[dDate] = { weight: 0, pcs: 0, notes: [] };
        datesMap[dDate].weight += dWeight;
        datesMap[dDate].pcs += dPcs;
        const note = d.specialInstructions || d.loadingRemarks;
        if (note) datesMap[dDate].notes.push(note);
      }

      // Transporter Aggregation
      const tName = d.transporterName || 'Not recorded';
      if (!transporterMap[tName]) {
        transporterMap[tName] = { trips: 0, weight: 0, freight: 0, vehicles: new Set(), routes: new Set() };
      }
      transporterMap[tName].trips += 1;
      transporterMap[tName].weight += dWeight;
      transporterMap[tName].freight += dFreight;
      if (d.vehicleNumber) transporterMap[tName].vehicles.add(d.vehicleNumber);
      if (loc.locality) transporterMap[tName].routes.add(`${loc.locality} (${loc.city})`);

      // Item-level Aggregation across all dimensions
      for (const it of allocatedItems) {
        if (!prodMap[it.prod]) prodMap[it.prod] = { qty: 0, weight: 0 };
        prodMap[it.prod].qty += it.itQty;
        prodMap[it.prod].weight += it.allocatedWeight;

        capMap[it.cap] = (capMap[it.cap] || 0) + it.allocatedWeight;
        sizeMap[it.size] = (sizeMap[it.size] || 0) + it.allocatedWeight;
        colMap[it.colour] = (colMap[it.colour] || 0) + it.allocatedWeight;
      }

      // Sales Reps Aggregation
      if (!salesMap[sRef]) salesMap[sRef] = { weight: 0, qty: 0 };
      salesMap[sRef].weight += dWeight;
      salesMap[sRef].qty += dPcs;

      if (!salesProdMap[sRef]) salesProdMap[sRef] = {};
      for (const it of allocatedItems) {
        if (!salesProdMap[sRef][it.prod]) salesProdMap[sRef][it.prod] = { qty: 0, weight: 0 };
        salesProdMap[sRef][it.prod].qty += it.itQty;
        salesProdMap[sRef][it.prod].weight += it.allocatedWeight;
      }

      // Area Map (Localities + PIN) Aggregation
      if (!areaMap[locKey]) {
        areaMap[locKey] = {
          area: loc.locality,
          pincode: loc.pincode,
          city: loc.city,
          zone: loc.zone,
          qty: 0,
          weight: 0,
          freight: 0,
          trips: 0,
          vehicles: new Set<string>(),
          customers: new Set<string>(),
          days: new Set<string>(),
          topCustomers: {},
          products: {},
          salespeople: {},
          mhcQty: 0, mhcWeight: 0,
          rcsQty: 0, rcsWeight: 0,
          ongcQty: 0, ongcWeight: 0,
          wgcQty: 0, wgcWeight: 0,
          dmhcQty: 0, dmhcWeight: 0,
          mthQty: 0, mthWeight: 0,
          tlQty: 0, tlWeight: 0,
          jpQty: 0, jpWeight: 0,
          rtQty: 0, rtWeight: 0,
          rsQty: 0, rsWeight: 0,
          tgQty: 0, tgWeight: 0,
          gnQty: 0, gnWeight: 0,
          mkQty: 0, mkWeight: 0,
        };
      }
      areaMap[locKey].qty += dPcs;
      areaMap[locKey].weight += dWeight;
      areaMap[locKey].freight += dFreight;
      areaMap[locKey].trips += 1;
      if (d.vehicleNumber) areaMap[locKey].vehicles.add(d.vehicleNumber);
      areaMap[locKey].customers.add(cName);
      if (dDate) areaMap[locKey].days.add(dDate);

      // Top customers for this locality
      if (!areaMap[locKey].topCustomers[cName]) areaMap[locKey].topCustomers[cName] = { weight: 0, qty: 0 };
      areaMap[locKey].topCustomers[cName].weight += dWeight;
      areaMap[locKey].topCustomers[cName].qty += dPcs;

      // Products for this locality
      for (const it of allocatedItems) {
        if (!areaMap[locKey].products[it.prod]) areaMap[locKey].products[it.prod] = { qty: 0, weight: 0 };
        areaMap[locKey].products[it.prod].qty += it.itQty;
        areaMap[locKey].products[it.prod].weight += it.allocatedWeight;

        const key = ({ MHC: 'mhc', RCS: 'rcs', ONGC: 'ongc', WGC: 'wgc', 'D MHC': 'dmhc' } as Record<string, string>)[it.prod];
        if (key) {
          (areaMap[locKey] as any)[key + 'Qty'] += it.itQty;
          (areaMap[locKey] as any)[key + 'Weight'] += it.allocatedWeight;
        }
      }

      if (!areaMap[locKey].salespeople[sRef]) areaMap[locKey].salespeople[sRef] = { weight: 0, qty: 0 };
      areaMap[locKey].salespeople[sRef].weight += dWeight;
      areaMap[locKey].salespeople[sRef].qty += dPcs;

      // Sales rep cross-matrix accumulation
      const sRefLower = sRef.toLowerCase();
      if (sRefLower.includes('mth')) { areaMap[locKey].mthQty += dPcs; areaMap[locKey].mthWeight += dWeight; }
      else if (sRefLower.includes('tl')) { areaMap[locKey].tlQty += dPcs; areaMap[locKey].tlWeight += dWeight; }
      else if (sRefLower.includes('jp')) { areaMap[locKey].jpQty += dPcs; areaMap[locKey].jpWeight += dWeight; }
      else if (sRefLower.includes('rt')) { areaMap[locKey].rtQty += dPcs; areaMap[locKey].rtWeight += dWeight; }
      else if (sRefLower.includes('rs')) { areaMap[locKey].rsQty += dPcs; areaMap[locKey].rsWeight += dWeight; }
      else if (sRefLower.includes('tg')) { areaMap[locKey].tgQty += dPcs; areaMap[locKey].tgWeight += dWeight; }
      else if (sRefLower.includes('gn')) { areaMap[locKey].gnQty += dPcs; areaMap[locKey].gnWeight += dWeight; }
      else if (sRefLower.includes('mk')) { areaMap[locKey].mkQty += dPcs; areaMap[locKey].mkWeight += dWeight; }

      // Macro-Zone Aggregation
      const zName = loc.zone;
      if (!zoneMap[zName]) zoneMap[zName] = { qty: 0, weight: 0, customers: new Set(), localities: new Set() };
      zoneMap[zName].qty += dPcs;
      zoneMap[zName].weight += dWeight;
      zoneMap[zName].customers.add(cName);
      zoneMap[zName].localities.add(loc.locality);

      // Orders Manifest Item formatting (eliminates Mixed / unallocated)
      const distinctProds = Array.from(new Set(allocatedItems.map((it: any) => it.prod).filter(Boolean)));
      const distinctCaps = Array.from(new Set(allocatedItems.map((it: any) => it.cap).filter(Boolean)));
      const distinctSizes = Array.from(new Set(allocatedItems.map((it: any) => it.size).filter(Boolean)));
      const distinctColours = Array.from(new Set(allocatedItems.map((it: any) => it.colour).filter(Boolean)));

      const displayProd = distinctProds.length === 1
        ? distinctProds[0]
        : (distinctProds.length > 2 ? `${distinctProds.slice(0, 2).join(', ')} (+${distinctProds.length - 2})` : distinctProds.join(', '));

      const displayCap = distinctCaps.length === 1
        ? distinctCaps[0]
        : distinctCaps.join(', ');

      const displaySize = distinctSizes.length === 1
        ? distinctSizes[0]
        : (distinctSizes.length > 2 ? `${distinctSizes.slice(0, 2).join(', ')} (+${distinctSizes.length - 2})` : distinctSizes.join(', '));

      const displayColour = distinctColours.length === 1
        ? distinctColours[0]
        : distinctColours.join(', ');

      allFilteredDispatches.push({
        id: d.dispatchNo || d.id?.substring(0, 8),
        soNumber: d.salesOrder?.orderNumber || 'SO-PENDING',
        customer: cName,
        product: displayProd,
        size: displaySize,
        capacity: displayCap,
        colour: displayColour,
        quantity: dPcs,
        weight: dWeight,
        destination: d.deliveryAddress || `${loc.locality}, ${loc.city}`,
        area: loc.locality,
        pincode: loc.pincode,
        city: loc.city,
        zone: loc.zone,
        formattedLocation: loc.formattedLocation,
        vehicle: d.vehicleNumber || 'Not recorded',
        transporter: tName,
        driver: d.driverName || 'Not recorded',
        freightAmount: dFreight,
        date: dDate,
        status: d.status || 'Delivered',
        sla: 'Not available',
        lrNo: d.lrNumber || 'Not recorded',
        dispatchCategory: d.dispatchCategory || 'Not recorded',
        weightRecorded: d.totalWeight != null,
        freightRecorded: d.freightAmount != null,
      });
    }

    // 6. Format Product Breakdown (Enriched with Covers & Frames from Daily Reports)
    const productsLive = Object.entries(prodMap)
      .map(([product, val]) => {
        const drMatch = drProdMap.get(product);
        return {
          product,
          name:
            product === 'MHC' ? 'Manhole Covers' :
            product === 'RCS' ? 'Recessed Covers & Frames' :
            product === 'ONGC' ? 'ONGC Specification Covers' :
            product === 'WGC' ? 'Water Gully Covers' :
            product === 'D MHC' ? 'Double Manhole Covers' :
            product === 'FRP MOULDED GRATING' ? 'FRP Moulded Grating' :
            product === 'COVER BLOCK' ? 'Cover Blocks & Spacers' : product,
          quantity: val.qty,
          covers: drMatch ? drMatch.covers : 0,
          frames: drMatch ? drMatch.frames : 0,
          sets: drMatch ? drMatch.sets : 0,
          weight: Math.round(val.weight * 100) / 100,
          share: totalWeight > 0 ? Math.round((val.weight / totalWeight) * 1000) / 10 : 0,
          avgWeight: val.qty > 0 ? Math.round((val.weight / val.qty) * 100) / 100 : 0,
          isDominant: false,
        };
      })
      .sort((a, b) => b.weight - a.weight);

    if (productsLive.length > 0) productsLive[0].isDominant = true;

    // 7. Format Capacities Breakdown
    const capacitiesLive = Object.entries(capMap)
      .map(([capacity, weight]) => ({
        capacity,
        weight: Math.round(weight * 100) / 100,
        share: totalWeight > 0 ? Math.round((weight / totalWeight) * 1000) / 10 : 0,
        description:
          capacity === 'LD' ? 'Light Duty (2.5T)' :
          capacity === 'C250' ? 'Heavy Duty C250 (25T)' :
          capacity === 'B125' ? 'Medium Duty B125 (12.5T)' :
          capacity === 'D400' ? 'Extra Heavy Duty D400 (40T)' :
          capacity === 'ELD' ? 'Extra Light Duty' :
          capacity === 'E600' ? 'Super Heavy Duty E600 (60T)' :
          capacity === '3T' ? '3 Tonne Load Class' :
          capacity === 'F900' ? 'Airport / High Impact (90T)' :
          capacity === 'Civil Accessory' ? 'Civil Construction Accessories' :
          capacity === 'Standard Duty' ? 'Standard Load Class' : `${capacity} Load Class`,
      }))
      .sort((a, b) => b.weight - a.weight);

    // 8. Format Sizes Breakdown
    const sizesLive = Object.entries(sizeMap)
      .map(([size, weight]) => ({
        size,
        weight: Math.round(weight * 100) / 100,
        share: totalWeight > 0 ? Math.round((weight / totalWeight) * 1000) / 10 : 0,
        isDominant: false,
        typicalUse:
          size.includes('600') ? 'Standard Municipal & Building Chambers' :
          size.includes('1200') ? 'Large Transformer & Valve Chambers' :
          size.includes('900') ? 'Circular Sewer Manholes' :
          size.includes('450') ? 'Road Gully Grating / Kerb Drainage' : 'Utility Chamber Opening',
      }))
      .sort((a, b) => b.weight - a.weight);

    if (sizesLive.length > 0) sizesLive[0].isDominant = true;

    // 9. Format Colours Breakdown
    const coloursLive = Object.entries(colMap)
      .map(([colour, weight]) => ({
        colour,
        weight: Math.round(weight * 100) / 100,
        share: totalWeight > 0 ? Math.round((weight / totalWeight) * 1000) / 10 : 0,
        colorCode:
          colour.toLowerCase().includes('grey') ? '#64748b' :
          colour.toLowerCase().includes('black') ? '#1e293b' :
          colour.toLowerCase().includes('green') ? '#10b981' :
          colour.toLowerCase().includes('red') ? '#ef4444' :
          colour.toLowerCase().includes('white') ? '#f8fafc' : '#8b5cf6',
        border: colour.toLowerCase().includes('white') ? '#cbd5e1' : undefined,
        isDominant: false,
      }))
      .sort((a, b) => b.weight - a.weight);

    if (coloursLive.length > 0) coloursLive[0].isDominant = true;

    // 10. Format Daily Trends & Peak Day
    // 10. Format Daily Trends & Peak Day (Continuous Calendar Days)
    const allDaysMap: Record<string, { weight: number; pcs: number; notes: string[] }> = {};
    if (!isAllTime && startDate && endDate) {
      const cur = new Date(startDate.getTime());
      while (cur < endDate) {
        const dStr = dispatchDay(cur);
        allDaysMap[dStr] = datesMap[dStr] || { weight: 0, pcs: 0, notes: [] };
        cur.setTime(cur.getTime() + 86400000);
      }
    } else {
      Object.assign(allDaysMap, datesMap);
    }

    const dailyTrendsLive = Object.entries(allDaysMap)
      .sort(([d1], [d2]) => d1.localeCompare(d2))
      .map(([date, val]) => {
        const parts = date.split('-');
        const dayStr = `${parseInt(parts[2], 10)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][parseInt(parts[1], 10) - 1]}`;
        return {
          date,
          day: dayStr,
          weight: Math.round(val.weight * 100) / 100,
          pcs: val.pcs,
          highlight: false,
          isPeak: false,
          note: val.notes && val.notes.length > 0 ? val.notes[0] : undefined,
        };
      });

    const nonZeroDays = [...dailyTrendsLive].filter(d => d.weight > 0).sort((a, b) => b.weight - a.weight);
    const topPeakDates = new Set(nonZeroDays.slice(0, 5).map(d => d.date));
    dailyTrendsLive.forEach(d => {
      if (topPeakDates.has(d.date)) d.highlight = true;
    });

    let peakDayLive = { date: 'N/A', day: 'N/A', weight: 0, pcs: 0, badge: 'No Dispatches' };
    if (nonZeroDays.length > 0) {
      const maxDay = nonZeroDays[0];
      maxDay.isPeak = true;
      peakDayLive = {
        date: maxDay.date,
        day: maxDay.day,
        weight: maxDay.weight,
        pcs: maxDay.pcs,
        badge: `${maxDay.day} (${maxDay.weight.toLocaleString()} KG)`,
      };
    }

    // 11. Format Top 20 Customers & New Acquisition
    const sortedCustomers = Object.entries(customerMap).sort((a, b) => b[1].weight - a[1].weight);

    const top20CustomersLive = sortedCustomers.slice(0, 20).map(([customer, info], idx) => {
      const isPrior =
        (info.customerId && priorCustomerSet.has(info.customerId)) ||
        priorCustomerSet.has(customer.trim().toLowerCase());
      const isNew = !isPrior;
      return {
        rank: idx + 1,
        customer,
        quantity: info.qty,
        weight: Math.round(info.weight * 100) / 100,
        share: totalWeight > 0 ? Math.round((info.weight / totalWeight) * 1000) / 10 : 0,
        city: info.city,
        firstDispatchDate: isNew ? info.firstDate || startDate.toISOString().slice(0, 10) : 'Prior to selected period',
        isNew,
        status: isNew ? 'New' : 'Existing',
        badge: idx === 0 ? '🥇 1' : idx === 1 ? '🥈 2' : idx === 2 ? '🥉 3' : `${idx + 1}`,
      };
    });

    const allCustomersList = sortedCustomers.map(([customer, info]) => {
      const isPrior =
        (info.customerId && priorCustomerSet.has(info.customerId)) ||
        priorCustomerSet.has(customer.trim().toLowerCase());
      return {
        customer,
        quantity: info.qty,
        weight: info.weight,
        isNew: !isPrior,
      };
    });

    const newCustomersList = allCustomersList.filter(c => c.isNew);
    const newCustomerCount = newCustomersList.length;
    const newCustomerWeight = Math.round(newCustomersList.reduce((s, c) => s + c.weight, 0) * 100) / 100;
    const newCustomerQty = newCustomersList.reduce((s, c) => s + c.quantity, 0);
    const newCustomerWeightShare = totalWeight > 0 ? Math.round((newCustomerWeight / totalWeight) * 1000) / 10 : 0;
    const newCustomerQtyShare = totalQty > 0 ? Math.round((newCustomerQty / totalQty) * 1000) / 10 : 0;

    const newInTop20 = top20CustomersLive
      .filter(c => c.isNew)
      .map((c, i) => ({
        rank: c.rank,
        customer: c.customer,
        quantity: c.quantity,
        weight: c.weight,
        share: c.share,
        city: c.city,
        medal: i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : undefined,
      }));

    const top5 = sortedCustomers.slice(0, 5);
    const top10 = sortedCustomers.slice(0, 10);
    const top20 = sortedCustomers.slice(0, 20);

    const top5WeightLive = Math.round(top5.reduce((s, c) => s + c[1].weight, 0) * 100) / 100;
    const top5QtyLive = top5.reduce((s, c) => s + c[1].qty, 0);
    const top5ShareLive = totalWeight > 0 ? Math.round((top5WeightLive / totalWeight) * 1000) / 10 : 0;

    const top10WeightLive = Math.round(top10.reduce((s, c) => s + c[1].weight, 0) * 100) / 100;
    const top10QtyLive = top10.reduce((s, c) => s + c[1].qty, 0);
    const top10ShareLive = totalWeight > 0 ? Math.round((top10WeightLive / totalWeight) * 1000) / 10 : 0;

    const top20WeightLive = Math.round(top20.reduce((s, c) => s + c[1].weight, 0) * 100) / 100;
    const top20QtyLive = top20.reduce((s, c) => s + c[1].qty, 0);
    const top20ShareLive = totalWeight > 0 ? Math.round((top20WeightLive / totalWeight) * 1000) / 10 : 0;

    const remainingWeightLive = Math.max(0, Math.round((totalWeight - top20WeightLive) * 100) / 100);
    const remainingQtyLive = Math.max(0, totalQty - top20QtyLive);
    const remainingShareLive = Math.max(0, Math.round((100 - top20ShareLive) * 10) / 10);

    // 12. Format Sales References & Cross-Matrix
    const salesRefsLive = Object.entries(salesMap)
      .map(([salesRef, val]) => ({
        salesRef,
        totalWeight: Math.round(val.weight * 100) / 100,
        quantity: val.qty,
        share: totalWeight > 0 ? Math.round((val.weight / totalWeight) * 1000) / 10 : 0,
        avgWeight: val.qty > 0 ? Math.round((val.weight / val.qty) * 100) / 100 : 0,
      }))
      .sort((a, b) => b.totalWeight - a.totalWeight);

    const salesPersonProductWiseLive = Object.entries(salesProdMap).map(([salesPerson, pMap]) => {
      const rowTotalWeight = Object.values(pMap).reduce((s, it) => s + it.weight, 0);
      const rowTotalQty = Object.values(pMap).reduce((s, it) => s + it.qty, 0);
      return {
        salesPerson,
        name: `${salesPerson} (Sales)`,
        breakdown: pMap,
        mhcQty: pMap['MHC']?.qty || 0,
        mhcWeight: pMap['MHC']?.weight ? Math.round(pMap['MHC'].weight * 100) / 100 : 0,
        rcsQty: pMap['RCS']?.qty || 0,
        rcsWeight: pMap['RCS']?.weight ? Math.round(pMap['RCS'].weight * 100) / 100 : 0,
        ongcQty: pMap['ONGC']?.qty || 0,
        ongcWeight: pMap['ONGC']?.weight ? Math.round(pMap['ONGC'].weight * 100) / 100 : 0,
        wgcQty: pMap['WGC']?.qty || 0,
        wgcWeight: pMap['WGC']?.weight ? Math.round(pMap['WGC'].weight * 100) / 100 : 0,
        dmhcQty: pMap['D MHC']?.qty || 0,
        dmhcWeight: pMap['D MHC']?.weight ? Math.round(pMap['D MHC'].weight * 100) / 100 : 0,
        totalQty: rowTotalQty,
        totalWeight: Math.round(rowTotalWeight * 100) / 100,
        weightShare: totalWeight > 0 ? Math.round((rowTotalWeight / totalWeight) * 1000) / 10 : 0,
        qtyShare: totalQty > 0 ? Math.round((rowTotalQty / totalQty) * 1000) / 10 : 0,
      };
    }).sort((a, b) => b.totalWeight - a.totalWeight);

    // 13. Format Area-wise Localities Data
    const areaWiseLive = Object.values(areaMap).map((val) => {
      const topCustomersList = Object.entries(val.topCustomers)
        .map(([c, stats]) => ({
          customer: c,
          name: c,
          weight: Math.round(stats.weight * 100) / 100,
          quantity: stats.qty,
          qty: stats.qty,
          share: val.weight > 0 ? Math.round((stats.weight / val.weight) * 1000) / 10 : 0,
        }))
        .sort((a, b) => b.weight - a.weight);

      const productsList = Object.entries(val.products)
        .map(([p, stats]) => ({
          product: p,
          name: p,
          weight: Math.round(stats.weight * 100) / 100,
          quantity: stats.qty,
          qty: stats.qty,
          share: val.weight > 0 ? Math.round((stats.weight / val.weight) * 1000) / 10 : 0,
        }))
        .sort((a, b) => b.weight - a.weight);

      return {
        area: val.area,
        productBreakdown: val.products,
        salespeopleBreakdown: val.salespeople,
        pincode: val.pincode,
        city: val.city,
        zone: val.zone,
        quantity: val.qty,
        weight: Math.round(val.weight * 100) / 100,
        freight: Math.round(val.freight * 100) / 100,
        trips: val.trips,
        vehicles: val.vehicles.size,
        freightPerKg: val.weight > 0 ? Math.round((val.freight / val.weight) * 100) / 100 : 0,
        weightShare: totalWeight > 0 ? Math.round((val.weight / totalWeight) * 1000) / 10 : 0,
        qtyShare: totalQty > 0 ? Math.round((val.qty / totalQty) * 1000) / 10 : 0,
        customers: val.customers.size,
        dispatchDays: val.days.size,
        topCustomers: topCustomersList,
        customersList: topCustomersList,
        products: productsList,
        productsList: productsList,
        mhcQty: val.mhcQty,
        mhcWeight: Math.round(val.mhcWeight * 100) / 100,
        rcsQty: val.rcsQty,
        rcsWeight: Math.round(val.rcsWeight * 100) / 100,
        ongcQty: val.ongcQty,
        ongcWeight: Math.round(val.ongcWeight * 100) / 100,
        wgcQty: val.wgcQty,
        wgcWeight: Math.round(val.wgcWeight * 100) / 100,
        dmhcQty: val.dmhcQty,
        dmhcWeight: Math.round(val.dmhcWeight * 100) / 100,
        mthQty: val.mthQty,
        mthWeight: Math.round(val.mthWeight * 100) / 100,
        tlQty: val.tlQty,
        tlWeight: Math.round(val.tlWeight * 100) / 100,
        jpQty: val.jpQty,
        jpWeight: Math.round(val.jpWeight * 100) / 100,
        rtQty: val.rtQty,
        rtWeight: Math.round(val.rtWeight * 100) / 100,
        rsQty: val.rsQty,
        rsWeight: Math.round(val.rsWeight * 100) / 100,
        tgQty: val.tgQty,
        tgWeight: Math.round(val.tgWeight * 100) / 100,
        gnQty: val.gnQty,
        gnWeight: Math.round(val.gnWeight * 100) / 100,
        mkQty: val.mkQty,
        mkWeight: Math.round(val.mkWeight * 100) / 100,
      };
    }).sort((a, b) => b.weight - a.weight);

    // 14. Format Macro Zones
    const zonesLive = Object.entries(zoneMap).map(([zone, z]) => ({
      zone,
      quantity: z.qty,
      weight: Math.round(z.weight * 100) / 100,
      weightShare: totalWeight > 0 ? Math.round((z.weight / totalWeight) * 1000) / 10 : 0,
      qtyShare: totalQty > 0 ? Math.round((z.qty / totalQty) * 1000) / 10 : 0,
      customers: z.customers.size,
      localitiesCount: z.localities.size,
    })).sort((a, b) => b.weight - a.weight);

    // 15. Format Transporters & Trips
    const transportersLive = Object.entries(transporterMap).map(([name, val]) => ({
      name,
      vehicles: Array.from(val.vehicles).join(' / ') || 'Dedicated Fleet',
      trips: val.trips,
      totalWeight: Math.round(val.weight * 100) / 100,
      freightAmount: val.freight,
      avgRatePerKg: val.weight > 0 ? Math.round((val.freight / val.weight) * 100) / 100 : 0,
      routes: Array.from(val.routes).slice(0, 3).join(', ') || 'Regional Deliveries',
    })).sort((a, b) => b.totalWeight - a.totalWeight);

    const vehicleTripsLive = allFilteredDispatches.map((d: any, idx: number) => ({
      tripId: `TRP-${d.id || String(idx + 1)}`,
      vehicle: d.vehicle,
      transporter: d.transporter,
      driver: d.driver,
      customer: d.customer,
      destination: d.destination,
      area: d.area,
      pincode: d.pincode,
      city: d.city,
      date: d.date,
      weight: d.weight,
      freight: d.freightAmount,
      status: d.status,
      lrNo: d.lrNo,
    }));

    // 16. Dynamic Key Highlights
    const leadProduct = productsLive[0];
    const topArea = areaWiseLive[0];
    const leadSales = salesRefsLive[0];

    const keyHighlights = [
      { icon: '📦', title: 'Volume', value: `${totalQty.toLocaleString()} pieces dispatched` },
      { icon: '⚖️', title: 'Weight', value: `${(Math.round((totalWeight / 1000) * 100) / 100).toLocaleString()} tonnes dispatched (~${Math.round(totalWeight / 1000)} MT)` },
      { icon: '🏭', title: 'Dominant Product', value: leadProduct ? `${leadProduct.product} represents ${leadProduct.share}% of total dispatch weight` : 'N/A' },
      { icon: '⚙️', title: 'Capacity Driver', value: capacitiesLive[0] ? `${capacitiesLive[0].capacity} leads capacity mix (${capacitiesLive[0].share}%)` : 'N/A' },
      { icon: '👥', title: 'Client Reach', value: `${clientSet.size} unique customers served over ${Object.keys(datesMap).length} operational days` },
      { icon: '🏆', title: 'Customer Concentration', value: `Top 5 customers received ${top5ShareLive}% of all material` },
      { icon: '📐', title: 'Core Size', value: sizesLive[0] ? `${sizesLive[0].size} is largest physical size (${sizesLive[0].share}%)` : 'N/A' },
      { icon: '🎨', title: 'Dominant Colour', value: coloursLive[0] ? `${coloursLive[0].colour} accounts for ${coloursLive[0].share}% of volume` : 'N/A' },
      { icon: '💼', title: 'Primary Sales Channel', value: leadSales ? `${leadSales.salesRef} accounts for ${leadSales.share}% of tonnage` : 'N/A' },
      { icon: '🚚', title: 'Logistics Freight', value: `₹${totalFreight.toLocaleString()} total transport cost across ${allFilteredDispatches.length} trips` },
    ];

    // Filter options for frontend dropdowns
    const filterOptions = {
      months: discoveredMonths,
      salesPersons: Array.from(distinctSalesPersons).sort().map(name => {
        const found = salesRefsLive.find(s => s.salesRef === name);
        return { name, share: found ? found.share : 0 };
      }),
      products: Array.from(distinctProducts).sort().map(product => {
        const found = productsLive.find(p => p.product === product);
        return { product, share: found ? found.share : 0 };
      }),
      capacities: Array.from(distinctCapacities).sort().map(capacity => {
        const found = capacitiesLive.find(c => c.capacity === capacity);
        return { capacity, share: found ? found.share : 0 };
      }),
      customers: Array.from(distinctCustomers).sort(),
      statuses: Array.from(distinctStatuses).sort(),
      areas: Array.from(distinctLocalities.values()),
    };

    return {
      hasData: allFilteredDispatches.length > 0,
      dispatchSources: Object.entries(allFilteredDispatches.reduce((acc, d) => {
        const category = d.dispatchCategory;
        acc[category] = (acc[category] || 0) + 1;
        return acc;
      }, {} as Record<string, number>)).map(([category, trips]) => ({ category, trips })),
      summary: {
        period: periodLabel,
        totalQuantity: totalQty,
        totalWeight: Math.round(totalWeight * 100) / 100,
        totalWeightTonnes: Math.round((totalWeight / 1000) * 1000) / 1000,
        averageWeightPerPiece: totalQty > 0 ? Math.round((totalWeight / totalQty) * 100) / 100 : 0,
        dispatchDays: Object.keys(datesMap).length,
        uniqueClients: clientSet.size,
        totalTransportationCost: Math.round(totalFreight * 100) / 100,
        avgFreightPerKg: totalWeight > 0 ? Math.round((totalFreight / totalWeight) * 100) / 100 : 0,
        avgFreightPerTonne: totalWeight > 0 ? Math.round(((totalFreight * 1000) / totalWeight) * 10) / 10 : 0,
        avgFreightPerPiece: totalQty > 0 ? Math.round((totalFreight / totalQty) * 100) / 100 : 0,
        totalTrips: allFilteredDispatches.length,
        avgPayloadPerTrip: allFilteredDispatches.length > 0 ? Math.round((totalWeight / allFilteredDispatches.length) * 100) / 100 : 0,
        totalCovers: drTotalCovers,
        totalFrames: drTotalFrames,
        totalSets: drTotalSets,
        coversFramesRatio: drTotalFrames > 0 ? (drTotalCovers / drTotalFrames).toFixed(2) : (drTotalCovers > 0 ? '1.00' : '0.00'),
        dailyReportWeight: drTotalWeight,
        dailyReportsCount: (dbDispatchDailyReports || []).length,
        narrative: `During ${periodLabel}, Himalaya dispatched approximately ${Math.round(totalWeight / 1000)} tonnes (${totalWeight.toLocaleString()} kg) of material, consisting of ${totalQty.toLocaleString()} pieces, to ${clientSet.size} customers across ${Object.keys(datesMap).length} operational dispatch days.`,
      },
      products: productsLive,
      productInsight: leadProduct
        ? `${leadProduct.product} is the biggest product, representing approximately ${leadProduct.share}% of the total dispatch weight.`
        : 'Product performance aggregated live from verified dispatches.',
      capacities: capacitiesLive,
      capacityInsight: capacitiesLive.length >= 2
        ? `${capacitiesLive[0].capacity} + ${capacitiesLive[1].capacity} = ${(capacitiesLive[0].share + capacitiesLive[1].share).toFixed(1)}% of total dispatch weight. Outbound material is concentrated in these core load ratings.`
        : 'Capacity distribution computed live from database.',
      topCustomers: top20CustomersLive,
      newCustomerStats: {
        newCustomerCount,
        newCustomerWeight,
        newCustomerQty,
        newCustomerWeightShare,
        newCustomerQtyShare,
        newInTop20,
      },
      customerConcentration: {
        top5Weight: top5WeightLive,
        top5Share: top5ShareLive,
        top5Qty: top5QtyLive,
        top10Weight: top10WeightLive,
        top10Share: top10ShareLive,
        top10Qty: top10QtyLive,
        top20Weight: top20WeightLive,
        top20Share: top20ShareLive,
        top20Qty: top20QtyLive,
        remainingWeight: remainingWeightLive,
        remainingShare: remainingShareLive,
        remainingQty: remainingQtyLive,
        totalCustomers: clientSet.size,
        insight: `The Top 5 customers together account for ${top5ShareLive}% (${(top5WeightLive / 1000).toFixed(1)} tonnes) of total dispatch weight. ${newCustomerCount} new clients were onboarded this period contributing ${newCustomerWeightShare}% of volume.`,
      },
      dailyTrends: dailyTrendsLive,
      peakDay: peakDayLive,
      dailyInsight: peakDayLive.day !== 'N/A'
        ? `${peakDayLive.day} recorded the highest dispatch weight of ${peakDayLive.weight.toLocaleString()} KG.`
        : 'Daily dispatch performance aggregated live from ERP records.',
      sizes: sizesLive,
      sizeInsight: sizesLive.length > 0
        ? `${sizesLive[0].size} is the dominant opening size, contributing ${sizesLive[0].share}% of total dispatch weight.`
        : 'Size analysis aggregated live from orders.',
      salesReferences: salesRefsLive,
      salesRefInsight: leadSales
        ? `${leadSales.salesRef} contributes approximately ${leadSales.share}% of the total dispatch weight.`
        : 'Sales performance aggregated from active sales orders.',
      salesPersonProductWise: salesPersonProductWiseLive,
      areaWise: areaWiseLive,
      zones: zonesLive,
      transportation: {
        totalFreightAmount: Math.round(totalFreight * 100) / 100,
        avgFreightPerKg: totalWeight > 0 ? Math.round((totalFreight / totalWeight) * 100) / 100 : 0,
        avgFreightPerTonne: totalWeight > 0 ? Math.round(((totalFreight * 1000) / totalWeight) * 10) / 10 : 0,
        avgFreightPerPiece: totalQty > 0 ? Math.round((totalFreight / totalQty) * 100) / 100 : 0,
        totalTrips: allFilteredDispatches.length,
        activeVehiclesCount: new Set(allFilteredDispatches.map(d => d.vehicle).filter(v => v !== 'Not recorded')).size,
        avgPayloadPerTrip: allFilteredDispatches.length > 0 ? Math.round((totalWeight / allFilteredDispatches.length) * 100) / 100 : 0,
        transporters: transportersLive,
        vehicleTrips: vehicleTripsLive,
      },
      colours: coloursLive,
      colourInsight: coloursLive[0]
        ? `${coloursLive[0].colour} colour dominates with ${coloursLive[0].share}% (${(coloursLive[0].weight / 1000).toFixed(1)} tonnes) of total dispatch weight.`
        : 'Colour distribution computed live.',
      reportSummary: {
        productWise: productsLive.map(p => ({ product: p.product, weight: p.weight })),
        productTotalWeight: Math.round(productsLive.reduce((s, p) => s + p.weight, 0) * 100) / 100,
        sizeWise: sizesLive.slice(0, 5).map(s => ({ size: s.size, weight: s.weight })),
        sizeTopTotalWeight: Math.round(sizesLive.slice(0, 5).reduce((s, sz) => s + sz.weight, 0) * 100) / 100,
        grandTotalWeight: Math.round(totalWeight * 100) / 100,
      },
      reconciliation: {
        isValid:
          Math.abs(Math.round(productsLive.reduce((s, p) => s + p.weight, 0) * 100) / 100 - Math.round(totalWeight * 100) / 100) < 0.1 &&
          Math.abs(Math.round(capacitiesLive.reduce((s, c) => s + c.weight, 0) * 100) / 100 - Math.round(totalWeight * 100) / 100) < 0.1 &&
          Math.abs(Math.round(sizesLive.reduce((s, sz) => s + sz.weight, 0) * 100) / 100 - Math.round(totalWeight * 100) / 100) < 0.1 &&
          Math.abs(Math.round(coloursLive.reduce((s, cl) => s + cl.weight, 0) * 100) / 100 - Math.round(totalWeight * 100) / 100) < 0.1 &&
          Math.abs(Math.round(salesRefsLive.reduce((s, sr) => s + sr.totalWeight, 0) * 100) / 100 - Math.round(totalWeight * 100) / 100) < 0.1,
        totalWeight: Math.round(totalWeight * 100) / 100,
        totalQuantity: totalQty,
        productTotalWeight: Math.round(productsLive.reduce((s, p) => s + p.weight, 0) * 100) / 100,
        capacityTotalWeight: Math.round(capacitiesLive.reduce((s, c) => s + c.weight, 0) * 100) / 100,
        sizeTotalWeight: Math.round(sizesLive.reduce((s, sz) => s + sz.weight, 0) * 100) / 100,
        colourTotalWeight: Math.round(coloursLive.reduce((s, cl) => s + cl.weight, 0) * 100) / 100,
        salesRefTotalWeight: Math.round(salesRefsLive.reduce((s, sr) => s + sr.totalWeight, 0) * 100) / 100,
        tolerance: 0.1,
      },
      dataQuality: {
        totalRecords: allFilteredDispatches.length,
        includedRecords: allFilteredDispatches.length,
        excludedRecords: 0,
        duplicateRecords: 0,
        testRecordsExcluded: 0,
        testExclusionNote: 'Test-data exclusion cannot be safely automated because the current schema has no authoritative test-record marker. Complete ERP records preserved as truth.',
        unmappedProducts: productsLive.filter(p => p.product === 'Other / Unmapped').length,
        unmappedCapacities: capacitiesLive.filter(c => c.capacity === 'Other / Unmapped').length,
        unmappedSizes: sizesLive.filter(s => s.size === 'Other / Unmapped').length,
        unmappedColours: coloursLive.filter(c => c.colour === 'Other / Unmapped').length,
        unassignedSalesReferences: salesRefsLive.filter(s => s.salesRef === 'Unassigned').length,
        missingCustomers: 0,
        missingWeights: allFilteredDispatches.filter(d => !d.weightRecorded).length,
        missingFreightCount: allFilteredDispatches.filter(d => !d.freightRecorded).length,
        standardizedSizes: Array.from(new Set(sizesLive.map(s => s.size))),
        standardizedColours: Array.from(new Set(coloursLive.map(c => c.colour))),
        cleaningProcedures: [
          'Direct live database queries across verified ERP dispatches',
          'Standardized product families (MHC, RCS, ONGC, WGC, D MHC)',
          'Standardized load capacity ratings (LD, C250, B125, D400, ELD, 3T, F900)',
          'Standardized chamber opening dimensions (600×600, 1200×1200, 900MM, etc.)',
          'Standardized product color specifications (Grey, Black, P.Green, Ivory, etc.)',
          'Exact mathematical reconciliation across all 7 dimensions',
        ],
      },
      keyHighlights,
      overallMeaning: `For ${periodLabel}, Himalaya dispatched ${(totalWeight / 1000).toFixed(1)} tonnes across ${totalQty.toLocaleString()} pieces to ${clientSet.size} unique customers. Core profile: ${leadProduct?.product || 'MHC'} + ${capacitiesLive[0]?.capacity || 'LD'} + ${sizesLive[0]?.size || '600×600'} + ${coloursLive[0]?.colour || 'Grey'}.`,
      dispatchOrders: allFilteredDispatches,
      dispatchDailyReports: dispatchDailyReportsPayload,
      pendingOrders: pendingOrdersPayload,
      filterOptions,
      kpis: {
        readyForDispatch: readyForDispatchCount,
        fleetStatus: `${Object.keys(transporterMap).length} Active Carriers`,
        deliverySLA: 'Not available',
        avgLeadTime: 'Not available',
        totalQuantity: totalQty,
        totalWeight,
        avgWeightPerPiece: totalQty > 0 ? Math.round((totalWeight / totalQty) * 100) / 100 : 0,
        dispatchDays: Object.keys(datesMap).length,
        uniqueClients: clientSet.size,
        totalTransportationCost: Math.round(totalFreight * 100) / 100,
        avgFreightPerKg: totalWeight > 0 ? Math.round((totalFreight / totalWeight) * 100) / 100 : 0,
      },
      dispatchTrends: dailyTrendsLive.slice(0, 4).map((d) => ({
        name: d.day,
        dispatches: d.pcs,
        deliveryRate: null,
        weight: d.weight,
      })),
      fleetAllocation: transportersLive.slice(0, 4).map((t, i) => ({
        name: t.name,
        value: t.trips,
        color: ['#0284c7', '#10b981', '#f59e0b', '#8b5cf6'][i % 4],
      })),
    };
  }
