'use client';

import React, { useEffect, useCallback } from 'react';
import { useERPStore, getProcurementAnalytics } from '../../store/erpStore';
import { 
  createMaterialIndent as createMaterialIndentAction,
  createPurchaseOrder as createPurchaseOrderAction,
  submitPurchaseOrder as submitPurchaseOrderAction,
  approvePurchaseOrder as approvePurchaseOrderAction,
  plantHeadApprovePurchaseOrder as plantHeadApprovePurchaseOrderAction,
  plantHeadRejectPurchaseOrder as plantHeadRejectPurchaseOrderAction,
  rejectPurchaseOrder as rejectPurchaseOrderAction,
  issuePurchaseOrder as issuePurchaseOrderAction,
  verifyPODelivery as verifyPODeliveryAction,
  approveGoodsReceiptNote as approveGoodsReceiptNoteAction,
  returnPurchaseOrderForCorrection as returnPurchaseOrderForCorrectionAction
} from '../../store/procurementActions';


// Re-export useERPStore for modules that import it via ERPContext (backward compatibility)
export { useERPStore } from '../../store/erpStore';
import { apiClient } from '../../lib/apiClient';
import { deepEqual } from '../../lib/deepEqual';
import { useNotificationStore } from '../../store/notificationStore';
import { customersReadRepository } from '../../services/customers/customersReadRepository';
import { leadsReadRepository } from '../../services/leads/leadsReadRepository';
import { useAuthStore } from '../../store/authStore';
import { SEEDED_INVENTORY_ITEMS } from '../data/inventoryMasterData';
import { hasPermission } from '../../services/permissions/permissionService';
import { isCustomerBlindRole } from '../utils/customerPrivacy';

import { purchaseIndentService } from '../../services/procurement/purchaseIndentService';
import { purchaseOrderService } from '../../services/procurement/purchaseOrderService';
import { grnService } from '../../services/procurement/grnService';
import { vendorInvoiceService } from '../../services/procurement/vendorInvoiceService';
import { vendorPaymentService } from '../../services/procurement/vendorPaymentService';
import { backendFetch } from '../../lib/backendFetch';
import { rootReducer } from '../../engine/reducers';

let syncInFlight = false;
let lastSyncStartedAt = 0;
let lastSyncedUserKey = '';
let initialReadLoadedForUser = '';

if (typeof window !== 'undefined') {
  window.addEventListener('auth:logout', () => {
    syncInFlight = false;
    lastSyncStartedAt = 0;
    lastSyncedUserKey = '';
    initialReadLoadedForUser = '';
  });
}

function isSelfManagedFastRoute(pathname) {
  if (!pathname) return false;
  return (
    pathname.startsWith('/plant-head/incoming-orders') ||
    pathname.startsWith('/plant-head/planning') ||
    pathname.startsWith('/dispatch') ||
    pathname.startsWith('/super-admin') ||
    pathname.startsWith('/hr') ||
    pathname.startsWith('/back-office') ||
    pathname.startsWith('/finance')
  );
}

function isSalesCrmRoute(pathname) {
  if (!pathname) return false;
  return (
    pathname.startsWith('/sales') ||
    pathname.startsWith('/supersales') ||
    pathname.startsWith('/crm') ||
    pathname.startsWith('/orders')
  );
}

function extractArray(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.data?.items)) return payload.data.items;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
}

