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
import { matchesSmartSearch } from "@/shared/utils/smartSearch";

import { backendFetch } from "@/lib/backendFetch";
import { useAuth } from "@/shared/context/AuthContext";
import { normalizeDispatchCategory } from "@/shared/utils/dispatchCategory";
import PaginationControl from "@/shared/components/PaginationControl";
import styles from "./dispatch-orders.module.css";

interface Customer {
  id: string;
  companyName: string;
  billingAddress?: ShippingAddress | string | null;
  shippingAddress?: ShippingAddress | string | null;
}

interface ShippingAddress {
  addressLine1?: string;
  addressLine2?: string;
  line1?: string;
  line2?: string;
  street?: string;
  city?: string;
  state?: string;
  pincode?: string;
  pinCode?: string;
  zipCode?: string;
  postalCode?: string;
  country?: string;
}

interface SalesOrder {
  id: string;
  orderNumber: string;
  requestedDeliveryDate?: string;
  shippingAddress?: ShippingAddress | string | null;
  customer?: Customer;
}

interface SalesOrderItem {
  id: string;
  productNameSnapshot: string;
  product?: {
    name?: string;
    sku?: string;
    dispatchCategory?: string;
    dispatch_category?: string;
  };
}

interface ProductionPlan {
  id: string;
  salesOrder?: SalesOrder;
}

interface WorkOrder {
  id: string;
  workOrderNumber: string;
  status: string;
  productionStatus?: string;
  quantity: string | number;
  sentToDispatchAt: string | null;
  productionPlan?: ProductionPlan;
  salesOrderItem?: SalesOrderItem;
  qcInspections?: QCInspection[];
}

interface QCInspection {
  id: string;
  status: string;
  approvedQuantity: string | number | null;
  approvedAt: string | null;
  createdAt: string;
}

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
  totalDispatchedQty?: number;
  isPartiallyDispatched?: boolean;
  items: UnifiedPendingDispatchItem[];
}

