"use client";

import React, { useState, useMemo, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter, usePathname } from "next/navigation";
import {
  Truck,
  FileText,
  User,
  MapPin,
  Package,
  History,
  CheckCircle2,
  Image as ImageIcon,
  ExternalLink,
  X,
  Phone,
  Calendar,
  Search,
  RefreshCw,
  Download,
  Boxes,
  Factory,
  ArrowRight,
  ShieldCheck,
  Copy,
  Layers,
  Clock,
} from "lucide-react";

import { backendFetch } from "@/lib/backendFetch";
import { useAuth } from "@/shared/context/AuthContext";
import PaginationControl from "@/shared/components/PaginationControl";
import styles from "./dispatch-orders.module.css";

interface HistoryDispatch {
  id: string;
  dispatchNo: string;
  status: string;
  receivedBy: string | null;
  receiverPhone: string | null;
  deliveredAt: string | null;
  dispatchedAt: string | null;
  driverName: string | null;
  vehicleNumber: string | null;
  podUrl: string | null;
  salesOrder: {
    orderNumber: string;
    customer: {
      companyName: string;
    };
  };
}

export interface UnifiedPendingDispatchItem {
  id: string;
  itemType: "WORK_ORDER" | "TRADING_SALES_ORDER";
  orderNumber: string;
  orderDate?: string;
  customerName: string;
  salesPersonName?: string;
  projectName?: string;
  deliveryAddress: string;
  productName: string;
  productSku?: string;
  orderedQuantity?: number;
  dispatchedQuantity?: number;
  remainingQuantity?: number;
  isPartiallyDispatched?: boolean;
  approvedQuantity: string | number;
  salesOrderId?: string;
  salesOrderItemId?: string;
  workOrderId?: string;
  workOrderNumber?: string;
  productionPlanNumber?: string;
  productId?: string;
  dispatchCategory?: string;
}

interface PendingOrderGroup {
  orderKey: string;
  orderNumber: string;
  customerName: string;
  salesPersonName?: string;
  projectName?: string;
  deliveryAddress: string;
  salesOrderId?: string;
  totalQty: number;
  totalOrderedQty?: number;
  totalDispatchedQty: number;
  isPartiallyDispatched?: boolean;
  items: UnifiedPendingDispatchItem[];
}

function normalizeKey(str?: string | null): string {
  return String(str || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

function isValidCustomerName(name?: any): boolean {
  if (!name || typeof name !== "string") return false;
  const trimmed = name.trim();
  if (trimmed.length < 2) return false;
  const lower = trimmed.toLowerCase();
  if (
    lower === "n/a" ||
    lower === "na" ||
    lower === "null" ||
    lower === "undefined" ||
    lower === "factory stock staging" ||
    lower === "factory staging area" ||
    lower === "consignee client" ||
    lower === "customer designated delivery site" ||
    lower === "direct dispatch item" ||
    lower === "unknown" ||
    lower === "unknown customer" ||
    lower === "none" ||
    lower === "finished product" ||
    lower === "trading customer" ||
    lower.startsWith("trading customer") ||
    lower === "trading client" ||
    lower === "customer" ||
    lower === "client order" ||
    lower.startsWith("client order (") ||
    lower === "test company customer" ||
    lower === "test customer" ||
    lower === "sample customer" ||
    trimmed === "—" ||
    trimmed === "-" ||
    trimmed === "--"
  ) {
    return false;
  }
  return true;
}

function isProjectRedundant(projectName?: string | null, customerName?: string | null): boolean {
  if (!projectName) return true;
  const p = String(projectName).trim();
  if (!p || p === "—" || p === "N/A" || p === "null" || p === "undefined") return true;
  if (!customerName) return false;
  const c = String(customerName).trim();
  if (p.toLowerCase() === c.toLowerCase()) return true;

  const normP = normalizeKey(p);
  const normC = normalizeKey(c);
  if (!normP || normP === normC) return true;
  if (normP.includes(normC) || normC.includes(normP)) return true;

  return false;
}

function resolveCustomerName(entity?: any, ...fallbackEntities: any[]): string {
  const allEntities = [entity, ...fallbackEntities].filter(Boolean);

  // 0. Check if any entity has an authoritative Lead companyName that was incorrectly merged with SHYAM SOHAM REALTY
  for (const obj of allEntities) {
    if (!obj || typeof obj !== "object") continue;
    const leadComp =
      obj.quotation?.lead?.companyName ||
      obj.sourceQuotation?.lead?.companyName ||
      obj.lead?.companyName ||
      obj.productionPlan?.salesOrder?.quotation?.lead?.companyName ||
      obj.productionPlan?.salesOrder?.sourceQuotation?.lead?.companyName ||
      obj.productionPlan?.salesOrder?.lead?.companyName ||
      obj.salesOrder?.quotation?.lead?.companyName ||
      obj.salesOrder?.sourceQuotation?.lead?.companyName ||
      obj.salesOrder?.lead?.companyName ||
      obj.workOrder?.productionPlan?.salesOrder?.quotation?.lead?.companyName;

    if (isValidCustomerName(leadComp)) {
      const custComp = String(
        obj.customer?.companyName ||
        obj.salesOrder?.customer?.companyName ||
        obj.productionPlan?.salesOrder?.customer?.companyName ||
        ""
      ).trim();
      const normLead = String(leadComp).trim().toLowerCase();
      const normCust = custComp.toLowerCase();
      // If customer is SHYAM SOHAM REALTY or MENVOC INFRASTRUCTURE but the lead is a different company, authoritative lead company wins!
      if (
        (normCust.includes("shyam soham") || normCust.includes("menvoc infrastructure")) &&
        !normLead.includes("shyam soham") &&
        !normLead.includes("menvoc")
      ) {
        return String(leadComp).trim();
      }
    }
  }

  for (const obj of allEntities) {
    if (!obj) continue;

    if (typeof obj === "string") {
      if (isValidCustomerName(obj)) return obj.trim();
      continue;
    }

    if (typeof obj !== "object") continue;

    const directCandidates = [
      // 1. Direct customer relation
      obj.customer?.companyName,
      obj.customer?.name,
      obj.customer?.partyName,
      obj.customer?.buyerName,
      obj.customer?.clientName,
      obj.customer?.gstName,

      // 2. Direct name properties
      obj.customerName,
      obj.customerNameSnapshot,
      obj.clientName,
      obj.companyName,
      obj.partyName,
      obj.buyerName,

      // 3. Lead attached to quotation
      obj.quotation?.lead?.companyName,
      obj.quotation?.lead?.projectName,
      obj.quotation?.lead?.name,
      obj.quotation?.lead?.customerName,
      obj.quotation?.lead?.gstName,
      obj.quotation?.customerName,
      obj.quotation?.customer?.companyName,
      obj.quotation?.customer?.name,

      // 4. Lead attached to sourceQuotation
      obj.sourceQuotation?.lead?.companyName,
      obj.sourceQuotation?.lead?.projectName,
      obj.sourceQuotation?.lead?.name,
      obj.sourceQuotation?.lead?.customerName,
      obj.sourceQuotation?.lead?.gstName,
      obj.sourceQuotation?.customerName,
      obj.sourceQuotation?.customer?.companyName,
      obj.sourceQuotation?.customer?.name,

      // 5. Direct lead relation
      obj.lead?.companyName,
      obj.lead?.projectName,
      obj.lead?.name,
      obj.lead?.customerName,
      obj.lead?.gstName,

      // 6. Nested productionPlan -> salesOrder (Work Orders)
      obj.productionPlan?.salesOrder?.customer?.companyName,
      obj.productionPlan?.salesOrder?.customer?.name,
      obj.productionPlan?.salesOrder?.customerName,
      obj.productionPlan?.salesOrder?.customerNameSnapshot,
      obj.productionPlan?.salesOrder?.quotation?.lead?.companyName,
      obj.productionPlan?.salesOrder?.quotation?.lead?.projectName,
      obj.productionPlan?.salesOrder?.quotation?.customerName,
      obj.productionPlan?.salesOrder?.sourceQuotation?.lead?.companyName,
      obj.productionPlan?.salesOrder?.sourceQuotation?.lead?.projectName,
      obj.productionPlan?.salesOrder?.sourceQuotation?.customerName,
      obj.productionPlan?.salesOrder?.lead?.companyName,
      obj.productionPlan?.salesOrder?.lead?.projectName,

      // 7. Direct nested salesOrder (Work Orders / Finished Goods / Dispatches)
      obj.salesOrder?.customer?.companyName,
      obj.salesOrder?.customer?.name,
      obj.salesOrder?.customerName,
      obj.salesOrder?.customerNameSnapshot,
      obj.salesOrder?.quotation?.lead?.companyName,
      obj.salesOrder?.quotation?.lead?.projectName,
      obj.salesOrder?.quotation?.customerName,
      obj.salesOrder?.sourceQuotation?.lead?.companyName,
      obj.salesOrder?.sourceQuotation?.lead?.projectName,
      obj.salesOrder?.sourceQuotation?.customerName,
      obj.salesOrder?.lead?.companyName,
      obj.salesOrder?.lead?.projectName,

      // 8. Nested workOrder (Finished Goods)
      obj.workOrder?.productionPlan?.salesOrder?.customer?.companyName,
      obj.workOrder?.productionPlan?.salesOrder?.customerName,
      obj.workOrder?.productionPlan?.salesOrder?.quotation?.lead?.companyName,
      obj.workOrder?.productionPlan?.salesOrder?.sourceQuotation?.lead?.companyName,
      obj.workOrder?.customer?.companyName,
      obj.workOrder?.customerName,
      obj.workOrder?.companyName,

      // 9. Project fallback
      obj.projectName,
      obj.siteName,
    ];

    for (const cand of directCandidates) {
      if (isValidCustomerName(cand)) {
        return String(cand).trim();
      }
    }

    const addrSources = [obj.billingAddress, obj.shippingAddress, obj.salesOrder?.billingAddress, obj.salesOrder?.shippingAddress];
    for (const addr of addrSources) {
      if (addr && typeof addr === "object") {
        const addrCand = (addr as any).companyName || (addr as any).customerName || (addr as any).name || (addr as any).contactPerson;
        if (isValidCustomerName(addrCand)) {
          return String(addrCand).trim();
        }
      }
    }
  }

  for (const obj of allEntities) {
    if (!obj || typeof obj !== "object") continue;
    const soNo = obj.orderNumber || obj.salesOrder?.orderNumber || (obj as any).orderNo;
    if (soNo && typeof soNo === "string" && soNo.trim()) {
      return `Client Order (${soNo.trim()})`;
    }
  }

  return "Client Order";
}

function resolveProjectName(entity?: any, ...fallbackEntities: any[]): string {
  const allEntities = [entity, ...fallbackEntities].filter(Boolean);
  for (const obj of allEntities) {
    if (!obj || typeof obj !== "object") continue;
    const candidates = [
      obj.projectName,
      obj.siteName,
      obj.lead?.projectName,
      obj.quotation?.lead?.projectName,
      obj.sourceQuotation?.lead?.projectName,
      obj.productionPlan?.salesOrder?.quotation?.lead?.projectName,
      obj.productionPlan?.salesOrder?.sourceQuotation?.lead?.projectName,
      obj.productionPlan?.salesOrder?.projectName,
      obj.salesOrder?.quotation?.lead?.projectName,
      obj.salesOrder?.sourceQuotation?.lead?.projectName,
      obj.salesOrder?.projectName,
      obj.workOrder?.productionPlan?.salesOrder?.quotation?.lead?.projectName,
    ];
    for (const cand of candidates) {
      if (cand && typeof cand === "string" && cand.trim().length > 1 && cand.trim() !== "N/A") {
        return cand.trim();
      }
    }
  }
  return "";
}

const SEEDED_SALES_USER_MAP: Record<string, string> = {
  // UUIDs from Seed and DB
  "a286d9a7-07ca-4123-9431-9a4e16747d3b": "Sales 1",
  "a7809e00-c2d1-494d-8731-83ef09f92da8": "Sales 2",
  "9eb5887b-1af8-460f-ba9d-4ef757d83223": "Sales 3",
  "36657a96-18f8-41ad-abcd-b45f0f39d896": "Sales 4",
  "f4d7db21-43d3-463c-a117-9f4a116b26af": "Sales Five",
  "226c7089-c88d-4cb7-9782-26e5e231fa6c": "Sales Six",
  "1e7cc3df-f88c-4c20-9251-a88673a70fbc": "Sales Seven",
  "2d9982c3-7c79-4b08-bcbc-5aec1e91a20f": "SuperSales 1",
  "27f469e1-1fba-460d-a948-922d51af8ec7": "SuperSales 2",

  // Real Database UUIDs
  "154d8fbf-9a4e-4668-bf61-179da81d04be": "Sales 1",
  "31534e9b-724f-47bd-8e40-97462f603aeb": "Sales 2",
  "a3dd0133-c260-4c91-bac5-7e229d1d3671": "Sales 3",
  "bc833bfd-ce00-4515-ac81-4e973b7f289c": "Sales 4",
  "2c1961cd-7e40-4736-92ba-a0f982ee9558": "Sales Five",
  "2ba631e3-09fd-49e7-8a9e-386cc227a81e": "Sales Six",
  "b4e35bef-3ee6-4a56-9e33-bb79791b2170": "Sales Seven",
  "7c3a3b46-e26c-4404-96e9-63b83b86c460": "SuperSales 1",
  "cbdb5de9-d79d-48d7-b917-30d7b50f8ad3": "SuperSales 2",
  "6007bc63-eeb6-4e49-a3b1-f5d77be8734c": "Sales Eleven",
  "95d8c289-5341-4a96-98ca-47b690745f98": "Jyoti (Sales 12)",
  "e234eab6-4e7e-4d0e-97d9-56766004f357": "Sales Thirteen",
  "5f20dc83-3a53-4346-9b9a-c508bb0d0147": "Sales Fourteen",
  "6b986c85-e846-4b8b-9df6-c80d3d989160": "Trushna G",
  "5dbef6b2-9b73-4322-b4ac-50af45924cb6": "Moksha N",
  "8866c877-18cc-4ffa-b850-fcd568d12238": "Abbas B",
  "6583105f-5e9a-408d-81ab-8baca70219c6": "Hussain T",
  "3b3c4d40-94ec-4824-933c-260ebb2660e8": "Sana R",
  "a380ddcf-78e5-44b9-9be6-41e4b01a1f49": "Ravikant T",
  "90917af7-b7bd-454a-871b-95ff1e34dc36": "Sales Manager",

  // Emails
  "sales1@himalayaerp.com": "Sales 1",
  "sales2@himalayaerp.com": "Sales 2",
  "sales3@himalayaerp.com": "Sales 3",
  "sales4@himalayaerp.com": "Sales 4",
  "sales5@himalayaerp.com": "Sales Five",
  "sales6@himalayaerp.com": "Sales Six",
  "sales7@himalayaerp.com": "Sales Seven",
  "supersales1@himalayaerp.com": "SuperSales 1",
  "supersales2@himalayaerp.com": "SuperSales 2",
  "sales11@himalayaerp.com": "Sales Eleven",
  "sales12@himalayaerp.com": "Jyoti (Sales 12)",
  "sales13@himalayaerp.com": "Sales Thirteen",
  "sales14@himalayaerp.com": "Sales Fourteen",
  "trushna.g@himalayaerp.com": "Trushna G",
  "production@himalayaerp.com": "Production Planner",
  "moksha.n@himalayaerp.com": "Moksha N",
  "abbas.b@himalayaerp.com": "Abbas B",
  "hussain.t@himalayaerp.com": "Hussain T",
  "plant.h@himalayaerp.com": "Plant Head",
  "sana.r@himalayaerp.com": "Sana R",
  "ravikant.t@himalayaerp.com": "Ravikant T",

  // Aliases
  "sales1": "Sales 1",
  "sales2": "Sales 2",
  "sales3": "Sales 3",
  "sales4": "Sales 4",
  "sales5": "Sales Five",
  "sales6": "Sales Six",
  "sales7": "Sales Seven",
  "supersales1": "SuperSales 1",
  "supersales2": "SuperSales 2",
};

function isValidSalesPersonName(name?: any): boolean {
  if (!name || typeof name !== "string") return false;
  const t = name.trim();
  if (!t || t === "—" || t === "N/A" || t === "null" || t === "undefined" || t === "Sales Executive") return false;
  if (t.startsWith("usr_") || t.startsWith("user_") || t.startsWith("USR-")) return false;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t)) return false;
  return true;
}

