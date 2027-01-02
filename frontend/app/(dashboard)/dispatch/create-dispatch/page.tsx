"use client";

import React, { useState, useEffect } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
// @ts-ignore
import { Truck, ClipboardList, RotateCcw, Trash2, Camera, Image as ImageIcon, X, Eye } from "lucide-react";
import { toast } from "sonner";
import Swal from "sweetalert2";

import { backendFetch } from "@/lib/backendFetch";
import styles from "./create-dispatch.module.css";
import {
  useDispatchDraftStore,
  DispatchPhoto,
  DispatchDraftState,
  generateSafeId,
  compressImageForDraft,
  dataURLtoFile,
} from "@/store/dispatchDraftStore";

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
  freightAmount?: string | number;
  shippingAddress?: ShippingAddress | string | null;
  customer?: Customer;
}

interface SalesOrderItem {
  id: string;
  productId: string;
  productNameSnapshot: string;
  orderedQuantity: number;
  unitPrice: number;
  dispatchItems?: { quantity: string | number }[];
  product?: any;
}

interface ProductionPlan {
  id: string;
  salesOrder?: SalesOrder;
}

interface WorkOrder {
  id: string;
  workOrderNumber: string;
  quantity: number;
  orderedQuantity?: number;
  dispatchedQuantity?: number;
  remainingQuantity?: number;
  status: string;
  salesOrderItemId: string;
  productionPlan?: ProductionPlan;
  salesOrderItem?: SalesOrderItem;
  qcInspections?: {
    approvedQuantity: string | number | null;
    approvedAt: string | null;
    createdAt: string;
  }[];
}

function normalizeKey(str?: string | null): string {
  if (!str) return "";
  return String(str).replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

function cleanWorkOrderId(str?: string | null): string {
  if (!str) return "";
  return String(str).replace(/^(?:(?:wo|fg|so-wo|alloc|fallback)-)+/i, "").toLowerCase();
}

function normalizeDispatchCategory(cat?: string | null): "D1" | "D2" | null {
  if (!cat) return null;
  const s = String(cat).trim().toUpperCase();
  if (["D1", "DISPATCH 1", "DISPATCH_1", "CATEGORY 1", "CATEGORY_1", "CAT 1", "CAT_1", "1"].includes(s)) {
    return "D1";
  }
  if (["D2", "DISPATCH 2", "DISPATCH_2", "CATEGORY 2", "CATEGORY_2", "CAT 2", "CAT_2", "2"].includes(s)) {
    return "D2";
  }
  return null;
}

export interface DispatchDraft {
  salesOrderId?: string | null;
  orderNumber?: string | null;
  salesOrderItemId?: string | null;
  workOrderId?: string | null;
  timestamp: number;
  formattedTime: string;
  invoiceNumber: string;
  challanNumber: string;
  totalWeight: number | string;
  vehicleNumber: string;
  driverName: string;
  driverPhone: string;
  dispatchRemarks: string;
  transporterName: string;
  ewayBillNumber: string;
  expectedDeliveryDate: string;
  actualFreightPaidAmount: number | string;
  userEditedFreight?: boolean;
  deliveryAddresses: Record<string, string>;
  selectedIds?: string[];
  dispatchQuantities?: Record<string, number>;
  documentPreview?: string | null;
  documentFileName?: string | null;
  documentFileType?: string | null;
}


function getDraftStorageKey(
  soId?: string | null,
  oNo?: string | null,
  soItemId?: string | null,
  woId?: string | null
): string {
  if (soId) return `himalaya_dispatch_draft_so_${String(soId).toLowerCase()}`;
  if (oNo) return `himalaya_dispatch_draft_ord_${normalizeKey(oNo).toLowerCase()}`;
  if (soItemId) return `himalaya_dispatch_draft_item_${String(soItemId).toLowerCase()}`;
  if (woId) return `himalaya_dispatch_draft_wo_${String(woId).toLowerCase()}`;
  return "himalaya_dispatch_draft_general";
}

function clearAllDraftStorageKeys(
  soId?: string | null,
  oNo?: string | null,
  soItemId?: string | null,
  woId?: string | null
) {
  if (typeof window === "undefined") return;
  try {
    const keysToClear = [
      getDraftStorageKey(soId, oNo, soItemId, woId),
      soId ? `himalaya_dispatch_draft_so_${String(soId).toLowerCase()}` : null,
      oNo ? `himalaya_dispatch_draft_ord_${normalizeKey(oNo).toLowerCase()}` : null,
      soItemId ? `himalaya_dispatch_draft_item_${String(soItemId).toLowerCase()}` : null,
      woId ? `himalaya_dispatch_draft_wo_${String(woId).toLowerCase()}` : null,
      "himalaya_dispatch_draft_general",
    ].filter(Boolean) as string[];

    keysToClear.forEach((k) => localStorage.removeItem(k));

    const rawLatest = localStorage.getItem("himalaya_dispatch_draft_latest");
    if (rawLatest) {
      try {
        const parsed = JSON.parse(rawLatest);
        const matchesThisOrder =
          (soId && (parsed.salesOrderId === soId || String(parsed.salesOrderId).toLowerCase() === String(soId).toLowerCase())) ||
          (oNo && normalizeKey(parsed.orderNumber) === normalizeKey(oNo)) ||
          (soItemId && parsed.salesOrderItemId === soItemId);
        if (matchesThisOrder) {
          localStorage.removeItem("himalaya_dispatch_draft_latest");
        }
      } catch {}
    }
  } catch (err) {
    console.warn("Failed clearing dispatch draft keys:", err);
  }
}

function findExistingDraft(
  soId?: string | null,
  oNo?: string | null,
  soItemId?: string | null,
  woId?: string | null
): DispatchDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const candidateKeys = [
      soId ? `himalaya_dispatch_draft_so_${String(soId).toLowerCase()}` : null,
      oNo ? `himalaya_dispatch_draft_ord_${normalizeKey(oNo).toLowerCase()}` : null,
      soItemId ? `himalaya_dispatch_draft_item_${String(soItemId).toLowerCase()}` : null,
      woId ? `himalaya_dispatch_draft_wo_${String(woId).toLowerCase()}` : null,
    ].filter(Boolean) as string[];

    for (const key of candidateKeys) {
      const raw = localStorage.getItem(key);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object") return parsed;
        } catch {}
      }
    }

    const rawLatest = localStorage.getItem("himalaya_dispatch_draft_latest");
    if (rawLatest) {
      try {
        const parsed = JSON.parse(rawLatest);
        const matchesThisOrder =
          (soId && (parsed.salesOrderId === soId || String(parsed.salesOrderId).toLowerCase() === String(soId).toLowerCase())) ||
          (oNo && normalizeKey(parsed.orderNumber) === normalizeKey(oNo)) ||
          (soItemId && parsed.salesOrderItemId === soItemId) ||
          (!soId && !oNo);
        if (matchesThisOrder) return parsed;
      } catch {}
    }
  } catch (err) {
    console.warn("Error reading dispatch draft:", err);
  }
  return null;
}

function hasMeaningfulDraftData(draft?: DispatchDraft | null): boolean {
  if (!draft) return false;
  return Boolean(
    (draft.invoiceNumber && draft.invoiceNumber.trim()) ||
    (draft.challanNumber && draft.challanNumber.trim()) ||
    (Number(draft.totalWeight) > 0) ||
    (draft.vehicleNumber && draft.vehicleNumber.trim()) ||
    (draft.driverName && draft.driverName.trim()) ||
    (draft.driverPhone && draft.driverPhone.trim()) ||
    (draft.dispatchRemarks && draft.dispatchRemarks.trim()) ||
    (draft.transporterName && draft.transporterName.trim()) ||
    (draft.ewayBillNumber && draft.ewayBillNumber.trim()) ||
    (draft.expectedDeliveryDate && draft.expectedDeliveryDate.trim()) ||
    draft.userEditedFreight ||
    (Number(draft.actualFreightPaidAmount) > 0) ||
    (draft.deliveryAddresses && Object.values(draft.deliveryAddresses).some((a) => a && typeof a === "string" && a.trim()))
  );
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
    trimmed === "—" ||
    trimmed === "-" ||
    trimmed === "--"
  ) {
    return false;
  }
  return true;
}