export const useERP = () => {
  const store = useERPStore();
  const addNotification = useNotificationStore(state => state.addNotification);
  const currentUser = useAuthStore(auth => auth.user);

  const notify = useCallback((title, message, role) => {
    if (addNotification) {
      addNotification({
        title,
        message,
        targetRole: role,
        read: false,
        timestamp: new Date().toISOString()
      });
    }
  }, [addNotification]);

  const isBlindRole = isCustomerBlindRole(currentUser);
  const customersReadEnabled =
    !isBlindRole &&
    process.env.NEXT_PUBLIC_BACKEND_CUSTOMERS_READ === 'true' &&
    hasPermission(currentUser, 'sales.customers.read');
  const leadsReadEnabled =
    !isBlindRole &&
    process.env.NEXT_PUBLIC_BACKEND_LEADS_READ !== 'false' &&
    hasPermission(currentUser, 'sales.leads.read');

  const replaceCustomerCache = store.replaceCustomerCache;
  const replaceLeadCache = store.replaceLeadCache;

  // 1. Initial hydration mount effect — deduplicated globally per user & skipped on non-Sales routes
  useEffect(() => {
    let cancelled = false;
    const currentPath = typeof window !== 'undefined' ? window.location.pathname : '';
    const userKey = String(currentUser?.id || currentUser?.sub || currentUser?.email || '');
    if (!userKey || !isSalesCrmRoute(currentPath)) {
      return;
    }
    if (initialReadLoadedForUser === userKey) {
      return;
    }
    initialReadLoadedForUser = userKey;

    async function loadBackendReadData() {
      if (customersReadEnabled) store.setCustomersLoading?.(true);
      if (leadsReadEnabled) store.setLeadsLoading?.(true);
      
      const promises = [];
      
      const pCustomers = customersReadEnabled
        ? customersReadRepository.list({ page: 1, pageSize: 100 })
        : Promise.resolve({ skipped: true, type: 'customers' });
        
      const pLeads = leadsReadEnabled
        ? leadsReadRepository.list({ page: 1, pageSize: 100 })
        : Promise.resolve({ skipped: true, type: 'leads' });

      const [customersResult, leadsResult] = await Promise.allSettled([
        pCustomers,
        pLeads,
      ]);

      if (customersReadEnabled) {
        store.setCustomersLoading?.(false);
        if (customersResult.status === 'fulfilled' && !cancelled && replaceCustomerCache) {
          replaceCustomerCache(customersResult.value.data);
          store.setCustomersError?.(null);
        } else if (customersResult.status === 'rejected' && !cancelled) {
          console.warn('[ERPContext] Customers backend load failed:', customersResult.reason);
          store.setCustomersError?.(customersResult.reason?.message || 'Failed to load customers');
        }
      }

      if (leadsReadEnabled) {
        store.setLeadsLoading?.(false);
        if (leadsResult.status === 'fulfilled' && !cancelled && replaceLeadCache) {
          replaceLeadCache(leadsResult.value.data);
          store.setLeadsError?.(null);
        } else if (leadsResult.status === 'rejected' && !cancelled) {
          console.warn('[ERPContext] Leads backend load failed:', leadsResult.reason);
          store.setLeadsError?.(leadsResult.reason?.message || 'Failed to load leads');
        }
      }
    }

    if (customersReadEnabled || leadsReadEnabled) {
      void loadBackendReadData();
    }

    return () => {
      cancelled = true;
    };
  }, [customersReadEnabled, leadsReadEnabled, replaceCustomerCache, replaceLeadCache]);

  const syncData = useCallback(async (force = false) => {
    const now = Date.now();
    const authUserForKey = useAuthStore.getState().user;
    const rawPathForKey = typeof window !== 'undefined' ? (window.location.pathname || '').toLowerCase() : '';
    const routeBucket =
      rawPathForKey.startsWith('/store') ||
      rawPathForKey.startsWith('/procurement') ||
      rawPathForKey.startsWith('/finance/po') ||
      rawPathForKey.startsWith('/finance/purchase') ||
      rawPathForKey.startsWith('/finance/vendor') ||
      rawPathForKey.startsWith('/plant-head/indent') ||
      rawPathForKey.startsWith('/plant-head/purchase') ||
      rawPathForKey.startsWith('/plant-head/material') ||
      rawPathForKey.startsWith('/super-admin/purchase')
        ? 'proc'
        : rawPathForKey.startsWith('/plant-head/raw-inventory')
        ? 'inv'
        : rawPathForKey.startsWith('/sales') || rawPathForKey.startsWith('/supersales')
        ? 'sales'
        : rawPathForKey.startsWith('/super-admin/audit') || rawPathForKey.startsWith('/admin/audit')
        ? 'audit'
        : 'none';
    const currentUserKey = `${String(authUserForKey?.id || authUserForKey?.sub || authUserForKey?.email || '')}::${routeBucket}`;
    const cooldownMs = force ? 250 : 60_000;
    if (syncInFlight || (lastSyncedUserKey === currentUserKey && now - lastSyncStartedAt < cooldownMs)) return;
    lastSyncStartedAt = now;
    lastSyncedUserKey = currentUserKey;
    syncInFlight = true;
    try {
      const currentStore = useERPStore.getState();
      const currentState = currentStore.state;
      
      // Legacy /admin-ops/customers route removed — avoid blocking serial 404 round-trip on every mount
      const customersRes = { success: true, customers: [] };

      const latestStore = useERPStore.getState();
      const latestState = latestStore.state;
      const currentProcurement = latestState.procurement || {};
      const currentSales = latestState.sales || {};

      // The access token lives in memory only — never in sessionStorage.
      const token = typeof window !== 'undefined' ? useAuthStore.getState().accessToken : null;
      
      let materialIndents = [];
      let purchaseOrders = [];
      let goodsReceiptNotes = [];
      let vendorInvoices = [];
      let vendorPayments = [];
      let rawInventory = [];
      let warehouses = [];
      let suppliers = [];
      let products = [];
      let auditLogs = [];
      let fetchedReminders = [];

      if (token) {
        try {
          const authUser = useAuthStore.getState().user;
          const role = authUser?.role || '';
          const currentPath = typeof window !== 'undefined' ? (window.location.pathname || '').toLowerCase() : '';
          const isBackOffice = role.toLowerCase().includes('back') && role.toLowerCase().includes('office');
          const isProcurementRole = ['Super Admin', 'Admin', 'Procurement', 'Procurement Executive', 'Plant Head', 'Finance', 'Store'].some(r => role.toLowerCase().includes(r.toLowerCase()));

          // Route-scope background hydration so panels NEVER waste 4-11 parallel API calls on data they don't display!
          const isProcurementRoute =
            currentPath.startsWith('/store') ||
            currentPath.startsWith('/procurement') ||
            currentPath.startsWith('/finance/po') ||
            currentPath.startsWith('/finance/purchase') ||
            currentPath.startsWith('/finance/vendor') ||
            currentPath.startsWith('/plant-head/indent') ||
            currentPath.startsWith('/plant-head/purchase') ||
            currentPath.startsWith('/plant-head/material') ||
            currentPath.startsWith('/super-admin/purchase');
          const isInventoryCatalogRoute =
            currentPath.startsWith('/store') ||
            currentPath.startsWith('/procurement') ||
            currentPath.startsWith('/plant-head/raw-inventory') ||
            currentPath.startsWith('/plant-head/material');
          const isSalesRoute = currentPath.startsWith('/sales') || currentPath.startsWith('/supersales');
          const isAuditRoute = currentPath.startsWith('/super-admin/audit') || currentPath.startsWith('/admin/audit');

          const canReadProcurement = isProcurementRoute && (isProcurementRole || hasPermission(authUser, 'procurement.indents.read'));
          const canReadPOs = isProcurementRoute && (isProcurementRole || hasPermission(authUser, 'procurement.purchase_orders.read'));
          const canReadGRNs = isProcurementRoute && (isProcurementRole || hasPermission(authUser, 'procurement.grns.read'));
          const canReadVendorInvoices =
            isProcurementRoute && (
              ['Super Admin', 'Admin', 'Finance', 'Procurement'].some(r => role.toLowerCase().includes(r.toLowerCase())) ||
              hasPermission(authUser, 'procurement.invoices.read')
            );
          const canReadVendorPayments =
            isProcurementRoute && (
              ['Super Admin', 'Admin', 'Finance', 'Procurement'].some(r => role.toLowerCase().includes(r.toLowerCase())) ||
              hasPermission(authUser, 'procurement.payments.read')
            );
          const canReadProductsCatalog = (isInventoryCatalogRoute || isSalesRoute) && [
            'Super Admin', 'Admin', 'Store', 'Production', 'Plant Head', 'Sales', 'SuperSales', 'Finance', 'Procurement'
          ].some(r => role.toLowerCase().includes(r.toLowerCase())) && !isBackOffice;
          const canReadOperationsCatalog = isInventoryCatalogRoute && [
            'Super Admin', 'Admin', 'Store', 'Production', 'Plant Head', 'Finance', 'Procurement'
          ].some(r => role.toLowerCase().includes(r.toLowerCase())) && !isBackOffice;
          const canReadAudit = isAuditRoute && (authUser?.role === 'Super Admin' || authUser?.role === 'Admin');
          const canReadReminders = isSalesRoute && (
            authUser?.role === 'Sales Executive' ||
            authUser?.role === 'SuperSales' ||
            (authUser?.role && String(authUser.role).startsWith('SuperSales')) ||
            authUser?.role === 'Sales Manager' ||
            authUser?.role === 'Super Admin' ||
            authUser?.role === 'Admin'
          );

          // Execute only the route-relevant panel sync fetches in parallel
          const [
            indentsRes,
            posRes,
            grnsRes,
            invoicesRes,
            paymentsRes,
            productsRaw,
            warehousesRaw,
            suppliersRaw,
            stockRaw,
            auditRaw,
            remindersRaw,
          ] = await Promise.all([
            canReadProcurement ? purchaseIndentService.list({ limit: 100 }).catch(() => []) : Promise.resolve([]),
            canReadPOs ? purchaseOrderService.list({ limit: 100 }).catch(() => []) : Promise.resolve([]),
            canReadGRNs ? grnService.list({ limit: 100 }).catch(() => []) : Promise.resolve([]),
            canReadVendorInvoices ? vendorInvoiceService.list({ limit: 100 }).catch(() => []) : Promise.resolve([]),
            canReadVendorPayments ? vendorPaymentService.list({ limit: 100 }).catch(() => []) : Promise.resolve([]),
            canReadProductsCatalog ? backendFetch('/api/backend/products?page=1&limit=100').catch(() => []) : Promise.resolve([]),
            canReadOperationsCatalog ? backendFetch('/api/backend/warehouses').catch(() => []) : Promise.resolve([]),
            canReadOperationsCatalog ? backendFetch('/api/backend/suppliers').catch(() => []) : Promise.resolve([]),
            canReadOperationsCatalog ? backendFetch('/api/backend/inventory/stock-levels').catch(() => []) : Promise.resolve([]),
            canReadAudit ? backendFetch('/api/backend/admin/audit-logs?page=1&limit=50').catch(() => []) : Promise.resolve([]),
            canReadReminders ? backendFetch('/api/backend/sales/reminders').catch(() => []) : Promise.resolve([]),
          ]);

          materialIndents = extractArray(indentsRes);
          purchaseOrders = extractArray(posRes);
          goodsReceiptNotes = extractArray(grnsRes);
          vendorInvoices = extractArray(invoicesRes);
          vendorPayments = extractArray(paymentsRes);
          products = extractArray(productsRaw);
          warehouses = extractArray(warehousesRaw);
          suppliers = extractArray(suppliersRaw);
          auditLogs = extractArray(auditRaw);
          fetchedReminders = extractArray(remindersRaw);

          const stockLevels = extractArray(stockRaw);
          const itemsList = stockLevels.length > 0 ? stockLevels : (canReadOperationsCatalog ? SEEDED_INVENTORY_ITEMS : []);

          rawInventory = itemsList.map((item, idx) => ({
            id: String(item.id || item.productId || item.code || `RM-ID-${idx + 1}`),
            srNo: item.srNo || idx + 1,
            code: item.code || item.sku || item.product?.sku || `HCPPL${String(idx + 1).padStart(3, '0')}`,
            material: item.itemName || item.material || item.name || item.product?.name || 'Material',
            category: item.category || item.product?.category || 'Hardware',
            unit: item.unit || item.product?.unit || 'PCS',
            stock: Number(item.balance ?? item.availableQuantity ?? item.quantity ?? item.stock ?? 0),
            minStock: Number(item.minStock ?? item.minimumStock ?? item.reorderLevel ?? 20),
            reorderLevel: Number(item.minStock ?? item.minimumStock ?? item.reorderLevel ?? 20),
            rate: Number(item.rate ?? item.unitPrice ?? 0),
          }));
        } catch (e) {
          console.error('[ERPContext] Failed to load data from backend:', e);
        }
      }

      let dispatches = latestState.dispatches || [];
      let vendorReturns = latestState.vendorReturns || [];
      let notifications = latestState.notifications || [];
      let analysisRequests = latestState.analysisRequests || [];
      let reminders = (fetchedReminders && fetchedReminders.length > 0) ? fetchedReminders : (latestState.reminders || []);

      const normalizedPurchaseOrders = purchaseOrders.map(po => {
        const vName = po.supplier?.name || po.snapshot?.vendorName || po.vendorName || po.supplierName || '—';
        const vId = po.supplier?.publicId || po.supplier?.id || po.supplierId || po.vendorId || '—';
        return {
          ...po,
          vendorName: vName,
          supplierName: vName,
          vendorId: vId,
          supplierId: po.supplierId || po.supplier?.id || vId,
          snapshot: {
            ...(po.snapshot || {}),
            vendorName: vName,
            supplierName: vName,
          }
        };
      });

      const normalizedGRNs = goodsReceiptNotes.map(grn => {
        const vName = grn.purchaseOrder?.supplier?.name || grn.purchaseOrder?.snapshot?.vendorName || grn.vendorName || grn.supplierName || '—';
        const vId = grn.purchaseOrder?.supplier?.publicId || grn.purchaseOrder?.supplier?.id || grn.vendorId || '—';
        return {
          ...grn,
          vendorName: vName,
          supplierName: vName,
          vendorId: vId,
        };
      });

      const nextState = {
        ...latestState,
        customers: !customersReadEnabled && customersRes.success ? (customersRes.customers || customersRes.data || []) : latestState.customers || [],
        workOrders: latestState.workOrders || [],
        dispatches,
        notifications,
        vendorReturns,
        analysisRequests,
        purchaseIndents: materialIndents,
        purchaseOrders: normalizedPurchaseOrders,
        goodsReceipts: normalizedGRNs,
        vendorInvoices,
        vendorPayments,
        rawInventory,
        warehouses,
        suppliers,
        products,
        procurementAuditLogs: auditLogs,
        reminders,
        procurement: {
          ...currentProcurement,
          materialIndents,
          purchaseOrders: normalizedPurchaseOrders,
          goodsReceiptNotes: normalizedGRNs,
          suppliers
        },
        // Sales is local-canonical. Never hydrate it from the legacy mock API.
        sales: {
          leads: Array.isArray(currentSales.leads) ? currentSales.leads : [],
          samples: Array.isArray(currentSales.samples) ? currentSales.samples : [],
          quotations: Array.isArray(currentSales.quotations) ? currentSales.quotations : [],
          orders: Array.isArray(currentSales.orders) ? currentSales.orders : [],
          paymentConfirmations: Array.isArray(currentSales.paymentConfirmations) ? currentSales.paymentConfirmations : [],
          replacementRequests: Array.isArray(currentSales.replacementRequests) ? currentSales.replacementRequests : [],
          returnRequests: Array.isArray(currentSales.returnRequests) ? currentSales.returnRequests : [],
        },
      };

      if (!deepEqual(nextState, latestState)) {
        latestStore.setState(nextState);
      }
    } catch (err) {
      console.error('[ERPContext] Failed to sync data', err);
    } finally {
      syncInFlight = false;
    }
  }, [customersReadEnabled]);

  const customState = {
    ...store.state,
    customers: customersReadEnabled
      ? (store.state?.serverCache?.customers || [])
      : (store.state?.customers || []),
    sales: {
      ...store.state?.sales,
      leads: leadsReadEnabled
        ? (store.state?.serverCache?.leads || [])
        : (store.state?.sales?.leads || [])
    }
  };

  return {
    ...store,
    state: customState,
    setState: store.setState,
    hasHydrated: store.hasHydrated,

    // ── Sales domain actions (grouped namespace) ──────────────────────────
    salesActions: store.salesActions,

    // ── Backwards-compatible shims ────────────────────────────────────────
    verifyFinancePayment: store.verifyFinancePayment,
    rejectFinancePayment: store.rejectFinancePayment,
    approveOrderQC: store.approveOrderQC,
    failOrderQC: store.failOrderQC,
    submitForQC: store.submitForQC,
    submitQCInspection: store.submitQCInspection,
    startReproduction: store.startReproduction,
    completeReproduction: store.completeReproduction,
    createDispatchRecord: store.createDispatchRecord,
    startDispatchDelivery: store.startDispatchDelivery,
    confirmDelivered: store.confirmDelivered,
    submitSalesPayment: store.submitSalesPayment,
    closeOrder: store.closeOrder,
    updateRequestStatus: ((id, status, data) => {}),

    // --- Procurement Actions ---
    createMaterialIndent: async (payload) => {
      const res = await createMaterialIndentAction(payload, 'Store Portal');
      notify('Indent Created', 'A new material indent is awaiting approval', 'Plant Head');
      return res;
    },
    approveMaterialIndent: (id, quantity, remarks) => {
      const res = store.approveMaterialIndent(id, quantity, remarks);
      notify('Indent Approved', 'Material indent has been approved by Plant Head', 'Finance');
      return res;
    },
    returnMaterialIndent: (id, remarks) => {
      const res = store.returnMaterialIndent(id, remarks);
      notify('Indent Returned', 'Material indent returned for correction', 'Store');
      return res;
    },
    rejectMaterialIndent: (id, remarks) => {
      const res = store.rejectMaterialIndent(id, remarks);
      notify('Indent Rejected', 'Material indent has been rejected', 'Store');
      return res;
    },
    createPurchaseIndent: (data) => {
      const res = store.createPurchaseIndent(data);
      notify('Indent Created', 'A new purchase indent is awaiting approval', 'Plant Head');
      return res;
    },
    updatePurchaseIndent: store.updatePurchaseIndent,
    resubmitPurchaseIndent: store.resubmitPurchaseIndent,
    approvePurchaseIndent: (id, quantity, remarks) => {
      const res = store.approvePurchaseIndent(id, quantity, remarks);
      notify('Indent Approved', 'Indent has been approved by Plant Head', 'Finance');
      return res;
    },
    rejectPurchaseIndent: store.rejectPurchaseIndent,
    cancelPurchaseIndent: store.cancelPurchaseIndent,
    createPurchaseOrderFromIndent: async (indentId, poData) => {
      const res = await createPurchaseOrderAction(indentId, poData, 'Finance');
      notify('PO Created', 'Draft PO has been created', 'Finance');
      return res;
    },
    updatePurchaseOrder: store.updatePurchaseOrder,
    submitPurchaseOrder: async (id) => {
      const res = await submitPurchaseOrderAction(id, 'Finance');
      notify('PO Submitted', 'PO is awaiting approval', 'Super Admin');
      return res;
    },
    approvePurchaseOrder: async (id, remarks, approver) => {
      const res = await approvePurchaseOrderAction(id, remarks || 'Approved', approver || 'Super Admin');
      notify('PO Approved', 'PO has been approved', 'Finance');
      return res;
    },
    plantHeadApprovePurchaseOrder: async (id, remarks, approver) => {
      const res = await plantHeadApprovePurchaseOrderAction(id, remarks || 'Approved by Plant Head', approver || 'Plant Head');
      notify('PO Approved', 'PO has been approved by Plant Head', 'Finance');
      return res;
    },
    plantHeadRejectPurchaseOrder: async (id, remarks) => {
      const res = await plantHeadRejectPurchaseOrderAction(id, remarks || 'Rejected by Plant Head', 'Plant Head');
      notify('PO Rejected', 'PO has been rejected by Plant Head', 'Finance');
      return res;
    },
    rejectPurchaseOrder: async (id, remarks) => {
      const res = await rejectPurchaseOrderAction(id, remarks || 'Rejected', 'Super Admin');
      notify('PO Rejected', 'PO has been rejected', 'Finance');
      return res;
    },
    returnPurchaseOrder: async (id, remarks) => {
      const res = await returnPurchaseOrderForCorrectionAction(id, remarks || 'Correction needed', 'Super Admin');
      notify('PO Returned', 'PO has been returned for correction', 'Finance');
      return res;
    },
    returnPurchaseOrderForCorrection: async (id, remarks) => {
      const res = await returnPurchaseOrderForCorrectionAction(id, remarks || 'Correction needed', 'Super Admin');
      notify('PO Returned', 'PO has been returned for correction', 'Finance');
      return res;
    },
    issuePurchaseOrder: async (id, payload = {}) => {
      // The backend action expects a JSON object. Older callers supplied a
      // display PO number here, which produced a JSON string body and caused
      // NestJS to reject the request before the status transition.
      const actionPayload = typeof payload === 'string' ? {} : payload;
      const res = await issuePurchaseOrderAction(id, actionPayload);
      notify('PO Issued', `Purchase Order ${res?.poNumber || res?.poNo || id} has been issued`, 'Store');
      return res;
    },
    acceptPurchaseOrderByVendor: store.acceptPurchaseOrderByVendor,
    amendPurchaseOrder: store.amendPurchaseOrder,
    cancelPurchaseOrder: store.cancelPurchaseOrder,

    createGoodsReceipt: async (poId, data) => {
      const res = await verifyPODeliveryAction(poId, data, 'Store Operator');
      notify('GRN Created', 'Delivery verified and GRN generated', 'Finance');
      return res;
    },
    verifyPODelivery: async (poId, data) => {
      const res = await verifyPODeliveryAction(poId, data, 'Store Operator');
      notify('GRN Created', 'Delivery verified and GRN generated', 'Finance');
      return res;
    },
    approveGoodsReceipt: async (id, remarks) => {
      const res = await approveGoodsReceiptNoteAction(id, remarks || 'Approved', 'Finance');
      notify('QC Approved', 'Goods Receipt has passed Quality Check', 'Store');
      return res;
    },
    approveGoodsReceiptNote: async (id, remarks) => {
      const res = await approveGoodsReceiptNoteAction(id, remarks || 'Approved', 'Finance');
      notify('QC Approved', 'Goods Receipt has passed Quality Check', 'Store');
      return res;
    },
    rejectGoodsReceipt: store.rejectGoodsReceipt,
    postGoodsReceiptToStock: (id) => {
      store.postGoodsReceiptToStock(id);
      notify('Stock Posted', 'Inventory updated. Ready for vendor payment processing.', 'Finance');
    },

    createVendorInvoice: store.createVendorInvoice,
    verifyVendorInvoice: store.verifyVendorInvoice,
    createVendorPayment: store.createVendorPayment,
    completeVendorPayment: (id, data) => {
      store.completeVendorPayment(id, data);
      notify('Payment Completed', 'Vendor payment has been processed successfully.', 'Store');
    },
    cancelVendorPayment: store.cancelVendorPayment,
    attachDocumentMeta: store.attachDocumentMeta,

    updateVendorReturnStatus: store.updateVendorReturnStatus,
    createReplacementGRN: store.createReplacementGRN,

    getProcurementAnalytics: () => getProcurementAnalytics ? getProcurementAnalytics(store.state) : {},

    dispatch: async (action) => {
      const { type, payload } = action;
      let nextState = { ...store.state };

      switch (type) {
        case 'UPDATE_ORDER_STATUS': {
          const orderId = payload.id || payload.orderId || payload.orderNo;
          if (typeof store.updateOrderStatus === 'function') {
            try {
              store.updateOrderStatus(orderId, payload.status, payload);
            } catch (err) {
              console.error('Strict order status transition failed:', err.message);
            }
          }
          // Also update state.sales.orders
          nextState.sales = {
            ...(nextState.sales || {}),
            orders: (nextState.sales?.orders || []).map(o =>
              (o.id === orderId || o.orderNo === orderId || o.orderNumber === orderId) ? { ...o, ...payload } : o
            ),
          };
          store.setState(nextState);
          break;
        }
        case 'UPDATE_ORDER': {
          const orderId = payload.orderNo || payload.id;
          try {
            if (payload.status === 'PLANT_ACCEPTED' || payload.workflowStatus === 'PLANT_ACCEPTED') {
              store.salesActions?.acceptOrderByPlantHead(orderId, { remarks: 'Accepted via Portal' }, 'Plant Head');
            } else if (payload.status === 'PRODUCTION_PLANNED' || payload.workflowStatus === 'PRODUCTION_PLANNED') {
              store.salesActions?.planOrder(orderId, { machine: payload.machineId || 'Main Assembly' }, 'Plant Head');
            } else if (payload.status === 'PRODUCTION_STARTED' || payload.workflowStatus === 'PRODUCTION_STARTED') {
              store.salesActions?.activateWorkOrder(orderId, 'Production');
            } else if (payload.status === 'PRODUCTION_COMPLETED' || payload.workflowStatus === 'PRODUCTION_COMPLETED') {
              store.salesActions?.completeProduction(orderId, 'Production');
            } else if (payload.status === 'QC_APPROVED' || payload.workflowStatus === 'QC_APPROVED') {
              store.salesActions?.approveQC(orderId, payload.remarks || 'Approved', 'QC');
            } else if (payload.dispatchStatus === 'Delivered') {
              store.salesActions?.confirmDelivery(orderId, 'Dispatch');
            }
          } catch (err) {
            console.error('Sales action mapping caught an invalid transition:', err.message);
          }
          break;
        }
        case 'ADD_NOTIFICATION':
          nextState.notifications = [...(nextState.notifications || []), payload];
          store.setState(nextState);
          break;
        case 'ADD_RAW_MATERIAL':
          nextState.rawInventory = [...(nextState.rawInventory || []), { ...payload, id: `RM-${Date.now()}` }];
          store.setState(nextState);
          break;
        case 'EDIT_RAW_MATERIAL':
          nextState.rawInventory = (nextState.rawInventory || []).map(m => m.id === payload.id ? { ...m, ...payload } : m);
          store.setState(nextState);
          break;
        case 'DELETE_RAW_MATERIAL':
          nextState.rawInventory = (nextState.rawInventory || []).filter(m => m.id !== payload.id);
          store.setState(nextState);
          break;
        default:
          if (typeof rootReducer === 'function') {
            nextState = rootReducer(nextState, action);
            store.setState(nextState);
          }
          break;
      }
    },

    createAnalysisRequest: store.createAnalysisRequest,
    saveAnalysisRequestDraft: store.saveAnalysisRequestDraft,
    updateAnalysisRequest: store.updateAnalysisRequest,
    submitAnalysisRequest: store.submitAnalysisRequest,
    startFinanceAnalysis: store.startFinanceAnalysis,
    returnAnalysisRequestToStore: store.returnAnalysisRequestToStore,
    rejectAnalysisRequestByFinance: store.rejectAnalysisRequestByFinance,
    submitAnalysisRequestToSuperAdmin: store.submitAnalysisRequestToSuperAdmin,
    returnAnalysisRequestToFinance: store.returnAnalysisRequestToFinance,
    returnAnalysisRequestToStoreByAdmin: store.returnAnalysisRequestToStoreByAdmin,
    rejectAnalysisRequestByAdmin: store.rejectAnalysisRequestByAdmin,
    approveAnalysisRequest: store.approveAnalysisRequest,
    approveTechnicalTrial: store.approveTechnicalTrial,
    startTrial: store.startTrial,
    submitTrialReport: store.submitTrialReport,
    requestTrialClarification: store.requestTrialClarification,
    completeAnalysisRequest: store.completeAnalysisRequest,

    // --- HR & Payroll Actions ---
    createPayrollBatch: store.createPayrollBatch,
    prepareSalary: store.prepareSalary,
    submitSalaryToSuperAdmin: store.submitSalaryToSuperAdmin,
    resubmitSalaryToSuperAdmin: store.resubmitSalaryToSuperAdmin,
    approveSalary: store.approveSalary,
    rejectSalary: store.rejectSalary,
    onHoldSalary: store.onHoldSalary,
    sendSalaryToFinance: store.sendSalaryToFinance,
    startSalaryPayment: store.startSalaryPayment,
    markSalaryAsPaid: store.markSalaryAsPaid,

    syncData,
  };
};