function resolveSalesPersonName(entity?: any, ...fallbackEntities: any[]): string {
  const allEntities = [entity, ...fallbackEntities].filter(Boolean);
  let userMap: Map<string, string> | undefined = undefined;

  for (const obj of allEntities) {
    if (obj instanceof Map) {
      userMap = obj;
      continue;
    }
    if (!obj || typeof obj !== "object") continue;

    // 1. Direct salesExecutive object
    const execObj =
      obj.salesExecutive ||
      obj.salesOrder?.salesExecutive ||
      obj.quotation?.salesExecutive ||
      obj.quotation?.lead?.salesExecutive ||
      obj.sourceQuotation?.salesExecutive ||
      obj.sourceQuotation?.lead?.salesExecutive ||
      obj.productionPlan?.salesOrder?.salesExecutive ||
      obj.productionPlan?.salesOrder?.quotation?.lead?.salesExecutive ||
      obj.productionPlan?.salesOrder?.sourceQuotation?.lead?.salesExecutive ||
      obj.createdBy ||
      obj.salesOrder?.createdBy ||
      obj.customer?.salesExecutive;

    if (execObj && typeof execObj === "object") {
      const name = execObj.name ? String(execObj.name).trim() : "";
      if (isValidSalesPersonName(name)) return name;

      const email = execObj.email ? String(execObj.email).trim().toLowerCase() : "";
      if (email && SEEDED_SALES_USER_MAP[email]) return SEEDED_SALES_USER_MAP[email];
      if (email && userMap?.has(email)) return userMap.get(email)!;

      const id = execObj.id ? String(execObj.id).trim().toLowerCase() : "";
      if (id && SEEDED_SALES_USER_MAP[id]) return SEEDED_SALES_USER_MAP[id];
      if (id && userMap?.has(id)) return userMap.get(id)!;
    }

    // 2. Candidate fields
    const candidates = [
      obj.salesperson,
      obj.salespersonName,
      obj.salesPersonName,
      obj.salesPerson,
      typeof obj.salesExecutive === "string" ? obj.salesExecutive : null,
      obj.salesExecutiveName,
      obj.salesRep,
      obj.createdByName,
      obj.salesOrder?.salesperson,
      obj.salesOrder?.salespersonName,
      obj.salesOrder?.salesPersonName,
      obj.salesOrder?.salesExecutiveName,
      obj.quotation?.salesperson,
      obj.quotation?.salesPersonName,
      obj.quotation?.salesExecutiveName,
      obj.quotation?.lead?.salesExecutive?.name,
      obj.sourceQuotation?.salesperson,
      obj.sourceQuotation?.salesPersonName,
      obj.sourceQuotation?.salespersonName,
      obj.sourceQuotation?.createdByName,
      obj.productionPlan?.salesOrder?.salesperson,
      obj.productionPlan?.salesOrder?.salesExecutiveName,
      obj.productionPlan?.salesOrder?.quotation?.lead?.salesExecutive?.name,
      obj.salesExecutiveId,
      obj.salesOrder?.salesExecutiveId,
      obj.createdById,
    ];

    for (const cand of candidates) {
      if (!cand) continue;
      const val = String(cand).trim();
      if (!val) continue;
      const lower = val.toLowerCase();
      if (SEEDED_SALES_USER_MAP[val]) return SEEDED_SALES_USER_MAP[val];
      if (SEEDED_SALES_USER_MAP[lower]) return SEEDED_SALES_USER_MAP[lower];
      if (userMap?.has(lower)) return userMap.get(lower)!;
      if (userMap?.has(val)) return userMap.get(val)!;
      if (isValidSalesPersonName(val)) return val;
    }
  }

  return "Sales Executive";
}