function normalizeKey(str?: string | null): string {
  if (!str) return "";
  return String(str).replace(/[^A-Za-z0-9]/g, "").toUpperCase();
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

function isTradingProduct(item: any, productsMap?: Map<string, any>): boolean {
  if (!item) return false;
  const pType = String(item.productType || item.product_type || item.product?.productType || item.product?.product_type || "").toUpperCase();
  if (pType === "TRADING" || item.isTrading === true || item.product?.isTrading === true) return true;
  
  const dCat = String(item.dispatchCategory || item.dispatch_category || item.product?.dispatchCategory || item.product?.dispatch_category || "").toUpperCase();
  if (dCat === "D2" || dCat === "DISPATCH 2" || dCat === "DISPATCH_2" || dCat.includes("CAT 2") || dCat.includes("CATEGORY 2") || dCat === "2") return true;

  const cat = String(item.category || item.product_family || item.product?.category || item.product?.product_family || "").toLowerCase();
  if (cat.includes("trading") || cat.includes("rcc pipe") || cat.includes("frc cover") || cat.includes("coverblock") || cat.includes("cover block") || cat.includes("moulded") || cat.includes("others")) return true;

  const name = String(item.productNameSnapshot || item.productName || item.product_name || item.name || item.product?.name || item.customProductName || "").toUpperCase();
  if (
    name.startsWith("FRCCP") ||
    name.startsWith("FRCT") ||
    name.startsWith("FRCSQRC") ||
    name.startsWith("FRC") ||
    name.startsWith("RCC") ||
    name.startsWith("BTCB") ||
    name.startsWith("WCB") ||
    name.startsWith("PCB") ||
    name.startsWith("HTCB") ||
    name.startsWith("DTCB") ||
    name.startsWith("MCB") ||
    name.includes("FRC COVER") ||
    name.includes("RCC PIPE") ||
    name.includes("COVERBLOCK") ||
    name.includes("COVER BLOCK") ||
    name.includes("MOULDED")
  ) return true;

  const sku = String(item.sku || item.productSku || item.product_sku || item.productCode || item.productCodeSnapshot || item.product?.sku || "").toUpperCase();
  if (
    sku.startsWith("FRCCP") ||
    sku.startsWith("FRCT") ||
    sku.startsWith("FRCSQRC") ||
    sku.startsWith("FRC") ||
    sku.startsWith("RCC") ||
    sku.startsWith("BTCB") ||
    sku.startsWith("WCB") ||
    sku.startsWith("PCB") ||
    sku.startsWith("HTCB") ||
    sku.startsWith("DTCB") ||
    sku.startsWith("MCB") ||
    sku.includes("COVERBLOCK") ||
    sku.includes("COVER BLOCK")
  ) return true;

  if (item.productId && productsMap && productsMap.has(item.productId)) {
    const p = productsMap.get(item.productId);
    const pType2 = String(p.productType || p.product_type || "").toUpperCase();
    if (pType2 === "TRADING" || p.isTrading === true) return true;
    const dCat2 = String(p.dispatchCategory || p.dispatch_category || "").toUpperCase();
    if (dCat2 === "D2" || dCat2.includes("2")) return true;
    const cat2 = String(p.product_family || p.category || "").toLowerCase();
    if (cat2.includes("trading") || cat2.includes("rcc pipe") || cat2.includes("frc cover") || cat2.includes("coverblock") || cat2.includes("cover block") || cat2.includes("moulded") || cat2.includes("others")) return true;
    const pName = String(p.name || "").toUpperCase();
    if (
      pName.startsWith("FRCCP") ||
      pName.startsWith("FRCT") ||
      pName.startsWith("FRCSQRC") ||
      pName.startsWith("FRC") ||
      pName.startsWith("RCC") ||
      pName.startsWith("BTCB") ||
      pName.startsWith("WCB") ||
      pName.startsWith("PCB") ||
      pName.startsWith("HTCB") ||
      pName.startsWith("DTCB") ||
      pName.startsWith("MCB") ||
      pName.includes("COVERBLOCK") ||
      pName.includes("COVER BLOCK") ||
      pName.includes("FRC COVER") ||
      pName.includes("RCC PIPE") ||
      pName.includes("MOULDED")
    ) return true;
    const pSku = String(p.sku || "").toUpperCase();
    if (
      pSku.startsWith("FRCCP") ||
      pSku.startsWith("FRCT") ||
      pSku.startsWith("FRCSQRC") ||
      pSku.startsWith("FRC") ||
      pSku.startsWith("RCC") ||
      pSku.startsWith("BTCB") ||
      pSku.startsWith("WCB") ||
      pSku.startsWith("PCB") ||
      pSku.startsWith("HTCB") ||
      pSku.startsWith("DTCB") ||
      pSku.startsWith("MCB") ||
      pSku.includes("COVERBLOCK") ||
      pSku.includes("COVER BLOCK")
    ) return true;
  }

  if (pType === "MANUFACTURING" && (dCat === "D1" || !dCat)) return false;
  if (cat.includes("frp covers") || cat.includes("frp gratings") || cat.includes("manufacturing")) return false;

  return false;
}

function isRealSoNumber(no?: string | null): boolean {
  if (!no) return false;
  const s = String(no).trim().toUpperCase();
  if (
    s.startsWith("HCPPL") ||
    s.includes("/2526/") ||
    s.includes("/2627/") ||
    s.includes("/2728/") ||
    s.includes("/2425/") ||
    s.startsWith("SO/") ||
    (s.startsWith("SO-") &&
      !s.startsWith("SO-2026-") &&
      !s.startsWith("SO-TEST-") &&
      !s.startsWith("SO-DISPATCH"))
  ) {
    return true;
  }
  if (
    s.startsWith("WO/") ||
    s.startsWith("WO-") ||
    s.startsWith("WO_") ||
    s.startsWith("SO-2026-") ||
    s.startsWith("SO-TEST-") ||
    s.startsWith("SO-DISPATCH") ||
    s.startsWith("WO-FG") ||
    s.startsWith("SO-DIRECT")
  ) {
    return false;
  }
  return s.length > 3 && s !== "N/A" && s !== "—";
}

function resolveSalesOrderNumber(salesOrder?: any, fallbackEntity?: any): string {
  const candidates = [
    salesOrder?.orderNumber,
    salesOrder?.orderId,
    salesOrder?.orderNo,
    fallbackEntity?.salesOrderNumber,
    fallbackEntity?.salesOrder?.orderNumber,
    fallbackEntity?.productionPlan?.salesOrder?.orderNumber,
    fallbackEntity?.workOrder?.productionPlan?.salesOrder?.orderNumber,
    fallbackEntity?.orderNumber,
    fallbackEntity?.orderNo,
    fallbackEntity?.orderId,
  ];

  for (const cand of candidates) {
    if (cand && typeof cand === "string" && isRealSoNumber(cand)) {
      return cand.trim();
    }
  }

  for (const cand of candidates) {
    if (cand && typeof cand === "string") {
      const trimmed = cand.trim();
      const upper = trimmed.toUpperCase();
      if (
        !upper.startsWith("WO/") &&
        !upper.startsWith("WO-") &&
        !upper.startsWith("WO_") &&
        !upper.startsWith("SO-2026-") &&
        !upper.startsWith("SO-TEST-") &&
        !upper.startsWith("SO-DISPATCH") &&
        !upper.startsWith("WO-FG") &&
        trimmed.length > 2 &&
        trimmed !== "N/A" &&
        trimmed !== "—"
      ) {
        return trimmed;
      }
    }
  }

  return (
    salesOrder?.orderNumber ||
    fallbackEntity?.salesOrderNumber ||
    fallbackEntity?.orderNumber ||
    "SO-DISPATCH"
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

  const isDispatch1User =
    String(user?.email || "").toLowerCase() === "ravikant.t@himalayaerp.com" ||
    String(user?.email || "").toLowerCase() === "ravikant.tiwari@himalayaerp.com" ||
    String(user?.role || "").toUpperCase().includes("DISPATCH_1") ||
    String(user?.role || "").toUpperCase().includes("DISPATCH 1") ||
    String(user?.role || "").toUpperCase().includes("CAT 1") ||
    user?.dispatchCategory === "D1";

  const isSuperAdmin =
    user?.role === "Super Admin" ||
    user?.role === "SUPER_ADMIN" ||
    user?.role === "Admin" ||
    user?.role === "Plant Head" ||
    String(user?.role || "").toLowerCase().includes("admin");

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

  const [activeTab, setActiveTab] = useState<"pending" | "remaining" | "history">("pending");
  const [search, setSearch] = useState("");
  const [selectedPodImage, setSelectedPodImage] = useState<string | null>(null);
  const [copiedOrder, setCopiedOrder] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, search, isDispatch2, pageSize]);

  // Backend queue endpoint already resolves dispatchCategory, customerName, salesExecutive & deliveryAddress
  const productsMap = useMemo(() => new Map<string, any>(), []);
  const usersMap = useMemo(() => new Map<string, string>(), []);

  // Query 1: Single canonical server-computed Pending Dispatch Queue (replaces 9 parallel calls / 62.4 MB waterfall!)
  const {
    data: pendingItems = [],
    isLoading,
    isRefetching,
    error,
    refetch,
  } = useQuery<UnifiedPendingDispatchItem[]>({
    queryKey: ["pending-dispatch-unified-items", currentCategory],
    queryFn: async () => {
      const extractArray = (res: any): any[] => {
        if (!res) return [];
        if (Array.isArray(res)) return res;
        if (Array.isArray(res?.data)) return res.data;
        if (Array.isArray(res?.data?.data)) return res.data.data;
        if (Array.isArray(res?.data?.items)) return res.data.items;
        if (Array.isArray(res?.items)) return res.items;
        return [];
      };

      const queuePayload = await Promise.allSettled([
        backendFetch<any>(`/api/backend/logistics/dispatches/queue?category=${currentCategory}`, { cacheTtlMs: 0 }),
      ]).then((r) => r[0]);

      const workOrders: any[] = [];
      const readyJobs: any[] = [];
      const readyHistoryJobs: any[] = [];
      const allProductionJobs: any[] = [];
      let rawSalesOrders: any[] = [];
      const rawFinishedGoods: any[] = [];
      const rawQueue =
        queuePayload.status === "fulfilled" ? extractArray(queuePayload.value) : [];
      const rawActiveDispatches: any[] = [];

      // Calculate dispatched quantities per salesOrderItemId, workOrderId, and (salesOrderId+productId)
      const dispatchedBySalesOrderItem = new Map<string, number>();
      const dispatchedByWorkOrder = new Map<string, number>();
      const dispatchedBySalesOrderProduct = new Map<string, number>();
      const ordersWithPriorDispatches = new Set<string>();

      const isDispatchedStatus = (st: any) => {
        const s = String(st || "").toUpperCase();
        if (!s || ["CANCELLED", "VOID", "REJECTED", "DRAFT", "DISPATCH_DRAFT"].includes(s)) return false;
        return (
          [
            "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "SHIPPED", "DISPATCHED",
            "COMPLETED", "PENDING_DISPATCH", "DISPATCH_APPROVED", "READY_FOR_PICKUP",
            "VEHICLE_ASSIGNED", "LOADING_IN_PROGRESS", "POD_RECEIVED", "DISPATCH_CLOSED"
          ].includes(s) || Boolean(s)
        );
      };

      rawActiveDispatches.forEach((d: any) => {
        if (isDispatchedStatus(d.status)) {
          if (d.salesOrderId) {
            ordersWithPriorDispatches.add(String(d.salesOrderId).toLowerCase());
            ordersWithPriorDispatches.add(normalizeKey(d.salesOrderId));
          }
          if (d.salesOrder?.orderNumber) {
            ordersWithPriorDispatches.add(String(d.salesOrder.orderNumber).toLowerCase());
            ordersWithPriorDispatches.add(normalizeKey(d.salesOrder.orderNumber));
          }
          if (Array.isArray(d.items)) {
            d.items.forEach((it: any) => {
              const q = Number(it.quantity || 0);
              if (it.salesOrderItemId) {
                const k = String(it.salesOrderItemId).toLowerCase();
                dispatchedBySalesOrderItem.set(k, (dispatchedBySalesOrderItem.get(k) || 0) + q);
              }
              if (it.workOrderId) {
                const k = String(it.workOrderId).toLowerCase();
                dispatchedByWorkOrder.set(k, (dispatchedByWorkOrder.get(k) || 0) + q);
              }
              const pId = it.productId || it.salesOrderItem?.productId;
              if (d.salesOrderId && pId) {
                const k = `${String(d.salesOrderId).toLowerCase()}_${String(pId).toLowerCase()}`;
                dispatchedBySalesOrderProduct.set(k, (dispatchedBySalesOrderProduct.get(k) || 0) + q);
              }
              if (d.salesOrder?.orderNumber && pId) {
                const k2 = `${normalizeKey(d.salesOrder.orderNumber)}_${String(pId).toLowerCase()}`;
                dispatchedBySalesOrderProduct.set(k2, (dispatchedBySalesOrderProduct.get(k2) || 0) + q);
              }
            });
          }
        }
      });



      // Build index maps of sales orders for deep metadata lookup
      const salesOrdersMap = new Map<string, any>();
      const salesOrdersByItemId = new Map<string, any>();
      const salesOrdersByWoId = new Map<string, any>();
      const salesOrdersByWoNumber = new Map<string, any>();

      rawSalesOrders.forEach((so: any) => {
        if (!so) return;
        if (so.id) salesOrdersMap.set(String(so.id).toLowerCase(), so);
        if (so.orderNumber) {
          salesOrdersMap.set(String(so.orderNumber).toLowerCase(), so);
          salesOrdersMap.set(normalizeKey(so.orderNumber), so);
        }
        if (so.orderId) {
          salesOrdersMap.set(String(so.orderId).toLowerCase(), so);
          salesOrdersMap.set(normalizeKey(so.orderId), so);
        }
        if (so.orderNo) {
          salesOrdersMap.set(String(so.orderNo).toLowerCase(), so);
          salesOrdersMap.set(normalizeKey(so.orderNo), so);
        }

        const soItems = Array.isArray(so.items) ? so.items : Array.isArray(so.orderItems) ? so.orderItems : [];
        soItems.forEach((it: any) => {
          if (it?.id) salesOrdersByItemId.set(String(it.id).toLowerCase(), so);
        });

        const prodPlans = Array.isArray(so.productionPlans) ? so.productionPlans : [];
        prodPlans.forEach((pp: any) => {
          if (pp?.id) salesOrdersMap.set(String(pp.id).toLowerCase(), so);
          const wos = Array.isArray(pp?.workOrders) ? pp.workOrders : [];
          wos.forEach((w: any) => {
            if (w?.id) salesOrdersByWoId.set(String(w.id).toLowerCase(), so);
            if (w?.workOrderNumber) {
              salesOrdersByWoNumber.set(String(w.workOrderNumber).toLowerCase(), so);
              salesOrdersByWoNumber.set(normalizeKey(w.workOrderNumber), so);
            }
          });
        });

        if (Array.isArray(so.dispatches) && so.dispatches.length > 0) {
          so.dispatches.forEach((d: any) => {
            if (isDispatchedStatus(d.status)) {
              if (so.id) {
                ordersWithPriorDispatches.add(String(so.id).toLowerCase());
                ordersWithPriorDispatches.add(normalizeKey(so.id));
              }
              if (so.orderNumber) {
                ordersWithPriorDispatches.add(String(so.orderNumber).toLowerCase());
                ordersWithPriorDispatches.add(normalizeKey(so.orderNumber));
              }
              if (Array.isArray(d.items)) {
                d.items.forEach((it: any) => {
                  const q = Number(it.quantity || 0);
                  if (it.salesOrderItemId) {
                    const k = String(it.salesOrderItemId).toLowerCase();
                    dispatchedBySalesOrderItem.set(k, (dispatchedBySalesOrderItem.get(k) || 0) + q);
                  }
                  const pId = it.productId || it.salesOrderItem?.productId;
                  if (so.id && pId) {
                    const k = `${String(so.id).toLowerCase()}_${String(pId).toLowerCase()}`;
                    dispatchedBySalesOrderProduct.set(k, (dispatchedBySalesOrderProduct.get(k) || 0) + q);
                  }
                  if (so.orderNumber && pId) {
                    const k2 = `${normalizeKey(so.orderNumber)}_${String(pId).toLowerCase()}`;
                    dispatchedBySalesOrderProduct.set(k2, (dispatchedBySalesOrderProduct.get(k2) || 0) + q);
                  }
                });
              }
            }
          });
        }
      });

      const resolveSalesOrderForWo = (wo: any): any => {
        let baseSo: any = null;
        if (wo.productionPlan?.salesOrder) baseSo = wo.productionPlan.salesOrder;
        else if (wo.salesOrder) baseSo = wo.salesOrder;
        else if (wo.salesOrderItem?.salesOrder) baseSo = wo.salesOrderItem.salesOrder;

        const itemId = wo.salesOrderItemId || wo.salesOrderItem?.id;
        if (!baseSo && itemId && salesOrdersByItemId.has(String(itemId).toLowerCase())) {
          baseSo = salesOrdersByItemId.get(String(itemId).toLowerCase());
        }

        if (!baseSo && wo.id && salesOrdersByWoId.has(String(wo.id).toLowerCase())) {
          baseSo = salesOrdersByWoId.get(String(wo.id).toLowerCase());
        }

        if (!baseSo && wo.workOrderNumber) {
          const k1 = String(wo.workOrderNumber).toLowerCase();
          const k2 = normalizeKey(wo.workOrderNumber);
          if (salesOrdersByWoNumber.has(k1)) baseSo = salesOrdersByWoNumber.get(k1);
          else if (salesOrdersByWoNumber.has(k2)) baseSo = salesOrdersByWoNumber.get(k2);
        }

        const ppId = wo.productionPlanId || wo.productionPlan?.id;
        if (!baseSo && ppId && salesOrdersMap.has(String(ppId).toLowerCase())) {
          baseSo = salesOrdersMap.get(String(ppId).toLowerCase());
        }

        const soKey = wo.salesOrderId || wo.salesOrderNumber || baseSo?.orderNumber || baseSo?.id;
        if (soKey) {
          const k1 = String(soKey).toLowerCase();
          const k2 = normalizeKey(soKey);
          if (salesOrdersMap.has(k1)) return salesOrdersMap.get(k1);
          if (salesOrdersMap.has(k2)) return salesOrdersMap.get(k2);
        }

        return baseSo;
      };

      const unifiedDirectDispatches: UnifiedPendingDispatchItem[] = [];
      rawQueue.forEach((qOrder: any) => {
        const soKey = (qOrder.salesOrderId || qOrder.orderNo || qOrder.orderId || "").toLowerCase();
        const matchedSo = salesOrdersMap.get(soKey) || salesOrdersMap.get(normalizeKey(qOrder.orderNo || qOrder.orderId));
        const soStatus = String(matchedSo?.status || qOrder.status || "").toUpperCase();
        const prodStatus = String(matchedSo?.productionStatus || qOrder.productionStatus || "").toUpperCase();

        const isTrading = isDispatch2 || currentCategory === "D2" || (
          (qOrder.items && Array.isArray(qOrder.items) && qOrder.items.length > 0)
            ? qOrder.items.some((it: any) => isTradingProduct(it, productsMap) || it.isTrading || it.dispatchCategory === "D2")
            : isTradingProduct(qOrder, productsMap)
        );

        // Strict Workflow Guard: If manufacturing order is in production or plant approval, NEVER show in dispatch
        if (!isTrading && !isDispatch2) {
          if ([
            "SENT_TO_PLANT", "SENT_TO_PLANT_HEAD", "PLANT_PENDING",
            "PLANT_APPROVED", "PLANT_HEAD_ACCEPTED", "PRODUCTION_PLANNED",
            "READY_FOR_PRODUCTION", "IN_PRODUCTION", "CONFIRMED", "DRAFT"
          ].includes(soStatus) || prodStatus === "IN_PRODUCTION") {
            return;
          }
        }
        const customerName = resolveCustomerName(qOrder, matchedSo, qOrder.customer);
        const projectName = resolveProjectName(qOrder, matchedSo, qOrder.customer);
        const salesPersonName = resolveSalesPersonName(qOrder, matchedSo, qOrder.customer, usersMap);
        const deliveryAddress = formatAddress(qOrder, qOrder.customer, matchedSo) || "—";
        const items = Array.isArray(qOrder.items) ? qOrder.items : [];
        const soNumber = resolveSalesOrderNumber(matchedSo, qOrder);
        const soKeyNorm = normalizeKey(soNumber || qOrder.orderNo || qOrder.orderId);
        const soIdLower = String(qOrder.salesOrderId || matchedSo?.id || "").toLowerCase();
        const orderHasPriorDispatches = ordersWithPriorDispatches.has(soKeyNorm) || (soIdLower ? ordersWithPriorDispatches.has(soIdLower) : false);

        items.forEach((qItem: any) => {
          const orderedQty = Number(qItem.orderedQuantity ?? qItem.approvedQuantity ?? qItem.dispatchableQuantity ?? qItem.reservedQuantity ?? 1);
          const pIdLower = String(qItem.productId || "").toLowerCase();
          const serverDispatched = qItem.dispatchedQuantity !== undefined ? Number(qItem.dispatchedQuantity || 0) : null;
          const fromActiveDispatches = serverDispatched !== null
            ? serverDispatched
            : (qItem.salesOrderItemId ? dispatchedBySalesOrderItem.get(String(qItem.salesOrderItemId).toLowerCase()) : 0) ||
              (soIdLower && pIdLower ? dispatchedBySalesOrderProduct.get(`${soIdLower}_${pIdLower}`) : 0) ||
              (soKeyNorm && pIdLower ? dispatchedBySalesOrderProduct.get(`${soKeyNorm}_${pIdLower}`) : 0) ||
              0;

          const remaining = qItem.remainingQuantity !== undefined
            ? Math.max(0, Number(qItem.remainingQuantity))
            : Math.max(0, orderedQty - fromActiveDispatches);
          if (remaining <= 0 && fromActiveDispatches > 0) return;

          const isItemTrading =
            qItem.isTrading === true ||
            normalizeDispatchCategory(qItem.dispatchCategory || qItem.dispatch_category || qItem.product?.dispatchCategory) === "D2" ||
            String(qItem.productType || qItem.product?.productType || "").toUpperCase() === "TRADING" ||
            (qItem.isTrading !== false &&
              normalizeDispatchCategory(qItem.dispatchCategory || qItem.dispatch_category) !== "D1" &&
              isTradingProduct(qItem, productsMap));

          unifiedDirectDispatches.push({
            id: `alloc-${qItem.allocationId || qItem.id || Math.random()}`,
            itemType: isItemTrading ? "TRADING_SALES_ORDER" : "WORK_ORDER",
            orderNumber: soNumber,
            orderDate: qOrder.orderDate || undefined,
            customerName,
            salesPersonName,
            projectName,
            deliveryAddress,
            productName: qItem.productName || "Direct Dispatch Item",
            productSku: qItem.productCode || qItem.sku,
            approvedQuantity: remaining,
            orderedQuantity: orderedQty,
            dispatchedQuantity: fromActiveDispatches,
            remainingQuantity: remaining,
            isPartiallyDispatched: fromActiveDispatches > 0 && remaining > 0,
            salesOrderId: qOrder.salesOrderId || matchedSo?.id,
            salesOrderItemId: qItem.salesOrderItemId,
            workOrderId: qItem.workOrderId || qOrder.workOrderId,
            workOrderNumber: qItem.workOrderNumber || qOrder.workOrderNumber,
            productionPlanNumber: qItem.productionPlanNumber || qOrder.productionPlanNumber,
            productId: qItem.productId,
            dispatchCategory: isItemTrading
              ? "D2"
              : (normalizeDispatchCategory(
                  qItem.dispatchCategory ||
                  qItem.dispatch_category ||
                  qItem.product?.dispatchCategory ||
                  qItem.product?.dispatch_category ||
                  productsMap.get(qItem.productId || "")?.dispatchCategory ||
                  productsMap.get(qItem.productId || "")?.dispatch_category
                ) || (isDispatch2 || currentCategory === "D2" ? "D2" : "D1")),
          });
        });
      });

      const unifiedFinishedGoods: UnifiedPendingDispatchItem[] = [];
      rawFinishedGoods.forEach((fg) => {
        const s = String(fg.status || "").toUpperCase();
        const qtyVal = fg.availableQuantity ?? fg.quantity ?? 0;
        const qty = typeof qtyVal === "number" ? qtyVal : parseFloat(String(qtyVal)) || 0;

        if (qty <= 0) return;
        if (s === "DISPATCHED" || s === "DELIVERED" || s === "SHIPPED") return;
        if (!["AVAILABLE", "READY_FOR_DISPATCH", "QC_APPROVED", "PASSED", "STAGED", "IN_STAGING", "PENDING_HANDOFF"].includes(s)) return;

        const wo = fg.workOrder;
        const salesOrder = resolveSalesOrderForWo(wo || fg);
        const customer = salesOrder?.customer || fg.customer || wo?.customer;
        const address = formatAddress(salesOrder, customer, fg, wo);
        const customerName = resolveCustomerName(salesOrder, fg, customer, wo);
        const projectName = resolveProjectName(salesOrder, fg, customer, wo);
        const salesPersonName = resolveSalesPersonName(salesOrder, fg, wo, customer, usersMap);

        const soNumber = resolveSalesOrderNumber(salesOrder, fg);
        const soKeyNorm = normalizeKey(soNumber || fg.jobNo);
        const soIdLower = String(salesOrder?.id || fg.salesOrderId || "").toLowerCase();
        const pIdLower = String(fg.productId || wo?.salesOrderItem?.productId || "").toLowerCase();

        const fromActiveDispatches =
          (fg.workOrderId ? dispatchedByWorkOrder.get(String(fg.workOrderId).toLowerCase()) : 0) ||
          (fg.salesOrderItemId ? dispatchedBySalesOrderItem.get(String(fg.salesOrderItemId).toLowerCase()) : 0) ||
          (soIdLower && pIdLower ? dispatchedBySalesOrderProduct.get(`${soIdLower}_${pIdLower}`) : 0) ||
          (soKeyNorm && pIdLower ? dispatchedBySalesOrderProduct.get(`${soKeyNorm}_${pIdLower}`) : 0) ||
          0;

        const remaining = Math.max(0, qty - fromActiveDispatches);
        if (remaining <= 0 && fromActiveDispatches > 0) return;

        const orderHasPriorDispatches = ordersWithPriorDispatches.has(soKeyNorm) || (soIdLower ? ordersWithPriorDispatches.has(soIdLower) : false);

        unifiedFinishedGoods.push({
          id: `fg-${fg.id || fg.workOrderId}`,
          itemType: "WORK_ORDER",
          orderNumber: soNumber,
          customerName,
          salesPersonName,
          projectName,
          deliveryAddress: address || "—",
          productName: fg.productName || "Finished Product",
          approvedQuantity: remaining,
          orderedQuantity: qty,
          dispatchedQuantity: fromActiveDispatches,
          remainingQuantity: remaining,
          isPartiallyDispatched: fromActiveDispatches > 0 && remaining > 0,
          workOrderId: fg.workOrderId || fg.id,
          salesOrderId: salesOrder?.id || fg.salesOrderId,
          salesOrderItemId: fg.salesOrderItemId || wo?.salesOrderItemId || fg.workOrder?.salesOrderItemId || fg.workOrder?.salesOrderItem?.id || undefined,
          workOrderNumber: fg.jobNo || wo?.workOrderNumber,
          productionPlanNumber: wo?.productionPlan?.planNumber || fg.productionPlanNumber,
          productId: fg.productId || wo?.salesOrderItem?.productId || fg.workOrder?.salesOrderItem?.productId,
          dispatchCategory:
            (isTradingProduct(fg.product || fg, productsMap) ? "D2" : null) ||
            fg.dispatchCategory ||
            fg.dispatch_category ||
            fg.product?.dispatchCategory ||
            fg.product?.dispatch_category ||
            wo?.salesOrderItem?.product?.dispatchCategory ||
            wo?.salesOrderItem?.product?.dispatch_category ||
            productsMap.get(fg.productId || "")?.dispatchCategory ||
            productsMap.get(fg.productId || "")?.dispatch_category ||
            "D1",
        });
      });

      const unifiedWorkOrders: UnifiedPendingDispatchItem[] = [];
      allProductionJobs.forEach((wo) => {
        if (!wo || !wo.id) return;
        const prodStatus = String(wo.productionStatus || "").toUpperCase();
        const woStatus = String(wo.status || "").toUpperCase();
        if (
          Boolean(wo.dispatchedAt) ||
          prodStatus === "DELIVERED" ||
          prodStatus === "SHIPPED" ||
          woStatus === "DELIVERED" ||
          woStatus === "SHIPPED" ||
          woStatus === "CLOSED" ||
          woStatus === "CANCELLED"
        ) {
          return;
        }

        const salesOrder = resolveSalesOrderForWo(wo);
        const customer = salesOrder?.customer || wo.customer;
        const address = formatAddress(salesOrder, customer, wo);
        const item = wo.salesOrderItem;

        const totalOrdered = Number(item?.orderedQuantity || wo.quantity || 1);
        const fromDispatchItems = item?.dispatchItems?.reduce((sum: number, d: any) => sum + Number(d.quantity || 0), 0) || 0;

        const soNumber = resolveSalesOrderNumber(salesOrder, wo);
        const soKeyNorm = normalizeKey(soNumber);
        const soIdLower = String(salesOrder?.id || wo.salesOrderId || "").toLowerCase();
        const pIdLower = String(wo.salesOrderItem?.productId || wo.productId || "").toLowerCase();

        const fromActiveDispatches =
          (wo.id ? dispatchedByWorkOrder.get(String(wo.id).toLowerCase()) : 0) ||
          (wo.salesOrderItemId ? dispatchedBySalesOrderItem.get(String(wo.salesOrderItemId).toLowerCase()) : 0) ||
          (item?.id ? dispatchedBySalesOrderItem.get(String(item.id).toLowerCase()) : 0) ||
          (soIdLower && pIdLower ? dispatchedBySalesOrderProduct.get(`${soIdLower}_${pIdLower}`) : 0) ||
          (soKeyNorm && pIdLower ? dispatchedBySalesOrderProduct.get(`${soKeyNorm}_${pIdLower}`) : 0) ||
          0;
        const alreadyDispatched = Math.max(fromDispatchItems, fromActiveDispatches);
        const remaining = Math.max(0, totalOrdered - alreadyDispatched);

        // If this work order is fully dispatched, do NOT include in pending list!
        if (remaining <= 0 && alreadyDispatched > 0) return;

        const prodName =
          wo.salesOrderItem?.productNameSnapshot ||
          wo.salesOrderItem?.product?.name ||
          wo.productName ||
          wo.product ||
          "Finished Manufacturing Product";

        const customerName = resolveCustomerName(salesOrder, customer, wo);
        const projectName = resolveProjectName(salesOrder, customer, wo);
        const salesPersonName = resolveSalesPersonName(salesOrder, wo, customer, usersMap);

        const isPartiallyDispatched = alreadyDispatched > 0 && remaining > 0;

        unifiedWorkOrders.push({
          id: `wo-${wo.id}`,
          itemType: "WORK_ORDER",
          orderNumber: soNumber,
          customerName,
          salesPersonName,
          projectName,
          deliveryAddress: address || "—",
          productName: prodName,
          productSku: wo.salesOrderItem?.product?.sku || wo.productCode,
          approvedQuantity: remaining,
          orderedQuantity: totalOrdered,
          dispatchedQuantity: alreadyDispatched,
          remainingQuantity: remaining,
          isPartiallyDispatched,
          workOrderId: wo.id,
          salesOrderId: salesOrder?.id || wo.salesOrderId,
          salesOrderItemId: item?.id || wo.salesOrderItemId || wo.salesOrderItem?.id || undefined,
          workOrderNumber: wo.workOrderNumber,
          productionPlanNumber: wo.productionPlan?.planNumber || wo.planNumber,
          productId: wo.salesOrderItem?.productId || wo.productId,
          dispatchCategory: isTradingProduct(wo.salesOrderItem || wo, productsMap)
            ? "D2"
            : (wo.salesOrderItem?.product?.dispatchCategory ||
               wo.salesOrderItem?.product?.dispatch_category ||
               productsMap.get(wo.salesOrderItem?.productId || "")?.dispatchCategory ||
               productsMap.get(wo.salesOrderItem?.productId || "")?.dispatch_category ||
               "D1"),
        });
      });

      const unifiedSalesOrders: UnifiedPendingDispatchItem[] = [];
      rawSalesOrders.forEach((so: any) => {
        const orderNo = String(so.orderNumber || so.orderId || so.orderNo || "");
        if (orderNo.includes("SO-TEST-")) return;

        const soStatus = String(so.status || so.workflowState?.code || "").toUpperCase();

        // 1. Skip completed, invalid, draft, or cancelled orders
        if (["COMPLETED", "CANCELLED", "LOST", "DRAFT", "PENDING_APPROVAL", "REJECTED"].includes(soStatus)) {
          return;
        }

        const customerName = resolveCustomerName(so, so.customer);
        const projectName = resolveProjectName(so, so.customer);
        const salesPersonName = resolveSalesPersonName(so, so.customer, usersMap);
        const address = formatAddress(so, so.customer);

        const items = Array.isArray(so.items) ? so.items : Array.isArray(so.orderItems) ? so.orderItems : [];
        if (items.length > 0) {
          items.forEach((item: any, idx: number) => {
            const isTrading = isTradingProduct(item, productsMap);

            // 2. Strict Workflow Check:
            // Manufacturing products (D1): MUST follow Sales -> Plant Head -> Production -> QC -> Dispatch 1.
            // If the sales order is still in Plant Head review or Production, DO NOT show directly in Dispatch 1.
            // It must only arrive in Dispatch 1 via QC_APPROVED Work Orders or Finished Goods!
            if (!isTrading) {
              const soProdStatus = String(so.productionStatus || "").toUpperCase();
              if (
                !["READY_FOR_DISPATCH", "DISPATCHED_PARTIAL"].includes(soStatus) ||
                [
                  "SENT_TO_PLANT", "SENT_TO_PLANT_HEAD", "PLANT_PENDING",
                  "PLANT_APPROVED", "PLANT_HEAD_ACCEPTED", "PRODUCTION_PLANNED",
                  "READY_FOR_PRODUCTION", "IN_PRODUCTION", "CONFIRMED", "DRAFT"
                ].includes(soStatus) ||
                soProdStatus === "IN_PRODUCTION"
              ) {
                return;
              }
            } else {
              // Trading products (D2): DIRECT Sales -> Dispatch 2!
              // All confirmed/active sales orders route trading items directly to Dispatch 2
              if (["COMPLETED", "DRAFT", "CANCELLED", "LOST", "REJECTED", "PENDING_APPROVAL"].includes(soStatus)) {
                return;
              }
            }

            const totalOrdered = Number(item.orderedQuantity || item.quantity || 1);
            const fromDispatchItems = Array.isArray(item.dispatchItems)
              ? item.dispatchItems.reduce((sum: number, d: any) => sum + Number(d.quantity || 0), 0)
              : 0;
            const fromActiveDispatches =
              (item.id ? dispatchedBySalesOrderItem.get(String(item.id).toLowerCase()) : 0) ||
              (so.id && item.productId
                ? dispatchedBySalesOrderProduct.get(`${String(so.id).toLowerCase()}_${String(item.productId).toLowerCase()}`)
                : 0) ||
              (orderNo && item.productId
                ? dispatchedBySalesOrderProduct.get(`${normalizeKey(orderNo)}_${String(item.productId).toLowerCase()}`)
                : 0) ||
              0;
            const alreadyDispatched = Math.max(fromDispatchItems, fromActiveDispatches);
            const remaining = Math.max(0, totalOrdered - alreadyDispatched);

            const soKeyNorm = normalizeKey(orderNo);
            const soIdLower = String(so.id || "").toLowerCase();
            const isPartiallyDispatched = alreadyDispatched > 0 && remaining > 0;

            if (remaining <= 0 && alreadyDispatched > 0) return;

            unifiedSalesOrders.push({
              id: `so-${so.id}-${idx}`,
              itemType: isTrading ? "TRADING_SALES_ORDER" : "WORK_ORDER",
              orderNumber: orderNo || "N/A",
              customerName,
              salesPersonName,
              projectName,
              deliveryAddress: address,
              productName: item.productNameSnapshot || item.productName || item.name || "Product Cargo",
              productSku: item.product?.sku || item.sku,
              approvedQuantity: remaining,
              orderedQuantity: totalOrdered,
              dispatchedQuantity: alreadyDispatched,
              remainingQuantity: remaining,
              isPartiallyDispatched,
              salesOrderId: so.id,
              salesOrderItemId: item.id,
              productId: item.productId,
              dispatchCategory: isTrading
                ? "D2"
                : (item.product?.dispatchCategory ||
                   item.product?.dispatch_category ||
                   productsMap.get(item.productId || "")?.dispatchCategory ||
                   productsMap.get(item.productId || "")?.dispatch_category ||
                   "D1"),
            });
          });
        }
      });

      const isSamePendingItem = (a: UnifiedPendingDispatchItem, b: UnifiedPendingDispatchItem): boolean => {
        if (!a || !b) return false;
        if (a.id === b.id) return true;
        if (a.workOrderId && b.workOrderId) {
          return a.workOrderId === b.workOrderId;
        }
        if (a.salesOrderItemId && b.salesOrderItemId) {
          return a.salesOrderItemId === b.salesOrderItemId;
        }
        if (a.salesOrderId && b.salesOrderId && a.salesOrderId === b.salesOrderId) {
          if (a.productId && b.productId && a.productId === b.productId) return true;
          const pA = String(a.productName || "").trim().toLowerCase();
          const pB = String(b.productName || "").trim().toLowerCase();
          if (pA && pB && pA === pB) return true;
        }
        const oA = normalizeKey(a.orderNumber);
        const oB = normalizeKey(b.orderNumber);
        if (oA && oB && oA === oB && oA !== "NA" && oA !== "SODISPATCH") {
          if (a.productId && b.productId && a.productId === b.productId) return true;
          const pA = String(a.productName || "").trim().toLowerCase();
          const pB = String(b.productName || "").trim().toLowerCase();
          if (pA && pB && pA === pB) return true;
        }
        return false;
      };

      const mergePendingItem = (existing: UnifiedPendingDispatchItem, incoming: UnifiedPendingDispatchItem): UnifiedPendingDispatchItem => {
        const hasSpecificAddress = (addr?: string) =>
          addr && addr !== "N/A" && addr !== "Factory Staging Area" && addr !== "—" && addr.trim().length > 3;

        const deliveryAddress = hasSpecificAddress(incoming.deliveryAddress)
          ? incoming.deliveryAddress
          : hasSpecificAddress(existing.deliveryAddress)
          ? existing.deliveryAddress
          : incoming.deliveryAddress || existing.deliveryAddress;

        const isGenericCust = (name?: string) => {
          if (!name) return true;
          const u = String(name).trim().toUpperCase();
          return (
            u === "SHYAM SOHAM REALTY" ||
            u === "CONSIGNEE CLIENT" ||
            u === "CLIENT ORDER" ||
            u.startsWith("CLIENT ORDER (") ||
            u === "TEST COMPANY CUSTOMER" ||
            u === "UNKNOWN CUSTOMER" ||
            u === "TRADING CUSTOMER" ||
            u.startsWith("TRADING CUSTOMER") ||
            u === "TRADING CLIENT" ||
            u === "CUSTOMER" ||
            u === "FINISHED PRODUCT"
          );
        };

        const customerName = (isValidCustomerName(incoming.customerName) && !isGenericCust(incoming.customerName))
          ? incoming.customerName
          : (isValidCustomerName(existing.customerName) && !isGenericCust(existing.customerName))
          ? existing.customerName
          : isValidCustomerName(incoming.customerName)
          ? incoming.customerName
          : isValidCustomerName(existing.customerName)
          ? existing.customerName
          : (incoming.orderNumber ? `Client Order (${incoming.orderNumber})` : "Client Order");

        const salesPersonName = isValidSalesPersonName(incoming.salesPersonName)
          ? incoming.salesPersonName
          : isValidSalesPersonName(existing.salesPersonName)
          ? existing.salesPersonName
          : incoming.salesPersonName || existing.salesPersonName || "Sales Executive";

        const projectName = (incoming.projectName && incoming.projectName.trim().length > 1)
          ? incoming.projectName
          : existing.projectName || "";

        const resolvedCategory = (
          isTradingProduct(incoming, productsMap) ||
          isTradingProduct(existing, productsMap) ||
          incoming.dispatchCategory === 'D2' ||
          existing.dispatchCategory === 'D2'
        ) ? 'D2' : (incoming.dispatchCategory || existing.dispatchCategory || 'D1');

        const resolvedOrderNumber = isRealSoNumber(incoming.orderNumber)
          ? incoming.orderNumber
          : isRealSoNumber(existing.orderNumber)
          ? existing.orderNumber
          : incoming.orderNumber || existing.orderNumber;

        return {
          ...existing,
          ...incoming,
          orderNumber: resolvedOrderNumber,
          deliveryAddress,
          customerName,
          salesPersonName,
          projectName,
          salesOrderId: incoming.salesOrderId || existing.salesOrderId,
          salesOrderItemId: incoming.salesOrderItemId || existing.salesOrderItemId,
          workOrderId: incoming.workOrderId || existing.workOrderId,
          workOrderNumber: incoming.workOrderNumber || existing.workOrderNumber,
          productionPlanNumber: incoming.productionPlanNumber || existing.productionPlanNumber,
          productId: incoming.productId || existing.productId,
          productName: incoming.productName || existing.productName,
          productSku: incoming.productSku || existing.productSku,
          dispatchCategory: resolvedCategory,
          approvedQuantity: incoming.approvedQuantity !== undefined ? incoming.approvedQuantity : existing.approvedQuantity,
          orderedQuantity: incoming.orderedQuantity !== undefined ? incoming.orderedQuantity : existing.orderedQuantity,
          dispatchedQuantity: Math.max(incoming.dispatchedQuantity || 0, existing.dispatchedQuantity || 0),
          remainingQuantity: incoming.remainingQuantity !== undefined ? incoming.remainingQuantity : existing.remainingQuantity,
          isPartiallyDispatched: incoming.isPartiallyDispatched || existing.isPartiallyDispatched,
        };
      };

      const combined: UnifiedPendingDispatchItem[] = [];
      const idIdxMap = new Map<string, number>();
      const woIdxMap = new Map<string, number>();
      const soItemIdxMap = new Map<string, number>();
      const soProdIdxMap = new Map<string, number>();
      const soProdNameIdxMap = new Map<string, number>();
      const orderProdIdxMap = new Map<string, number>();
      const orderProdNameIdxMap = new Map<string, number>();

      const registerItem = (idx: number, item: UnifiedPendingDispatchItem) => {
        if (item.id) idIdxMap.set(String(item.id).toLowerCase(), idx);
        if (item.workOrderId) woIdxMap.set(String(item.workOrderId).toLowerCase(), idx);
        if (item.salesOrderItemId) soItemIdxMap.set(String(item.salesOrderItemId).toLowerCase(), idx);
        if (item.salesOrderId && item.productId) {
          soProdIdxMap.set(`${String(item.salesOrderId).toLowerCase()}_${String(item.productId).toLowerCase()}`, idx);
        }
        if (item.salesOrderId && item.productName) {
          soProdNameIdxMap.set(`${String(item.salesOrderId).toLowerCase()}_${String(item.productName).trim().toLowerCase()}`, idx);
        }
        const oNorm = normalizeKey(item.orderNumber);
        if (oNorm && oNorm !== "NA" && oNorm !== "SODISPATCH") {
          if (item.productId) orderProdIdxMap.set(`${oNorm}_${String(item.productId).toLowerCase()}`, idx);
          if (item.productName) orderProdNameIdxMap.set(`${oNorm}_${String(item.productName).trim().toLowerCase()}`, idx);
        }
      };

      const findExistingIndex = (item: UnifiedPendingDispatchItem): number => {
        if (!item) return -1;
        if (item.id && idIdxMap.has(String(item.id).toLowerCase())) {
          return idIdxMap.get(String(item.id).toLowerCase())!;
        }
        if (item.workOrderId && woIdxMap.has(String(item.workOrderId).toLowerCase())) {
          return woIdxMap.get(String(item.workOrderId).toLowerCase())!;
        }
        if (item.salesOrderItemId && soItemIdxMap.has(String(item.salesOrderItemId).toLowerCase())) {
          return soItemIdxMap.get(String(item.salesOrderItemId).toLowerCase())!;
        }
        if (item.salesOrderId && item.productId) {
          const k = `${String(item.salesOrderId).toLowerCase()}_${String(item.productId).toLowerCase()}`;
          if (soProdIdxMap.has(k)) return soProdIdxMap.get(k)!;
        }
        if (item.salesOrderId && item.productName) {
          const k = `${String(item.salesOrderId).toLowerCase()}_${String(item.productName).trim().toLowerCase()}`;
          if (soProdNameIdxMap.has(k)) return soProdNameIdxMap.get(k)!;
        }
        const oNorm = normalizeKey(item.orderNumber);
        if (oNorm && oNorm !== "NA" && oNorm !== "SODISPATCH") {
          if (item.productId) {
            const k = `${oNorm}_${String(item.productId).toLowerCase()}`;
            if (orderProdIdxMap.has(k)) return orderProdIdxMap.get(k)!;
          }
          if (item.productName) {
            const k = `${oNorm}_${String(item.productName).trim().toLowerCase()}`;
            if (orderProdNameIdxMap.has(k)) return orderProdNameIdxMap.get(k)!;
          }
        }
        return combined.findIndex((c) => isSamePendingItem(c, item));
      };

      const addOrMerge = (item: UnifiedPendingDispatchItem) => {
        const existingIdx = findExistingIndex(item);
        if (existingIdx >= 0 && existingIdx < combined.length) {
          const merged = mergePendingItem(combined[existingIdx], item);
          combined[existingIdx] = merged;
          registerItem(existingIdx, merged);
        } else {
          const newIdx = combined.length;
          combined.push(item);
          registerItem(newIdx, item);
        }
      };

      unifiedWorkOrders.forEach(addOrMerge);
      unifiedFinishedGoods.forEach(addOrMerge);
      unifiedDirectDispatches.forEach(addOrMerge);
      unifiedSalesOrders.forEach(addOrMerge);

      return combined.filter((item) => {
        const rem = Number(item.remainingQuantity ?? item.approvedQuantity ?? 0);
        const dispatched = Number(item.dispatchedQuantity || 0);
        if (rem <= 0 && dispatched > 0) return false;
        return rem > 0;
      });
    },
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: 60000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
  });

  // Query 2: History dispatches for inline history tab — ONLY fetched when activeTab === "history"
  const { data: historyDispatches = [], isLoading: isHistoryLoading, refetch: refetchHistory } = useQuery<HistoryDispatch[]>({
    queryKey: ["delivery-history-dispatches", currentCategory],
    queryFn: async () => {
      const payload = await backendFetch<any>(
        `/api/backend/logistics/dispatches?status=DELIVERED&category=${currentCategory}&page=1&limit=50`,
        { cacheTtlMs: 30000 }
      );
      if (Array.isArray(payload)) return payload;
      if (Array.isArray(payload?.data)) return payload.data;
      return [];
    },
    enabled: activeTab === "history",
    staleTime: 30000,
    refetchInterval: false,
    refetchOnWindowFocus: false,
  });

  // Strict Filter for Pending items based on current portal (D1 vs D2)
  const filteredPendingItems = useMemo(() => {
    return pendingItems.filter((item) => {
      const productCat = String(item.dispatchCategory || (isTradingProduct(item, productsMap) ? "D2" : "D1")).trim().toUpperCase();

      let matchCategory = false;
      if (currentCategory === "D2") {
        matchCategory = isDispatch2 || productCat === "D2" || productCat === "DISPATCH 2" || productCat === "DISPATCH_2" || productCat === "CATEGORY 2" || productCat === "CAT 2" || isTradingProduct(item, productsMap);
      } else {
        matchCategory = productCat === "D1" || productCat === "DISPATCH 1" || productCat === "DISPATCH_1" || productCat === "CATEGORY 1" || productCat === "CAT 1";
      }

      if (!matchCategory) return false;

      if (!search.trim()) return true;
      const searchTrim = search.trim();
      const lower = searchTrim.toLowerCase();
      const searchDigits = searchTrim.replace(/\D/g, "");
      const slashParts = searchTrim.split("/").map((p) => p.trim().toLowerCase()).filter(Boolean);
      const lastPart = slashParts.length > 0 ? slashParts[slashParts.length - 1] : "";

      const matchesText = (val?: string | null) => {
        if (!val) return false;
        const vLower = val.toLowerCase();
        if (vLower.includes(lower)) return true;
        if (lastPart && lastPart.length >= 2 && vLower.includes(lastPart)) return true;
        if (searchDigits && searchDigits.length >= 3 && val.replace(/\D/g, "").includes(searchDigits)) return true;
        return false;
      };

      return (
        matchesText(item.orderNumber) ||
        matchesText(item.workOrderNumber) ||
        matchesText(item.productionPlanNumber) ||
        matchesSmartSearch(
          [
            item.productName,
            item.customerName,
            item.salesPersonName,
            item.projectName,
            item.deliveryAddress,
            item.orderNumber,
            item.workOrderNumber,
          ],
          search,
        )
      );
    });
  }, [pendingItems, currentCategory, productsMap, search]);

  // Group pending and remaining items order-wise
  const allGroupedOrders = useMemo(() => {
    const map = new Map<string, PendingOrderGroup>();

    filteredPendingItems.forEach((item) => {
      const remQty = typeof item.remainingQuantity === "number" ? item.remainingQuantity : (typeof item.approvedQuantity === "number" ? item.approvedQuantity : 1);
      const dispatchedNum = item.dispatchedQuantity ?? 0;
      if (remQty <= 0 && dispatchedNum > 0) return;

      // Group key: Unify by salesOrderId UUID if present, or by normalized HCPPL/Sales Order number!
      let key = "";
      if (item.salesOrderId && !item.salesOrderId.includes("/") && item.salesOrderId.length > 8) {
        key = `SO_ID_${String(item.salesOrderId).toLowerCase().trim()}`;
      } else {
        const norm = normalizeKey(item.orderNumber);
        if (norm && norm !== "NA" && norm !== "SODISPATCH" && norm !== "WOFG") {
          key = `SO_NUM_${norm}`;
        } else {
          key = item.workOrderNumber ? `WO_${item.workOrderNumber}` : `ITEM_${item.id}`;
        }
      }

      const existing = map.get(key);
      const ordNum = Number(item.orderedQuantity ?? (remQty + dispatchedNum));
      const dispNum = Number(dispatchedNum);
      const remainingNum = Number(remQty);

      if (existing) {
        // Upgrade orderNumber if incoming is HCPPL / real SO number and existing is not
        if (!isRealSoNumber(existing.orderNumber) && isRealSoNumber(item.orderNumber)) {
          existing.orderNumber = item.orderNumber;
        }
        if (!existing.salesOrderId && item.salesOrderId) existing.salesOrderId = item.salesOrderId;

        const isGenericCust = (name?: string) => {
          if (!name) return true;
          const u = String(name).trim().toUpperCase();
          return (
            u === "SHYAM SOHAM REALTY" ||
            u === "CONSIGNEE CLIENT" ||
            u === "CLIENT ORDER" ||
            u.startsWith("CLIENT ORDER (") ||
            u === "TEST COMPANY CUSTOMER" ||
            u === "UNKNOWN CUSTOMER" ||
            u === "TRADING CUSTOMER" ||
            u.startsWith("TRADING CUSTOMER") ||
            u === "TRADING CLIENT" ||
            u === "CUSTOMER" ||
            u === "FINISHED PRODUCT"
          );
        };

        if (isValidCustomerName(item.customerName)) {
          if (!isValidCustomerName(existing.customerName) || isGenericCust(existing.customerName)) {
            existing.customerName = item.customerName;
          } else if (item.itemType === "TRADING_SALES_ORDER" && !isGenericCust(item.customerName)) {
            existing.customerName = item.customerName;
          }
        }

        if ((!existing.salesPersonName || !isValidSalesPersonName(existing.salesPersonName)) && isValidSalesPersonName(item.salesPersonName)) {
          existing.salesPersonName = item.salesPersonName;
        }

        if ((!existing.projectName || isProjectRedundant(existing.projectName, existing.customerName)) && item.projectName && !isProjectRedundant(item.projectName, item.customerName)) {
          existing.projectName = item.projectName;
        }

        const hasSpecificAddress = (addr?: string) =>
          addr && addr !== "N/A" && addr !== "Factory Staging Area" && addr !== "—" && addr.trim().length > 3 && !addr.includes("SCIENCE CITY ROAD");

        if (hasSpecificAddress(item.deliveryAddress)) {
          if (!hasSpecificAddress(existing.deliveryAddress) || isGenericCust(existing.customerName)) {
            existing.deliveryAddress = item.deliveryAddress;
          }
        }

        // Deduplicate items inside group: if an item with this workOrderId or salesOrderItemId or id is already in the group, merge them!
        const existingItemIdx = existing.items.findIndex(
          (it) =>
            (it.id && it.id === item.id) ||
            (it.workOrderId && item.workOrderId && it.workOrderId === item.workOrderId) ||
            (it.salesOrderItemId && item.salesOrderItemId && it.salesOrderItemId === item.salesOrderItemId)
        );

        if (existingItemIdx >= 0) {
          const prev = existing.items[existingItemIdx];
          const newOrdered = Math.max(ordNum, Number(prev.orderedQuantity || 0));
          const newDispatched = Math.max(dispNum, Number(prev.dispatchedQuantity || 0));
          const newRem = Math.max(0, item.remainingQuantity !== undefined ? item.remainingQuantity : (newOrdered - newDispatched));

          existing.items[existingItemIdx] = {
            ...prev,
            ...item,
            orderNumber: isRealSoNumber(item.orderNumber) ? item.orderNumber : prev.orderNumber,
            approvedQuantity: newRem,
            remainingQuantity: newRem,
            orderedQuantity: newOrdered,
            dispatchedQuantity: newDispatched,
            isPartiallyDispatched: newDispatched > 0 && newRem > 0,
          };
        } else {
          existing.items.push({
            ...item,
            approvedQuantity: remainingNum,
            remainingQuantity: remainingNum,
            orderedQuantity: ordNum,
            dispatchedQuantity: dispNum,
            isPartiallyDispatched: dispNum > 0 && remainingNum > 0,
          });
        }

        // Accurately compute group totals from items
        existing.totalOrderedQty = existing.items.reduce((sum, it) => sum + Number(it.orderedQuantity ?? it.approvedQuantity ?? 0), 0);
        existing.totalDispatchedQty = existing.items.reduce((sum, it) => sum + Number(it.dispatchedQuantity || 0), 0);
        existing.totalQty = existing.items.reduce((sum, it) => sum + Number(it.remainingQuantity ?? it.approvedQuantity ?? 0), 0);
        existing.isPartiallyDispatched = existing.totalDispatchedQty > 0 && existing.totalQty > 0;
      } else {
        const isGenericCust = (name?: string) => {
          if (!name) return true;
          const u = String(name).trim().toUpperCase();
          return (
            u === "SHYAM SOHAM REALTY" ||
            u === "CONSIGNEE CLIENT" ||
            u === "CLIENT ORDER" ||
            u.startsWith("CLIENT ORDER (") ||
            u === "TEST COMPANY CUSTOMER" ||
            u === "UNKNOWN CUSTOMER" ||
            u === "TRADING CUSTOMER" ||
            u.startsWith("TRADING CUSTOMER") ||
            u === "TRADING CLIENT" ||
            u === "CUSTOMER" ||
            u === "FINISHED PRODUCT"
          );
        };

        const resolvedCustomerName = (!isValidCustomerName(item.customerName) || isGenericCust(item.customerName))
          ? (item.orderNumber ? `Client Order (${item.orderNumber})` : "Client Order")
          : item.customerName;

        map.set(key, {
          orderKey: key,
          orderNumber: item.orderNumber,
          customerName: resolvedCustomerName,
          salesPersonName: item.salesPersonName || "Sales Executive",
          projectName: item.projectName,
          deliveryAddress: item.deliveryAddress,
          salesOrderId: item.salesOrderId,
          totalQty: remainingNum,
          totalOrderedQty: ordNum,
          totalDispatchedQty: dispNum,
          isPartiallyDispatched: dispNum > 0 && remainingNum > 0,
          items: [{
            ...item,
            customerName: resolvedCustomerName,
            approvedQuantity: remainingNum,
            remainingQuantity: remainingNum,
            orderedQuantity: ordNum,
            dispatchedQuantity: dispNum,
            isPartiallyDispatched: dispNum > 0 && remainingNum > 0,
          }],
        });
      }
    });

    return Array.from(map.values())
      .filter((group) => {
        const totalRemaining = group.items.reduce((sum, it) => sum + Number(it.remainingQuantity ?? it.approvedQuantity ?? 0), 0);
        return totalRemaining > 0 && group.totalQty > 0;
      })
      .sort((a, b) => {
        const numA = parseInt((a.orderNumber || "").replace(/\D/g, "")) || 0;
        const numB = parseInt((b.orderNumber || "").replace(/\D/g, "")) || 0;
        if (numA && numB && numA !== numB) return numB - numA;
        return (b.orderNumber || "").localeCompare(a.orderNumber || "");
      });
  }, [filteredPendingItems]);

  // Tab 1: Fresh Pending Orders (0% Dispatched, awaiting initial dispatch)
  const groupedPendingOrders = useMemo(() => {
    return allGroupedOrders.filter((group) => {
      const isPartial = group.isPartiallyDispatched || ((group.totalDispatchedQty ?? 0) > 0);
      return !isPartial && group.totalQty > 0;
    });
  }, [allGroupedOrders]);

  // Tab 2: Remaining Orders (Partially Dispatched orders with remaining quantity to fulfill)
  const groupedRemainingOrders = useMemo(() => {
    return allGroupedOrders.filter((group) => {
      const isPartial = group.isPartiallyDispatched || ((group.totalDispatchedQty ?? 0) > 0);
      return isPartial && group.totalQty > 0;
    });
  }, [allGroupedOrders]);

  const filteredRemainingItems = useMemo(() => {
    return groupedRemainingOrders.flatMap((g) => g.items);
  }, [groupedRemainingOrders]);

  // Filter history items
  const filteredHistoryItems = useMemo(() => {
    const targetCat = isDispatch2 ? "D2" : "D1";
    const categoryFiltered = historyDispatches.filter((d) => {
      if (String(d.status || "").toUpperCase() !== "DELIVERED") return false;
      let cat = (d as any).dispatchCategory || (d as any).dispatch_category;
      if (!cat) {
        const items = (d as any).items || [];
        const hasTrading = items.some((it: any) => isTradingProduct(it.salesOrderItem?.product || it.product || it, productsMap));
        cat = hasTrading ? "D2" : "D1";
      }
      const normCat = normalizeDispatchCategory(cat) || (isTradingProduct(d, productsMap) ? "D2" : "D1");
      return normCat === targetCat;
    });

    const sorted = [...categoryFiltered].sort((a, b) => {
      const tA = new Date(a.deliveredAt || (a as any).createdAt || 0).getTime();
      const tB = new Date(b.deliveredAt || (b as any).createdAt || 0).getTime();
      return tB - tA;
    });

    if (!search.trim()) return sorted;
    return sorted.filter((d) => {
      const cust = resolveCustomerName(d.salesOrder, d);
      const itemNames = Array.isArray((d as any).items)
        ? (d as any).items.map((it: any) => it?.product?.name || it?.productName || '').join(' ')
        : '';
      return matchesSmartSearch(
        [
          itemNames,
          d.dispatchNo,
          d.salesOrder?.orderNumber,
          cust,
          d.receivedBy,
          d.receiverPhone,
          d.driverName,
          d.vehicleNumber,
        ],
        search,
      );
    });
  }, [historyDispatches, search, isDispatch2]);

  // KPI Computations
  const totalPendingOrdersCount = groupedPendingOrders.length;
  const totalPendingUnits = useMemo(() => {
    return groupedPendingOrders.reduce((sum, g) => sum + g.totalQty, 0);
  }, [groupedPendingOrders]);

  const totalRemainingOrdersCount = groupedRemainingOrders.length;
  const totalRemainingUnits = useMemo(() => {
    return groupedRemainingOrders.reduce((sum, g) => sum + g.totalQty, 0);
  }, [groupedRemainingOrders]);

  const totalMfgItemsCount = useMemo(() => {
    return filteredPendingItems.filter((i) => i.itemType === "WORK_ORDER").length;
  }, [filteredPendingItems]);

  const totalTradingItemsCount = useMemo(() => {
    return filteredPendingItems.filter((i) => i.itemType === "TRADING_SALES_ORDER").length;
  }, [filteredPendingItems]);

  // Pagination slices across Pending, Remaining, and History tabs
  const totalPendingPages = pageSize >= 99999 ? 1 : Math.ceil(groupedPendingOrders.length / pageSize) || 1;
  const safePendingPage = Math.min(Math.max(1, currentPage), totalPendingPages);
  const paginatedPendingOrders = useMemo(() => {
    if (pageSize >= 99999) return groupedPendingOrders;
    const start = (safePendingPage - 1) * pageSize;
    return groupedPendingOrders.slice(start, start + pageSize);
  }, [groupedPendingOrders, safePendingPage, pageSize]);

  const totalRemainingPages = pageSize >= 99999 ? 1 : Math.ceil(groupedRemainingOrders.length / pageSize) || 1;
  const safeRemainingPage = Math.min(Math.max(1, currentPage), totalRemainingPages);
  const paginatedRemainingOrders = useMemo(() => {
    if (pageSize >= 99999) return groupedRemainingOrders;
    const start = (safeRemainingPage - 1) * pageSize;
    return groupedRemainingOrders.slice(start, start + pageSize);
  }, [groupedRemainingOrders, safeRemainingPage, pageSize]);

  const totalHistoryPages = pageSize >= 99999 ? 1 : Math.ceil(filteredHistoryItems.length / pageSize) || 1;
  const safeHistoryPage = Math.min(Math.max(1, currentPage), totalHistoryPages);
  const paginatedHistoryItems = useMemo(() => {
    if (pageSize >= 99999) return filteredHistoryItems;
    const start = (safeHistoryPage - 1) * pageSize;
    return filteredHistoryItems.slice(start, start + pageSize);
  }, [filteredHistoryItems, safeHistoryPage, pageSize]);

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

  const handleExportCsv = () => {
    if (activeTab === "pending" || activeTab === "remaining") {
      const targetItems = activeTab === "remaining"
        ? groupedRemainingOrders.flatMap((g) => g.items)
        : groupedPendingOrders.flatMap((g) => g.items);
      if (!targetItems.length) return;
      const exportRows = targetItems.map((item) => ({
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
      const headers = Object.keys(exportRows[0]);
      const csvContent = [
        headers.join(","),
        ...exportRows.map((row) =>
          headers.map((h) => `"${String((row as any)[h] ?? "").replace(/"/g, '""')}"`).join(",")
        ),
      ].join("\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${activeTab}_dispatches_${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
    } else {
      if (!filteredHistoryItems.length) return;
      const exportRows = filteredHistoryItems.map((d) => ({
        "Dispatch Gate Pass": (d.dispatchNo || "").replace(/\s+/g, ""),
        "Sales Order": d.salesOrder?.orderNumber || "—",
        "Customer": resolveCustomerName(d.salesOrder, d),
        "Sales Person": resolveSalesPersonName(d.salesOrder, d, usersMap) || "Sales Executive",
        "Received By": d.receivedBy || "—",
        "Receiver Mobile": d.receiverPhone || "—",
        "Driver": d.driverName || "—",
        "Vehicle Number": d.vehicleNumber || "—",
        "Delivered Timestamp": d.deliveredAt ? new Date(d.deliveredAt).toLocaleString("en-IN") : "—",
        "Status": d.status,
      }));
      const headers = Object.keys(exportRows[0]);
      const csvContent = [
        headers.join(","),
        ...exportRows.map((row) =>
          headers.map((h) => `"${String((row as any)[h] ?? "").replace(/"/g, '""')}"`).join(",")
        ),
      ].join("\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `dispatch_history_${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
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
                  onClick={() => setActiveTab("pending")}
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
                  onClick={() => setActiveTab("remaining")}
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
                  onClick={() => setActiveTab("history")}
                  className={`${styles.tabBtn} ${activeTab === "history" ? styles.tabBtnActive : ""}`}
                >
                  <History size={15} />
                  <span>Dispatch History & POD</span>
                  <span className={`${styles.tabBadge} ${activeTab === "history" ? styles.tabBadgeActive : ""}`}>
                    {filteredHistoryItems.length}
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
                  onClick={() => {
                    refetch();
                    refetchHistory();
                  }}
                  className={styles.btnActionLight}
                  title="Refresh dispatch data"
                >
                  <RefreshCw size={14} className={isRefetching || isHistoryLoading ? "animate-spin" : ""} />
                  <span>Refresh</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportCsv}
                  className={styles.btnActionPrimary}
                  title="Export current view to CSV"
                >
                  <Download size={14} />
                  <span>Export Manifest</span>
                </button>
              </div>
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
              {!isLoading && !error && groupedPendingOrders.length === 0 && (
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
              {!isLoading && !error && paginatedPendingOrders.map((group) => {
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

              {!isLoading && !error && groupedPendingOrders.length > 0 && (
                <div style={{ marginTop: 12, borderRadius: 12, overflow: "hidden", border: "1px solid #e2e8f0" }}>
                  <PaginationControl
                    currentPage={safePendingPage}
                    totalPages={totalPendingPages}
                    totalItems={groupedPendingOrders.length}
                    pageSize={pageSize}
                    pageSizeOptions={[10, 25, 50, 100, "all"]}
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
              {!isLoading && !error && groupedRemainingOrders.length === 0 && (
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
              {!isLoading && !error && paginatedRemainingOrders.map((group) => {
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

              {!isLoading && !error && groupedRemainingOrders.length > 0 && (
                <div style={{ marginTop: 12, borderRadius: 12, overflow: "hidden", border: "1px solid #e2e8f0" }}>
                  <PaginationControl
                    currentPage={safeRemainingPage}
                    totalPages={totalRemainingPages}
                    totalItems={groupedRemainingOrders.length}
                    pageSize={pageSize}
                    pageSizeOptions={[10, 25, 50, 100, "all"]}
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
              {!isHistoryLoading && filteredHistoryItems.length === 0 && (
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
              {!isHistoryLoading && filteredHistoryItems.length > 0 && (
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
                    {paginatedHistoryItems.map((dispatchItem) => {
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
                                  title={`Sales Person: ${resolveSalesPersonName(dispatchItem.salesOrder, dispatchItem, usersMap)}`}
                                >
                                  <User size={10} color="#0284c7" />
                                  {resolveSalesPersonName(dispatchItem.salesOrder, dispatchItem, usersMap)}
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

              {!isHistoryLoading && filteredHistoryItems.length > 0 && (
                <PaginationControl
                  currentPage={safeHistoryPage}
                  totalPages={totalHistoryPages}
                  totalItems={filteredHistoryItems.length}
                  pageSize={pageSize}
                  pageSizeOptions={[10, 25, 50, 100, "all"]}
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