import { normalizeQuotation } from '../../services/sales/quotationNormalizer';

export const SalesBackendContext = React.createContext(null);

export const useSalesBackend = () => {
  const context = React.useContext(SalesBackendContext);
  if (!context) {
    throw new Error('useSalesBackend must be used within an ERPProvider');
  }
  return context;
};

export const ERPProvider = ({ children }) => {
  const { syncData, state } = useERP();
  const currentUser = useAuthStore(auth => auth.user);
  const userRoleStr = String(currentUser?.role || '').toLowerCase();
  const isSalesOrAdmin = userRoleStr.includes('sales') || userRoleStr.includes('admin') || userRoleStr.includes('super');
  const isDispatchUser = userRoleStr.includes('dispatch');
  const isPlantHeadUser = userRoleStr.includes('plant_head') || userRoleStr.includes('plant head') || userRoleStr.includes('plant-head');
  // Preload only for roles/permissions that actively consume SalesBackendContext salesOrders.
  // Exclude dispatch & plant-head users since they use dedicated fast backend endpoints
  // (/logistics/dispatches, /plant-head/incoming-orders, /plant-head/planning).
  const shouldLoadSalesOrders = Boolean(currentUser) && !isDispatchUser && !isPlantHeadUser && [
    'sales.orders.read',
    'production.workorder.read',
    'production.work_orders.manage',
    'store.read',
    'store.view',
    'store.materials.read',
    'admin.read',
    'super-admin.read',
    'admin.planthead.read',
    'planthead.read',
    'plant-head.read',
  ].some(permission => hasPermission(currentUser, permission));
  const shouldLoadLeads = Boolean(currentUser) && isSalesOrAdmin;
  const shouldLoadCustomers = Boolean(currentUser) && isSalesOrAdmin;

  const salesUserKey = JSON.stringify([currentUser?.id || currentUser?.sub, currentUser?.role]);
  const [salesOrdersUserKey, setSalesOrdersUserKey] = React.useState(null);
  const [salesOrders, setSalesOrders] = React.useState([]);
  const [salesOrdersPagination, setSalesOrdersPagination] = React.useState({
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 0,
  });
  const [salesOrdersLoading, setSalesOrdersLoading] = React.useState(false);
  const [salesOrdersError, setSalesOrdersError] = React.useState(null);

  const [quotations, setQuotations] = React.useState([]);
  const [quotationsLoading, setQuotationsLoading] = React.useState(false);
  const [quotationsError, setQuotationsError] = React.useState(null);

  const [leads, setLeads] = React.useState([]);
  const [leadsPagination, setLeadsPagination] = React.useState({
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 0,
  });
  const [leadsLoading, setLeadsLoading] = React.useState(false);
  const [leadsError, setLeadsError] = React.useState(null);

  const [customers, setCustomers] = React.useState([]);
  const [customersPagination, setCustomersPagination] = React.useState({
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 0,
  });
  const [customersLoading, setCustomersLoading] = React.useState(false);
  const [customersError, setCustomersError] = React.useState(null);

  const [samples, setSamples] = React.useState([]);
  const [samplesPagination, setSamplesPagination] = React.useState({
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 0,
  });
  const [samplesLoading, setSamplesLoading] = React.useState(false);
  const [samplesError, setSamplesError] = React.useState(null);

  const loadSalesOrders = useCallback(async (params = {}) => {
    const requestUser = useAuthStore.getState().user;
    const requestUserKey = JSON.stringify([requestUser?.id || requestUser?.sub, requestUser?.role]);
    const isCurrentUser = () => {
      const user = useAuthStore.getState().user;
      return requestUserKey === JSON.stringify([user?.id || user?.sub, user?.role]);
    };
    setSalesOrdersLoading(true);
    setSalesOrdersError(null);
    try {
      // Import dynamically to avoid circular dependencies if any
      const { getSalesReadRepository } = await import('../../services/sales/salesRepositoryFactory');
      const salesReadRepository = getSalesReadRepository();
      
      const result = await salesReadRepository.listOrders(params);

      if (!isCurrentUser()) return result;
      setSalesOrdersUserKey(requestUserKey);
      setSalesOrders(Array.isArray(result.data) ? result.data : []);
      setSalesOrdersPagination(result.pagination);
      return result;
    } catch (error) {
      if (!isCurrentUser()) throw error;
      console.error('Failed to load sales orders:', error);
      const errorMsg = error instanceof Error ? error.message : String(error);
      setSalesOrdersError(errorMsg);
      setSalesOrders([]);
      throw error;
    } finally {
      if (isCurrentUser()) setSalesOrdersLoading(false);
    }
  }, []);

  const loadLeads = useCallback(async (params = {}) => {
    setLeadsLoading(true);
    setLeadsError(null);
    try {
      const { LeadRepositoryFactory } = await import('../../services/leads/leadRepositoryFactory');
      const leadReadRepository = LeadRepositoryFactory.getReadRepository();
      
      const result = await leadReadRepository.listLeads(params);

      setLeads(Array.isArray(result.data) ? result.data : []);
      setLeadsPagination(result.pagination);
      return result;
    } catch (error) {
      setLeads([]);
      const errorMsg = error instanceof Error ? error.message : String(error);
      setLeadsError(errorMsg);
      throw error;
    } finally {
      setLeadsLoading(false);
    }
  }, []);

  const loadCustomers = useCallback(async (params = {}) => {
    setCustomersLoading(true);
    setCustomersError(null);
    try {
      const { customersReadRepository } = await import('../../services/customers/customersReadRepository');
      const result = await customersReadRepository.list({ pageSize: 1000, ...params });

      setCustomers(Array.isArray(result.data) ? result.data : []);
      setCustomersPagination(result.meta || result.pagination || { page: 1, pageSize: 1000, total: (Array.isArray(result.data) ? result.data.length : 0) });
      return result;
    } catch (error) {
      setCustomers([]);
      const errorMsg = error instanceof Error ? error.message : String(error);
      setCustomersError(errorMsg);
      throw error;
    } finally {
      setCustomersLoading(false);
    }
  }, []);

  const loadSamples = useCallback(async (params = {}) => {
    setSamplesLoading(true);
    setSamplesError(null);
    try {
      const { backendSamplesReadRepository } = await import('../../services/samples/backendSamplesReadRepository');
      const result = await backendSamplesReadRepository.list(params);

      const items = Array.isArray(result)
        ? result
        : Array.isArray(result?.data)
        ? result.data
        : Array.isArray(result?.items)
        ? result.items
        : [];
      setSamples(items);
      setSamplesPagination(result?.meta || result?.pagination || { page: 1, pageSize: 25, total: items.length });
      return items;
    } catch (error) {
      setSamples([]);
      const errorMsg = error instanceof Error ? error.message : String(error);
      setSamplesError(errorMsg);
      throw error;
    } finally {
      setSamplesLoading(false);
    }
  }, []);

  const loadQuotations = useCallback(async () => {
    setQuotationsLoading(true);
    setQuotationsError(null);
    try {
      const result = await backendFetch('/api/backend/crm/quotations?includeDeleted=true');
      setQuotations((Array.isArray(result) ? result : result?.data || []).map(normalizeQuotation));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setQuotationsError(message);
      console.warn('Unable to Load Quotations:', message);
    } finally {
      setQuotationsLoading(false);
    }
  }, []);

  const callWriteMethod = useCallback(async (methodName, ...args) => {
    const { getSalesWriteRepository } = await import('../../services/sales/salesRepositoryFactory');
    const repo = getSalesWriteRepository();
    if (!repo[methodName]) {
      throw new Error(`Write method ${methodName} not implemented in repository`);
    }
    return repo[methodName](...args);
  }, []);

  const callLeadWriteMethod = useCallback(async (methodName, ...args) => {
    const { LeadRepositoryFactory } = await import('../../services/leads/leadRepositoryFactory');
    const repo = LeadRepositoryFactory.getWriteRepository();
    if (!repo[methodName]) {
      throw new Error(`Write method ${methodName} not implemented in repository`);
    }
    return repo[methodName](...args);
  }, []);

  const callCustomerWriteMethod = useCallback(async (methodName, ...args) => {
    const { customersWriteRepository } = await import('../../services/customers/customersWriteRepository');
    const repo = customersWriteRepository;
    if (!repo[methodName]) {
      throw new Error(`Write method ${methodName} not implemented in repository`);
    }
    return repo[methodName](...args);
  }, []);

  const createOrder = useCallback((input, options) => callWriteMethod('createOrder', input, options), [callWriteMethod]);
  const convertQuotationToOrder = useCallback((input, options) => callWriteMethod('convertQuotationToOrder', input, options), [callWriteMethod]);
  const attachCustomerPo = useCallback((orderId, input, options) => callWriteMethod('attachCustomerPo', orderId, input, options), [callWriteMethod]);
  const runCreditCheck = useCallback((orderId, input, options) => callWriteMethod('runCreditCheck', orderId, input, options), [callWriteMethod]);
  const approveCreditException = useCallback((orderId, input, options) => callWriteMethod('approveCreditException', orderId, input, options), [callWriteMethod]);
  const confirmOrder = useCallback((orderId, input, options) => callWriteMethod('confirmOrder', orderId, input, options), [callWriteMethod]);
  const sendToPlantHead = useCallback((orderId, input, options) => callWriteMethod('sendToPlantHead', orderId, input, options), [callWriteMethod]);
  const cancelOrder = useCallback((orderId, input, options) => callWriteMethod('cancelOrder', orderId, input, options), [callWriteMethod]);
  
  const raiseCustomerComplaint = useCallback((input, options) => callWriteMethod('raiseCustomerComplaint', input, options), [callWriteMethod]);
  const requestReturn = useCallback((input, options) => callWriteMethod('requestReturn', input, options), [callWriteMethod]);
  const requestReplacement = useCallback((input, options) => callWriteMethod('requestReplacement', input, options), [callWriteMethod]);

  const createLead = useCallback((input, options) => callLeadWriteMethod('createLead', input, options), [callLeadWriteMethod]);
  const updateLead = useCallback((leadId, input, options) => callLeadWriteMethod('updateLead', leadId, input, options), [callLeadWriteMethod]);
  const qualifyLead = useCallback((leadId, input, options) => callLeadWriteMethod('qualifyLead', leadId, input, options), [callLeadWriteMethod]);
  const addLeadFollowup = useCallback((leadId, input, options) => callLeadWriteMethod('addFollowup', leadId, input, options), [callLeadWriteMethod]);
  const addLeadReminder = useCallback((leadId, input, options) => callLeadWriteMethod('addReminder', leadId, input, options), [callLeadWriteMethod]);
  const markLeadLost = useCallback((leadId, input, options) => callLeadWriteMethod('markLost', leadId, input, options), [callLeadWriteMethod]);
  const restoreLead = useCallback((leadId, input, options) => callLeadWriteMethod('restoreLead', leadId, input, options), [callLeadWriteMethod]);
  const deleteLead = useCallback(async (leadId, reason, options) => {
    const res = await callLeadWriteMethod('deleteLead', leadId, reason, options);
    if (loadLeads) void loadLeads();
    if (loadQuotations) void loadQuotations();
    if (loadSalesOrders) void loadSalesOrders();
    return res;
  }, [callLeadWriteMethod, loadLeads, loadQuotations, loadSalesOrders]);

  const deleteQuotation = useCallback(async (quotationId, reason = 'Deleted by user') => {
    const res = await backendFetch(`/api/backend/crm/quotations/${encodeURIComponent(quotationId)}?reason=${encodeURIComponent(reason)}`, {
      method: 'DELETE',
    });
    if (loadQuotations) void loadQuotations();
    if (loadSalesOrders) void loadSalesOrders();
    return res;
  }, [loadQuotations, loadSalesOrders]);

  const restoreQuotation = useCallback(async (quotationId) => {
    const res = await backendFetch(`/api/backend/crm/quotations/${encodeURIComponent(quotationId)}/restore`, {
      method: 'POST',
    });
    if (loadQuotations) void loadQuotations();
    if (loadSalesOrders) void loadSalesOrders();
    return res;
  }, [loadQuotations, loadSalesOrders]);

  const deleteOrder = useCallback(async (orderId, reason = 'Deleted by user', options) => {
    const res = await callWriteMethod('deleteOrder', orderId, reason, options);
    if (loadSalesOrders) void loadSalesOrders();
    return res;
  }, [callWriteMethod, loadSalesOrders]);

  const restoreOrder = useCallback(async (orderId, options) => {
    const res = await callWriteMethod('restoreOrder', orderId, options);
    if (loadSalesOrders) void loadSalesOrders();
    return res;
  }, [callWriteMethod, loadSalesOrders]);

  const updateOrder = useCallback(async (orderId, input, options) => {
    const res = await callWriteMethod('updateOrder', orderId, input, options);
    if (loadSalesOrders) await loadSalesOrders({ page: 1, pageSize: 500 });
    return res;
  }, [callWriteMethod, loadSalesOrders]);

  const createCustomer = useCallback((input, options) => callCustomerWriteMethod('create', input, options), [callCustomerWriteMethod]);
  const updateCustomer = useCallback((customerId, input, options) => callCustomerWriteMethod('update', customerId, input, options), [callCustomerWriteMethod]);
  const deactivateCustomer = useCallback((customerId, input, options) => callCustomerWriteMethod('deactivate', customerId, input, options), [callCustomerWriteMethod]);
  const restoreCustomer = useCallback((customerId, input, options) => callCustomerWriteMethod('restore', customerId, input, options), [callCustomerWriteMethod]);

  const callSampleWriteMethod = useCallback(async (methodName, ...args) => {
    const { backendSamplesWriteRepository } = await import('../../services/samples/backendSamplesWriteRepository');
    const repo = backendSamplesWriteRepository;
    if (!repo[methodName]) {
      throw new Error(`Write method ${methodName} not implemented in repository`);
    }
    return repo[methodName](...args);
  }, []);

  const createSample = useCallback((input, options) => callSampleWriteMethod('create', input, options), [callSampleWriteMethod]);
  const updateSample = useCallback((sampleId, input, options) => callSampleWriteMethod('update', sampleId, input, options), [callSampleWriteMethod]);
  const updateSampleStatus = useCallback((sampleId, status, expectedVersion, options) => callSampleWriteMethod('updateStatus', sampleId, status, expectedVersion, options), [callSampleWriteMethod]);

  const salesContextValue = React.useMemo(() => ({
    salesOrders: salesOrdersUserKey === salesUserKey ? salesOrders : [],
    salesOrdersPagination: salesOrdersUserKey === salesUserKey ? salesOrdersPagination : { page: 1, pageSize: 25, total: 0, totalPages: 0 },
    leads,
    leadsPagination,
    customers,
    customersPagination,
    samples,
    samplesPagination,
    quotations,
    loading: {
      salesOrders: salesOrdersLoading,
      leads: leadsLoading,
      customers: customersLoading,
      samples: samplesLoading,
      quotations: quotationsLoading,
    },
    errors: {
      salesOrders: salesOrdersError,
      leads: leadsError,
      customers: customersError,
      samples: samplesError,
      quotations: quotationsError,
    },
    loadSalesOrders,
    refreshSalesOrders: loadSalesOrders,
    loadLeads,
    refreshLeads: loadLeads,
    loadCustomers,
    refreshCustomers: loadCustomers,
    createOrder,
    convertQuotationToOrder,
    attachCustomerPo, 
    runCreditCheck,
    approveCreditException,
    confirmOrder,
    sendToPlantHead,
    cancelOrder,
    raiseCustomerComplaint,
    requestReturn,
    requestReplacement,
    createLead,
    updateLead,
    qualifyLead,
    addLeadFollowup,
    addLeadReminder,
    markLeadLost,
    restoreLead,
    deleteLead,
    createCustomer,
    updateCustomer,
    deactivateCustomer,
    restoreCustomer,
    deleteQuotation,
    restoreQuotation,
    deleteOrder,
    restoreOrder,
    updateOrder,
    loadSamples,
    refreshSamples: loadSamples,
    createSample,
    updateSample,
    updateSampleStatus,
    loadQuotations,
    refreshQuotations: loadQuotations,
  }), [
    salesUserKey, salesOrdersUserKey, salesOrders, salesOrdersPagination, leads, leadsPagination, customers, customersPagination, samples, samplesPagination, quotations,
    salesOrdersLoading, leadsLoading, customersLoading, samplesLoading, quotationsLoading, salesOrdersError, leadsError, customersError, samplesError, quotationsError,
    loadSalesOrders, loadLeads, loadCustomers, loadSamples, createOrder, convertQuotationToOrder, attachCustomerPo, 
    runCreditCheck, approveCreditException, confirmOrder, sendToPlantHead, cancelOrder, raiseCustomerComplaint, 
    requestReturn, requestReplacement, createLead, updateLead, qualifyLead, addLeadFollowup, addLeadReminder, 
    markLeadLost, restoreLead, deleteLead, createCustomer, updateCustomer, deactivateCustomer, restoreCustomer,
    deleteQuotation, restoreQuotation, deleteOrder, restoreOrder, updateOrder,
    createSample, updateSample, updateSampleStatus, loadQuotations
  ]);

  useEffect(() => {
    // Defer background store sync so the active page's primary API requests always load first,
    // and skip completely on self-managed routes that fetch their own live data directly.
    const currentPath = typeof window !== 'undefined' ? window.location.pathname : '';
    if (isSelfManagedFastRoute(currentPath)) {
      return;
    }
    const orders = state?.sales?.orders;
    if (!orders || (Array.isArray(orders) && orders.length === 0)) {
      const timer = setTimeout(() => {
        void syncData();
      }, 1200);
      return () => clearTimeout(timer);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shouldLoadQuotations = Boolean(currentUser) && (isSalesOrAdmin || hasPermission(currentUser, 'crm.quotations.read'));

  useEffect(() => {
    // Only preload the specific Sales/CRM collections needed by the active route
    // so pages like /sales/orders or /sales/payment-followup don't burst all 5 heavy endpoints.
    const currentPath = typeof window !== 'undefined' ? window.location.pathname : '';
    if (!isSalesCrmRoute(currentPath)) {
      return;
    }
    const pathLower = currentPath.toLowerCase();
    const isBroadSalesView =
      pathLower === '/sales' ||
      pathLower === '/supersales' ||
      pathLower.includes('/dashboard') ||
      pathLower.includes('/reports') ||
      pathLower.includes('/daily-task');
    const needsOrders =
      isBroadSalesView ||
      pathLower.includes('/orders') ||
      pathLower.includes('/customers') ||
      pathLower.includes('/payment') ||
      pathLower.includes('/create-payment');
    const needsLeads =
      isBroadSalesView ||
      pathLower.includes('/leads') ||
      pathLower.includes('/quotations/create');
    const needsCustomers =
      isBroadSalesView ||
      pathLower.includes('/customers') ||
      pathLower.includes('/leads') ||
      pathLower.includes('/orders') ||
      pathLower.includes('/quotations') ||
      pathLower.includes('/create-payment');
    const needsSamples = isBroadSalesView || pathLower.includes('/samples');
    const needsQuotations =
      isBroadSalesView ||
      pathLower.includes('/quotations') ||
      pathLower.includes('/orders/create');

    if (needsOrders && shouldLoadSalesOrders && (salesOrdersUserKey !== salesUserKey || salesOrders.length === 0)) loadSalesOrders().catch(e => console.warn('Skipping salesOrders:', e.message));
    if (needsLeads && shouldLoadLeads && leads.length === 0) loadLeads().catch(e => console.warn('Skipping leads:', e.message));
    if (needsCustomers && shouldLoadCustomers && customers.length === 0) loadCustomers().catch(e => console.warn('Skipping customers:', e.message));
    if (needsSamples && isSalesOrAdmin && samples.length === 0) loadSamples().catch(e => console.warn('Skipping samples:', e.message));
    if (needsQuotations && shouldLoadQuotations && quotations.length === 0) loadQuotations().catch(e => console.warn('Skipping quotations:', e.message));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salesUserKey, shouldLoadSalesOrders, shouldLoadLeads, shouldLoadCustomers, isSalesOrAdmin, shouldLoadQuotations]);

  return (
    <SalesBackendContext.Provider value={salesContextValue}>
      {children}
    </SalesBackendContext.Provider>
  );
};