function formatAddressValue(value?: any): string {
  if (!value) return "";
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || trimmed === "null" || trimmed === "undefined" || trimmed === "N/A" || trimmed === "Factory Staging Area" || trimmed === "Customer Designated Delivery Site") return "";
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        const parsed = JSON.parse(trimmed);
        return formatAddressValue(parsed);
      } catch {
        return trimmed;
      }
    }
    return trimmed;
  }

  if (typeof value === "object") {
    if (value.formattedAddress && typeof value.formattedAddress === "string") return value.formattedAddress.trim();
    if (value.fullAddress && typeof value.fullAddress === "string") return value.fullAddress.trim();
    if (value.address && typeof value.address === "string") return value.address.trim();

    const streetParts = [
      value.plotNo || value.plotNumber || value.doorNo,
      value.building || value.buildingName || value.premises,
      value.line1 || value.addressLine1 || value.street || value.street1 || value.streetAddress,
      value.line2 || value.addressLine2 || value.street2 || value.landmark || value.area,
      value.line3 || value.addressLine3 || value.locality || value.sector,
    ].filter((p): p is string => Boolean(p && String(p).trim()));

    const city = value.city || value.town || value.district || value.taluka;
    const state = value.state || value.province || value.region;
    const pin = value.postalCode || value.pincode || value.pinCode || value.zipCode || value.zip;
    const country = value.country || value.nation;

    const parts = [
      streetParts.join(", "),
      city,
      state,
      pin,
      country,
    ].filter((p): p is string => Boolean(p && String(p).trim()));

    return parts.join(", ");
  }

  return "";
}

function formatAddress(salesOrder?: any, customer?: any, workOrder?: any, fallbackSo?: any): string {
  const leadComp = String(
    salesOrder?.quotation?.lead?.companyName ||
    salesOrder?.sourceQuotation?.lead?.companyName ||
    salesOrder?.lead?.companyName ||
    workOrder?.productionPlan?.salesOrder?.quotation?.lead?.companyName ||
    ""
  ).toLowerCase();
  const isMismatchedShyam = !leadComp.includes("shyam soham") && leadComp.length > 2;

  const candidates = [
    // 1. Explicit shipping/delivery address on Sales Order (added by sales)
    salesOrder?.shippingAddress,
    salesOrder?.deliveryAddress,
    salesOrder?.siteAddress,
    salesOrder?.deliveryLocation,
    salesOrder?.destination,

    // 2. Authoritative lead addresses (added by salesperson during quote / order creation)
    salesOrder?.sourceQuotation?.lead?.deliveryAddress,
    salesOrder?.sourceQuotation?.lead?.address,
    salesOrder?.sourceQuotation?.lead?.siteAddress,
    salesOrder?.sourceQuotation?.lead?.shippingAddress,
    salesOrder?.quotation?.lead?.deliveryAddress,
    salesOrder?.quotation?.lead?.address,
    salesOrder?.quotation?.lead?.siteAddress,
    salesOrder?.quotation?.lead?.shippingAddress,
    salesOrder?.lead?.deliveryAddress,
    salesOrder?.lead?.address,
    salesOrder?.lead?.siteAddress,
    salesOrder?.lead?.shippingAddress,
    customer?.lead?.deliveryAddress,
    customer?.lead?.address,
    customer?.lead?.shippingAddress,

    // 3. Fallback SO if available
    fallbackSo?.shippingAddress,
    fallbackSo?.deliveryAddress,
    fallbackSo?.siteAddress,

    // 4. Source Quotation addresses
    salesOrder?.sourceQuotation?.shippingAddress,
    salesOrder?.sourceQuotation?.customerAddress,
    salesOrder?.sourceQuotation?.deliveryAddress,
    salesOrder?.sourceQuotation?.siteAddress,
    salesOrder?.quotation?.shippingAddress,
    salesOrder?.quotation?.customerAddress,
    salesOrder?.quotation?.deliveryAddress,

    // 5. Customer shipping address (skip if mismatched Shyam Soham address)
    isMismatchedShyam ? null : customer?.shippingAddress,
    isMismatchedShyam ? null : customer?.siteAddress,
    isMismatchedShyam ? null : customer?.deliveryAddress,
    isMismatchedShyam ? null : customer?.deliveryLocation,

    // 6. Customer billing / registered / office address
    isMismatchedShyam ? null : customer?.billingAddress,
    isMismatchedShyam ? null : customer?.address,
    isMismatchedShyam ? null : customer?.officeAddress,
    isMismatchedShyam ? null : customer?.registeredAddress,
    isMismatchedShyam ? null : customer?.factoryAddress,

    // 7. Direct work order customer or plan info
    workOrder?.deliveryAddress,
    workOrder?.customer?.shippingAddress,
    workOrder?.customer?.billingAddress,
    workOrder?.customer?.address,

    // 8. City / State / Pincode components if present
    salesOrder?.sourceQuotation?.lead ? { city: salesOrder.sourceQuotation.lead.city, state: salesOrder.sourceQuotation.lead.state, pincode: salesOrder.sourceQuotation.lead.pincode, country: salesOrder.sourceQuotation.lead.country } : null,
    salesOrder?.quotation?.lead ? { city: salesOrder.quotation.lead.city, state: salesOrder.quotation.lead.state, pincode: salesOrder.quotation.lead.pincode, country: salesOrder.quotation.lead.country } : null,
    customer && !isMismatchedShyam ? { city: customer.city, state: customer.state, pincode: customer.pincode, country: customer.country } : null,
  ];

  for (const c of candidates) {
    const formatted = formatAddressValue(c);
    if (formatted && formatted.length > 2 && formatted !== "N/A" && formatted !== "Factory Staging Area") {
      return formatted;
    }
  }

  return "—";
}

interface QueuePage<T> {
  data: T[];
  pagination: { page: number; total: number; totalPages: number };
  summary?: { totalPendingOrders: number; totalPartialOrders: number };
}

type DispatchOrdersTab = "pending" | "remaining" | "history";

function mapQueueOrder(order: any): PendingOrderGroup {
  const orderNumber = order.orderNo || order.orderId;
  const customerName = resolveCustomerName(order, order.customer);
  const salesPersonName = resolveSalesPersonName(order, order.customer) || "Sales Executive";
  const projectName = resolveProjectName(order, order.customer);
  const deliveryAddress = formatAddress(order, order.customer) || "—";
  const uniqueItems = new Map<string, UnifiedPendingDispatchItem>();
  for (const item of order.items) {
    const remaining = Number(item.remainingQuantity);
    const dispatched = Number(item.dispatchedQuantity);
    const key = item.salesOrderItemId || item.workOrderId || item.allocationId;
    uniqueItems.set(key, {
      id: item.allocationId,
      itemType: item.workOrderId ? "WORK_ORDER" : "TRADING_SALES_ORDER",
      orderNumber,
      orderDate: order.orderDate,
      customerName,
      salesPersonName,
      projectName,
      deliveryAddress,
      productName: item.productName || "Direct Dispatch Item",
      productSku: item.productCode,
      approvedQuantity: remaining,
      orderedQuantity: Number(item.orderedQuantity),
      dispatchedQuantity: dispatched,
      remainingQuantity: remaining,
      isPartiallyDispatched: dispatched > 0 && remaining > 0,
      salesOrderId: order.salesOrderId,
      salesOrderItemId: item.salesOrderItemId,
      workOrderId: item.workOrderId,
      workOrderNumber: item.workOrderNumber,
      productionPlanNumber: item.productionPlanNumber,
      productId: item.productId,
      dispatchCategory: item.dispatchCategory,
    });
  }

  const items = Array.from(uniqueItems.values());
  return {
    orderKey: order.salesOrderId || order.id,
    orderNumber,
    customerName,
    salesPersonName,
    projectName,
    deliveryAddress,
    salesOrderId: order.salesOrderId,
    totalQty: items.reduce((sum, item) => sum + (item.remainingQuantity ?? 0), 0),
    totalOrderedQty: items.reduce((sum, item) => sum + (item.orderedQuantity ?? 0), 0),
    totalDispatchedQty: items.reduce((sum, item) => sum + (item.dispatchedQuantity ?? 0), 0),
    isPartiallyDispatched: order.isPartiallyDispatched,
    items,
  };
}

function fetchDispatchOrdersPage(
  category: string,
  tab: DispatchOrdersTab,
  page: number,
  limit: number,
  search: string,
  cacheTtlMs: number,
) {
  const params = new URLSearchParams({
    category,
    page: String(page),
    limit: String(limit),
  });
  if (search) params.set("search", search);
  if (tab === "history") {
    params.set("status", "DELIVERED");
    params.set("sort", "delivered");
    return backendFetch<QueuePage<HistoryDispatch>>(
      `/api/backend/logistics/dispatches?${params}`,
      { cacheTtlMs },
    );
  }
  params.set("view", tab);
  return backendFetch<QueuePage<any>>(
    `/api/backend/logistics/dispatches/queue?${params}`,
    { cacheTtlMs },
  );
}