function resolveCustomerName(entity?: any, ...fallbackEntities: any[]): string {
  const allEntities = [entity, ...fallbackEntities].filter(Boolean);

  for (const obj of allEntities) {
    if (!obj) continue;

    if (typeof obj === "string") {
      if (isValidCustomerName(obj)) return obj.trim();
      continue;
    }

    if (typeof obj !== "object") continue;

    const directCandidates = [
      obj.customer?.companyName,
      obj.customer?.name,
      obj.customer?.partyName,
      obj.customer?.buyerName,
      obj.customer?.clientName,
      obj.customer?.gstName,
      obj.customerName,
      obj.customerNameSnapshot,
      obj.clientName,
      obj.companyName,
      obj.partyName,
      obj.buyerName,
      obj.quotation?.lead?.companyName,
      obj.quotation?.lead?.projectName,
      obj.quotation?.lead?.name,
      obj.quotation?.lead?.customerName,
      obj.quotation?.lead?.gstName,
      obj.quotation?.customerName,
      obj.quotation?.customer?.companyName,
      obj.quotation?.customer?.name,
      obj.sourceQuotation?.lead?.companyName,
      obj.sourceQuotation?.lead?.projectName,
      obj.sourceQuotation?.lead?.name,
      obj.sourceQuotation?.lead?.customerName,
      obj.sourceQuotation?.lead?.gstName,
      obj.sourceQuotation?.customerName,
      obj.sourceQuotation?.customer?.companyName,
      obj.sourceQuotation?.customer?.name,
      obj.lead?.companyName,
      obj.lead?.projectName,
      obj.lead?.name,
      obj.lead?.customerName,
      obj.lead?.gstName,
      obj.productionPlan?.salesOrder?.customer?.companyName,
      obj.productionPlan?.salesOrder?.customer?.name,
      obj.productionPlan?.salesOrder?.customerName,
      obj.productionPlan?.salesOrder?.customerNameSnapshot,
      obj.salesOrder?.customer?.companyName,
      obj.salesOrder?.customer?.name,
      obj.salesOrder?.customerName,
      obj.salesOrder?.customerNameSnapshot,
      obj.workOrder?.productionPlan?.salesOrder?.customer?.companyName,
      obj.workOrder?.customer?.companyName,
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

function formatAddress(salesOrder?: any, customer?: any, workOrder?: any, fallbackAddress?: string): string {
  const candidates = [
    // 1. Explicit shipping/delivery address on Sales Order (added by sales)
    salesOrder?.shippingAddress,
    salesOrder?.deliveryAddress,
    salesOrder?.siteAddress,
    salesOrder?.deliveryLocation,
    salesOrder?.destination,
    salesOrder?.billingAddress,

    // 2. Customer shipping address
    customer?.shippingAddress,
    customer?.siteAddress,
    customer?.deliveryAddress,
    customer?.deliveryLocation,

    // 3. Customer billing / registered / office address (added by sales/master)
    customer?.billingAddress,
    customer?.address,
    customer?.officeAddress,
    customer?.registeredAddress,
    customer?.factoryAddress,

    // 4. Source Quotation addresses (added by salesperson during quote)
    salesOrder?.sourceQuotation?.shippingAddress,
    salesOrder?.sourceQuotation?.customerAddress,
    salesOrder?.sourceQuotation?.deliveryAddress,
    salesOrder?.sourceQuotation?.siteAddress,
    salesOrder?.sourceQuotation?.billingAddress,
    salesOrder?.sourceQuotation?.deliveryLocation,
    salesOrder?.quotation?.shippingAddress,
    salesOrder?.quotation?.customerAddress,
    salesOrder?.quotation?.deliveryAddress,
    salesOrder?.quotation?.billingAddress,

    // 5. Lead addresses (added by salesperson during lead creation)
    salesOrder?.sourceQuotation?.lead?.shippingAddress,
    salesOrder?.sourceQuotation?.lead?.billingAddress,
    salesOrder?.sourceQuotation?.lead?.address,
    salesOrder?.sourceQuotation?.lead?.siteAddress,
    salesOrder?.sourceQuotation?.lead?.deliveryAddress,
    salesOrder?.quotation?.lead?.shippingAddress,
    salesOrder?.quotation?.lead?.billingAddress,
    salesOrder?.quotation?.lead?.address,
    salesOrder?.lead?.shippingAddress,
    salesOrder?.lead?.billingAddress,
    salesOrder?.lead?.address,
    customer?.lead?.shippingAddress,
    customer?.lead?.billingAddress,
    customer?.lead?.address,

    // 6. Direct work order customer or plan info
    workOrder?.deliveryAddress,
    workOrder?.customer?.shippingAddress,
    workOrder?.customer?.billingAddress,
    workOrder?.customer?.address,

    // 7. City / State / Pincode components if present
    customer ? { city: customer.city, state: customer.state, pincode: customer.pincode, country: customer.country } : null,
    salesOrder?.sourceQuotation?.lead ? { city: salesOrder.sourceQuotation.lead.city, state: salesOrder.sourceQuotation.lead.state, pincode: salesOrder.sourceQuotation.lead.pincode, country: salesOrder.sourceQuotation.lead.country } : null,
    fallbackAddress,
  ];

  for (const c of candidates) {
    const formatted = formatAddressValue(c);
    if (formatted && formatted.length > 2 && formatted !== "N/A" && formatted !== "Factory Staging Area") {
      return formatted;
    }
  }

  return fallbackAddress && fallbackAddress.trim() && fallbackAddress !== "—" && fallbackAddress !== "N/A" ? fallbackAddress.trim() : "";
}

function isTradingProduct(item: any, productsMap?: Map<string, any>): boolean {
  if (!item) return false;
  const pType = String(item.productType || item.product_type || item.product?.productType || item.product?.product_type || "").toUpperCase();
  if (pType === "TRADING" || item.isTrading === true || item.product?.isTrading === true) return true;
  
  const rawDCat = item.dispatchCategory || item.dispatch_category || item.product?.dispatchCategory || item.product?.dispatch_category;
  const normDCat = normalizeDispatchCategory(rawDCat);
  if (normDCat === "D2") return true;
  // Respect explicit backend classification for D1 manufacturing items
  if (normDCat === "D1" && (item.isTrading === false || item.product?.isTrading === false || pType === "MANUFACTURING")) {
    return false;
  }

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

  if (pType === "MANUFACTURING" && (normDCat === "D1" || !normDCat)) return false;
  if (cat.includes("frp covers") || cat.includes("frp gratings") || cat.includes("manufacturing")) return false;

  return false;
}

function availableQuantity(workOrder: WorkOrder): number {
  if (!workOrder) return 0;

  // 1. If explicit remainingQuantity is set on the candidate, strictly respect it
  if (workOrder.remainingQuantity !== undefined && workOrder.remainingQuantity !== null) {
    const rem = Number(workOrder.remainingQuantity);
    if (!isNaN(rem)) return Math.max(0, rem);
  }

  const st = String(workOrder.status || "").toUpperCase();
  const isFulfilled =
    Boolean((workOrder as any).dispatchedAt) ||
    st === "DISPATCHED" ||
    st === "DELIVERED" ||
    st === "SHIPPED" ||
    st === "CLOSED";

  if (isFulfilled) {
    return 0;
  }

  const item = workOrder.salesOrderItem;
  const ordered = Number(item?.orderedQuantity || workOrder.orderedQuantity || workOrder.quantity || 0);
  const alreadyDispatched = Number(workOrder.dispatchedQuantity || 0);

  if (ordered > 0 && alreadyDispatched > 0) {
    return Math.max(0, ordered - alreadyDispatched);
  }

  // 2. QC inspection or production approved quantity
  const approved = Number(
    workOrder.qcInspections?.[0]?.approvedQuantity ?? workOrder.quantity ?? 0
  );
  if (approved > 0) {
    if (alreadyDispatched > 0) {
      return Math.max(0, approved - alreadyDispatched);
    }
    return approved;
  }

  if (ordered > 0) {
    return Math.max(0, ordered - alreadyDispatched);
  }

  return 0;
}

const EMPTY_ARRAY: any[] = [];

export default function CreateDispatchPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const isDispatch2 = pathname?.startsWith("/dispatch-2");
  const queryClient = useQueryClient();
  const workOrderId = searchParams.get("workOrderId");
  const salesOrderId = searchParams.get("salesOrderId");
  const orderNumber = searchParams.get("orderNumber");
  const salesOrderItemId = searchParams.get("salesOrderItemId");
  const workOrderIdsParam = searchParams.get("workOrderIds");
  const deliveryAddressParam = searchParams.get("deliveryAddress");
  const invoiceNumberParam = searchParams.get("invoiceNumber");
  const remainingQtyParam = searchParams.get("remainingQty");
  const itemRemainingParam = searchParams.get("itemRemaining");

  const urlItemRemainingMap = React.useMemo<Record<string, number>>(() => {
    if (!itemRemainingParam) return {};
    try {
      return JSON.parse(itemRemainingParam);
    } catch {
      return {};
    }
  }, [itemRemainingParam]);

  const requestedWorkOrderIds = React.useMemo(() => {
    const ids: string[] = [];
    if (workOrderId) ids.push(workOrderId);
    if (workOrderIdsParam) {
      workOrderIdsParam.split(",").forEach((id) => {
        const t = id.trim();
        if (t && !ids.includes(t)) ids.push(t);
      });
    }
    return ids;
  }, [workOrderId, workOrderIdsParam]);

  // Persistent Zustand Dispatch Draft Store
  const {
    invoiceNumber,
    challanNumber,
    totalWeight,
    vehicleNumber,
    driverName,
    driverPhone,
    dispatchRemarks,
    transporterName,
    ewayBillNumber,
    expectedDeliveryDate,
    actualFreightPaidAmount,
    userEditedFreight,
    deliveryAddresses,
    selectedIds,
    dispatchQuantities,
    latitude,
    longitude,
    photos,
    lastSavedAt,
    setField,
    setFields,
    setDeliveryAddressForOrder,
    setQuantityForWorkOrder,
    setLocation,
    addPhoto,
    addPhotos,
    removePhoto,
    clearPhotos,
    clearDraft,
    initializeContext,
  } = useDispatchDraftStore();

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [touchedFields, setTouchedFields] = useState<Record<string, boolean>>({});
  const [fileError, setFileError] = useState<string | null>(null);
  const [previewModalPhoto, setPreviewModalPhoto] = useState<DispatchPhoto | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const initialSelectionSet = React.useRef(false);

  const cameraInputRef = React.useRef<HTMLInputElement | null>(null);
  const galleryInputRef = React.useRef<HTMLInputElement | null>(null);

  // In-App Direct Camera Stream state & refs for mobile APK resilience
  const [isLiveCameraOpen, setIsLiveCameraOpen] = useState(false);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);

  // Clean up any active live camera streams on component unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, []);

  // Initialize context without resetting any user fields
  useEffect(() => {
    initializeContext({
      salesOrderId,
      orderNumber,
      salesOrderItemId,
      workOrderId,
      deliveryAddress: deliveryAddressParam,
      invoiceNumber: invoiceNumberParam,
    });
  }, [salesOrderId, orderNumber, salesOrderItemId, workOrderId, deliveryAddressParam, invoiceNumberParam, initializeContext]);

  // Fetch next suggested unique invoice number and all existing invoice numbers (5 KB — replaces 6.54 MB full dispatches duplicate check!)
  const { data: invoiceMeta, refetch: refetchInvoiceMeta } = useQuery<{
    nextInvoiceNumber: string;
    existingInvoices: string[];
  }>({
    queryKey: ["next-invoice-number-meta"],
    queryFn: async () => {
      const res = await backendFetch<any>("/api/backend/logistics/dispatches/next-invoice-number").catch(() => null);
      return res || null;
    },
    staleTime: 15000,
    refetchOnWindowFocus: false,
  });

  const existingDispatches = React.useMemo<any[]>(() => {
    const list = invoiceMeta?.existingInvoices || [];
    return list.map((inv) => ({ invoiceNumber: inv }));
  }, [invoiceMeta]);

  const handleGenerateUniqueInvoice = () => {
    if (invoiceMeta?.nextInvoiceNumber) {
      setField("invoiceNumber", invoiceMeta.nextInvoiceNumber);
      handleInputChange("invoiceNumber", invoiceMeta.nextInvoiceNumber);
      toast.success(`Suggested invoice number: ${invoiceMeta.nextInvoiceNumber}`);
    } else {
      refetchInvoiceMeta().then((res) => {
        if (res.data?.nextInvoiceNumber) {
          setField("invoiceNumber", res.data.nextInvoiceNumber);
          handleInputChange("invoiceNumber", res.data.nextInvoiceNumber);
          toast.success(`Suggested invoice number: ${res.data.nextInvoiceNumber}`);
        }
      });
    }
  };

  // Product metadata is embedded directly in /create-context items (eliminates /products?limit=1000!)
  const productsMap = React.useMemo(() => new Map<string, any>(), []);

  // Fetch single canonical create-context payload (replaces 11 parallel endpoints totaling 62.9 MB!)
  const {
    data: workOrders = EMPTY_ARRAY,
    isLoading,
    error,
  } = useQuery<WorkOrder[]>({
    queryKey: ["pending-dispatch-work-orders-create", isDispatch2 ? "D2" : "D1", workOrderId, salesOrderId, orderNumber, workOrderIdsParam, salesOrderItemId],
    queryFn: async () => {
      const params = new URLSearchParams({
        category: isDispatch2 ? "D2" : "D1",
      });
      if (salesOrderId) params.set("salesOrderId", salesOrderId);
      if (orderNumber) params.set("orderNumber", orderNumber);
      if (workOrderId) params.set("workOrderId", workOrderId);
      if (workOrderIdsParam) params.set("workOrderIds", workOrderIdsParam);

      const ctx = await backendFetch<any>(
        `/api/backend/logistics/dispatches/create-context?${params.toString()}`,
        { cacheTtlMs: 0 }
      ).catch(() => null);
      const hasAuthoritativeCtx = Boolean(ctx && (ctx.directSalesOrder || Array.isArray(ctx.queue)));

      const rawReady: any[] = [];
      const rawHistory: any[] = [];
      const rawFinishedGoods: any[] = [];
      const rawQueue: any[] = Array.isArray(ctx?.queue) ? ctx.queue : [];
      const rawSalesOrders: any[] = ctx?.directSalesOrder ? [ctx.directSalesOrder] : [];
      const rawDispatches: any[] = [];
      let combinedSalesOrders = [...rawSalesOrders];

      // Merge local store sales orders if available
      if (typeof window !== "undefined") {
        try {
          const localStoreStr = localStorage.getItem("himalaya_erp_store");
          if (localStoreStr) {
            const parsed = JSON.parse(localStoreStr);
            const localOrders = parsed?.state?.salesOrders || parsed?.salesOrders || [];
            if (Array.isArray(localOrders) && localOrders.length > 0) {
              const existingIds = new Set(combinedSalesOrders.map((o: any) => o.id || o.orderNumber));
              localOrders.forEach((lo: any) => {
                if (lo && !existingIds.has(lo.id) && !existingIds.has(lo.orderNumber) && !existingIds.has(lo.orderNo)) {
                  combinedSalesOrders.push(lo);
                }
              });
            }
          }
        } catch {}
      }

      // Include all dispatches attached directly to sales orders
      combinedSalesOrders.forEach((so: any) => {
        if (Array.isArray(so.dispatches)) {
          so.dispatches.forEach((d: any) => {
            if (d && d.id && !rawDispatches.some((exist: any) => exist.id === d.id)) {
              rawDispatches.push(d);
            }
          });
        }
      });

      const dispatchedBySalesOrderItem = new Map<string, number>();
      const dispatchedByWorkOrder = new Map<string, number>();
      const dispatchedBySalesOrderProduct = new Map<string, number>();

      const soItemMetaMap = new Map<string, { productId: string; orderNumber: string; salesOrderId: string; productSku: string; productName: string }>();
      combinedSalesOrders.forEach((so: any) => {
        const sId = String(so.id || "").toLowerCase();
        const oNum = normalizeKey(so.orderNumber || so.orderId || so.orderNo);
        const soItems = Array.isArray(so.items) ? so.items : Array.isArray(so.orderItems) ? so.orderItems : [];
        soItems.forEach((si: any) => {
          if (si && si.id) {
            const pId = String(si.productId || si.product?.id || "").toLowerCase();
            const pSku = String(si.product?.sku || si.productSku || si.sku || "").toLowerCase();
            const pName = String(si.productNameSnapshot || si.product?.name || si.name || "").toLowerCase();
            soItemMetaMap.set(String(si.id).toLowerCase(), {
              productId: pId,
              orderNumber: oNum,
              salesOrderId: sId,
              productSku: pSku,
              productName: pName,
            });
          }
        });
      });

      const isDispatchedStatus = (st: any) => {
        const s = String(st || "").toUpperCase();
        if (!s || ["CANCELLED", "VOID", "REJECTED", "DRAFT", "DISPATCH_DRAFT"].includes(s)) return false;
        return true;
      };

      rawDispatches.forEach((d: any) => {
        if (isDispatchedStatus(d.status)) {
          if (Array.isArray(d.items)) {
            d.items.forEach((it: any) => {
              const q = Number(it.quantity || 0);
              const soItemId = it.salesOrderItemId ? String(it.salesOrderItemId).toLowerCase() : "";
              if (soItemId) {
                dispatchedBySalesOrderItem.set(soItemId, (dispatchedBySalesOrderItem.get(soItemId) || 0) + q);
              }
              if (it.workOrderId) {
                const k = String(it.workOrderId).toLowerCase();
                dispatchedByWorkOrder.set(k, (dispatchedByWorkOrder.get(k) || 0) + q);
              }
              const meta = soItemId ? soItemMetaMap.get(soItemId) : null;
              const pId = String(it.productId || it.salesOrderItem?.productId || meta?.productId || "").toLowerCase();
              const soId = String(d.salesOrderId || meta?.salesOrderId || "").toLowerCase();
              const soNum = normalizeKey(d.salesOrder?.orderNumber || d.salesOrderNumber || d.orderNumber || meta?.orderNumber);

              if (soId && pId) {
                const k = `${soId}_${pId}`;
                dispatchedBySalesOrderProduct.set(k, (dispatchedBySalesOrderProduct.get(k) || 0) + q);
              }
              if (soNum && pId) {
                const k2 = `${soNum}_${pId}`;
                dispatchedBySalesOrderProduct.set(k2, (dispatchedBySalesOrderProduct.get(k2) || 0) + q);
              }
              if (meta?.productSku && soNum) {
                const k3 = `${soNum}_${meta.productSku}`;
                dispatchedBySalesOrderProduct.set(k3, (dispatchedBySalesOrderProduct.get(k3) || 0) + q);
              }
              if (meta?.productName && soNum) {
                const k4 = `${soNum}_${meta.productName}`;
                dispatchedBySalesOrderProduct.set(k4, (dispatchedBySalesOrderProduct.get(k4) || 0) + q);
              }
            });
          }
        }
      });

      // Only fall back to client-side tracker when backend create-context is unavailable
      if (!hasAuthoritativeCtx && typeof window !== "undefined") {
        try {
          const rawTracker = localStorage.getItem("himalaya_dispatched_items_tracker");
          if (rawTracker) {
            const tracker = JSON.parse(rawTracker);
            Object.entries(tracker).forEach(([k, v]) => {
              const q = Number(v || 0);
              if (q > 0) {
                const lowerK = k.toLowerCase();
                dispatchedBySalesOrderItem.set(lowerK, Math.max(dispatchedBySalesOrderItem.get(lowerK) || 0, q));
                dispatchedByWorkOrder.set(lowerK, Math.max(dispatchedByWorkOrder.get(lowerK) || 0, q));
                dispatchedBySalesOrderProduct.set(lowerK, Math.max(dispatchedBySalesOrderProduct.get(lowerK) || 0, q));
              }
            });
          }
        } catch {}
      }

      // Check sessionStorage for items passed from /dispatch/orders ONLY if they match this exact order
      const sessionOrderItems: any[] = [];
      if (typeof window !== "undefined") {
        try {
          const rawSessionGroup = sessionStorage.getItem("himalaya_current_dispatch_group");
          if (rawSessionGroup) {
            const parsed = JSON.parse(rawSessionGroup);
            const groupMatchesCurrentOrder =
              (!salesOrderId && !orderNumber) ||
              (salesOrderId && parsed?.salesOrderId && String(parsed.salesOrderId).toLowerCase() === String(salesOrderId).toLowerCase()) ||
              (orderNumber && parsed?.orderNumber && normalizeKey(parsed.orderNumber) === normalizeKey(orderNumber));
            if (groupMatchesCurrentOrder && Array.isArray(parsed?.items)) {
              sessionOrderItems.push(...parsed.items);
            }
          }
          if (orderNumber) {
            const rawItems = sessionStorage.getItem(`dispatch_order_items_${normalizeKey(orderNumber)}`);
            if (rawItems) {
              const parsed = JSON.parse(rawItems);
              if (Array.isArray(parsed)) sessionOrderItems.push(...parsed);
            }
          }
          if (salesOrderId) {
            const rawItems = sessionStorage.getItem(`dispatch_order_items_${String(salesOrderId).toLowerCase()}`);
            if (rawItems) {
              const parsed = JSON.parse(rawItems);
              if (Array.isArray(parsed)) sessionOrderItems.push(...parsed);
            }
          }
        } catch {}
      }

      const salesOrdersMap = new Map<string, any>();
      combinedSalesOrders.forEach((so: any) => {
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
      });

      const list: WorkOrder[] = [];
      const seenWorkOrderKeys = new Set<string>();

      // A. Map all production work orders (ready + history)
      const allProductionJobs = [...rawReady, ...rawHistory];
      allProductionJobs.forEach((wo: any) => {
        if (!wo || !wo.id) return;
        const soFromWo = wo.productionPlan?.salesOrder || wo.salesOrder;
        const soKey = (soFromWo?.id || wo.salesOrderId || wo.salesOrderNumber || wo.workOrderNumber || "").toLowerCase();
        const matchedSo = salesOrdersMap.get(soKey) || salesOrdersMap.get(normalizeKey(wo.salesOrderNumber)) || salesOrdersMap.get(normalizeKey(wo.workOrderNumber));
        const salesOrder = soFromWo || matchedSo;
        const customer = salesOrder?.customer || wo.customer;
        const address = formatAddress(salesOrder, customer, wo, deliveryAddressParam || undefined);
        const item = wo.salesOrderItem;

        const totalOrdered = Number(item?.orderedQuantity || wo.quantity || 1);
        const fromDispatchItems = Array.isArray(item?.dispatchItems)
          ? item.dispatchItems.reduce((sum: number, d: any) => sum + Number(d.quantity || 0), 0)
          : 0;
        const fromDispatches =
          (item?.id ? dispatchedBySalesOrderItem.get(String(item.id).toLowerCase()) : 0) ||
          (wo.id ? dispatchedByWorkOrder.get(String(wo.id).toLowerCase()) : 0) ||
          (salesOrder?.id && item?.productId ? dispatchedBySalesOrderProduct.get(`${String(salesOrder.id).toLowerCase()}_${String(item.productId).toLowerCase()}`) : 0) ||
          (salesOrder?.orderNumber && item?.productId ? dispatchedBySalesOrderProduct.get(`${normalizeKey(salesOrder.orderNumber)}_${String(item.productId).toLowerCase()}`) : 0) ||
          0;
        const woSt = String(wo.status || "").toUpperCase();
        const woProdSt = String(wo.productionStatus || "").toUpperCase();
        const isWoDispatched =
          woSt === "DISPATCHED" ||
          woSt === "DELIVERED" ||
          woSt === "SHIPPED" ||
          woSt === "CLOSED" ||
          woProdSt === "DISPATCHED" ||
          woProdSt === "DELIVERED" ||
          woProdSt === "SHIPPED";

        const directAlreadyDispatched = Number(
          item?.fulfillment?.alreadyDispatchedQty ??
          item?.alreadyDispatchedQty ??
          item?.dispatchedQuantity ??
          item?.deliveredQuantity ??
          (isWoDispatched ? totalOrdered : 0)
        );
        const alreadyDispatched = Math.max(fromDispatchItems, fromDispatches, directAlreadyDispatched, isWoDispatched ? totalOrdered : 0);
        let remaining = Math.max(0, totalOrdered - alreadyDispatched);

        // Check for authoritative remaining quantities from session or URL params
        const soItemIdKey = String(item?.id || wo.salesOrderItemId || "").toLowerCase();
        const woIdKey = String(wo.id || "").toLowerCase();
        const prodIdKey = String(item?.productId || wo.productId || "").toLowerCase();
        const prodSkuKey = String(item?.product?.sku || wo.productCode || "").toLowerCase();

        const sessionMatch = sessionOrderItems.find((si: any) =>
          (soItemIdKey && (String(si.salesOrderItemId).toLowerCase() === soItemIdKey || String(si.id).toLowerCase() === soItemIdKey)) ||
          (woIdKey && (String(si.workOrderId).toLowerCase() === woIdKey || String(si.id).toLowerCase() === woIdKey)) ||
          (prodIdKey && String(si.productId).toLowerCase() === prodIdKey) ||
          (prodSkuKey && String(si.productSku).toLowerCase() === prodSkuKey)
        );

        if (sessionMatch && sessionMatch.remainingQuantity !== undefined) {
          remaining = Number(sessionMatch.remainingQuantity);
        } else if (urlItemRemainingMap[soItemIdKey] !== undefined) {
          remaining = Number(urlItemRemainingMap[soItemIdKey]);
        } else if (urlItemRemainingMap[woIdKey] !== undefined) {
          remaining = Number(urlItemRemainingMap[woIdKey]);
        } else if (urlItemRemainingMap[prodIdKey] !== undefined) {
          remaining = Number(urlItemRemainingMap[prodIdKey]);
        } else if (urlItemRemainingMap[prodSkuKey] !== undefined) {
          remaining = Number(urlItemRemainingMap[prodSkuKey]);
        } else if (remainingQtyParam && (!matchedSo?.items || matchedSo.items.length <= 1)) {
          remaining = Number(remainingQtyParam);
        }

        const prodName =
          wo.salesOrderItem?.productNameSnapshot ||
          wo.salesOrderItem?.product?.name ||
          wo.productName ||
          wo.product ||
          "Finished Manufacturing Product";

        const prodObj = item?.product || productsMap.get(item?.productId) || productsMap.get(wo.productId);
        const dCat = isTradingProduct(item || wo, productsMap) ? "D2" : (prodObj?.dispatchCategory || "D1");

        const woKey = `wo-${wo.id}`;
        seenWorkOrderKeys.add(String(wo.id).toLowerCase());
        seenWorkOrderKeys.add(woKey.toLowerCase());
        if (item?.id) seenWorkOrderKeys.add(String(item.id).toLowerCase());

        const resolvedSoItemId =
          item?.id ||
          wo.salesOrderItemId ||
          wo.salesOrderItem?.id ||
          (matchedSo?.items?.find((si: any) => si.productId === (item?.productId || wo.productId))?.id) ||
          (salesOrder?.items?.find((si: any) => si.productId === (item?.productId || wo.productId))?.id) ||
          wo.id;

        list.push({
          ...wo,
          id: woKey,
          workOrderNumber: wo.workOrderNumber || salesOrder?.orderNumber || "WO-DISPATCH",
          quantity: remaining,
          orderedQuantity: totalOrdered,
          dispatchedQuantity: alreadyDispatched,
          remainingQuantity: remaining,
          status: "READY_FOR_DISPATCH",
          salesOrderItemId: resolvedSoItemId,
          productionPlan: {
            id: `pp-${salesOrder?.id || wo.id}`,
            salesOrder: {
              id: salesOrder?.id || wo.salesOrderId || wo.id,
              orderNumber: salesOrder?.orderNumber || wo.salesOrderNumber || wo.workOrderNumber || "N/A",
              freightAmount: salesOrder?.freightAmount,
              shippingAddress: address,
              customer: customer || { id: salesOrder?.customerId || "cust", companyName: resolveCustomerName(salesOrder, customer, wo) },
            },
          },
          salesOrderItem: {
            id: resolvedSoItemId,
            productId: item?.productId || wo.productId || "",
            productNameSnapshot: prodName,
            orderedQuantity: totalOrdered,
            unitPrice: Number(item?.unitPrice || 0),
            product: { ...prodObj, dispatchCategory: dCat },
          },
          qcInspections: [{ approvedQuantity: remaining, approvedAt: new Date().toISOString(), createdAt: new Date().toISOString() }],
        } as any);
      });

      // B. Map finished goods
      rawFinishedGoods.forEach((fg: any) => {
        if (!fg || (!fg.id && !fg.workOrderId)) return;
        const wo = fg.workOrder;
        const soFromWo = wo?.productionPlan?.salesOrder || wo?.salesOrder || fg.salesOrder;
        const soKey = (soFromWo?.id || fg.salesOrderId || fg.jobNo || "").toLowerCase();
        const matchedSo = salesOrdersMap.get(soKey) || salesOrdersMap.get(normalizeKey(fg.jobNo));
        const salesOrder = soFromWo || matchedSo;
        const customer = salesOrder?.customer || fg.customer || wo?.customer;
        const address = formatAddress(salesOrder, customer, fg, deliveryAddressParam || undefined);
        const qtyVal = fg.availableQuantity ?? fg.quantity ?? 1;
        const totalOrdered = typeof qtyVal === "number" ? qtyVal : parseFloat(String(qtyVal)) || 1;
        const fgSt = String(fg.status || "").toUpperCase();
        const isFgDispatched = fgSt === "DISPATCHED" || fgSt === "DELIVERED" || fgSt === "SHIPPED" || fgSt === "CLOSED";
        const fgItemIdKey = String(fg.salesOrderItemId || wo?.salesOrderItemId || "").toLowerCase();
        const fgIdKey = String(fg.id || fg.workOrderId || "").toLowerCase();
        const prodIdKey = String(fg.productId || wo?.salesOrderItem?.productId || "").toLowerCase();

        const alreadyDispatched = Math.max(
          (fg.id ? dispatchedByWorkOrder.get(String(fg.id).toLowerCase()) : 0) || 0,
          (fg.workOrderId ? dispatchedByWorkOrder.get(String(fg.workOrderId).toLowerCase()) : 0) || 0,
          (fgItemIdKey ? dispatchedBySalesOrderItem.get(fgItemIdKey) : 0) || 0,
          (salesOrder?.id && prodIdKey ? dispatchedBySalesOrderProduct.get(`${String(salesOrder.id).toLowerCase()}_${prodIdKey}`) : 0) || 0,
          (salesOrder?.orderNumber && prodIdKey ? dispatchedBySalesOrderProduct.get(`${normalizeKey(salesOrder.orderNumber)}_${prodIdKey}`) : 0) || 0,
          isFgDispatched ? totalOrdered : 0
        );
        let remaining = Math.max(0, totalOrdered - alreadyDispatched);

        const sessionMatch = sessionOrderItems.find((si: any) =>
          (fgItemIdKey && (String(si.salesOrderItemId).toLowerCase() === fgItemIdKey || String(si.id).toLowerCase() === fgItemIdKey)) ||
          (fgIdKey && (String(si.workOrderId).toLowerCase() === fgIdKey || String(si.id).toLowerCase() === fgIdKey)) ||
          (prodIdKey && String(si.productId).toLowerCase() === prodIdKey)
        );

        if (sessionMatch && sessionMatch.remainingQuantity !== undefined) {
          remaining = Number(sessionMatch.remainingQuantity);
        } else if (urlItemRemainingMap[fgItemIdKey] !== undefined) {
          remaining = Number(urlItemRemainingMap[fgItemIdKey]);
        } else if (urlItemRemainingMap[fgIdKey] !== undefined) {
          remaining = Number(urlItemRemainingMap[fgIdKey]);
        } else if (urlItemRemainingMap[prodIdKey] !== undefined) {
          remaining = Number(urlItemRemainingMap[prodIdKey]);
        }

        const fgKey = `fg-${fg.id || fg.workOrderId}`;
        if (seenWorkOrderKeys.has(fgKey.toLowerCase()) || (fg.workOrderId && seenWorkOrderKeys.has(String(fg.workOrderId).toLowerCase()))) return;
        seenWorkOrderKeys.add(fgKey.toLowerCase());

        const prodObj = fg.product || productsMap.get(fg.productId) || productsMap.get(wo?.salesOrderItem?.productId);
        const dCat = isTradingProduct(fg.product || fg, productsMap) ? "D2" : (prodObj?.dispatchCategory || "D1");

        const resolvedFgItemId =
          fg.salesOrderItemId ||
          wo?.salesOrderItemId ||
          wo?.salesOrderItem?.id ||
          (matchedSo?.items?.find((si: any) => si.productId === (fg.productId || wo?.productId))?.id) ||
          (salesOrder?.items?.find((si: any) => si.productId === (fg.productId || wo?.productId))?.id) ||
          fg.id;

        list.push({
          ...fg,
          id: fgKey,
          workOrderNumber: fg.jobNo || salesOrder?.orderNumber || "WO-FG",
          quantity: remaining,
          orderedQuantity: totalOrdered,
          dispatchedQuantity: alreadyDispatched,
          remainingQuantity: remaining,
          status: "READY_FOR_DISPATCH",
          salesOrderItemId: resolvedFgItemId,
          productionPlan: {
            id: `pp-${salesOrder?.id || fg.id}`,
            salesOrder: {
              id: salesOrder?.id || fg.salesOrderId || fg.id,
              orderNumber: salesOrder?.orderNumber || fg.jobNo || "N/A",
              freightAmount: salesOrder?.freightAmount,
              shippingAddress: address,
              customer: customer || { id: salesOrder?.customerId || "cust", companyName: resolveCustomerName(salesOrder, customer, fg) },
            },
          },
          salesOrderItem: {
            id: resolvedFgItemId,
            productId: fg.productId || wo?.salesOrderItem?.productId || "",
            productNameSnapshot: fg.productName || "Finished Product",
            orderedQuantity: totalOrdered,
            unitPrice: 0,
            product: { ...prodObj, dispatchCategory: dCat },
          },
          qcInspections: [{ approvedQuantity: remaining, approvedAt: new Date().toISOString(), createdAt: new Date().toISOString() }],
        } as any);
      });

      // C. Map queue items
      rawQueue.forEach((qOrder: any) => {
        const soKey = (qOrder.salesOrderId || qOrder.orderNo || qOrder.orderId || "").toLowerCase();
        const matchedSo = salesOrdersMap.get(soKey) || salesOrdersMap.get(normalizeKey(qOrder.orderNo || qOrder.orderId));
        const customer = matchedSo?.customer || qOrder.customer;
        const address = formatAddress(matchedSo || qOrder, customer, qOrder, deliveryAddressParam || undefined);
        const items = Array.isArray(qOrder.items) ? qOrder.items : [];

        items.forEach((qItem: any) => {
          const matchedSoItems: any[] = Array.isArray(matchedSo?.items)
            ? matchedSo.items
            : Array.isArray(matchedSo?.orderItems)
              ? matchedSo.orderItems
              : [];
          const matchedSoItem = matchedSoItems.find(
            (si: any) =>
              (qItem.salesOrderItemId && String(si.id).toLowerCase() === String(qItem.salesOrderItemId).toLowerCase()) ||
              (qItem.productId && String(si.productId).toLowerCase() === String(qItem.productId).toLowerCase())
          );

          const resolvedQItemId =
            qItem.salesOrderItemId ||
            matchedSoItem?.id ||
            (matchedSoItems.length === 1 ? matchedSoItems[0].id : null) ||
            qItem.id ||
            `alloc-${qItem.allocationId || qItem.workOrderId || Math.random()}`;

          if (resolvedQItemId && seenWorkOrderKeys.has(String(resolvedQItemId).toLowerCase())) return;
          if (qItem.workOrderId && seenWorkOrderKeys.has(String(qItem.workOrderId).toLowerCase())) return;

          const qKey = qItem.workOrderId
            ? `wo-${qItem.workOrderId}`
            : `alloc-${qItem.allocationId || resolvedQItemId || Math.random()}`;

          seenWorkOrderKeys.add(qKey.toLowerCase());
          if (resolvedQItemId) seenWorkOrderKeys.add(String(resolvedQItemId).toLowerCase());
          if (qItem.workOrderId) seenWorkOrderKeys.add(String(qItem.workOrderId).toLowerCase());

          const ordered = Number(
            qItem.orderedQuantity ??
            matchedSoItem?.orderedQuantity ??
            qItem.approvedQuantity ??
            qItem.dispatchableQuantity ??
            qItem.reservedQuantity ??
            1
          );
          const fromMatchedDispatchItems = Array.isArray(matchedSoItem?.dispatchItems)
            ? matchedSoItem.dispatchItems
                .filter((d: any) => !d.dispatch || isDispatchedStatus(d.dispatch.status))
                .reduce((sum: number, d: any) => sum + Number(d.quantity || 0), 0)
            : 0;
          const serverDispatched =
            qItem.dispatchedQuantity !== undefined && qItem.dispatchedQuantity !== null
              ? Number(qItem.dispatchedQuantity)
              : null;
          const fromActiveDispatches = Math.max(
            serverDispatched ?? 0,
            fromMatchedDispatchItems,
            (resolvedQItemId ? dispatchedBySalesOrderItem.get(String(resolvedQItemId).toLowerCase()) : 0) || 0
          );

          let remaining =
            qItem.remainingQuantity !== undefined && qItem.remainingQuantity !== null
              ? Math.max(0, Number(qItem.remainingQuantity))
              : Math.max(0, ordered - fromActiveDispatches);

          // Respect live DB remaining quantity from matchedSoItem if dispatchItems show fewer remaining
          if (matchedSoItem && Array.isArray(matchedSoItem.dispatchItems)) {
            const dbRemaining = Math.max(0, Number(matchedSoItem.orderedQuantity ?? ordered) - fromMatchedDispatchItems);
            remaining = Math.min(remaining, dbRemaining);
          }

          if (!hasAuthoritativeCtx) {
            const qItemIdKey = String(resolvedQItemId || "").toLowerCase();
            const prodIdKey = String(qItem.productId || "").toLowerCase();
            const sessionMatch = sessionOrderItems.find((si: any) =>
              (qItemIdKey && (String(si.salesOrderItemId).toLowerCase() === qItemIdKey || String(si.id).toLowerCase() === qItemIdKey)) ||
              (prodIdKey && String(si.productId).toLowerCase() === prodIdKey)
            );
            if (sessionMatch && sessionMatch.remainingQuantity !== undefined) {
              remaining = Number(sessionMatch.remainingQuantity);
            } else if (urlItemRemainingMap[qItemIdKey] !== undefined) {
              remaining = Number(urlItemRemainingMap[qItemIdKey]);
            } else if (urlItemRemainingMap[prodIdKey] !== undefined) {
              remaining = Number(urlItemRemainingMap[prodIdKey]);
            }
          }

          const prodObj = matchedSoItem?.product || productsMap.get(qItem.productId || "");
          const resolvedSku = qItem.productCode || qItem.sku || prodObj?.sku || matchedSoItem?.productCodeSnapshot || "";
          const explicitCat = normalizeDispatchCategory(
            qItem.dispatchCategory ||
            qItem.dispatch_category ||
            qOrder.dispatchCategory ||
            prodObj?.dispatchCategory ||
            prodObj?.dispatch_category
          );
          const itemIsTrading =
            qItem.isTrading === true ||
            explicitCat === "D2" ||
            String(qItem.productType || prodObj?.productType || "").toUpperCase() === "TRADING" ||
            (qItem.isTrading !== false &&
              explicitCat !== "D1" &&
              isTradingProduct({ ...qItem, product: prodObj }, productsMap));
          const dCat: "D1" | "D2" = explicitCat || (itemIsTrading ? "D2" : (isDispatch2 ? "D2" : "D1"));

          list.push({
            id: qKey,
            workOrderId: qItem.workOrderId || undefined,
            workOrderNumber: qItem.workOrderNumber || qOrder.workOrderNumber || qOrder.orderNo || qOrder.orderId || "SO-DIRECT",
            fromQueue: true,
            quantity: remaining,
            orderedQuantity: ordered,
            dispatchedQuantity: fromActiveDispatches,
            remainingQuantity: remaining,
            status: "READY_FOR_DISPATCH",
            salesOrderItemId: resolvedQItemId,
            productSku: resolvedSku,
            productionPlan: {
              id: `pp-${qOrder.salesOrderId || matchedSo?.id || 'queue'}`,
              salesOrder: {
                id: qOrder.salesOrderId || matchedSo?.id || qItem.id,
                orderNumber: qOrder.orderNo || qOrder.orderId || matchedSo?.orderNumber || "SO-DIRECT",
                requestedDeliveryDate: matchedSo?.requestedDeliveryDate || qOrder.requestedDeliveryDate,
                freightAmount: matchedSo?.freightAmount ?? qOrder.freightAmount,
                sourceQuotation: matchedSo?.sourceQuotation,
                shippingAddress: address,
                customer: customer || { id: "cust", companyName: resolveCustomerName(qOrder, matchedSo, customer) },
              },
            },
            salesOrderItem: {
              id: resolvedQItemId,
              productId: qItem.productId || matchedSoItem?.productId || "",
              productNameSnapshot: qItem.productName || matchedSoItem?.productNameSnapshot || prodObj?.name || "Direct Dispatch Item",
              orderedQuantity: ordered,
              unitPrice: Number(qItem.unitPrice ?? matchedSoItem?.unitPrice ?? 0),
              product: {
                ...(prodObj || {}),
                sku: resolvedSku,
                dispatchCategory: dCat,
                isTrading: itemIsTrading,
                productType: qItem.productType || prodObj?.productType || (itemIsTrading ? "TRADING" : "MANUFACTURING"),
              },
            },
            qcInspections: [{ approvedQuantity: remaining, approvedAt: new Date().toISOString(), createdAt: new Date().toISOString() }],
          } as any);
        });
      });

      // D. Map sales order items
      combinedSalesOrders.forEach((so: any) => {
        const items = Array.isArray(so.items) ? so.items : Array.isArray(so.orderItems) ? so.orderItems : [];
        const customer = so.customer;
        const address = formatAddress(so, customer, null, deliveryAddressParam || undefined);

        const soSt = String(so.status || "").toUpperCase();
        const isSoDispatched = soSt === "DELIVERED" || soSt === "DISPATCHED" || soSt === "SHIPPED";

        items.forEach((item: any, idx: number) => {
          const totalOrdered = Number(item.orderedQuantity || item.quantity || 1);
          const itemSt = String(item.status || "").toUpperCase();
          const isItemDispatched = isSoDispatched || itemSt === "DELIVERED" || itemSt === "DISPATCHED" || itemSt === "SHIPPED";

          const fromDispatchItems = Array.isArray(item.dispatchItems)
            ? item.dispatchItems
                .filter((d: any) => !d.dispatch || isDispatchedStatus(d.dispatch.status))
                .reduce((sum: number, d: any) => sum + Number(d.quantity || 0), 0)
            : 0;
          const fromDispatches =
            (item.id ? dispatchedBySalesOrderItem.get(String(item.id).toLowerCase()) : 0) ||
            (so.id && item.productId ? dispatchedBySalesOrderProduct.get(`${String(so.id).toLowerCase()}_${String(item.productId).toLowerCase()}`) : 0) ||
            (so.orderNumber && item.productId ? dispatchedBySalesOrderProduct.get(`${normalizeKey(so.orderNumber)}_${String(item.productId).toLowerCase()}`) : 0) ||
            (item.product?.sku && so.orderNumber ? dispatchedBySalesOrderProduct.get(`${normalizeKey(so.orderNumber)}_${String(item.product.sku).toLowerCase()}`) : 0) ||
            0;
          const directAlreadyDispatched = Number(
            item.fulfillment?.alreadyDispatchedQty ??
            item.alreadyDispatchedQty ??
            item.dispatchedQuantity ??
            item.deliveredQuantity ??
            (isItemDispatched ? totalOrdered : 0)
          );
          const alreadyDispatched = Math.max(fromDispatchItems, fromDispatches, directAlreadyDispatched, isItemDispatched ? totalOrdered : 0);
          let remaining = Math.max(0, totalOrdered - alreadyDispatched);

          // Only apply session/URL remaining fallback if we don't have authoritative dispatchItems from directSalesOrder
          if (!Array.isArray(item.dispatchItems)) {
            const soItemIdKey = String(item.id || "").toLowerCase();
            const prodIdKey = String(item.productId || "").toLowerCase();
            const prodSkuKey = String(item.product?.sku || item.productCode || "").toLowerCase();

            const sessionMatch = sessionOrderItems.find((si: any) =>
              (soItemIdKey && (String(si.salesOrderItemId).toLowerCase() === soItemIdKey || String(si.id).toLowerCase() === soItemIdKey)) ||
              (prodIdKey && String(si.productId).toLowerCase() === prodIdKey) ||
              (prodSkuKey && String(si.productSku).toLowerCase() === prodSkuKey)
            );

            if (sessionMatch && sessionMatch.remainingQuantity !== undefined) {
              remaining = Number(sessionMatch.remainingQuantity);
            } else if (urlItemRemainingMap[soItemIdKey] !== undefined) {
              remaining = Number(urlItemRemainingMap[soItemIdKey]);
            } else if (urlItemRemainingMap[prodIdKey] !== undefined) {
              remaining = Number(urlItemRemainingMap[prodIdKey]);
            } else if (urlItemRemainingMap[prodSkuKey] !== undefined) {
              remaining = Number(urlItemRemainingMap[prodSkuKey]);
            } else if (remainingQtyParam && items.length === 1) {
              remaining = Number(remainingQtyParam);
            }
          }

          const alreadyExists = list.some(
            (wo) =>
              wo.salesOrderItemId === item.id ||
              (wo.salesOrderItem?.id && wo.salesOrderItem.id === item.id) ||
              (item.id && seenWorkOrderKeys.has(String(item.id).toLowerCase()))
          );
          if (alreadyExists) return;

          const prodObj = item.product || productsMap.get(item.productId) || productsMap.get(item.product?.id);
          const explicitCat = normalizeDispatchCategory(
            item.dispatchCategory ||
            prodObj?.dispatchCategory ||
            so.dispatchCategory
          );
          const itemIsTrading =
            prodObj?.isTrading === true ||
            explicitCat === "D2" ||
            String(prodObj?.productType || "").toUpperCase() === "TRADING" ||
            (prodObj?.isTrading !== false &&
              explicitCat !== "D1" &&
              isTradingProduct(item, productsMap));
          const dCat: "D1" | "D2" = explicitCat || (itemIsTrading ? "D2" : "D1");

          const activeWo = Array.isArray(item.workOrders)
            ? (item.workOrders.find((w: any) => String(w.status || "").toUpperCase() !== "DISPATCHED" && !w.dispatchedAt) || item.workOrders[0])
            : undefined;

          list.push({
            id: `so-wo-${so.id}-${item.id || idx}`,
            workOrderId: activeWo?.id || undefined,
            workOrderNumber: activeWo?.workOrderNumber || so.orderNumber || so.orderNo || so.orderId || "SO-DISPATCH",
            quantity: remaining,
            orderedQuantity: totalOrdered,
            dispatchedQuantity: alreadyDispatched,
            remainingQuantity: remaining,
            status: "READY_FOR_DISPATCH",
            salesOrderItemId: item.id || `item-${so.id}-${idx}`,
            productionPlan: {
              id: `pp-${so.id}`,
              salesOrder: {
                id: so.id,
                orderNumber: so.orderNumber || so.orderId || so.orderNo || "N/A",
                requestedDeliveryDate: so.requestedDeliveryDate,
                freightAmount: so.freightAmount,
                sourceQuotation: so.sourceQuotation,
                shippingAddress: address,
                customer: customer || { id: so.customerId || "cust", companyName: resolveCustomerName(so, customer) },
              },
            },
            salesOrderItem: {
              id: item.id || `item-${so.id}-${idx}`,
              productId: item.productId || "",
              productNameSnapshot: item.productName || item.productNameSnapshot || item.name || "Product Cargo",
              orderedQuantity: totalOrdered,
              unitPrice: Number(item.unitPrice || 0),
              product: {
                ...(prodObj || {}),
                dispatchCategory: dCat,
                isTrading: itemIsTrading,
              },
            },
            qcInspections: [{ approvedQuantity: remaining, approvedAt: new Date().toISOString(), createdAt: new Date().toISOString() }],
          } as any);
        });
      });

      // E. Fallback Generator: If an order was specifically requested but returned 0 items from all APIs, synthesize a safe entry
      if (salesOrderId || orderNumber) {
        const hasMatchedItem = list.some((wo) => {
          const woSoId = wo.productionPlan?.salesOrder?.id || (wo as any).salesOrderId;
          const woSoNo = wo.productionPlan?.salesOrder?.orderNumber || (wo as any).salesOrderNumber || wo.workOrderNumber;
          return (
            (salesOrderId && (woSoId === salesOrderId || String(wo.id).includes(salesOrderId))) ||
            (orderNumber && normalizeKey(woSoNo) === normalizeKey(orderNumber)) ||
            (requestedWorkOrderIds.length > 0 && requestedWorkOrderIds.some((id) => cleanWorkOrderId(id) === cleanWorkOrderId(wo.id) || id === (wo as any).workOrderId))
          );
        });

        if (!hasMatchedItem) {
          const matchedFallbackSo = combinedSalesOrders.find((so: any) =>
            (salesOrderId && (so.id === salesOrderId || String(so.id).toLowerCase() === String(salesOrderId).toLowerCase())) ||
            (orderNumber && normalizeKey(so.orderNumber) === normalizeKey(orderNumber))
          );
          const firstSoItem = matchedFallbackSo?.items?.[0] || matchedFallbackSo?.orderItems?.[0];
          const fallbackId = matchedFallbackSo?.id || salesOrderId || orderNumber || requestedWorkOrderIds[0] || "fallback-1";
          const fallbackOrderNumber = matchedFallbackSo?.orderNumber || orderNumber || "SO-DISPATCH";
          const fallbackAddr = deliveryAddressParam && deliveryAddressParam.trim() && deliveryAddressParam !== "—"
            ? deliveryAddressParam.trim()
            : formatAddress(matchedFallbackSo, matchedFallbackSo?.customer) || "Consignee Delivery Location";
          const fallbackItemId = salesOrderItemId || firstSoItem?.id || `so-item-${fallbackId}`;
          const fallbackProdName = firstSoItem?.productNameSnapshot || firstSoItem?.product?.name || firstSoItem?.name || "Consignment Cargo Items";
          const fallbackProdId = firstSoItem?.productId || firstSoItem?.product?.id || "";

          const fallbackOrdered = Number(firstSoItem?.orderedQuantity || 1);
          const fallbackRemaining = remainingQtyParam ? Number(remainingQtyParam) : 1;

          list.unshift({
            id: `fallback-${fallbackId}`,
            workOrderNumber: fallbackOrderNumber,
            quantity: fallbackRemaining,
            orderedQuantity: fallbackOrdered,
            dispatchedQuantity: Math.max(0, fallbackOrdered - fallbackRemaining),
            remainingQuantity: fallbackRemaining,
            status: "READY_FOR_DISPATCH",
            salesOrderItemId: fallbackItemId,
            productionPlan: {
              id: `pp-${fallbackId}`,
              salesOrder: {
                id: fallbackId,
                orderNumber: fallbackOrderNumber,
                shippingAddress: fallbackAddr,
                customer: matchedFallbackSo?.customer || { id: "cust-direct", companyName: resolveCustomerName(matchedFallbackSo) || (fallbackOrderNumber ? `Client Order (${fallbackOrderNumber})` : "Client Order") },
              },
            },
            salesOrderItem: {
              id: fallbackItemId,
              productId: fallbackProdId,
              productNameSnapshot: fallbackProdName,
              orderedQuantity: Number(firstSoItem?.orderedQuantity || 1),
              unitPrice: Number(firstSoItem?.unitPrice || 0),
              product: { ...(firstSoItem?.product || {}), name: fallbackProdName, dispatchCategory: "D1" },
            },
            qcInspections: [{ approvedQuantity: 1, approvedAt: new Date().toISOString(), createdAt: new Date().toISOString() }],
          });
        }
      }

      return list;
    },
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });

  const basePath = isDispatch2 ? "/dispatch-2" : "/dispatch";
  const userDispatchCat = isDispatch2 ? "D2" : "D1";

  const filteredWorkOrders = React.useMemo(() => {
    // 1. If a specific salesOrderId or orderNumber was requested, strictly show ALL pending items belonging to that sales order
    if (salesOrderId || orderNumber) {
      const targetedList = workOrders.filter((wo) => {
        const woSoId = wo.productionPlan?.salesOrder?.id || (wo as any).salesOrderId || (wo as any).salesOrder?.id;
        const woSoNo = wo.productionPlan?.salesOrder?.orderNumber || (wo as any).salesOrderNumber || (wo as any).salesOrder?.orderNumber || wo.workOrderNumber;

        if (salesOrderId && (
          woSoId === salesOrderId ||
          cleanWorkOrderId(woSoId) === cleanWorkOrderId(salesOrderId) ||
          String(wo.id).includes(salesOrderId) ||
          (wo.workOrderNumber && String(wo.workOrderNumber).includes(salesOrderId))
        )) {
          return true;
        }

        if (orderNumber && (
          normalizeKey(woSoNo) === normalizeKey(orderNumber) ||
          normalizeKey(woSoId) === normalizeKey(orderNumber) ||
          normalizeKey(wo.workOrderNumber) === normalizeKey(orderNumber) ||
          String(wo.id).includes(orderNumber)
        )) {
          return true;
        }

        if (requestedWorkOrderIds.length > 0 && requestedWorkOrderIds.some((reqId) =>
          cleanWorkOrderId(reqId) === cleanWorkOrderId(wo.id) ||
          cleanWorkOrderId(reqId) === cleanWorkOrderId((wo as any).workOrderId) ||
          cleanWorkOrderId(reqId) === cleanWorkOrderId(wo.salesOrderItemId) ||
          normalizeKey(reqId) === normalizeKey(wo.workOrderNumber)
        )) {
          return true;
        }

        return false;
      });

      if (targetedList.length > 0) {
        const categoryFiltered = targetedList.filter((wo) => {
          // Never hide an item that came directly from the category-scoped Pending Dispatch queue
          if ((wo as any).fromQueue === true) return true;
          // Never hide an item explicitly requested via URL from /dispatch/orders
          const isExplicitlyRequested =
            (salesOrderItemId && (
              wo.salesOrderItemId === salesOrderItemId ||
              cleanWorkOrderId(wo.salesOrderItemId) === cleanWorkOrderId(salesOrderItemId)
            )) ||
            (requestedWorkOrderIds.length > 0 && requestedWorkOrderIds.some((reqId) =>
              cleanWorkOrderId(reqId) === cleanWorkOrderId(wo.id) ||
              cleanWorkOrderId(reqId) === cleanWorkOrderId((wo as any).workOrderId)
            ));
          if (isExplicitlyRequested) return true;

          const explicitCat = normalizeDispatchCategory(
            wo.salesOrderItem?.product?.dispatchCategory ||
            (wo as any).dispatchCategory
          );
          const productCat = explicitCat || (isTradingProduct(wo.salesOrderItem || wo, productsMap) ? "D2" : "D1");
          if (isDispatch2 && productCat !== "D2") return false;
          if (!isDispatch2 && productCat === "D2") return false;
          return true;
        });
        const listToUse = categoryFiltered.length > 0 ? categoryFiltered : (isDispatch2 ? categoryFiltered : targetedList);
        const withRemaining = listToUse.filter((wo) => {
          const rem = wo.remainingQuantity !== undefined ? Number(wo.remainingQuantity) : availableQuantity(wo);
          return rem > 0;
        });
        return withRemaining.length > 0 ? withRemaining : listToUse;
      }
    }

    // 2. If explicit work order IDs were requested
    if (requestedWorkOrderIds.length > 0) {
      const targetedList = workOrders.filter((wo) => {
        return requestedWorkOrderIds.some((reqId) =>
          reqId === wo.id ||
          cleanWorkOrderId(reqId) === cleanWorkOrderId(wo.id) ||
          reqId === (wo as any).workOrderId ||
          cleanWorkOrderId(reqId) === cleanWorkOrderId((wo as any).workOrderId) ||
          reqId === wo.salesOrderItemId ||
          cleanWorkOrderId(reqId) === cleanWorkOrderId(wo.salesOrderItemId) ||
          normalizeKey(reqId) === normalizeKey(wo.workOrderNumber)
        );
      });
      if (targetedList.length > 0) {
        const withRemaining = targetedList.filter((wo) => {
          const rem = wo.remainingQuantity !== undefined ? Number(wo.remainingQuantity) : availableQuantity(wo);
          return rem > 0;
        });
        return withRemaining.length > 0 ? withRemaining : targetedList;
      }
    }

    // 3. If a specific salesOrderItemId was requested from the remaining tab
    if (salesOrderItemId) {
      const targetedList = workOrders.filter((wo) => {
        return (
          wo.salesOrderItemId === salesOrderItemId ||
          cleanWorkOrderId(wo.salesOrderItemId) === cleanWorkOrderId(salesOrderItemId) ||
          wo.salesOrderItem?.id === salesOrderItemId ||
          String(wo.id).includes(salesOrderItemId)
        );
      });
      if (targetedList.length > 0) {
        const withRemaining = targetedList.filter((wo) => {
          const rem = wo.remainingQuantity !== undefined ? Number(wo.remainingQuantity) : availableQuantity(wo);
          return rem > 0;
        });
        return withRemaining.length > 0 ? withRemaining : targetedList;
      }
    }

    // 4. If no specific order was selected via URL, filter by current dispatch category (D1 vs D2)
    return workOrders.filter((wo) => {
      const rem = wo.remainingQuantity !== undefined ? Number(wo.remainingQuantity) : availableQuantity(wo);
      if (rem <= 0) return false;

      const productObj = productsMap.get(wo.salesOrderItem?.productId) || 
                         productsMap.get(wo.salesOrderItem?.product?.id) ||
                         wo.salesOrderItem?.product;
      const isTrading = isTradingProduct(wo.salesOrderItem || wo, productsMap);
      const productCat = isTrading ? "D2" : (productObj?.dispatchCategory || "D1");
      
      const c1 = String(productCat).trim().toUpperCase();
      const c2 = String(userDispatchCat).trim().toUpperCase();
      
      if (c1 === c2) return true;
      if ((c1 === 'D1' || c1 === 'DISPATCH 1' || c1 === 'DISPATCH_1') && (c2 === 'D1' || c2 === 'DISPATCH 1')) return true;
      if ((c1 === 'D2' || c1 === 'DISPATCH 2' || c1 === 'DISPATCH_2') && (c2 === 'D2' || c2 === 'DISPATCH 2')) return true;
      
      return false;
    });
  }, [workOrders, userDispatchCat, productsMap, requestedWorkOrderIds, salesOrderItemId, salesOrderId, orderNumber]);

  // If user navigated directly to create-dispatch without picking an order, redirect to the Pending Queue
  useEffect(() => {
    if (!salesOrderId && !orderNumber && !workOrderId && requestedWorkOrderIds.length === 0 && !salesOrderItemId) {
      toast.info("Please select an order from the Pending Queue first to create a dispatch.");
      router.replace(`${basePath}/orders`);
    }
  }, [salesOrderId, orderNumber, workOrderId, requestedWorkOrderIds, salesOrderItemId, router, basePath]);

  // Reset auto-selection guard whenever navigating to a different order
  useEffect(() => {
    initialSelectionSet.current = false;
  }, [salesOrderId, orderNumber, salesOrderItemId, workOrderIdsParam]);

  useEffect(() => {
    if (!filteredWorkOrders.length || initialSelectionSet.current) return;

    // Only keep persisted selectedIds if at least one matches a selectable (remaining > 0) item in THIS order
    const validPersistedSelected = selectedIds.filter((id) =>
      filteredWorkOrders.some((row) => {
        const rem = row.remainingQuantity !== undefined ? Number(row.remainingQuantity) : availableQuantity(row);
        return row.id === id && rem > 0;
      })
    );
    if (validPersistedSelected.length > 0) {
      if (validPersistedSelected.length !== selectedIds.length) {
        setField("selectedIds", validPersistedSelected);
      }
      initialSelectionSet.current = true;
      return;
    }

    let toSelect: WorkOrder[] = [];

    if (requestedWorkOrderIds.length > 0) {
      const matching = filteredWorkOrders.filter((row) =>
        requestedWorkOrderIds.some((reqId) =>
          reqId === row.id ||
          cleanWorkOrderId(reqId) === cleanWorkOrderId(row.id) ||
          reqId === (row as any).workOrderId ||
          cleanWorkOrderId(reqId) === cleanWorkOrderId((row as any).workOrderId) ||
          reqId === row.salesOrderItemId ||
          cleanWorkOrderId(reqId) === cleanWorkOrderId(row.salesOrderItemId) ||
          normalizeKey(reqId) === normalizeKey(row.workOrderNumber)
        )
      );
      if (matching.length > 0) {
        toSelect = matching.filter((m) => availableQuantity(m) > 0);
        if (toSelect.length === 0) toSelect = matching;
      }
    } else if (salesOrderItemId) {
      const matching = filteredWorkOrders.filter((row) =>
        row.salesOrderItemId === salesOrderItemId ||
        cleanWorkOrderId(row.salesOrderItemId) === cleanWorkOrderId(salesOrderItemId) ||
        row.salesOrderItem?.id === salesOrderItemId ||
        String(row.id).includes(salesOrderItemId)
      );
      if (matching.length > 0) {
        toSelect = matching.filter((m) => availableQuantity(m) > 0);
        if (toSelect.length === 0) toSelect = matching;
      }
    }

    // Default: select all ready items with remaining quantity > 0
    if (toSelect.length === 0) {
      const withRemaining = filteredWorkOrders.filter((m) => {
        const rem = m.remainingQuantity !== undefined ? Number(m.remainingQuantity) : availableQuantity(m);
        return rem > 0;
      });
      toSelect = withRemaining;
    }

    const ids = toSelect.map((m) => m.id);
    const qtys: Record<string, number> = { ...dispatchQuantities };
    filteredWorkOrders.forEach((m) => {
      const rem = m.remainingQuantity !== undefined ? Math.max(0, Number(m.remainingQuantity)) : availableQuantity(m);
      if (!qtys[m.id] || qtys[m.id] <= 0) {
        qtys[m.id] = rem;
      }
    });

    setFields({
      selectedIds: ids,
      dispatchQuantities: qtys,
    });
    initialSelectionSet.current = true;
  }, [filteredWorkOrders, requestedWorkOrderIds, salesOrderItemId, selectedIds, dispatchQuantities, setFields]);

  const selectedWorkOrders = React.useMemo(
    () =>
      filteredWorkOrders.filter((row) => {
        const rem = row.remainingQuantity !== undefined ? Number(row.remainingQuantity) : availableQuantity(row);
        return selectedIds.includes(row.id) && rem > 0;
      }),
    [filteredWorkOrders, selectedIds]
  );
  const selectedSalesOrders = React.useMemo(
    () =>
      Array.from(
        new Map(
          selectedWorkOrders
            .map((row) => row.productionPlan?.salesOrder)
            .filter((row): row is SalesOrder => Boolean(row))
            .map((row) => [row.id, row]),
        ).values(),
      ),
    [selectedWorkOrders]
  );
  const extractTransportationCost = (order: any): number => {
    if (!order) return 0;
    const directCost = order.sourceQuotation?.expectedTransportationCost ??
      order.sourceQuotation?.transportCharge ??
      order.sourceQuotation?.freightAmount ??
      order.sourceQuotation?.transportationCost ??
      order.expectedTransportationCost ??
      order.freightAmount ??
      order.transportationCost ??
      order.transportCharge;

    if (directCost !== undefined && directCost !== null && !isNaN(Number(directCost)) && Number(directCost) >= 0) {
      return Number(directCost);
    }

    try {
      if (typeof window !== 'undefined') {
        const rawQuotations = localStorage.getItem('himalaya_quotations');
        if (rawQuotations) {
          const qtns = JSON.parse(rawQuotations);
          const matchQ = qtns.find((q: any) =>
            String(q.id) === String(order.sourceQuotationId || order.quotationId || order.sourceQuotation?.id) ||
            String(q.quotationNumber) === String(order.orderNumber) ||
            String(q.leadId) === String(order.leadId)
          );
          if (matchQ) {
            const locCost = matchQ.expectedTransportationCost ?? matchQ.transportCharge ?? matchQ.freightAmount;
            if (locCost !== undefined && locCost !== null && !isNaN(Number(locCost)) && Number(locCost) >= 0) return Number(locCost);
          }
        }

        const rawOrders = localStorage.getItem('himalaya_sales_orders');
        if (rawOrders) {
          const orders = JSON.parse(rawOrders);
          const match = orders.find((o: any) =>
            String(o.id) === String(order.id) ||
            String(o.orderNumber) === String(order.orderNumber) ||
            String(o.orderNo) === String(order.orderNumber)
          );
          if (match) {
            const locCost = match.expectedTransportationCost ?? match.transportCharge ?? match.freightAmount ?? match.transportationCost;
            if (locCost !== undefined && locCost !== null && !isNaN(Number(locCost)) && Number(locCost) >= 0) return Number(locCost);
          }
        }

        const rawLeads = localStorage.getItem('himalaya_leads');
        if (rawLeads) {
          const leads = JSON.parse(rawLeads);
          const matchL = leads.find((l: any) => String(l.id) === String(order.leadId || order.customer?.id));
          if (matchL) {
            const locCost = matchL.expectedTransportationCost ?? matchL.transportCharge;
            if (locCost !== undefined && locCost !== null && !isNaN(Number(locCost)) && Number(locCost) >= 0) return Number(locCost);
          }
        }
      }
    } catch {}

    return 0;
  };

  const transportationCost = React.useMemo(() => {
    return selectedSalesOrders.reduce((sum, order: any) => {
      return sum + extractTransportationCost(order);
    }, 0);
  }, [selectedSalesOrders]);
  const workOrder = selectedWorkOrders[0];
  const salesOrder = workOrder?.productionPlan?.salesOrder;
  const customer = salesOrder?.customer;

  // Prefill default delivery addresses per selected Sales Order IF not already in draft store
  useEffect(() => {
    if (!selectedSalesOrders.length) return;

    let hasAddressChange = false;
    const currentAddresses = { ...deliveryAddresses };

    for (const order of selectedSalesOrders) {
      if (currentAddresses[order.id]?.trim()) continue;

      const fallbackParam =
        deliveryAddressParam &&
        deliveryAddressParam.trim() &&
        deliveryAddressParam !== "Factory Staging Area" &&
        deliveryAddressParam !== "—"
          ? deliveryAddressParam.trim()
          : "";
      const resolvedAddr = formatAddress(order, order.customer) || fallbackParam;
      if (resolvedAddr) {
        currentAddresses[order.id] = resolvedAddr;
        hasAddressChange = true;
      }
    }

    if (hasAddressChange) {
      setField("deliveryAddresses", currentAddresses);
    }

    // Prefill expectedDeliveryDate only if not already entered in draft store
    if (!expectedDeliveryDate) {
      const firstOrderWithDate = selectedSalesOrders.find((o) => o.requestedDeliveryDate);
      if (firstOrderWithDate?.requestedDeliveryDate) {
        setField("expectedDeliveryDate", new Date(firstOrderWithDate.requestedDeliveryDate).toISOString().slice(0, 10));
      }
    }

    // Prefill freight cost only if user hasn't customized it
    if (!userEditedFreight && (!actualFreightPaidAmount || actualFreightPaidAmount === 0) && transportationCost > 0) {
      setField("actualFreightPaidAmount", transportationCost);
    }
  }, [selectedSalesOrders, transportationCost, deliveryAddressParam, deliveryAddresses, expectedDeliveryDate, actualFreightPaidAmount, userEditedFreight, setField]);

  // Generic input change handler that synchronously updates persistent Zustand store
  const handleInputChange = (field: keyof DispatchDraftState, value: any) => {
    setField(field, value);
    setTouchedFields((t) => ({ ...t, [field]: true }));
  };

  // Location handler: Completely isolated from form state. Never touches form fields!
  const [isLocating, setIsLocating] = useState(false);
  const handleGetLocation = () => {
    if (typeof window === "undefined" || !navigator.geolocation) {
      toast.info("Geolocation is not supported by your browser/device.");
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        setIsLocating(false);
        toast.success(`Location captured: ${position.coords.latitude.toFixed(4)}, ${position.coords.longitude.toFixed(4)}`);
      },
      (error) => {
        setIsLocating(false);
        // CRITICAL: DO NOT TOUCH OTHER FORM FIELDS!
        console.warn("GPS Location capture skipped or denied:", error.message);
      },
      { timeout: 10000, enableHighAccuracy: true }
    );
  };

  // Check and migrate legacy localStorage draft if Zustand store is fresh
  useEffect(() => {
    const state = useDispatchDraftStore.getState();
    const hasStoreData =
      Boolean(state.invoiceNumber) ||
      Boolean(state.challanNumber) ||
      Boolean(state.vehicleNumber) ||
      Boolean(state.driverName) ||
      state.photos.length > 0;

    if (!hasStoreData) {
      const legacyDraft = findExistingDraft(salesOrderId, orderNumber, salesOrderItemId, workOrderId);
      if (legacyDraft && hasMeaningfulDraftData(legacyDraft)) {
        setFields({
          invoiceNumber: legacyDraft.invoiceNumber || "",
          challanNumber: legacyDraft.challanNumber || "",
          totalWeight: legacyDraft.totalWeight || 0,
          vehicleNumber: legacyDraft.vehicleNumber || "",
          driverName: legacyDraft.driverName || "",
          driverPhone: legacyDraft.driverPhone || "",
          dispatchRemarks: legacyDraft.dispatchRemarks || "",
          transporterName: legacyDraft.transporterName || "",
          ewayBillNumber: legacyDraft.ewayBillNumber || "",
          expectedDeliveryDate: legacyDraft.expectedDeliveryDate || "",
          actualFreightPaidAmount: legacyDraft.actualFreightPaidAmount || 0,
          userEditedFreight: Boolean(legacyDraft.userEditedFreight),
          deliveryAddresses: legacyDraft.deliveryAddresses || {},
          selectedIds: legacyDraft.selectedIds || [],
          dispatchQuantities: legacyDraft.dispatchQuantities || {},
        });
        if (legacyDraft.documentPreview) {
          addPhoto({
            id: generateSafeId(),
            previewUrl: legacyDraft.documentPreview,
            dataUrl: legacyDraft.documentPreview,
            name: legacyDraft.documentFileName || "recovered_dispatch_doc.jpg",
            source: "camera",
          });
        }
      }
    }
  }, [salesOrderId, orderNumber, salesOrderItemId, workOrderId, setFields, addPhoto]);

  // Draft chips memo to display in persistent alert banner
  const draftChips = React.useMemo(() => {
    const chips: string[] = [];
    if (invoiceNumber) chips.push(`Invoice: ${invoiceNumber}`);
    if (challanNumber) chips.push(`Challan: ${challanNumber}`);
    if (vehicleNumber) chips.push(`Vehicle: ${vehicleNumber}`);
    if (driverName) chips.push(`Driver: ${driverName}`);
    if (Number(totalWeight) > 0) chips.push(`Weight: ${totalWeight} Tons`);
    if (transporterName) chips.push(`Transporter: ${transporterName}`);
    if (expectedDeliveryDate) chips.push(`Exp. Date: ${expectedDeliveryDate}`);
    const hasAddr = deliveryAddresses && Object.values(deliveryAddresses).some((a) => a && a.trim());
    if (hasAddr) chips.push("Delivery Address Preserved");
    if (photos.length > 0) chips.push(`${photos.length} Document${photos.length > 1 ? "s" : ""} Attached`);
    if (latitude !== null && longitude !== null) chips.push("GPS Location Saved");
    return chips;
  }, [invoiceNumber, challanNumber, vehicleNumber, driverName, totalWeight, transporterName, expectedDeliveryDate, deliveryAddresses, photos, latitude, longitude]);

  // Discard draft handler
  const handleDiscardDraft = async () => {
    const result = await Swal.fire({
      title: "Discard Saved Draft?",
      text: "Are you sure you want to discard your unsubmitted dispatch details? All recovered fields and photos will be cleared.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#ef4444",
      cancelButtonColor: "#64748b",
      confirmButtonText: "Yes, Discard Draft",
      cancelButtonText: "Keep Draft",
      customClass: { popup: "swal-rounded-modal" },
    });

    if (result.isConfirmed) {
      clearDraft();
      clearAllDraftStorageKeys(salesOrderId, orderNumber, salesOrderItemId, workOrderId);
      if (cameraInputRef.current) cameraInputRef.current.value = "";
      if (galleryInputRef.current) galleryInputRef.current.value = "";
      toast.info("Saved draft was discarded.");
    }
  };

  const validateForm = React.useCallback(() => {
    const errors: Record<string, string> = {};

    // 1. Invoice Number: Text/Alphanumeric. Minimum 1 character. Allow hyphens, slashes, dots, hashes, and spaces.
    const inv = invoiceNumber.trim();
    if (!inv) {
      errors.invoiceNumber = "Invoice Number is required.";
    } else if (!/^[A-Za-z0-9\-\/\.\s_#]+$/.test(inv)) {
      errors.invoiceNumber = "Only alphanumeric characters, '-', '/', '.', '#', and spaces are allowed.";
    } else {
      const invLower = inv.toLowerCase();
      const isDuplicateInDispatches = existingDispatches.some((d: any) => {
        const dInv = (d.invoiceNumber || d.invoice_number || "").trim().toLowerCase();
        return dInv === invLower;
      });
      const isDuplicateInInvoices = (invoiceMeta?.existingInvoices || []).some(
        (existing: string) => existing.toLowerCase() === invLower
      );

      if (isDuplicateInDispatches || isDuplicateInInvoices) {
        errors.invoiceNumber = "This invoice already exists.";
      }
    }

    // 2. Challan Number: Text/Alphanumeric. Minimum 1 character. No unnecessary spaces/special chars except '-' and '/'.
    const chn = challanNumber.trim();
    if (!chn) {
      errors.challanNumber = "Challan Number is required.";
    } else if (!/^[A-Za-z0-9\-\/]+$/.test(chn)) {
      errors.challanNumber = "Only alphanumeric characters, '-' and '/' are allowed.";
    }

    // Duplicate Check: Prevent duplicate Invoice Number + Challan Number combinations
    if (inv && chn && existingDispatches.length > 0) {
      const isDuplicate = existingDispatches.some((d: any) => {
        const dInv = (d.invoiceNumber || d.invoice_number || "").trim().toLowerCase();
        const dChn = (d.challanNumber || d.deliveryChallanNumber || d.challan_number || "").trim().toLowerCase();
        return dInv === inv.toLowerCase() && dChn === chn.toLowerCase();
      });
      if (isDuplicate) {
        errors.challanNumber = "This Invoice Number + Challan Number combination already exists.";
      }
    }

    // 3. Total Weight (Tons): Numeric only. Must be > 0. Allow up to 3 decimal places.
    const numWeight = Number(totalWeight);
    if (totalWeight === undefined || totalWeight === null || totalWeight === "" || isNaN(numWeight) || numWeight <= 0) {
      errors.totalWeight = "Total Weight is required and must be greater than 0.";
    } else {
      const weightStr = String(totalWeight);
      if (weightStr.includes('.') && weightStr.split('.')[1].length > 3) {
        errors.totalWeight = "Maximum 3 decimal places allowed.";
      }
    }

    // 4. Vehicle No.: Required. Valid Indian vehicle registration format. Store in uppercase.
    const veh = vehicleNumber.trim().toUpperCase();
    if (!veh) {
      errors.vehicleNumber = "Vehicle Number is required.";
    } else {
      const vehRegex = /^[A-Z]{2}[-\s]?[0-9]{1,2}[-\s]?[A-Z]{1,3}[-\s]?[0-9]{4}$/;
      if (!vehRegex.test(veh)) {
        errors.vehicleNumber = "Must be a valid Indian vehicle registration (e.g. UK-07-CB-1234 or UK07CB1234).";
      }
    }

    // 5. Driver Name: Required. Alphabets and spaces only. Minimum 2 characters.
    const drv = driverName.trim();
    if (!drv) {
      errors.driverName = "Driver Name is required.";
    } else if (drv.length < 2) {
      errors.driverName = "Driver Name must be at least 2 characters.";
    } else if (!/^[A-Za-z\s]+$/.test(drv)) {
      errors.driverName = "Driver Name must contain alphabets and spaces only.";
    }

    // 6. Driver Phone: Optional. Exactly 10 digits. Accept Indian mobile numbers only.
    const phone = driverPhone.trim();
    if (phone) {
      if (!/^[6-9]\d{9}$/.test(phone)) {
        errors.driverPhone = "Must be a valid 10-digit Indian mobile number (starts with 6-9).";
      }
    }

    // 7. Dispatch Remarks: Optional. Text. Maximum 500 characters.
    if (dispatchRemarks.length > 500) {
      errors.dispatchRemarks = "Dispatch Remarks cannot exceed 500 characters.";
    }

    // 8. Courier / Transport: Optional. Text. Maximum 100 characters.
    if (transporterName.length > 100) {
      errors.transporterName = "Courier / Transport cannot exceed 100 characters.";
    }

    // 9. LR / AWB Number: Optional. Alphanumeric. Maximum 50 characters. Uppercase.
    const lr = ewayBillNumber.trim().toUpperCase();
    if (lr) {
      if (lr.length > 50) {
        errors.ewayBillNumber = "LR / AWB Number cannot exceed 50 characters.";
      } else if (!/^[A-Za-z0-9\-\/]+$/.test(lr)) {
        errors.ewayBillNumber = "Only alphanumeric characters, '-' and '/' allowed.";
      }
    }

    // 10. Expected Delivery Date: Required. Valid date.
    if (!expectedDeliveryDate) {
      errors.expectedDeliveryDate = "Expected Delivery Date is required.";
    } else {
      const selectedDate = new Date(expectedDeliveryDate);
      if (isNaN(selectedDate.getTime())) {
        errors.expectedDeliveryDate = "Please enter a valid date.";
      }
    }

    // 11. To Be Paid (₹): Optional. Numeric only. Must be >= 0. Allow up to 2 decimal places. Any higher/lower custom agreed freight allowed.
    if (actualFreightPaidAmount !== undefined && actualFreightPaidAmount !== null && actualFreightPaidAmount !== "") {
      const numFreight = Number(actualFreightPaidAmount);
      if (isNaN(numFreight) || numFreight < 0) {
        errors.actualFreightPaidAmount = "To Be Paid (₹) must be 0 or greater.";
      } else {
        const str = String(actualFreightPaidAmount);
        if (str.includes('.') && str.split('.')[1].length > 2) {
          errors.actualFreightPaidAmount = "Maximum 2 decimal places allowed.";
        }
      }
    }

    return errors;
  }, [
    invoiceNumber,
    challanNumber,
    totalWeight,
    vehicleNumber,
    driverName,
    driverPhone,
    dispatchRemarks,
    transporterName,
    ewayBillNumber,
    expectedDeliveryDate,
    actualFreightPaidAmount,
    existingDispatches,
    invoiceMeta,
  ]);

  useEffect(() => {
    setFieldErrors(validateForm());
  }, [validateForm]);

  const toggleWorkOrder = (candidate: WorkOrder) => {
    const candRem = candidate.remainingQuantity !== undefined
      ? Math.max(0, Number(candidate.remainingQuantity))
      : availableQuantity(candidate);
    if (candRem <= 0) return;

    const isCurrentlySelected = selectedIds.includes(candidate.id);
    if (isCurrentlySelected) {
      setField("selectedIds", selectedIds.filter((id) => id !== candidate.id));
    } else {
      const newSelectedIds = [...selectedIds, candidate.id];
      const currentQty = dispatchQuantities[candidate.id];
      const newQuantities = {
        ...dispatchQuantities,
        [candidate.id]: currentQty && currentQty > 0
          ? Math.min(Number(currentQty), candRem)
          : candRem,
      };
      setFields({
        selectedIds: newSelectedIds,
        dispatchQuantities: newQuantities,
      });
    }
  };

  const handleSelectAll = () => {
    const allAvailable = filteredWorkOrders.filter((wo) => {
      const rem = wo.remainingQuantity !== undefined ? Number(wo.remainingQuantity) : availableQuantity(wo);
      return rem > 0;
    });
    const ids = allAvailable.map((wo) => wo.id);
    const qtys: Record<string, number> = { ...dispatchQuantities };
    allAvailable.forEach((wo) => {
      const rem = wo.remainingQuantity !== undefined ? Math.max(0, Number(wo.remainingQuantity)) : availableQuantity(wo);
      if (!qtys[wo.id] || qtys[wo.id] <= 0 || qtys[wo.id] > rem) {
        qtys[wo.id] = rem;
      }
    });
    setFields({
      selectedIds: ids,
      dispatchQuantities: qtys,
    });
  };

  const handleDeselectAll = () => {
    setField("selectedIds", []);
  };

  const handleToggleAll = () => {
    const availableItems = filteredWorkOrders.filter((wo) => {
      const rem = wo.remainingQuantity !== undefined ? Number(wo.remainingQuantity) : availableQuantity(wo);
      return rem > 0;
    });
    const allSelected = availableItems.length > 0 && availableItems.every((wo) => selectedIds.includes(wo.id));
    if (allSelected) {
      handleDeselectAll();
    } else {
      handleSelectAll();
    }
  };

  const handleAutoFillOneEach = () => {
    const allAvailable = filteredWorkOrders.filter((wo) => {
      const rem = wo.remainingQuantity !== undefined ? Number(wo.remainingQuantity) : availableQuantity(wo);
      return rem > 0;
    });
    const ids = allAvailable.map((wo) => wo.id);
    const qtys: Record<string, number> = {};
    allAvailable.forEach((item) => {
      const rem = item.remainingQuantity !== undefined ? Math.max(0, Number(item.remainingQuantity)) : availableQuantity(item);
      qtys[item.id] = Math.min(1, rem);
    });
    setFields({
      selectedIds: ids,
      dispatchQuantities: { ...dispatchQuantities, ...qtys },
    });
  };

  const handleFillAllAvailable = () => {
    const allAvailable = filteredWorkOrders.filter((wo) => {
      const rem = wo.remainingQuantity !== undefined ? Number(wo.remainingQuantity) : availableQuantity(wo);
      return rem > 0;
    });
    const ids = allAvailable.map((wo) => wo.id);
    const qtys: Record<string, number> = {};
    allAvailable.forEach((item) => {
      const rem = item.remainingQuantity !== undefined ? Math.max(0, Number(item.remainingQuantity)) : availableQuantity(item);
      qtys[item.id] = rem;
    });
    setFields({
      selectedIds: ids,
      dispatchQuantities: { ...dispatchQuantities, ...qtys },
    });
  };

  const startLiveCamera = async () => {
    try {
      if (typeof navigator === "undefined" || !navigator?.mediaDevices?.getUserMedia) {
        if (cameraInputRef.current) {
          cameraInputRef.current.value = "";
          cameraInputRef.current.click();
        }
        return;
      }
      setIsLiveCameraOpen(true);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
    } catch (err: any) {
      console.warn("In-app camera not available or permission denied, falling back to system camera:", err);
      setIsLiveCameraOpen(false);
      if (cameraInputRef.current) {
        cameraInputRef.current.value = "";
        cameraInputRef.current.click();
      }
    }
  };

  const captureLivePhoto = () => {
    if (!videoRef.current) return;
    try {
      const video = videoRef.current;
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.75);
        const fileName = `camera_photo_${Date.now()}.jpg`;
        const file = dataURLtoFile(dataUrl, fileName);
        addPhoto({
          id: generateSafeId(),
          file,
          previewUrl: dataUrl,
          dataUrl,
          name: fileName,
          size: file.size,
          type: "image/jpeg",
          source: "camera",
        });
        toast.success("Camera photo captured and saved to draft!");
      }
    } catch (e: any) {
      toast.error("Failed to capture photo: " + e.message);
    } finally {
      stopLiveCamera();
    }
  };

  const stopLiveCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setIsLiveCameraOpen(false);
  };

  const handleCameraPhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.target;
    const files = Array.from(inputEl.files ?? []);
    if (!files.length) return;

    for (const file of files) {
      if (file.size > 50 * 1024 * 1024) {
        toast.error(`File "${file.name}" exceeds 50 MB limit.`);
        continue;
      }
      try {
        const { file: compressedFile, dataUrl } = await compressImageForDraft(file);
        let previewUrl = dataUrl;
        if (!previewUrl && typeof window !== "undefined" && window.URL) {
          try {
            previewUrl = URL.createObjectURL(compressedFile || file);
          } catch (_) {}
        }
        addPhoto({
          id: generateSafeId(),
          file: compressedFile || file,
          previewUrl: previewUrl || dataUrl || "",
          dataUrl: dataUrl || (previewUrl?.startsWith("data:") ? previewUrl : ""),
          name: file.name || `camera_photo_${Date.now()}.jpg`,
          size: (compressedFile || file).size || file.size,
          type: (compressedFile || file).type || file.type || "image/jpeg",
          source: "camera",
        });
        toast.success("Camera photo captured and saved to draft!");
      } catch (err) {
        console.warn("Failed to compress camera photo:", err);
        let previewUrl = "";
        try {
          previewUrl = URL.createObjectURL(file);
        } catch (_) {}
        addPhoto({
          id: generateSafeId(),
          file,
          previewUrl: previewUrl || "",
          dataUrl: previewUrl?.startsWith("data:") ? previewUrl : "",
          name: file.name || `photo_${Date.now()}.jpg`,
          size: file.size,
          type: file.type || "image/jpeg",
          source: "camera",
        });
        toast.success("Camera photo captured and saved!");
      }
    }
    // Safely clear the file input DOM value so taking new photo works repeatedly
    try {
      inputEl.value = "";
    } catch (_) {}
  };

  const handleGalleryPhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.target;
    const files = Array.from(inputEl.files ?? []);
    if (!files.length) return;

    for (const file of files) {
      if (file.size > 50 * 1024 * 1024) {
        toast.error(`File "${file.name}" exceeds 50 MB limit.`);
        continue;
      }
      // On Android APK WebViews, gallery files can have type 'application/octet-stream' or empty string.
      // Treat everything that is NOT an explicit PDF as an image!
      const isPdf = file.type === "application/pdf" || (file.name && file.name.toLowerCase().endsWith(".pdf"));
      if (!isPdf) {
        try {
          const { file: compressedFile, dataUrl } = await compressImageForDraft(file);
          let previewUrl = dataUrl;
          if (!previewUrl && typeof window !== "undefined" && window.URL) {
            try {
              previewUrl = URL.createObjectURL(compressedFile || file);
            } catch (_) {}
          }
          addPhoto({
            id: generateSafeId(),
            file: compressedFile || file,
            previewUrl: previewUrl || dataUrl || "",
            dataUrl: dataUrl || (previewUrl?.startsWith("data:") ? previewUrl : ""),
            name: file.name || `gallery_image_${Date.now()}.jpg`,
            size: (compressedFile || file).size || file.size,
            type: (compressedFile || file).type || file.type || "image/jpeg",
            source: "gallery",
          });
        } catch (err) {
          let previewUrl = "";
          try {
            previewUrl = URL.createObjectURL(file);
          } catch (_) {}
          addPhoto({
            id: generateSafeId(),
            file,
            previewUrl: previewUrl || "",
            dataUrl: previewUrl?.startsWith("data:") ? previewUrl : "",
            name: file.name || `gallery_image_${Date.now()}.jpg`,
            size: file.size,
            type: file.type || "image/jpeg",
            source: "gallery",
          });
        }
      } else {
        // PDF or other allowed document
        addPhoto({
          id: generateSafeId(),
          file,
          previewUrl: "",
          dataUrl: "",
          name: file.name || `document_${Date.now()}.pdf`,
          size: file.size,
          type: file.type || "application/pdf",
          source: "gallery",
        });
      }
    }
    toast.success(`${files.length === 1 ? "Document" : `${files.length} documents`} attached and saved to draft!`);
    // Safely clear the file input DOM value so re-selecting works repeatedly
    try {
      inputEl.value = "";
    } catch (_) {}
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;

    if (!selectedWorkOrders.length) {
      toast.error("Please select at least 1 product to dispatch in this consignment.");
      return;
    }

    const errors = validateForm();
    if (Object.keys(errors).length > 0 || Boolean(fileError)) {
      setFieldErrors(errors);
      // Mark all fields as touched to display validation errors
      setTouchedFields({
        invoiceNumber: true,
        challanNumber: true,
        totalWeight: true,
        vehicleNumber: true,
        driverName: true,
        driverPhone: true,
        dispatchRemarks: true,
        transporterName: true,
        ewayBillNumber: true,
        expectedDeliveryDate: true,
        actualFreightPaidAmount: true,
      });
      const firstError = Object.values(errors)[0] || fileError || "Please fix validation errors.";
      toast.error(firstError);
      return;
    }
    for (const selected of selectedWorkOrders) {
      const rawVal = dispatchQuantities[selected.id] ?? dispatchQuantities[cleanWorkOrderId(selected.id)] ?? availableQuantity(selected) ?? 1;
      const quantity = Number(rawVal);
      const maximum = Math.max(availableQuantity(selected), Number(selected.salesOrderItem?.orderedQuantity || selected.orderedQuantity || 1), 1);
      if (isNaN(quantity) || quantity <= 0 || quantity > maximum) {
        toast.error(
          `${selected.workOrderNumber}: quantity must be between 1 and ${maximum}`,
        );
        return;
      }
    }

    try {
      setIsSubmitting(true);
      const orderGroups = selectedWorkOrders.reduce((groups, selected) => {
        let selectedSalesOrder = selected.productionPlan?.salesOrder;
        const soId = selectedSalesOrder?.id || salesOrderId || (selected as any).salesOrderId || "order-direct";
        if (!selectedSalesOrder?.id) {
          selectedSalesOrder = {
            id: soId,
            orderNumber: selectedSalesOrder?.orderNumber || orderNumber || (selected as any).salesOrderNumber || selected.workOrderNumber || "SO-DISPATCH",
            requestedDeliveryDate: selectedSalesOrder?.requestedDeliveryDate,
            freightAmount: selectedSalesOrder?.freightAmount,
            shippingAddress: deliveryAddresses[soId] || deliveryAddressParam,
            customer: selectedSalesOrder?.customer || (selected as any).customer,
          } as any;
        }
        const group = groups.get(soId) || {
          salesOrder: selectedSalesOrder,
          workOrders: [] as WorkOrder[],
        };
        group.workOrders.push(selected);
        groups.set(soId, group);
        return groups;
      }, new Map<string, { salesOrder: SalesOrder; workOrders: WorkOrder[] }>());

      for (const group of orderGroups.values()) {
        const groupAddress =
          deliveryAddresses[group.salesOrder.id] ||
          deliveryAddresses[group.salesOrder.orderNumber] ||
          formatAddress(group.salesOrder, group.salesOrder.customer) ||
          deliveryAddressParam ||
          "";
        if (!groupAddress.trim()) {
          await Swal.fire({
            icon: "warning",
            title: "Delivery Address Required",
            text: `Please enter the delivery address for Order #${group.salesOrder.orderNumber}`,
            confirmButtonColor: "#2563eb",
            confirmButtonText: "OK",
            customClass: {
              popup: "swal-rounded-modal",
            },
          });
          return;
        }
      }

      let uploadedDocUrl: string | undefined = undefined;
      const uploadedDocUrls: string[] = [];

      if (photos.length > 0) {
        for (const p of photos) {
          let fileToUpload = p.file;
          if (!fileToUpload && p.dataUrl) {
            try {
              fileToUpload = dataURLtoFile(p.dataUrl, p.name || "dispatch_photo.jpg");
            } catch (e) {
              console.warn("Could not reconstruct File for upload:", e);
            }
          }
          if (fileToUpload) {
            try {
              const formData = new FormData();
              formData.append("file", fileToUpload);
              formData.append("category", "dispatch");
              const uploadRes = await backendFetch<any>("/api/backend/files/upload?category=dispatch", {
                method: "POST",
                body: formData,
              });
              const uUrl = uploadRes?.relativePath || uploadRes?.url;
              if (uUrl) {
                uploadedDocUrls.push(uUrl);
              }
            } catch (uploadErr) {
              console.warn("Photo upload failed for", p.name, uploadErr);
            }
          }
        }
      }

      if (uploadedDocUrls.length > 0) {
        uploadedDocUrl = uploadedDocUrls[0];
      }

      for (const group of orderGroups.values()) {
        const consolidatedItems = Array.from(
          group.workOrders.reduce((items: Map<string, any>, selected: any) => {
            const itemId =
              selected.salesOrderItem?.id ||
              selected.salesOrderItemId ||
              (group.salesOrder as any)?.items?.find((si: any) => si.productId === (selected.salesOrderItem?.productId || (selected as any).productId))?.id ||
              (group.salesOrder as any)?.items?.[0]?.id ||
              selected.id;
            if (!itemId) return items;
            const current = items.get(itemId) || {
              salesOrderItemId: itemId,
              productId: selected.salesOrderItem?.productId || (selected as any).productId,
              productName: selected.salesOrderItem?.productNameSnapshot || (selected as any).productName,
              quantity: 0,
              workOrderIds: [] as string[],
            };
            const rawQty = dispatchQuantities[selected.id] ?? dispatchQuantities[cleanWorkOrderId(selected.id)] ?? availableQuantity(selected) ?? 1;
            const parsedQty = Number(rawQty);
            current.quantity += (!isNaN(parsedQty) && parsedQty > 0) ? parsedQty : 1;
            if (selected.id) current.workOrderIds.push(selected.id);
            items.set(itemId, current);
            return items;
          }, new Map<string, { salesOrderItemId: string; productId?: string; productName?: string; quantity: number; workOrderIds: string[] }>())
          .values(),
        ).filter((item: any) => item.quantity > 0);

        if (consolidatedItems.length === 0 && group.workOrders.length > 0) {
          group.workOrders.forEach((wo: any) => {
            const fallbackItemId =
              wo.salesOrderItem?.id ||
              wo.salesOrderItemId ||
              (group.salesOrder as any)?.items?.[0]?.id ||
              wo.id;
            const rawQty = dispatchQuantities[wo.id] ?? dispatchQuantities[cleanWorkOrderId(wo.id)] ?? availableQuantity(wo) ?? 1;
            const parsedQty = Number(rawQty);
            const qty = (!isNaN(parsedQty) && parsedQty > 0) ? parsedQty : 1;
            consolidatedItems.push({
              salesOrderItemId: fallbackItemId,
              productId: wo.salesOrderItem?.productId || (wo as any).productId,
              productName: wo.salesOrderItem?.productNameSnapshot || (wo as any).productName,
              quantity: qty,
              workOrderIds: wo.id ? [wo.id] : [],
            });
          });
        }

        if (consolidatedItems.length === 0) {
          toast.error(`No dispatch items could be determined for Order #${group.salesOrder.orderNumber}. Please ensure a product and quantity > 0 are selected.`);
          return;
        }

        const groupAddress =
          deliveryAddresses[group.salesOrder.id] ||
          deliveryAddresses[group.salesOrder.orderNumber] ||
          formatAddress(group.salesOrder, group.salesOrder.customer) ||
          deliveryAddressParam ||
          "";

        const payload: Record<string, any> = {
          salesOrderId: group.salesOrder.id,
          orderNumber: group.salesOrder.orderNumber,
          deliveryAddress: groupAddress,
          dispatchCategory: isDispatch2 ? "D2" : "D1",
          totalWeight: Number(totalWeight) || 0,
          vehicleNumber: vehicleNumber.trim().toUpperCase(),
          items: consolidatedItems.map((item: any) => ({
            salesOrderItemId: String(item.salesOrderItemId),
            quantity: Number(item.quantity),
            ...(item.productId ? { productId: String(item.productId) } : {}),
            ...(Array.isArray(item.workOrderIds) && item.workOrderIds.length > 0
              ? { workOrderIds: item.workOrderIds.map((id: string) => cleanWorkOrderId(id)).filter(Boolean) }
              : {}),
          })),
        };

        if (transporterName?.trim()) payload.transporterName = transporterName.trim();
        if (driverName?.trim()) payload.driverName = driverName.trim();
        if (driverPhone?.trim()) payload.driverPhone = driverPhone.trim();
        if (dispatchRemarks?.trim()) payload.dispatchRemarks = dispatchRemarks.trim();
        if (expectedDeliveryDate || group.salesOrder.requestedDeliveryDate) {
          payload.expectedDeliveryDate = expectedDeliveryDate || group.salesOrder.requestedDeliveryDate;
        }
        if (invoiceNumber?.trim()) payload.invoiceNumber = invoiceNumber.trim();
        if (challanNumber?.trim()) payload.challanNumber = challanNumber.trim();
        if (ewayBillNumber?.trim()) {
          payload.ewayBillNumber = ewayBillNumber.trim().toUpperCase();
          payload.lrNumber = ewayBillNumber.trim().toUpperCase();
        }
        if (transportationCost !== undefined && transportationCost >= 0) {
          payload.fetchedTransportationCost = transportationCost;
        }
        if (uploadedDocUrl) {
          payload.documentUrl = uploadedDocUrl;
          payload.dispatchDocumentUrl = uploadedDocUrl;
          if (uploadedDocUrls.length > 1) {
            payload.documentUrls = uploadedDocUrls;
          }
        }
        if (latitude !== null && longitude !== null) {
          payload.latitude = latitude;
          payload.longitude = longitude;
        }

        const individualCost = Number(
          group.salesOrder.sourceQuotation?.expectedTransportationCost ??
            group.salesOrder.freightAmount ??
            0,
        );
        const computedFreight =
          transportationCost > 0 && individualCost > 0
            ? (Number(actualFreightPaidAmount || 0) * individualCost) / transportationCost
            : Number(actualFreightPaidAmount || 0) / (orderGroups.size || 1);

        if (!isNaN(computedFreight) && computedFreight >= 0) {
          payload.freightAmount = computedFreight;
        }

        console.log("Sending dispatch data:", payload);

        await backendFetch<unknown>("/api/backend/logistics/dispatches", {
          method: "POST",
          body: payload,
        });
      }

      await Swal.fire({
        icon: "success",
        title: "Dispatch Created",
        text: orderGroups.size === 1
          ? "Dispatch created successfully and marked In Transit."
          : `${orderGroups.size} sales orders added to this dispatch run.`,
        confirmButtonColor: "#2563eb",
        timer: 2000,
        showConfirmButton: false,
      });

      if (typeof window !== "undefined") {
        try {
          const rawLocal = localStorage.getItem("himalaya_dispatch_invoices");
          const localMap = rawLocal ? JSON.parse(rawLocal) : {};
          const cleanInv = invoiceNumber?.trim() || "";

          const rawFullMeta = localStorage.getItem("himalaya_dispatches_full_metadata");
          const fullMetaMap = rawFullMeta ? JSON.parse(rawFullMeta) : {};

          const rawItemsTracker = localStorage.getItem("himalaya_dispatched_items_tracker");
          const itemsTracker = rawItemsTracker ? JSON.parse(rawItemsTracker) : {};

          for (const [orderId, grp] of orderGroups.entries()) {
            const k = String(orderId).toLowerCase();
            const oNo = grp.salesOrder?.orderNumber ? String(grp.salesOrder.orderNumber).toLowerCase() : "";

            if (cleanInv) {
              if (k) {
                localMap[k] = cleanInv;
                localMap[k.replace(/[^a-z0-9]/g, "")] = cleanInv;
              }
              if (oNo) {
                localMap[oNo] = cleanInv;
                localMap[oNo.replace(/[^a-z0-9]/g, "")] = cleanInv;
              }
            }

            // Track dispatched items and quantities
            grp.workOrders.forEach((wo: any) => {
              const qty = Number(dispatchQuantities[wo.id] || 0);
              if (qty > 0) {
                if (wo.id) {
                  itemsTracker[wo.id] = (itemsTracker[wo.id] || 0) + qty;
                  itemsTracker[String(wo.id).toLowerCase()] = (itemsTracker[String(wo.id).toLowerCase()] || 0) + qty;
                }
                const soItemId = wo.salesOrderItem?.id || wo.salesOrderItemId;
                if (soItemId) {
                  itemsTracker[soItemId] = (itemsTracker[soItemId] || 0) + qty;
                  itemsTracker[String(soItemId).toLowerCase()] = (itemsTracker[String(soItemId).toLowerCase()] || 0) + qty;
                }
                const pId = wo.salesOrderItem?.productId || wo.productId;
                if (orderId && pId) {
                  const key = `${String(orderId).toLowerCase()}_${String(pId).toLowerCase()}`;
                  itemsTracker[key] = (itemsTracker[key] || 0) + qty;
                }
                if (oNo && pId) {
                  const key2 = `${String(oNo).toLowerCase()}_${String(pId).toLowerCase()}`;
                  itemsTracker[key2] = (itemsTracker[key2] || 0) + qty;
                }
              }
            });

            const snapshot = {
              orderId,
              orderNumber: grp.salesOrder?.orderNumber,
              customerName: resolveCustomerName(grp.salesOrder, grp.salesOrder?.customer) || grp.salesOrder?.customer?.companyName || "Client Order",
              invoiceNumber: cleanInv,
              challanNumber: challanNumber?.trim() || "",
              totalWeight: Number(totalWeight) || 0,
              vehicleNumber: vehicleNumber?.trim().toUpperCase() || "",
              driverName: driverName?.trim() || "",
              driverPhone: driverPhone?.trim() || "",
              transporterName: transporterName?.trim() || "Himalaya Own Fleet / Transport",
              lrNumber: ewayBillNumber?.trim().toUpperCase() || "",
              ewayBillNumber: ewayBillNumber?.trim().toUpperCase() || "",
              expectedDeliveryDate: expectedDeliveryDate || grp.salesOrder?.requestedDeliveryDate,
              dispatchRemarks: dispatchRemarks?.trim() || "",
              fetchedTransportationCost: transportationCost,
              toBePaid: Number(actualFreightPaidAmount || 0),
              documentUrl: uploadedDocUrl,
              dispatchDocumentUrl: uploadedDocUrl,
              documentUrls: uploadedDocUrls,
              photos: photos.map((p) => ({
                id: p.id,
                name: p.name,
                size: p.size,
                type: p.type,
                source: p.source,
                previewUrl: p.previewUrl,
                dataUrl: p.dataUrl,
              })),
              deliveryAddress: deliveryAddresses[orderId] || formatAddress(grp.salesOrder, grp.salesOrder.customer),
              createdAt: new Date().toISOString(),
            };

            if (k) fullMetaMap[k] = snapshot;
            if (oNo) fullMetaMap[oNo] = snapshot;
          }

          localStorage.setItem("himalaya_dispatch_invoices", JSON.stringify(localMap));
          localStorage.setItem("himalaya_dispatches_full_metadata", JSON.stringify(fullMetaMap));
          localStorage.setItem("himalaya_dispatched_items_tracker", JSON.stringify(itemsTracker));
        } catch (e) {
          console.warn("Failed saving dispatch metadata to localStorage:", e);
        }
      }

      toast.success(
        orderGroups.size === 1
          ? "Dispatch created and marked In Transit"
          : `${orderGroups.size} sales orders added to this dispatch run`,
      );

      // Clear draft since dispatch consignment has been successfully booked
      clearDraft();
      clearAllDraftStorageKeys(salesOrderId, orderNumber, salesOrderItemId, workOrderId);

      queryClient.invalidateQueries({ queryKey: ["pending-dispatch-unified-items"] });
      queryClient.invalidateQueries({ queryKey: ["in-transit-dispatches"] });
      queryClient.invalidateQueries({ queryKey: ["delivery-run-dispatches"] });
      queryClient.invalidateQueries({ queryKey: ["delivery-history-dispatches"] });
      queryClient.invalidateQueries({ queryKey: ["dispatches"] });
      queryClient.invalidateQueries({ queryKey: ["pending-dispatch-work-orders-create"] });
      queryClient.invalidateQueries({ queryKey: ["dispatches-duplicate-check"] });
      router.push(`${basePath}/in-transit`);
    } catch (err: any) {
      console.error(
        "Create dispatch failed. Exact Backend Message:\n" +
          (err?.details?.message?.join?.("\n") ||
            err?.details?.message ||
            err?.message ||
            "Unknown error")
      );

      const errorMsg =
        err?.details?.message?.join?.("\n") ||
        err?.details?.message ||
        err?.message ||
        "Failed to create dispatch";

      await Swal.fire({
        icon: "error",
        title: "Dispatch Creation Failed",
        text: errorMsg,
        confirmButtonColor: "#2563eb",
        confirmButtonText: "OK",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className={styles.page} style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "60vh", color: "#64748b", fontSize: 14, gap: 10 }}>
        <Truck style={{ animation: "spin 1s linear infinite", width: 22, height: 22, color: "#3b82f6" }} />
        Loading work order details...
      </div>
    );
  }

  if (error || (!isLoading && filteredWorkOrders.length === 0)) {
    return (
      <div className={styles.page}>
        <div style={{ maxWidth: 480, margin: "40px auto", padding: 24, background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 14 }}>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: "#991b1b", margin: "0 0 8px" }}>Error loading work order</h1>
          <p style={{ fontSize: 13, color: "#b91c1c", margin: "0 0 16px" }}>No work orders are currently ready for dispatch.</p>
          <button onClick={() => router.push(`${basePath}/orders`)} style={{ padding: "8px 16px", borderRadius: 8, border: "1px solid #fca5a5", background: "#fff", color: "#b91c1c", fontWeight: 700, cursor: "pointer", fontSize: 13 }}>
            Back to Queue
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      {/* ── Top Hero Header ── */}
      <div className={styles.heroBanner}>
        <div className={styles.heroTop}>
          <div className={styles.heroTitleGroup}>
            <div className={styles.heroTag}>
              <Truck size={13} />
              <span>Outgoing Logistics Booking</span>
            </div>
            <h1 className={styles.heroTitle}>Schedule Outgoing Shipment</h1>
            <p className={styles.heroDesc}>
              Generate delivery gate passes, assign transport carriers, and book outgoing dispatches.
            </p>
          </div>
          <div className={styles.heroActions}>
            {lastSavedAt && (
              <div className={styles.draftSaveStatus}>
                <span className={styles.draftPulseDot} />
                <span>Auto-saved {lastSavedAt}</span>
              </div>
            )}
            <button
              type="button"
              className={styles.cancelBtn}
              onClick={() => router.push(`${basePath}/orders`)}
            >
              Cancel &amp; Return
            </button>
          </div>
        </div>
      </div>

      <div className={styles.card}>
        {/* ── Unsubmitted Draft Preserved Alert Banner ── */}
        {draftChips.length > 0 && (
          <div className={styles.draftAlertBanner}>
            <div className={styles.draftAlertContent}>
              <div className={styles.draftAlertIcon}>
                <RotateCcw size={18} />
              </div>
              <div>
                <div className={styles.draftAlertTitle}>
                  Dispatch Draft Preserved in Zustand
                  <span className={styles.draftAlertBadge}>Auto-Protected</span>
                </div>
                <div className={styles.draftAlertText}>
                  Your dispatch form and photos are persistent across camera/gallery access, browser permission dialogs, and app switching.
                </div>
                <div className={styles.draftChipsRow}>
                  {draftChips.map((chip, idx) => (
                    <span key={idx} className={styles.draftChip}>{chip}</span>
                  ))}
                </div>
              </div>
            </div>
            <div className={styles.draftAlertActions}>
              <button
                type="button"
                onClick={handleDiscardDraft}
                className={styles.draftDiscardBtn}
              >
                <Trash2 size={13} /> Discard Draft
              </button>
            </div>
          </div>
        )}
        {/* ── Top Section: Cargo Summary ── */}
        <div className={styles.topSection}>
          {/* Cargo & Ordered Items Summary */}
          <div className={styles.cargoPanel}>
            <div className={styles.cargoHeader}>
              <div className={styles.cargoTitle}>
                <ClipboardList size={15} />
                Cargo &amp; Ordered Items Summary
              </div>
              <div className={styles.cargoActions}>
                <button
                  type="button"
                  onClick={handleToggleAll}
                  className={styles.cargoActionBtn}
                  style={{ background: selectedIds.length === filteredWorkOrders.length ? "#eff6ff" : "#fff", borderColor: selectedIds.length === filteredWorkOrders.length ? "#93c5fd" : "#cbd5e1" }}
                >
                  {selectedIds.length === filteredWorkOrders.length && filteredWorkOrders.length > 0 ? "Deselect All" : "Select All Products"}
                </button>
                <button type="button" onClick={handleAutoFillOneEach} className={styles.cargoActionBtn}>Auto Fill 1 each</button>
                <button type="button" onClick={handleFillAllAvailable} className={styles.cargoActionBtn}>Fill All Ready</button>
              </div>
            </div>

            <div className={styles.cargoTableWrap}>
              <table className={styles.cargoTable}>
                <thead>
                  <tr>
                    <th style={{ width: 44, textAlign: "center" }}>
                      <input
                        type="checkbox"
                        checked={
                          filteredWorkOrders.some((wo) => {
                            const rem = wo.remainingQuantity !== undefined ? Number(wo.remainingQuantity) : availableQuantity(wo);
                            return rem > 0;
                          }) &&
                          filteredWorkOrders
                            .filter((wo) => {
                              const rem = wo.remainingQuantity !== undefined ? Number(wo.remainingQuantity) : availableQuantity(wo);
                              return rem > 0;
                            })
                            .every((wo) => selectedIds.includes(wo.id))
                        }
                        onChange={handleToggleAll}
                        className={styles.rowCheckbox}
                        title={
                          selectedIds.length > 0 && selectedIds.length === filteredWorkOrders.filter(wo => (wo.remainingQuantity !== undefined ? Number(wo.remainingQuantity) : availableQuantity(wo)) > 0).length
                            ? "Deselect all products"
                            : "Select all products"
                        }
                      />
                    </th>
                    <th>Order ID &amp; Product Cargo</th>
                    <th className={styles.center} style={{ width: 100 }}>Ordered</th>
                    <th className={styles.center} style={{ width: 110 }}>Remaining</th>
                    <th className={styles.center} style={{ width: 150 }}>Dispatch Now</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredWorkOrders.map((candidate) => {
                    const candidateSalesOrder = candidate.productionPlan?.salesOrder;
                    const isSelected = selectedIds.includes(candidate.id);
                    const orderedQty = Number(candidate.salesOrderItem?.orderedQuantity || candidate.orderedQuantity || 0);
                    const remainingQty = candidate.remainingQuantity !== undefined
                      ? Math.max(0, Number(candidate.remainingQuantity))
                      : availableQuantity(candidate);
                    const isFullyDispatched = remainingQty <= 0;
                    const maxDispatchable = Math.max(0, remainingQty);
                    const dispatchQty = isFullyDispatched
                      ? 0
                      : (dispatchQuantities[candidate.id] !== undefined
                          ? Math.min(Number(dispatchQuantities[candidate.id]), maxDispatchable)
                          : remainingQty);
                    const willRemainAfterDispatch = isSelected && !isFullyDispatched
                      ? Math.max(0, remainingQty - (Number(dispatchQty) || 0))
                      : remainingQty;
                    const prodName =
                      candidate.salesOrderItem?.productNameSnapshot ||
                      candidate.salesOrderItem?.product?.name ||
                      candidate.productNameSnapshot ||
                      candidate.productName ||
                      candidate.product?.name ||
                      candidate.product ||
                      "Finished Manufacturing Product";
                    const prodSku =
                      candidate.salesOrderItem?.product?.sku ||
                      candidate.product?.sku ||
                      candidate.productSku ||
                      candidate.sku ||
                      "";

                    return (
                      <tr
                        key={candidate.id}
                        className={isSelected && !isFullyDispatched ? styles.rowSelected : styles.rowUnselected}
                        onClick={(e) => {
                          if ((e.target as HTMLElement).tagName === "INPUT") return;
                          if (isFullyDispatched) return;
                          toggleWorkOrder(candidate);
                        }}
                        style={{ cursor: isFullyDispatched ? "default" : "pointer", opacity: isFullyDispatched ? 0.65 : 1 }}
                      >
                        <td className={styles.center} onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected && !isFullyDispatched}
                            disabled={isFullyDispatched}
                            onChange={() => toggleWorkOrder(candidate)}
                            className={styles.rowCheckbox}
                            title={isFullyDispatched ? "Item is fully dispatched" : undefined}
                          />
                        </td>
                        <td data-label="Order / Product">
                          <div className={styles.orderIdRow}>
                            <span className={styles.orderId}>
                              #{candidateSalesOrder?.orderNumber || candidate.workOrderNumber}
                            </span>
                            {isFullyDispatched ? (
                              <span className={styles.itemExcludedBadge} style={{ background: "#f1f5f9", color: "#64748b" }}>
                                Fully Dispatched
                              </span>
                            ) : isSelected ? (
                              <span className={styles.itemSelectedBadge}>Selected for Dispatch</span>
                            ) : (
                              <span className={styles.itemExcludedBadge}>Excluded / Pending</span>
                            )}
                          </div>
                          <div className={styles.productName}>
                            {prodName}
                          </div>
                          {prodSku && (
                            <div className={styles.productSkuBadge}>SKU: {prodSku}</div>
                          )}
                        </td>
                        <td className={styles.center} data-label="Ordered">
                          <span style={{ fontWeight: 600, color: "#475569" }}>{orderedQty}</span>
                        </td>
                        <td className={`${styles.center} ${styles.remaining}`} data-label="Remaining">
                          <span
                            className={styles.remainingPill}
                            style={{
                              background: remainingQty > 0 ? "#ecfdf5" : "#f1f5f9",
                              color: remainingQty > 0 ? "#047857" : "#64748b",
                              borderColor: remainingQty > 0 ? "#a7f3d0" : "#cbd5e1",
                            }}
                          >
                            {remainingQty}
                          </span>
                        </td>
                        <td className={styles.center} data-label="Dispatch Now" onClick={(e) => e.stopPropagation()}>
                          {isFullyDispatched ? (
                            <span style={{ fontSize: "12px", color: "#94a3b8", fontWeight: 600 }}>
                              0 (Fulfilled)
                            </span>
                          ) : isSelected ? (
                            <div style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
                              <input
                                type="number"
                                min={1}
                                max={maxDispatchable}
                                value={dispatchQty}
                                onChange={(event) => {
                                  const valStr = event.target.value;
                                  if (valStr === "") {
                                    setQuantityForWorkOrder(candidate.id, 0);
                                    return;
                                  }
                                  const valNum = parseInt(valStr, 10);
                                  if (!isNaN(valNum)) {
                                    const clamped = Math.max(1, Math.min(maxDispatchable, valNum));
                                    setQuantityForWorkOrder(candidate.id, clamped);
                                  }
                                }}
                                onBlur={() => {
                                  const currentVal = Number(dispatchQuantities[candidate.id]);
                                  if (!currentVal || isNaN(currentVal) || currentVal < 1) {
                                    setQuantityForWorkOrder(candidate.id, remainingQty);
                                  }
                                }}
                                className={styles.qtyInput}
                              />
                              {willRemainAfterDispatch > 0 && (
                                <span style={{ fontSize: "10.5px", color: "#d97706", fontWeight: 700 }}>
                                  ({willRemainAfterDispatch} remaining)
                                </span>
                              )}
                            </div>
                          ) : (
                            <span style={{ fontSize: "12px", color: "#94a3b8", fontWeight: 600, fontStyle: "italic" }}>
                              0 (Not Selected)
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredWorkOrders.length === 0 && (
                    <tr>
                      <td colSpan={5} className={styles.emptyMsg}>
                        No products available to dispatch for this order.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className={styles.cargoFooter}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span className={styles.totalLabel}>Selected Products:</span>
                <span className={styles.selectedCountBadge}>
                  {selectedWorkOrders.length} of {filteredWorkOrders.filter(wo => (wo.remainingQuantity !== undefined ? Number(wo.remainingQuantity) : availableQuantity(wo)) > 0).length || filteredWorkOrders.length} Items Selected
                </span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <span className={styles.totalLabel}>Total Dispatch Quantity:</span>
                <span className={styles.totalBadge}>
                  {selectedWorkOrders.reduce(
                    (sum, sel) => {
                      const rem = sel.remainingQuantity !== undefined ? Number(sel.remainingQuantity) : availableQuantity(sel);
                      const q = Number(dispatchQuantities[sel.id] !== undefined ? dispatchQuantities[sel.id] : rem);
                      return sum + Math.min(rem, Math.max(0, q));
                    },
                    0,
                  )} Units
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ── Divider ── */}
        <div className={styles.divider} />

        {/* ── Delivery Addresses ── */}
        <div style={{ marginBottom: 32 }}>
          <h3 className="font-bold text-gray-800 flex items-center gap-2 text-sm mb-4">
            Delivery Addresses
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {selectedSalesOrders.map((order) => (
              <div key={order.id} className={styles.addressPanel}>
                <div className={styles.addressHeader}>
                  <span className={styles.addressTitle}>{order.orderNumber}</span>
                  <span className="text-[10px] uppercase tracking-wide text-blue-600 font-bold bg-blue-50 px-2 py-0.5 rounded border border-blue-100">Shipping To</span>
                </div>
                <textarea
                  className={styles.addressTextarea}
                  value={deliveryAddresses[order.id] || ""}
                  onChange={(e) => setDeliveryAddressForOrder(order.id, e.target.value)}
                  placeholder={`Delivery Address for ${order.orderNumber}...`}
                />
              </div>
            ))}
            {selectedSalesOrders.length === 0 && (
              <div className="text-sm font-medium text-gray-400 p-4 border border-dashed border-gray-200 rounded-xl text-center md:col-span-2">
                Select an order to view and edit its delivery address
              </div>
            )}
          </div>
        </div>

        {/* ── Form Fields Grid ── */}
        <div className={styles.formGrid}>

          {/* Invoice Number */}
          <div className={styles.formGroup}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
              <label className={styles.formLabel} style={{ marginBottom: 0 }}>
                Invoice Number<span className={styles.required}>*</span>
              </label>
              <button
                type="button"
                onClick={handleGenerateUniqueInvoice}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  fontSize: 11,
                  fontWeight: 700,
                  color: "#2563eb",
                  background: "#eff6ff",
                  border: "1px solid #bfdbfe",
                  borderRadius: 6,
                  padding: "2px 8px",
                  cursor: "pointer",
                  transition: "all 0.15s ease",
                }}
                title="Click to auto-generate a unique invoice number suggestion"
              >
                <RotateCcw size={11} />
                Auto-Suggest #
              </button>
            </div>
            <div style={{ position: "relative" }}>
              <input
                type="text"
                value={invoiceNumber}
                onChange={(e) => handleInputChange("invoiceNumber", e.target.value)}
                className={styles.formInput}
                placeholder="Enter manual invoice number (e.g. 0494, INV/2627/0494)"
                style={{
                  borderColor:
                    (touchedFields.invoiceNumber || invoiceNumber) && fieldErrors.invoiceNumber
                      ? "#ef4444"
                      : invoiceNumber && !fieldErrors.invoiceNumber
                      ? "#16a34a"
                      : undefined,
                  paddingRight: 32,
                }}
              />
              {invoiceNumber && !fieldErrors.invoiceNumber && (
                <span
                  style={{
                    position: "absolute",
                    right: 10,
                    top: "50%",
                    transform: "translateY(-50%)",
                    color: "#16a34a",
                    fontSize: 14,
                    fontWeight: 800,
                  }}
                  title="Invoice number entered"
                >
                  ✓
                </span>
              )}
            </div>
            {(touchedFields.invoiceNumber || invoiceNumber) && fieldErrors.invoiceNumber && (
              <span
                style={{
                  color: "#ef4444",
                  fontSize: "12px",
                  marginTop: "5px",
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                  fontWeight: 600,
                }}
              >
                ⚠️ {fieldErrors.invoiceNumber}
              </span>
            )}
            {!fieldErrors.invoiceNumber && invoiceNumber && (
              <span style={{ color: "#16a34a", fontSize: "11.5px", marginTop: "4px", display: "flex", alignItems: "center", gap: "4px", fontWeight: 600 }}>
                ✓ Manual invoice number entered
              </span>
            )}
          </div>

          {/* Challan Number */}
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>Challan Number<span className={styles.required}>*</span></label>
            <input
              type="text"
              value={challanNumber}
              onChange={(e) => handleInputChange("challanNumber", e.target.value)}
              className={styles.formInput}
              placeholder="e.g. CHN-2026-001"
            />
            {touchedFields.challanNumber && fieldErrors.challanNumber && (
              <span style={{ color: "#ef4444", fontSize: "12px", marginTop: "4px", display: "block", fontWeight: 600 }}>
                {fieldErrors.challanNumber}
              </span>
            )}
          </div>

          {/* Total Weight (Tons) */}
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>Total Weight (Tons)<span className={styles.required}>*</span></label>
            <input
              type="number"
              min="0.001"
              step="0.001"
              value={totalWeight || ""}
              onChange={(e) => {
                const val = e.target.value;
                handleInputChange("totalWeight", val === "" ? 0 : Number(val));
              }}
              className={styles.formInput}
              placeholder="e.g. 15.5"
            />
            {touchedFields.totalWeight && fieldErrors.totalWeight && (
              <span style={{ color: "#ef4444", fontSize: "12px", marginTop: "4px", display: "block", fontWeight: 600 }}>
                {fieldErrors.totalWeight}
              </span>
            )}
          </div>

          {/* Vehicle No. */}
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>Vehicle No.<span className={styles.required}>*</span></label>
            <input
              type="text"
              value={vehicleNumber}
              onChange={(e) => handleInputChange("vehicleNumber", e.target.value.toUpperCase())}
              className={styles.formInput}
              placeholder="e.g. UK-07-CB-1234"
            />
            {touchedFields.vehicleNumber && fieldErrors.vehicleNumber && (
              <span style={{ color: "#ef4444", fontSize: "12px", marginTop: "4px", display: "block", fontWeight: 600 }}>
                {fieldErrors.vehicleNumber}
              </span>
            )}
          </div>

          {/* Driver Name */}
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>Driver Name<span className={styles.required}>*</span></label>
            <input
              type="text"
              value={driverName}
              onChange={(e) => {
                const val = e.target.value.replace(/[^A-Za-z\s]/g, "");
                handleInputChange("driverName", val);
              }}
              className={styles.formInput}
              placeholder="e.g. Ramesh Singh"
            />
            {touchedFields.driverName && fieldErrors.driverName && (
              <span style={{ color: "#ef4444", fontSize: "12px", marginTop: "4px", display: "block", fontWeight: 600 }}>
                {fieldErrors.driverName}
              </span>
            )}
          </div>

          {/* Driver Phone */}
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>Driver Phone</label>
            <input
              type="tel"
              maxLength={10}
              value={driverPhone}
              onChange={(e) => {
                const val = e.target.value.replace(/\D/g, "").slice(0, 10);
                handleInputChange("driverPhone", val);
              }}
              className={styles.formInput}
              placeholder="e.g. 9876543210"
            />
            {touchedFields.driverPhone && fieldErrors.driverPhone && (
              <span style={{ color: "#ef4444", fontSize: "12px", marginTop: "4px", display: "block", fontWeight: 600 }}>
                {fieldErrors.driverPhone}
              </span>
            )}
          </div>

          {/* Dispatch Remarks */}
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>Dispatch Remarks</label>
            <input
              type="text"
              maxLength={500}
              value={dispatchRemarks}
              onChange={(e) => handleInputChange("dispatchRemarks", e.target.value)}
              className={styles.formInput}
              placeholder="e.g. Fragile items loaded carefully"
            />
            {touchedFields.dispatchRemarks && fieldErrors.dispatchRemarks && (
              <span style={{ color: "#ef4444", fontSize: "12px", marginTop: "4px", display: "block", fontWeight: 600 }}>
                {fieldErrors.dispatchRemarks}
              </span>
            )}
          </div>

          {/* Courier / Transport */}
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>Courier / Transport</label>
            <input
              type="text"
              maxLength={100}
              value={transporterName}
              onChange={(e) => handleInputChange("transporterName", e.target.value)}
              className={styles.formInput}
              placeholder="e.g. Himalaya Own Fleet / DTDC"
            />
            {touchedFields.transporterName && fieldErrors.transporterName && (
              <span style={{ color: "#ef4444", fontSize: "12px", marginTop: "4px", display: "block", fontWeight: 600 }}>
                {fieldErrors.transporterName}
              </span>
            )}
          </div>

          {/* LR / AWB Number */}
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>LR / AWB Number</label>
            <input
              type="text"
              maxLength={50}
              value={ewayBillNumber}
              onChange={(e) => handleInputChange("ewayBillNumber", e.target.value.toUpperCase())}
              className={styles.formInput}
              placeholder="e.g. LR-2024-00123"
            />
            {touchedFields.ewayBillNumber && fieldErrors.ewayBillNumber && (
              <span style={{ color: "#ef4444", fontSize: "12px", marginTop: "4px", display: "block", fontWeight: 600 }}>
                {fieldErrors.ewayBillNumber}
              </span>
            )}
          </div>

          {/* Expected Delivery Date */}
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>Expected Delivery Date<span className={styles.required}>*</span></label>
            <input
              type="date"
              value={expectedDeliveryDate}
              onChange={(e) => handleInputChange("expectedDeliveryDate", e.target.value)}
              className={styles.formInput}
            />
            {touchedFields.expectedDeliveryDate && fieldErrors.expectedDeliveryDate && (
              <span style={{ color: "#ef4444", fontSize: "12px", marginTop: "4px", display: "block", fontWeight: 600 }}>
                {fieldErrors.expectedDeliveryDate}
              </span>
            )}
          </div>

          {/* Fetched Transportation Cost (₹) */}
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>Fetched Transportation Cost (₹)</label>
            <input
              type="number"
              value={transportationCost !== undefined ? transportationCost : 0}
              readOnly
              disabled
              className={styles.formInput}
              style={{ backgroundColor: "#f8fafc", cursor: "not-allowed", color: "#334155", fontWeight: 600 }}
            />
          </div>

          {/* To Be Paid (₹) */}
          <div className={styles.formGroup}>
            <label className={styles.formLabel}>To Be Paid (₹)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={actualFreightPaidAmount !== undefined ? actualFreightPaidAmount : ""}
              onChange={(e) => {
                setField("userEditedFreight", true);
                const val = e.target.value;
                handleInputChange("actualFreightPaidAmount", val === "" ? 0 : Number(val));
              }}
              className={styles.formInput}
              placeholder="e.g. 500.00"
            />
            {touchedFields.actualFreightPaidAmount && fieldErrors.actualFreightPaidAmount && (
              <span style={{ color: "#ef4444", fontSize: "12px", marginTop: "4px", display: "block", fontWeight: 600 }}>
                {fieldErrors.actualFreightPaidAmount}
              </span>
            )}
          </div>

          {/* Dispatch Document (Camera / Gallery / PDF) */}
          <div className={`${styles.formGroup} ${styles.span2}`}>
            <label className={styles.formLabel}>
              Dispatch Document (Invoice / Challan / LR Photo / PDF){" "}
              <span style={{ fontSize: "11px", fontWeight: "normal", color: "#64748b" }}>(Max 50 MB)</span>
            </label>

            {/* Camera and Gallery option buttons */}
            <div className={styles.docButtonRow}>
              <button
                type="button"
                className={styles.cameraOptionBtn}
                onClick={startLiveCamera}
                title="Open Camera directly to snap a photo of invoice / bill / LR"
              >
                <Camera size={17} />
                <span>Take Camera Photo</span>
              </button>

              <button
                type="button"
                className={styles.galleryOptionBtn}
                onClick={() => {
                  if (galleryInputRef.current) {
                    galleryInputRef.current.value = "";
                    galleryInputRef.current.click();
                  }
                }}
                title="Select existing photo or PDF from gallery / files"
              >
                <ImageIcon size={17} />
                <span>Select from Gallery / PDF</span>
              </button>

              {/* Native inputs for system fallback & file selection (single-file to avoid Android APK WebView MODE_OPEN_MULTIPLE crashes) */}
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                style={{ position: "fixed", top: "-1000px", left: "-1000px", opacity: 0, pointerEvents: "none" }}
                onChange={handleCameraPhotoSelected}
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*,application/pdf"
                style={{ position: "fixed", top: "-1000px", left: "-1000px", opacity: 0, pointerEvents: "none" }}
                onChange={handleGalleryPhotoSelected}
              />
            </div>

            {fileError && (
              <span style={{ color: "#ef4444", fontSize: "12px", marginTop: "4px", display: "block", fontWeight: 600 }}>
                {fileError}
              </span>
            )}

            {/* Multi-Photo / Document Grid */}
            {photos && photos.length > 0 ? (
              <div className={styles.photosContainer}>
                <div className={styles.photoGrid}>
                  {photos.map((p) => {
                    const isPdf = p.type?.toLowerCase().includes("pdf") || p.name?.toLowerCase().endsWith(".pdf");
                    const imgSrc = p.previewUrl || p.dataUrl;
                    return (
                      <div key={p.id} className={styles.photoCard}>
                        <span className={`${styles.photoSourceBadge} ${p.source === "gallery" ? styles.gallery : ""}`}>
                          {p.source === "camera" ? "Camera" : "Gallery / File"}
                        </span>
                        {imgSrc ? (
                          <div
                            className={styles.thumbnailWrapper}
                            onClick={() => setPreviewModalPhoto(p)}
                            title="Tap to preview image in full size"
                          >
                            <img
                              src={imgSrc}
                              alt={p.name || "Dispatch photo"}
                              className={styles.docThumbnail}
                              onError={(e) => {
                                if (p.dataUrl && (e.currentTarget as HTMLImageElement).src !== p.dataUrl) {
                                  (e.currentTarget as HTMLImageElement).src = p.dataUrl;
                                }
                              }}
                            />
                            <div className={styles.thumbnailZoomHint}>
                              <Eye size={14} />
                            </div>
                          </div>
                        ) : isPdf ? (
                          <div className={styles.pdfIconBadge}>PDF</div>
                        ) : (
                          <div className={styles.pdfIconBadge}>FILE</div>
                        )}
                        <div className={styles.docDetails}>
                          <div className={styles.docFileName} title={p.name}>
                            {p.name || "Dispatch Attachment"}
                          </div>
                          <div className={styles.docFileSize}>
                            {p.size
                              ? p.size > 1024 * 1024
                                ? `${(p.size / (1024 * 1024)).toFixed(2)} MB`
                                : `${(p.size / 1024).toFixed(1)} KB`
                              : "Saved in Draft"}
                          </div>
                        </div>
                        <div className={styles.photoCardActions}>
                          {imgSrc && (
                            <button
                              type="button"
                              className={styles.docViewBtn}
                              onClick={() => setPreviewModalPhoto(p)}
                              title="View full preview"
                            >
                              <Eye size={13} />
                              <span>View</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className={styles.docRemoveBtn}
                            onClick={() => removePhoto(p.id)}
                            title="Remove attachment"
                          >
                            <Trash2 size={13} />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className={styles.docPlaceholder}>
                No document attached yet. Tap &ldquo;Take Camera Photo&rdquo; or &ldquo;Select from Gallery / PDF&rdquo; to attach proof.
              </div>
            )}
          </div>

        </div>

        {/* ── Submit ── */}
        <div className={styles.submitRow}>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={
              isSubmitting ||
              selectedWorkOrders.length === 0 ||
              !invoiceNumber.trim() ||
              !challanNumber.trim() ||
              !totalWeight || Number(totalWeight) <= 0 ||
              !vehicleNumber.trim() ||
              !driverName.trim() ||
              !expectedDeliveryDate ||
              Object.keys(fieldErrors).length > 0 ||
              Boolean(fileError)
            }
            style={
              (isSubmitting ||
              selectedWorkOrders.length === 0 ||
              !invoiceNumber.trim() ||
              !challanNumber.trim() ||
              !totalWeight || Number(totalWeight) <= 0 ||
              !vehicleNumber.trim() ||
              !driverName.trim() ||
              !expectedDeliveryDate ||
              Object.keys(fieldErrors).length > 0 ||
              Boolean(fileError))
                ? { opacity: 0.5, cursor: "not-allowed" }
                : {}
            }
            className={styles.submitBtn}
          >
            {isSubmitting ? (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <Truck style={{ animation: "spin 1s linear infinite", width: 16, height: 16 }} />
                <span>Booking Dispatch Consignment...</span>
              </span>
            ) : (
              "Book Dispatch Consignment"
            )}
          </button>
        </div>
      </div>

      {/* ── Fullscreen Image Preview Lightbox Modal ── */}
      {previewModalPhoto && (
        <div
          className={styles.previewModalOverlay}
          onClick={() => setPreviewModalPhoto(null)}
          role="dialog"
          aria-modal="true"
        >
          <div className={styles.previewModalContent} onClick={(e) => e.stopPropagation()}>
            <div className={styles.previewModalHeader}>
              <div className={styles.previewModalTitle}>
                <span
                  className={`${styles.photoSourceBadge} ${previewModalPhoto.source === "gallery" ? styles.gallery : ""}`}
                  style={{ position: "static", marginRight: 8, display: "inline-block" }}
                >
                  {previewModalPhoto.source === "camera" ? "Camera Photo" : "Gallery / File"}
                </span>
                <span className={styles.previewModalFileName}>{previewModalPhoto.name}</span>
              </div>
              <button
                type="button"
                className={styles.previewModalCloseBtn}
                onClick={() => setPreviewModalPhoto(null)}
                title="Close Preview"
              >
                <X size={20} />
              </button>
            </div>
            <div className={styles.previewModalBody}>
              {previewModalPhoto.previewUrl || previewModalPhoto.dataUrl ? (
                <img
                  src={previewModalPhoto.previewUrl || previewModalPhoto.dataUrl}
                  alt={previewModalPhoto.name}
                  className={styles.previewModalImage}
                />
              ) : (
                <div className={styles.previewModalPdfPlaceholder}>
                  Document: {previewModalPhoto.name}
                </div>
              )}
            </div>
            <div className={styles.previewModalFooter}>
              <span>
                {previewModalPhoto.size
                  ? previewModalPhoto.size > 1024 * 1024
                    ? `${(previewModalPhoto.size / (1024 * 1024)).toFixed(2)} MB`
                    : `${(previewModalPhoto.size / 1024).toFixed(1)} KB`
                  : "Saved"}
              </span>
              <button
                type="button"
                className={styles.previewModalDoneBtn}
                onClick={() => setPreviewModalPhoto(null)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Live In-App Camera Viewfinder Modal ── */}
      {isLiveCameraOpen && (
        <div className={styles.liveCameraOverlay}>
          <div className={styles.liveCameraCard}>
            <div className={styles.liveCameraHeader}>
              <div className={styles.liveCameraTitle}>
                <Camera size={18} />
                <span>Live Camera Viewfinder</span>
              </div>
              <button
                type="button"
                className={styles.previewModalCloseBtn}
                onClick={stopLiveCamera}
                title="Close Camera"
              >
                <X size={20} />
              </button>
            </div>
            <div className={styles.liveCameraViewfinder}>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={styles.liveCameraVideo}
              />
              <div className={styles.liveCameraReticle} />
            </div>
            <div className={styles.liveCameraControls}>
              <button
                type="button"
                className={styles.systemCameraFallbackBtn}
                onClick={() => {
                  stopLiveCamera();
                  if (cameraInputRef.current) {
                    cameraInputRef.current.value = "";
                    cameraInputRef.current.click();
                  }
                }}
              >
                Use System Camera
              </button>
              <button
                type="button"
                className={styles.captureSnapBtn}
                onClick={captureLivePhoto}
                title="Snap Photo"
              >
                <div className={styles.captureInnerCircle} />
              </button>
              <button
                type="button"
                className={styles.cancelCameraBtn}
                onClick={stopLiveCamera}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