export default function DispatchOrdersPage() {
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useAuth();

  const isDispatch2User = 
    String(user?.email || "").toLowerCase() === "sahad.dispatch@himalayaerp.com" ||
    String(user?.role || "").toUpperCase().includes("DISPATCH_2") ||
    String(user?.role || "").toUpperCase().includes("DISPATCH 2") ||
    String(user?.role || "").toUpperCase().includes("CAT 2") ||
    user?.dispatchCategory === "D2";

  // Strict role / URL priority:
  // If user is navigating /dispatch-2, URL is authoritative -> isDispatch2 = true.
  // Otherwise, if user has role/category Dispatch 2 -> isDispatch2 = true.
  // Otherwise Dispatch 1 -> isDispatch2 = false.
  const isDispatch2 = Boolean(pathname?.includes("/dispatch-2"))
    ? true
    : isDispatch2User
    ? true
    : false;

  const basePath = isDispatch2 ? "/dispatch-2" : "/dispatch";
  const currentCategory = isDispatch2 ? "D2" : "D1";

  const [activeTab, setActiveTab] = useState<DispatchOrdersTab>("pending");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedPodImage, setSelectedPodImage] = useState<string | null>(null);
  const [copiedOrder, setCopiedOrder] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  useEffect(() => {
    if (search.trim() === debouncedSearch) return;
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setCurrentPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [debouncedSearch, search]);

  const {
    data: queuePage,
    isLoading,
    isRefetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ["pending-dispatch-unified-items", currentCategory, activeTab, currentPage, pageSize, debouncedSearch],
    queryFn: () => fetchDispatchOrdersPage(currentCategory, activeTab, currentPage, pageSize, debouncedSearch, 15000),
    enabled: activeTab !== "history",
    staleTime: 15000,
    refetchInterval: 60000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
  });
  const {
    data: historyPage,
    isLoading: isHistoryLoading,
    isRefetching: isHistoryRefetching,
    error: historyError,
    refetch: refetchHistory,
  } = useQuery({
    queryKey: ["delivery-history-dispatches", currentCategory, "orders", currentPage, pageSize, debouncedSearch],
    queryFn: () => fetchDispatchOrdersPage(currentCategory, "history", currentPage, pageSize, debouncedSearch, 30000),
    enabled: activeTab === "history",
    staleTime: 30000,
    refetchOnWindowFocus: false,
  });

  const activePage = activeTab === "history" ? historyPage : queuePage;
  const pagination = activePage?.pagination;
  useEffect(() => {
    if (pagination && currentPage > pagination.totalPages) {
      setCurrentPage(pagination.totalPages);
    }
  }, [currentPage, pagination]);

  const selectTab = (tab: DispatchOrdersTab) => {
    if (tab === activeTab) return;
    setCurrentPage(1);
    setActiveTab(tab);
  };
  const pageOrders = useMemo(() => (queuePage?.data ?? []).map(mapQueueOrder), [queuePage]);
  const pageHistory: HistoryDispatch[] = historyPage?.data ?? [];
  const totalPendingOrdersCount = queuePage?.summary?.totalPendingOrders ?? "—";
  const totalRemainingOrdersCount = queuePage?.summary?.totalPartialOrders ?? "—";
  const totalHistoryCount = historyPage?.pagination.total;
  const activeTotal = pagination?.total ?? 0;

  const refreshActivePage = () => {
    if (activeTab === "history") void refetchHistory();
    else void refetch();
  };

  const handleCreateOrderDispatch = (group: PendingOrderGroup) => {
    const params = new URLSearchParams();
    if (group.salesOrderId && !group.salesOrderId.includes("/")) {
      params.set("salesOrderId", group.salesOrderId);
    } else if (group.orderNumber) {
      params.set("salesOrderId", group.orderNumber);
    }
    if (group.orderNumber) {
      params.set("orderNumber", group.orderNumber);
    }
    const woIds = group.items
      .map((it) => it.workOrderId)
      .filter((id): id is string => Boolean(id && !id.includes("/")));
    if (woIds.length > 0) {
      params.set("workOrderIds", woIds.join(","));
    }
    const soItemIds = group.items
      .map((it) => it.salesOrderItemId)
      .filter((id): id is string => Boolean(id && !id.includes("/")));
    if (soItemIds.length > 0) {
      params.set("salesOrderItemId", soItemIds[0]);
    }
    if (group.deliveryAddress && group.deliveryAddress !== "—" && group.deliveryAddress !== "N/A" && group.deliveryAddress !== "Factory Staging Area") {
      params.set("deliveryAddress", group.deliveryAddress);
    }

    // Pass authoritative remaining quantities per item and order
    const itemRemainingMap: Record<string, number> = {};
    group.items.forEach((it) => {
      const rem = Number(it.remainingQuantity ?? it.approvedQuantity ?? 0);
      if (it.salesOrderItemId) itemRemainingMap[String(it.salesOrderItemId).toLowerCase()] = rem;
      if (it.workOrderId) itemRemainingMap[String(it.workOrderId).toLowerCase()] = rem;
      if (it.productId) itemRemainingMap[String(it.productId).toLowerCase()] = rem;
      if (it.productSku) itemRemainingMap[String(it.productSku).toLowerCase()] = rem;
    });
    if (Object.keys(itemRemainingMap).length > 0) {
      params.set("itemRemaining", JSON.stringify(itemRemainingMap));
    }
    if (group.totalQty > 0) {
      params.set("remainingQty", String(group.totalQty));
    }

    if (typeof window !== "undefined") {
      try {
        sessionStorage.setItem("himalaya_current_dispatch_group", JSON.stringify(group));
        if (group.orderNumber) {
          sessionStorage.setItem(`dispatch_order_items_${normalizeKey(group.orderNumber)}`, JSON.stringify(group.items));
        }
        if (group.salesOrderId) {
          sessionStorage.setItem(`dispatch_order_items_${String(group.salesOrderId).toLowerCase()}`, JSON.stringify(group.items));
        }
      } catch {}
    }

    router.push(`${basePath}/create-dispatch?${params.toString()}`);
  };

  const handleExportCsv = async () => {
    if (isExporting) return;
    setIsExporting(true);
    setExportError("");
    try {
      const csvChunks: string[] = [];
      const exportLimit = 100;
      let totalPages = 1;
      for (let page = 1; page <= totalPages; page += 1) {
        const response = await fetchDispatchOrdersPage(currentCategory, activeTab, page, exportLimit, debouncedSearch, 0);
        if (response.pagination.page < page) break;
        totalPages = response.pagination.totalPages;
        const orders = response.data;
        const rows = activeTab === "history"
          ? orders.map((d: HistoryDispatch) => ({
            "Dispatch Gate Pass": (d.dispatchNo || "").replace(/\s+/g, ""),
            "Sales Order": d.salesOrder?.orderNumber || "—",
            "Customer": resolveCustomerName(d.salesOrder, d),
            "Sales Person": resolveSalesPersonName(d.salesOrder, d) || "Sales Executive",
            "Received By": d.receivedBy || "—",
            "Receiver Mobile": d.receiverPhone || "—",
            "Driver": d.driverName || "—",
            "Vehicle Number": d.vehicleNumber || "—",
            "Delivered Timestamp": d.deliveredAt ? new Date(d.deliveredAt).toLocaleString("en-IN") : "—",
            "Status": d.status,
          }))
          : orders.flatMap((order) => mapQueueOrder(order).items).map((item) => ({
            "Order Number": item.orderNumber,
            "Customer": item.customerName,
            "Sales Person": item.salesPersonName || "Sales Executive",
            "Project": item.projectName || "—",
            "Delivery Address": item.deliveryAddress,
            "Product Item": item.productName,
            "SKU": item.productSku || "—",
            "Work Order #": item.workOrderNumber || "—",
            "Fulfillment Type": item.itemType === "WORK_ORDER" ? "Manufacturing" : "Trading",
            "Ordered Quantity": item.orderedQuantity ?? item.approvedQuantity,
            "Already Dispatched": item.dispatchedQuantity ?? 0,
            "Remaining Quantity": item.remainingQuantity ?? item.approvedQuantity,
          }));
        if (!rows.length) continue;
        if (!csvChunks.length) csvChunks.push(Object.keys(rows[0]).join(",") + "\n");
        csvChunks.push(rows.map((row) =>
          Object.values(row).map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(","),
        ).join("\n") + "\n");
      }
      if (!csvChunks.length) return;
      const blob = new Blob(csvChunks, { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${activeTab}_dispatches_${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch {
      setExportError("Manifest export failed. Try again.");
    } finally {
      setIsExporting(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedOrder(text);
    setTimeout(() => setCopiedOrder(null), 2000);
  };

  const formatCleanNo = (num?: string | null) => {
    if (!num) return "—";
    return num.replace(/\s*-\s*/g, "-").replace(/\s+/g, "");
  };

  return (
    <div className={styles.pageContainer}>
      <div className={styles.contentWrapper}>
        {/* ─── DEDICATED ISOLATED PORTAL HEADER ─── */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '16px',
          background: '#FFFFFF',
          padding: '14px 20px',
          borderRadius: '12px',
          border: '1px solid #E2E8F0',
          boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: '10px',
              background: isDispatch2 ? '#ECFDF5' : '#EEF2FF',
              color: isDispatch2 ? '#059669' : '#4F46E5',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: '15px'
            }}>
              {isDispatch2 ? 'SD' : 'RA'}
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '15px', fontWeight: 800, color: '#0F172A' }}>
                  {isDispatch2
                    ? 'Dispatch 2 Fulfillment Queue — Trading Products (Cat 2)'
                    : 'Dispatch 1 Fulfillment Queue — Manufacturing (Cat 1)'}
                </span>
                <span style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: '12px',
                  background: isDispatch2 ? '#D1FAE5' : '#E0E7FF',
                  color: isDispatch2 ? '#065F46' : '#3730A3'
                }}>
                  {isDispatch2 ? '🛍️ Direct Trading Queue' : '🏭 QC Passed Work Orders'}
                </span>
              </div>
              <div style={{ fontSize: '12px', color: '#64748B', marginTop: '2px' }}>
                {isDispatch2 ? (
                  <span>Incharge: <strong>Sahad Dispatch</strong> (sahad.dispatch@himalayaerp.com) · Direct Sales Order ➔ Dispatch 2</span>
                ) : (
                  <span>Incharge: <strong>Ravikant T</strong> (ravikant.t@himalayaerp.com) · Plant Head ➔ Work Orders ➔ QC Inspection ➔ Dispatch 1</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ─── MAIN WORKSPACE CARD ─── */}
        <div className={styles.mainCard} style={{ marginTop: 0 }}>
          
          {/* Controls Bar: Tabs & Search Filter */}
          <div className={styles.controlBar}>
            
            {/* Tab Switcher Wrapper (Horizontally scrollable) */}
            <div className={styles.tabSwitcherWrapper}>
              <div className={styles.tabSwitcher}>
                <button
                  type="button"
                  onClick={() => selectTab("pending")}
                  className={`${styles.tabBtn} ${activeTab === "pending" ? styles.tabBtnActive : ""}`}
                >
                  <Package size={15} />
                  <span>Pending Queue</span>
                  <span className={`${styles.tabBadge} ${activeTab === "pending" ? styles.tabBadgeActive : ""}`}>
                    {totalPendingOrdersCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => selectTab("remaining")}
                  className={`${styles.tabBtn} ${activeTab === "remaining" ? styles.tabBtnActive : ""}`}
                >
                  <Layers size={15} />
                  <span>Remaining Queue</span>
                  <span className={`${styles.tabBadge} ${activeTab === "remaining" ? styles.tabBadgeActive : ""}`}>
                    {totalRemainingOrdersCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => selectTab("history")}
                  className={`${styles.tabBtn} ${activeTab === "history" ? styles.tabBtnActive : ""}`}
                >
                  <History size={15} />
                  <span>Dispatch History & POD</span>
                  <span className={`${styles.tabBadge} ${activeTab === "history" ? styles.tabBadgeActive : ""}`}>
                    {totalHistoryCount ?? "—"}
                  </span>
                </button>
              </div>
            </div>

            {/* Filter Toolbar */}
            <div className={styles.filterToolbar}>
              <div className={styles.searchBox}>
                <Search size={16} className={styles.searchIcon} />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={
                    activeTab === "pending"
                      ? "Search order #, customer, product or delivery address..."
                      : activeTab === "remaining"
                      ? "Search partially dispatched order #, customer or product..."
                      : "Search dispatch #, sales order, customer, driver or receiver..."
                  }
                  className={styles.searchInput}
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className={styles.searchClear}
                    title="Clear search"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              <div className={styles.toolbarActions}>
                <button
                  type="button"
                  onClick={refreshActivePage}
                  className={styles.btnActionLight}
                  title="Refresh dispatch data"
                >
                  <RefreshCw size={14} className={isRefetching || isHistoryRefetching ? "animate-spin" : ""} />
                  <span>Refresh</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={isExporting || activeTotal === 0 || search.trim() !== debouncedSearch}
                  className={styles.btnActionPrimary}
                  title="Export current view to CSV"
                >
                  <Download size={14} />
                  <span>{isExporting ? "Exporting…" : "Export Manifest"}</span>
                </button>
              </div>
              {exportError && <p role="alert">{exportError}</p>}
            </div>
          </div>

          {/* ─── 3. TAB 1: PENDING QUEUE (ORDER-WISE PRESENTATION) ─── */}
          {activeTab === "pending" && (
            <div className={styles.queueBody}>
              
              {/* Loading Skeleton */}
              {isLoading && (
                <div className={styles.loadingSkeleton}>
                  <div className={styles.skeletonRow} />
                  <div className={styles.skeletonRow} />
                  <div className={styles.skeletonRow} />
                </div>
              )}

              {/* Error State */}
              {error && !isLoading && (
                <div className={styles.emptyState}>
                  <div className={styles.emptyIconBox} style={{ color: "#ef4444", background: "#fef2f2" }}>
                    <ShieldCheck size={28} />
                  </div>
                  <h3 className={styles.emptyTitle}>Unable to Load Dispatch Orders</h3>
                  <p className={styles.emptyDesc}>
                    An error occurred while fetching staging records from the backend. Please check your network or try refreshing.
                  </p>
                  <button
                    type="button"
                    onClick={() => refetch()}
                    className={styles.btnActionPrimary}
                    style={{ marginTop: 16 }}
                  >
                    Retry Loading
                  </button>
                </div>
              )}

              {/* Empty State */}
              {!isLoading && !error && pageOrders.length === 0 && (
                <div className={styles.emptyState}>
                  <div className={styles.emptyIconBox}>
                    <Package size={28} />
                  </div>
                  <h3 className={styles.emptyTitle}>
                    {search ? "No Matching Orders Found" : "No Orders Awaiting Dispatch"}
                  </h3>
                  <p className={styles.emptyDesc}>
                    {search
                      ? `No pending dispatches match "${search}". Try clearing your search query.`
                      : "All manufacturing work orders and trading items are up to date. Once new finished goods or orders pass QC, they will appear here automatically."}
                  </p>
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      className={styles.chipBtn}
                      style={{ marginTop: 14 }}
                    >
                      Clear Search Filter
                    </button>
                  )}
                </div>
              )}

              {/* Grouped Sales Order Cards */}
              {!isLoading && !error && pageOrders.map((group) => {
                const cleanOrderNo = formatCleanNo(group.orderNumber);
                const isCopied = copiedOrder === group.orderNumber;

                return (
                  <div key={group.orderKey} className={styles.orderCard}>
                    
                    {/* Sales Order Card Header */}
                    <div className={styles.orderCardHeader}>
                      <div className={styles.orderHeaderLeft}>
                        
                        {/* Order Number Badge */}
                        <div
                          className={styles.orderNumberBadge}
                          onClick={() => copyToClipboard(group.orderNumber)}
                          style={{ cursor: "pointer" }}
                          title="Click to copy Sales Order #"
                        >
                          <FileText size={13} color="#93c5fd" />
                          <span>{cleanOrderNo}</span>
                          {isCopied ? (
                            <CheckCircle2 size={12} color="#4ade80" />
                          ) : (
                            <Copy size={11} color="#94a3b8" />
                          )}
                        </div>

                        {/* Customer Information */}
                        {(() => {
                          const isGeneric = (name?: string) => {
                            if (!name) return true;
                            const u = String(name).trim().toUpperCase();
                            return (
                              u === "TRADING CUSTOMER" ||
                              u.startsWith("TRADING CUSTOMER") ||
                              u === "TRADING CLIENT" ||
                              u === "CUSTOMER" ||
                              u === "FINISHED PRODUCT" ||
                              u === "CONSIGNEE CLIENT" ||
                              u === "UNKNOWN CUSTOMER" ||
                              u === "SHYAM SOHAM REALTY"
                            );
                          };
                          const displayCust = (!isValidCustomerName(group.customerName) || isGeneric(group.customerName))
                            ? (group.orderNumber ? `Client Order (${cleanOrderNo})` : "Client Order")
                            : group.customerName;

                          return (
                            <div className={styles.customerInfo}>
                              <div className={styles.customerAvatar} style={isDispatch2 ? { background: "linear-gradient(135deg, #059669 0%, #047857 100%)" } : undefined}>
                                {(displayCust || "C")[0].toUpperCase()}
                              </div>
                              <div style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
                                <span className={styles.customerName}>
                                  {displayCust}
                                </span>
                                {!isProjectRedundant(group.projectName, displayCust) && (
                                  <span style={{ fontSize: "11px", color: "#64748b", fontWeight: 600 }}>
                                    Project: {group.projectName}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })()}

                        {/* Sales Person Badge */}
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            padding: "4px 9px",
                            borderRadius: 6,
                            background: isDispatch2 ? "rgba(16, 185, 129, 0.08)" : "rgba(14, 165, 233, 0.08)",
                            border: isDispatch2 ? "1px solid rgba(16, 185, 129, 0.25)" : "1px solid rgba(14, 165, 233, 0.25)",
                            fontSize: "12px",
                            fontWeight: 700,
                            color: isDispatch2 ? "#047857" : "#0369a1",
                            whiteSpace: "nowrap",
                          }}
                          title={`Sales Owner: ${group.salesPersonName || "Sales Executive"}`}
                        >
                          <User size={12} color={isDispatch2 ? "#059669" : "#0284c7"} style={{ flexShrink: 0 }} />
                          <span>Sales: {group.salesPersonName || "Sales Executive"}</span>
                        </div>

                        {/* Destination Address */}
                        <div className={styles.destinationBadge} title={group.deliveryAddress}>
                          <MapPin size={13} color="#2563eb" style={{ flexShrink: 0 }} />
                          <span>{group.deliveryAddress}</span>
                        </div>
                      </div>

                      {/* Header Right: Summary & Order Count & Order Dispatch Action */}
                      <div className={styles.orderHeaderRight}>
                        <span className={styles.itemCountBadge}>
                          {group.items.length} {group.items.length === 1 ? "Product" : "Products"} • {group.totalQty} Units Ready
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCreateOrderDispatch(group)}
                          className={styles.btnCreateDispatchHeader}
                          title={`Create Dispatch for Order #${cleanOrderNo} (${group.totalQty} Units Ready)`}
                        >
                          <Truck size={14} />
                          <span>Create Dispatch</span>
                        </button>
                      </div>
                    </div>

                    {/* Desktop Products Table */}
                    <div className={styles.itemsTableWrapper}>
                      <table className={styles.itemsTable}>
                        <thead>
                          <tr>
                            <th style={{ width: 170 }}>Work Order / Source</th>
                            <th>Product Description</th>
                            <th style={{ width: 150, textAlign: "center" }}>Fulfillment Type</th>
                            <th style={{ width: 120, textAlign: "center" }}>Ready Qty</th>
                            <th style={{ width: 150, textAlign: "center" }}>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.items.map((item) => (
                            <tr key={item.id}>
                              
                              {/* Work Order / Source */}
                              <td>
                                {item.workOrderNumber ? (
                                  <span className={styles.badgeWo}>
                                    WO: {item.workOrderNumber}
                                  </span>
                                ) : (
                                  <span style={{ fontSize: "12px", color: "#64748b" }}>
                                    Sales Allocation
                                  </span>
                                )}
                              </td>

                              {/* Product Description */}
                              <td>
                                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                                  <span style={{ fontWeight: 700, color: "#0f172a" }}>
                                    {item.productName}
                                  </span>
                                  {item.productSku && (
                                    <span style={{ fontSize: "11px", color: "#64748b", fontFamily: "monospace" }}>
                                      SKU: {item.productSku}
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Fulfillment Type */}
                              <td style={{ textAlign: "center" }}>
                                {item.itemType === "WORK_ORDER" ? (
                                  <span className={styles.badgeMfg}>
                                    <Factory size={12} /> MANUFACTURING
                                  </span>
                                ) : (
                                  <span className={styles.badgeTrading}>
                                    <Boxes size={12} /> TRADING
                                  </span>
                                )}
                              </td>

                              {/* Ready Qty */}
                              <td style={{ textAlign: "center" }}>
                                <span className={styles.badgeQty}>
                                  {item.approvedQuantity}{" "}
                                  <span style={{ fontSize: "10px", color: "#059669" }}>UNITS</span>
                                </span>
                              </td>

                              {/* Status */}
                              <td style={{ textAlign: "center" }}>
                                <span className={styles.badgeReady}>
                                  <CheckCircle2 size={12} color="#16a34a" />
                                  Ready to Dispatch
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Product Card List (< 768px) */}
                    <div className={styles.mobileList}>
                      {group.items.map((item) => (
                        <div key={item.id} className={styles.mobileItemCard}>
                          <div className={styles.mobileItemTop}>
                            <div>
                              <div className={styles.mobileItemName}>{item.productName}</div>
                              {item.productSku && (
                                <div className={styles.mobileItemSku}>SKU: {item.productSku}</div>
                              )}
                              {item.workOrderNumber && (
                                <span className={styles.badgeWo} style={{ marginTop: 4 }}>
                                  WO: {item.workOrderNumber}
                                </span>
                              )}
                            </div>

                            <span className={styles.badgeQty}>
                              {item.approvedQuantity} <span style={{ fontSize: "10px" }}>UNITS</span>
                            </span>
                          </div>

                          <div className={styles.mobileItemFooter}>
                            <div>
                              {item.itemType === "WORK_ORDER" ? (
                                <span className={styles.badgeMfg} style={{ fontSize: "10.5px" }}>
                                  <Factory size={11} /> MANUFACTURING
                                </span>
                              ) : (
                                <span className={styles.badgeTrading} style={{ fontSize: "10.5px" }}>
                                  <Boxes size={11} /> TRADING
                                </span>
                              )}
                            </div>

                            <span className={styles.badgeReady} style={{ fontSize: "11px", padding: "2px 6px" }}>
                              <CheckCircle2 size={11} color="#16a34a" /> Ready
                            </span>
                          </div>
                        </div>
                      ))}

                      <div className={styles.mobileOrderFooter}>
                        <button
                          type="button"
                          onClick={() => handleCreateOrderDispatch(group)}
                          className={styles.btnCreateDispatchHeader}
                          style={{ width: "100%", justifyContent: "center", padding: "10px 16px" }}
                        >
                          <Truck size={15} />
                          <span>Create Dispatch ({group.totalQty} Units)</span>
                        </button>
                      </div>
                    </div>

                  </div>
                );
              })}

              {!isLoading && !error && pageOrders.length > 0 && (
                <div style={{ marginTop: 12, borderRadius: 12, overflow: "hidden", border: "1px solid #e2e8f0" }}>
                  <PaginationControl
                    currentPage={pagination?.page ?? currentPage}
                    totalPages={pagination?.totalPages ?? 1}
                    totalItems={activeTotal}
                    pageSize={pageSize}
                    pageSizeOptions={[10, 25, 50, 100]}
                    themeColor={isDispatch2 ? "#059669" : "#2563eb"}
                    onPageChange={(page) => {
                      setCurrentPage(page);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    onPageSizeChange={(newSize) => {
                      setPageSize(newSize);
                      setCurrentPage(1);
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* ─── 4. TAB 2: REMAINING QUEUE (PARTIALLY DISPATCHED ORDERS) ─── */}
          {activeTab === "remaining" && (
            <div className={styles.queueBody}>
              {/* Loading Skeleton */}
              {isLoading && (
                <div className={styles.loadingSkeleton}>
                  <div className={styles.skeletonRow} />
                  <div className={styles.skeletonRow} />
                  <div className={styles.skeletonRow} />
                </div>
              )}

              {/* Error State */}
              {error && !isLoading && (
                <div className={styles.emptyState}>
                  <div className={styles.emptyIconBox} style={{ color: "#ef4444", background: "#fef2f2" }}>
                    <ShieldCheck size={28} />
                  </div>
                  <h3 className={styles.emptyTitle}>Unable to Load Remaining Orders</h3>
                  <p className={styles.emptyDesc}>
                    An error occurred while fetching partially dispatched records. Please check your network or try refreshing.
                  </p>
                  <button
                    type="button"
                    onClick={() => refetch()}
                    className={styles.btnActionPrimary}
                    style={{ marginTop: 16 }}
                  >
                    Retry Loading
                  </button>
                </div>
              )}

              {/* Empty State */}
              {!isLoading && !error && pageOrders.length === 0 && (
                <div className={styles.emptyState}>
                  <div className={styles.emptyIconBox} style={{ background: "#fffbeb", color: "#d97706" }}>
                    <Layers size={28} />
                  </div>
                  <h3 className={styles.emptyTitle}>
                    {search ? "No Matching Partial Orders" : "No Remaining Quantities"}
                  </h3>
                  <p className={styles.emptyDesc}>
                    {search
                      ? `No partially dispatched orders match "${search}". Try clearing your search query.`
                      : "All orders in the pipeline are currently either 100% fulfilled or completely fresh in the Pending Queue. When an order is partially dispatched (e.g. 50 out of 100 units), the remaining units will appear here automatically."}
                  </p>
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      className={styles.chipBtn}
                      style={{ marginTop: 14 }}
                    >
                      Clear Search Filter
                    </button>
                  )}
                </div>
              )}

              {/* Grouped Remaining Order Cards */}
              {!isLoading && !error && pageOrders.map((group) => {
                const cleanOrderNo = formatCleanNo(group.orderNumber);
                const isCopied = copiedOrder === group.orderNumber;
                const totalOrd = group.totalOrderedQty || group.totalQty;
                const totalDisp = group.totalDispatchedQty || 0;
                const pct = totalOrd > 0 ? Math.round((totalDisp / totalOrd) * 100) : 0;

                return (
                  <div key={group.orderKey} className={styles.orderCard} style={{ borderColor: "#fde68a" }}>
                    {/* Order Header */}
                    <div className={styles.orderCardHeader} style={{ background: "linear-gradient(135deg, #1e293b 0%, #0f172a 100%)" }}>
                      <div className={styles.orderHeaderLeft}>
                        <div
                          className={styles.orderNumberBadge}
                          onClick={() => copyToClipboard(group.orderNumber)}
                          style={{
                            cursor: "pointer",
                            background: "rgba(245, 158, 11, 0.22)",
                            borderColor: "rgba(251, 191, 36, 0.45)",
                            color: "#fef08a",
                          }}
                          title="Click to copy Sales Order #"
                        >
                          <FileText size={13} color="#fef08a" />
                          <span style={{ color: "#fef08a", fontWeight: 800 }}>{cleanOrderNo}</span>
                          {isCopied ? (
                            <CheckCircle2 size={12} color="#4ade80" />
                          ) : (
                            <Copy size={11} color="#cbd5e1" />
                          )}
                        </div>

                        {(() => {
                          const isGeneric = (name?: string) => {
                            if (!name) return true;
                            const u = String(name).trim().toUpperCase();
                            return (
                              u === "TRADING CUSTOMER" ||
                              u.startsWith("TRADING CUSTOMER") ||
                              u === "TRADING CLIENT" ||
                              u === "CUSTOMER" ||
                              u === "FINISHED PRODUCT" ||
                              u === "CONSIGNEE CLIENT" ||
                              u === "UNKNOWN CUSTOMER" ||
                              u === "SHYAM SOHAM REALTY"
                            );
                          };
                          const displayCust = (!isValidCustomerName(group.customerName) || isGeneric(group.customerName))
                            ? (group.orderNumber ? `Client Order (${cleanOrderNo})` : "Client Order")
                            : group.customerName;

                          return (
                            <div className={styles.customerInfo}>
                              <div
                                className={styles.customerAvatar}
                                style={{
                                  background: "linear-gradient(135deg, #f59e0b 0%, #d97706 100%)",
                                  color: "#ffffff",
                                  fontWeight: 800,
                                  boxShadow: "0 2px 6px rgba(245, 158, 11, 0.35)",
                                }}
                              >
                                {(displayCust || "C")[0].toUpperCase()}
                              </div>
                              <div style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
                                <span
                                  className={styles.customerName}
                                  style={{
                                    color: "#ffffff",
                                    fontWeight: 800,
                                    fontSize: "14.5px",
                                    letterSpacing: "0.01em",
                                  }}
                                >
                                  {displayCust}
                                </span>
                                {!isProjectRedundant(group.projectName, displayCust) && (
                                  <span
                                    style={{
                                      fontSize: "11.5px",
                                      color: "#fde68a",
                                      fontWeight: 700,
                                      letterSpacing: "0.01em",
                                    }}
                                  >
                                    Project: {group.projectName}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })()}

                        {/* Sales Person Badge */}
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            padding: "4px 10px",
                            borderRadius: 6,
                            background: "rgba(245, 158, 11, 0.16)",
                            border: "1px solid rgba(251, 191, 36, 0.4)",
                            fontSize: "12px",
                            fontWeight: 700,
                            color: "#fef3c7",
                            whiteSpace: "nowrap",
                          }}
                          title={`Sales Owner: ${group.salesPersonName || "Sales Executive"}`}
                        >
                          <User size={12} color="#fde68a" style={{ flexShrink: 0 }} />
                          <span style={{ color: "#fef3c7" }}>Sales: {group.salesPersonName || "Sales Executive"}</span>
                        </div>

                        <div
                          className={styles.destinationBadge}
                          style={{
                            background: "rgba(255, 255, 255, 0.09)",
                            border: "1px solid rgba(255, 255, 255, 0.2)",
                            color: "#f1f5f9",
                            fontWeight: 600,
                          }}
                          title={group.deliveryAddress}
                        >
                          <MapPin size={13} color="#fde68a" style={{ flexShrink: 0 }} />
                          <span style={{ color: "#f1f5f9" }}>{group.deliveryAddress}</span>
                        </div>
                      </div>

                      <div className={styles.orderHeaderRight}>
                        <span
                          className={styles.remainingSummaryBadge}
                          style={{
                            background: "rgba(245, 158, 11, 0.22)",
                            border: "1px solid rgba(251, 191, 36, 0.45)",
                            color: "#fef08a",
                            fontWeight: 800,
                          }}
                        >
                          <Layers size={13} color="#fef08a" />
                          <span style={{ color: "#fef08a" }}>
                            {group.totalQty} Remaining ({pct}% Dispatched)
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCreateOrderDispatch(group)}
                          className={styles.btnCreateDispatchRemaining}
                          title={`Dispatch all remaining items for Order #${cleanOrderNo}`}
                        >
                          <Truck size={14} />
                          <span>Dispatch Remaining</span>
                        </button>
                      </div>
                    </div>

                    {/* Desktop Table */}
                    <div className={styles.itemsTableWrapper}>
                      <table className={styles.itemsTable}>
                        <thead>
                          <tr>
                            <th style={{ width: 170 }}>Work Order / Source</th>
                            <th>Product Description</th>
                            <th style={{ width: 110, textAlign: "center" }}>Ordered</th>
                            <th style={{ width: 120, textAlign: "center" }}>Dispatched</th>
                            <th style={{ width: 130, textAlign: "center" }}>Remaining</th>
                            <th style={{ width: 150 }}>Progress</th>
                            <th style={{ width: 150, textAlign: "center" }}>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.items.map((item) => {
                            const ord = item.orderedQuantity ?? Number(item.approvedQuantity);
                            const disp = item.dispatchedQuantity ?? 0;
                            const rem = item.remainingQuantity ?? Number(item.approvedQuantity);
                            const itemPct = ord > 0 ? Math.round((disp / ord) * 100) : 0;

                            return (
                              <tr key={item.id}>
                                <td>
                                  {item.workOrderNumber ? (
                                    <span className={styles.badgeWo}>WO: {item.workOrderNumber}</span>
                                  ) : (
                                    <span style={{ fontSize: "12px", color: "#64748b" }}>Sales Allocation</span>
                                  )}
                                </td>

                                <td>
                                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                                    <span style={{ fontWeight: 700, color: "#0f172a" }}>{item.productName}</span>
                                    {item.productSku && (
                                      <span style={{ fontSize: "11px", color: "#64748b", fontFamily: "monospace" }}>
                                        SKU: {item.productSku}
                                      </span>
                                    )}
                                  </div>
                                </td>

                                <td style={{ textAlign: "center", fontWeight: 700, color: "#334155" }}>
                                  {ord} Units
                                </td>

                                <td style={{ textAlign: "center" }}>
                                  <span
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 4,
                                      padding: "3px 8px",
                                      borderRadius: 6,
                                      background: "#f0fdf4",
                                      border: "1px solid #bbf7d0",
                                      color: "#166534",
                                      fontSize: "12px",
                                      fontWeight: 700,
                                    }}
                                  >
                                    <CheckCircle2 size={12} /> {disp} Units
                                  </span>
                                </td>

                                <td style={{ textAlign: "center" }}>
                                  <span
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 4,
                                      padding: "3px 8px",
                                      borderRadius: 6,
                                      background: "#fffbeb",
                                      border: "1px solid #fde68a",
                                      color: "#b45309",
                                      fontSize: "12px",
                                      fontWeight: 800,
                                    }}
                                  >
                                    {rem} Units
                                  </span>
                                </td>

                                <td>
                                  <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", fontWeight: 700 }}>
                                      <span style={{ color: "#2563eb" }}>{itemPct}%</span>
                                      <span style={{ color: "#64748b" }}>{disp}/{ord}</span>
                                    </div>
                                    <div style={{ width: "100%", height: 5, background: "#e2e8f0", borderRadius: 999, overflow: "hidden" }}>
                                      <div style={{ width: `${Math.min(100, Math.max(0, itemPct))}%`, height: "100%", background: "linear-gradient(90deg, #3b82f6, #10b981)", borderRadius: 999 }} />
                                    </div>
                                  </div>
                                </td>

                                <td style={{ textAlign: "center" }}>
                                  <span className={styles.badgeRemainingStatus}>
                                    <Clock size={12} color="#d97706" />
                                    Pending Shipment
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile List (< 768px) */}
                    <div className={styles.mobileList}>
                      {group.items.map((item) => {
                        const ord = item.orderedQuantity ?? Number(item.approvedQuantity);
                        const disp = item.dispatchedQuantity ?? 0;
                        const rem = item.remainingQuantity ?? Number(item.approvedQuantity);
                        const itemPct = ord > 0 ? Math.round((disp / ord) * 100) : 0;

                        return (
                          <div key={item.id} className={styles.mobileItemCard}>
                            <div className={styles.mobileItemTop}>
                              <div>
                                <div className={styles.mobileItemName}>{item.productName}</div>
                                {item.productSku && <div className={styles.mobileItemSku}>SKU: {item.productSku}</div>}
                                <div style={{ display: "flex", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
                                  <span style={{ fontSize: "11px", color: "#64748b" }}>Ordered: <b>{ord}</b></span>
                                  <span style={{ fontSize: "11px", color: "#16a34a" }}>Dispatched: <b>{disp}</b></span>
                                </div>
                              </div>
                              <span
                                style={{
                                  padding: "3px 8px",
                                  borderRadius: 6,
                                  background: "#fffbeb",
                                  border: "1px solid #fde68a",
                                  color: "#b45309",
                                  fontSize: "12px",
                                  fontWeight: 800,
                                }}
                              >
                                {rem} Left
                              </span>
                            </div>

                            <div style={{ marginTop: 6, marginBottom: 8 }}>
                              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", fontWeight: 700, marginBottom: 2 }}>
                                <span style={{ color: "#2563eb" }}>{itemPct}% dispatched</span>
                                <span style={{ color: "#64748b" }}>{disp}/{ord}</span>
                              </div>
                              <div style={{ width: "100%", height: 4, background: "#e2e8f0", borderRadius: 999, overflow: "hidden" }}>
                                <div style={{ width: `${Math.min(100, Math.max(0, itemPct))}%`, height: "100%", background: "linear-gradient(90deg, #3b82f6, #10b981)", borderRadius: 999 }} />
                              </div>
                            </div>

                            <div className={styles.mobileItemFooter}>
                              <span className={styles.badgeRemainingStatus} style={{ fontSize: "11px", padding: "2px 6px" }}>
                                <Clock size={11} color="#d97706" /> Pending
                              </span>
                            </div>
                          </div>
                        );
                      })}

                      <div className={styles.mobileOrderFooter}>
                        <button
                          type="button"
                          onClick={() => handleCreateOrderDispatch(group)}
                          className={styles.btnCreateDispatchRemaining}
                          style={{ width: "100%", justifyContent: "center", padding: "10px 16px" }}
                        >
                          <Truck size={15} />
                          <span>Dispatch Remaining ({group.totalQty} Units)</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {!isLoading && !error && pageOrders.length > 0 && (
                <div style={{ marginTop: 12, borderRadius: 12, overflow: "hidden", border: "1px solid #e2e8f0" }}>
                  <PaginationControl
                    currentPage={pagination?.page ?? currentPage}
                    totalPages={pagination?.totalPages ?? 1}
                    totalItems={activeTotal}
                    pageSize={pageSize}
                    pageSizeOptions={[10, 25, 50, 100]}
                    themeColor={isDispatch2 ? "#059669" : "#d97706"}
                    onPageChange={(page) => {
                      setCurrentPage(page);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    onPageSizeChange={(newSize) => {
                      setPageSize(newSize);
                      setCurrentPage(1);
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* ─── 5. TAB 3: DISPATCH HISTORY & POD PROOFS ─── */}
          {activeTab === "history" && (
            <div className={styles.historyTableWrapper}>
              
              {/* Loading Skeleton */}
              {isHistoryLoading && (
                <div className={styles.loadingSkeleton}>
                  <div className={styles.skeletonRow} />
                  <div className={styles.skeletonRow} />
                  <div className={styles.skeletonRow} />
                </div>
              )}

              {/* Empty State */}
              {!isHistoryLoading && historyError && (
                <div role="alert">
                  <p>Dispatch history could not be loaded.</p>
                  <button type="button" onClick={refreshActivePage}>Try Again</button>
                </div>
              )}
              {!isHistoryLoading && !historyError && pageHistory.length === 0 && (
                <div className={styles.emptyState}>
                  <div className={styles.emptyIconBox}>
                    <History size={28} />
                  </div>
                  <h3 className={styles.emptyTitle}>
                    {search ? "No Matching Deliveries Found" : "No Completed Dispatches Yet"}
                  </h3>
                  <p className={styles.emptyDesc}>
                    {search
                      ? `No delivered records match "${search}". Try clearing your search filter.`
                      : "Delivered shipments with confirmed receiver signatures and POD images will appear here automatically."}
                  </p>
                </div>
              )}

              {/* History Table */}
              {!isHistoryLoading && !historyError && pageHistory.length > 0 && (
                <table className={styles.historyTable}>
                  <thead>
                    <tr>
                      <th style={{ width: 170 }}>Dispatch Gate Pass</th>
                      <th style={{ width: 160 }}>Sales Order</th>
                      <th style={{ width: 200 }}>Customer</th>
                      <th style={{ width: 220 }}>Receiver Details</th>
                      <th style={{ width: 200 }}>Driver / Vehicle</th>
                      <th style={{ width: 170 }}>Delivered At</th>
                      <th style={{ width: 130, textAlign: "center" }}>POD Proof</th>
                      <th style={{ width: 140, textAlign: "center" }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageHistory.map((dispatchItem) => {
                      const cleanDispNo = formatCleanNo(dispatchItem.dispatchNo);
                      const cleanSoNo = formatCleanNo(dispatchItem.salesOrder?.orderNumber);

                      return (
                        <tr key={dispatchItem.id}>
                          
                          {/* Dispatch Number */}
                          <td>
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                                padding: "4px 8px",
                                borderRadius: 8,
                                background: "#eff6ff",
                                border: "1px solid #bfdbfe",
                                color: "#1d4ed8",
                                fontWeight: 700,
                                fontFamily: "monospace",
                                fontSize: 12,
                              }}
                            >
                              <Truck style={{ width: 14, height: 14, color: "#3b82f6" }} />
                              #{cleanDispNo}
                            </span>
                          </td>

                          {/* Sales Order */}
                          <td>
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                padding: "3px 8px",
                                borderRadius: 6,
                                background: "#f1f5f9",
                                border: "1px solid #e2e8f0",
                                color: "#0f172a",
                                fontWeight: 700,
                                fontFamily: "monospace",
                                fontSize: 12,
                              }}
                            >
                              #{cleanSoNo}
                            </span>
                          </td>

                          {/* Customer & Sales Person */}
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <div
                                style={{
                                  width: 28,
                                  height: 28,
                                  borderRadius: "50%",
                                  background: isDispatch2 ? "linear-gradient(135deg, #059669 0%, #047857 100%)" : "#f8fafc",
                                  border: isDispatch2 ? "1px solid #059669" : "1px solid #e2e8f0",
                                  color: isDispatch2 ? "#ffffff" : "#475569",
                                  fontWeight: 800,
                                  fontSize: 11,
                                  display: "grid",
                                  placeItems: "center",
                                  textTransform: "uppercase",
                                  flexShrink: 0,
                                }}
                              >
                                {(resolveCustomerName(dispatchItem.salesOrder, dispatchItem) || "C")[0]}
                              </div>
                              <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                                <span
                                  style={{
                                    fontWeight: 700,
                                    color: "#0f172a",
                                    fontSize: 13,
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                    display: "block",
                                    maxWidth: 200,
                                  }}
                                  title={resolveCustomerName(dispatchItem.salesOrder, dispatchItem)}
                                >
                                  {resolveCustomerName(dispatchItem.salesOrder, dispatchItem)}
                                </span>
                                <span
                                  style={{
                                    fontSize: 11,
                                    fontWeight: 600,
                                    color: "#0284c7",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 3,
                                  }}
                                  title={`Sales Person: ${resolveSalesPersonName(dispatchItem.salesOrder, dispatchItem)}`}
                                >
                                  <User size={10} color="#0284c7" />
                                  {resolveSalesPersonName(dispatchItem.salesOrder, dispatchItem)}
                                </span>
                              </div>
                            </div>
                          </td>

                          {/* Receiver Details */}
                          <td>
                            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                                <User style={{ width: 13, height: 13, color: "#64748b" }} />
                                <span style={{ fontWeight: 700, color: "#0f172a", fontSize: 13 }}>
                                  {dispatchItem.receivedBy || "—"}
                                </span>
                              </div>
                              {dispatchItem.receiverPhone && (
                                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                                  <Phone style={{ width: 12, height: 12, color: "#16a34a" }} />
                                  <a
                                    href={`tel:${dispatchItem.receiverPhone}`}
                                    style={{
                                      color: "#16a34a",
                                      fontSize: 11,
                                      fontFamily: "monospace",
                                      fontWeight: 700,
                                      textDecoration: "none",
                                    }}
                                  >
                                    +91 {dispatchItem.receiverPhone}
                                  </a>
                                </div>
                              )}
                            </div>
                          </td>

                          {/* Driver / Vehicle */}
                          <td>
                            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                              <span style={{ fontWeight: 600, color: "#334155", fontSize: 13 }}>
                                {dispatchItem.driverName || "—"}
                              </span>
                              {dispatchItem.vehicleNumber && (
                                <span
                                  style={{
                                    display: "inline-block",
                                    width: "max-content",
                                    padding: "2px 6px",
                                    borderRadius: 4,
                                    background: "#f1f5f9",
                                    border: "1px solid #cbd5e1",
                                    color: "#475569",
                                    fontFamily: "monospace",
                                    fontSize: 11,
                                    fontWeight: 700,
                                  }}
                                >
                                  {dispatchItem.vehicleNumber}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Delivered At */}
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                              <Calendar style={{ width: 13, height: 13, color: "#64748b" }} />
                              <span style={{ color: "#334155", fontSize: 12, fontWeight: 600 }}>
                                {dispatchItem.deliveredAt
                                  ? new Date(dispatchItem.deliveredAt).toLocaleString("en-IN", {
                                      day: "2-digit",
                                      month: "short",
                                      year: "numeric",
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    })
                                  : "—"}
                              </span>
                            </div>
                          </td>

                          {/* POD Image */}
                          <td style={{ textAlign: "center" }}>
                            {dispatchItem.podUrl ? (
                              <button
                                type="button"
                                onClick={() => setSelectedPodImage(dispatchItem.podUrl)}
                                className={styles.btnViewPod}
                              >
                                <ImageIcon size={13} />
                                <span>View POD</span>
                              </button>
                            ) : (
                              <span style={{ color: "#94a3b8", fontSize: 11, fontStyle: "italic" }}>
                                No image
                              </span>
                            )}
                          </td>

                          {/* Status */}
                          <td style={{ textAlign: "center" }}>
                            <span className={styles.badgeDelivered}>
                              <CheckCircle2 size={12} /> DELIVERED
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}

              {!isHistoryLoading && !historyError && pageHistory.length > 0 && (
                <PaginationControl
                  currentPage={pagination?.page ?? currentPage}
                  totalPages={pagination?.totalPages ?? 1}
                  totalItems={activeTotal}
                  pageSize={pageSize}
                  pageSizeOptions={[10, 25, 50, 100]}
                  themeColor={isDispatch2 ? "#059669" : "#2563eb"}
                  onPageChange={(page) => {
                    setCurrentPage(page);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  onPageSizeChange={(newSize) => {
                    setPageSize(newSize);
                    setCurrentPage(1);
                  }}
                />
              )}
            </div>
          )}
        </div>

      </div>

      {/* ─── 5. POD IMAGE LIGHTBOX MODAL ─── */}
      {selectedPodImage && (
        <div
          role="presentation"
          onClick={() => setSelectedPodImage(null)}
          className={styles.modalBackdrop}
        >
          <div
            role="dialog"
            onClick={(e) => e.stopPropagation()}
            className={styles.modalContent}
          >
            <div className={styles.modalHeader}>
              <h3 className={styles.modalTitle}>Proof of Delivery (POD) Proof</h3>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <a
                  href={selectedPodImage}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    fontSize: "12px",
                    fontWeight: 700,
                    color: "#2563eb",
                    textDecoration: "none",
                  }}
                >
                  <ExternalLink size={13} />
                  <span>Open Full Resolution</span>
                </a>
                <button
                  type="button"
                  onClick={() => setSelectedPodImage(null)}
                  className={styles.modalCloseBtn}
                  title="Close Preview"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className={styles.modalImageArea}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={selectedPodImage}
                alt="Proof of Delivery receipt"
                className={styles.modalImage}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
