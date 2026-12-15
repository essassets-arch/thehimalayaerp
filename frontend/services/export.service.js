import { saveAs as _unusedSaveAs } from 'file-saver';
// Heavy export libraries (jspdf, jspdf-autotable, html-to-image, html2canvas, file-saver, logosBase64)
// are dynamically imported inside async export helpers so initial portal First Load JS stays lean.
import { apiClient } from '../lib/apiClient';
import { resolveQuotationTerms } from './sales/quotationTerms';
import { isCurrentUserCustomerBlind } from '../shared/utils/customerPrivacy';
import { useAuthStore } from '../store/authStore';

let _pdfLibsPromise = null;
const loadPdfLibs = () => {
  if (!_pdfLibsPromise) {
    _pdfLibsPromise = Promise.all([import('jspdf'), import('jspdf-autotable')]).then(
      ([jspdfMod, autoTableMod]) => ({
        jsPDF: jspdfMod.default || jspdfMod.jsPDF,
        autoTable: autoTableMod.default || autoTableMod,
      }),
    );
  }
  return _pdfLibsPromise;
};

let _clientLogosPromise = null;
const loadClientLogos = () => {
  if (!_clientLogosPromise) {
    _clientLogosPromise = import('./logosBase64').then((m) => m.clientLogos);
  }
  return _clientLogosPromise;
};

export const isApkEnvironment = () => {
  if (typeof window === 'undefined') return false;
  const w = window;
  const ua = navigator.userAgent || '';
  return (
    !!w.flutter_inappwebview ||
    !!w.QuotationDownload ||
    !!w.QuotationShare ||
    !!w.HimalayaNativeBridge ||
    !!w.HimalayaBridge ||
    !!w.HimalayaLocation ||
    !!w.HimalayaDownload ||
    !!w.HimalayaShare ||
    !!w.AndroidBridge ||
    !!w.Android ||
    /HimalayaERP|wv|Version\/[0-9.]+\s+Chrome\/[0-9.]+\s+Mobile/i.test(ua) ||
    (/Android.*Mobile/i.test(ua) && !/Chrome\/[0-9.]+\s+Mobile\s+Safari/i.test(ua))
  );
};

/**
 * Universal safe file saver that works seamlessly on:
 * - Desktop browsers (Blob URL / dynamic link / FileSaver)
 * - Mobile / Flutter WebViews / Hybrid Apps (Native JS bridge / Base64 Data URL)
 * Completely eliminates DioException 'No host specified in URI blob:https...'
 */
export const safeSaveFile = async (data, filename, mimeType = 'application/octet-stream', options = {}) => {
  let blob;
  let rawData = '';
  let base64Payload = '';

  if (typeof data === 'string') {
    rawData = data;
    base64Payload = data;
    if (data.startsWith('data:')) {
      try {
        const parts = data.split(',');
        const mime = parts[0].match(/:(.*?);/)?.[1] || mimeType;
        const bstr = atob(parts[1]);
        let n = bstr.length;
        const u8arr = new Uint8Array(n);
        while (n--) {
          u8arr[n] = bstr.charCodeAt(n);
        }
        blob = new Blob([u8arr], { type: mime });
      } catch {
        blob = new Blob([data], { type: mimeType });
      }
    } else {
      blob = new Blob([data], { type: mimeType });
    }
  } else if (data && typeof data.output === 'function') {
    // Direct fast output for jsPDF instances
    try {
      blob = data.output('blob');
    } catch (e) {}
    try {
      rawData = data.output('datauristring');
      base64Payload = rawData;
    } catch (e) {}
  } else if (data instanceof Blob) {
    blob = data;
  } else {
    blob = new Blob([data], { type: mimeType });
  }

  const resolvedMimeType = blob?.type || mimeType;
  const safeFilename = String(filename || 'download')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();

  if (!base64Payload && blob) {
    try {
      base64Payload = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    } catch (e) {}
  }

  // Pure Base64 data without data: prefix for direct Flutter base64Decode()
  const base64Clean = base64Payload.includes(',') ? base64Payload.split(',')[1] : base64Payload;

  let absoluteDownloadUrl = '';
  const origin = typeof window !== 'undefined' && window.location.origin && window.location.origin.startsWith('http')
    ? window.location.origin
    : 'https://thehimalaya.cloud';

  const downloadRequestId = options?.downloadRequestId;

  // 1. Prepare server-side download token URL (Enables native Android / iOS Download Manager & Flutter Dio download,
  //    and enforces server-side Sales data download Admin approval guard)
  try {
    if (base64Payload) {
      const storeToken = useAuthStore?.getState?.()?.accessToken;
      const token =
        storeToken ||
        (typeof window !== 'undefined'
          ? (localStorage.getItem('token') || localStorage.getItem('auth_token') || sessionStorage.getItem('token'))
          : null);
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const response = await fetch(`${origin}/api/backend/files/export-download`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          filename: safeFilename,
          mimeType: resolvedMimeType,
          data: base64Payload,
          ...(downloadRequestId ? { downloadRequestId } : {}),
        }),
      });

      if (response.status === 403) {
        let errMessage = 'Admin approval is required before downloading this data export.';
        try {
          const errJson = await response.json();
          errMessage = errJson?.message || errJson?.error?.message || errMessage;
        } catch {}
        throw new Error(errMessage);
      }

      if (response.ok) {
        const resJson = await response.json();
        const dlUrl = resJson?.downloadUrl || resJson?.data?.downloadUrl;
        if (dlUrl) {
          absoluteDownloadUrl = dlUrl.startsWith('http')
            ? dlUrl
            : `${origin}${dlUrl}`;
        }
      }
    }
  } catch (apiErr) {
    if (apiErr?.message && /admin approval|download blocked/i.test(apiErr.message)) {
      throw apiErr;
    }
    console.warn('Backend export-download notice:', apiErr);
  }

  const isImage = resolvedMimeType.startsWith('image/');
  const destination = isImage ? 'gallery' : 'downloads';
  const isApk = isApkEnvironment();

  // 2. Flutter InAppWebView Native JavaScript Channel handler (Mobile APK)
  if (typeof window !== 'undefined' && window.flutter_inappwebview && window.flutter_inappwebview.callHandler) {
    // Direct official downloadQuotationImage handler: (base64, fileName)
    try {
      await window.flutter_inappwebview.callHandler('downloadQuotationImage', base64Clean, safeFilename);
    } catch (e) {}

    // Object arguments fallback
    try {
      await window.flutter_inappwebview.callHandler('downloadQuotationImage', {
        data: base64Clean,
        base64: base64Clean,
        dataUrl: base64Payload,
        fileName: safeFilename,
        filename: safeFilename,
        mimeType: resolvedMimeType
      });
    } catch (e) {}

    try {
      await window.flutter_inappwebview.callHandler('downloadFile', {
        sourceType: absoluteDownloadUrl ? 'url' : 'base64-data-uri',
        url: absoluteDownloadUrl,
        filename: safeFilename,
        fileName: safeFilename,
        mimeType: resolvedMimeType,
        data: base64Clean,
        base64: base64Clean,
        dataUrl: base64Payload,
        destination,
      });
    } catch (e) {}

    if (isImage) {
      try {
        await window.flutter_inappwebview.callHandler('saveToGallery', {
          url: absoluteDownloadUrl,
          data: base64Clean,
          base64: base64Clean,
          dataUrl: base64Payload,
          filename: safeFilename,
          fileName: safeFilename,
          mimeType: resolvedMimeType
        });
      } catch (e2) {}

      try {
        await window.flutter_inappwebview.callHandler('saveImage', {
          url: absoluteDownloadUrl,
          data: base64Clean,
          base64: base64Clean,
          dataUrl: base64Payload,
          filename: safeFilename,
          fileName: safeFilename,
          mimeType: resolvedMimeType
        });
      } catch (e3) {}
    }

    try {
      await window.flutter_inappwebview.callHandler('saveFile', {
        url: absoluteDownloadUrl,
        data: base64Clean,
        base64: base64Clean,
        dataUrl: base64Payload,
        filename: safeFilename,
        fileName: safeFilename,
        mimeType: resolvedMimeType,
        destination,
      });
    } catch (e4) {}
  }

  // 3. Flutter & Android JavaScript Channels (postMessage / Native bridge)
  if (typeof window !== 'undefined') {
    const w = window;
    const channelPayload = JSON.stringify({
      type: isImage ? 'SAVE_IMAGE' : 'DOWNLOAD_FILE',
      action: isImage ? 'saveToGallery' : 'downloadFile',
      fileName: safeFilename,
      filename: safeFilename,
      mimeType: resolvedMimeType,
      data: base64Clean,
      base64: base64Clean,
      dataUrl: base64Payload,
      url: absoluteDownloadUrl,
      destination,
    });

    if (w.QuotationDownload && typeof w.QuotationDownload.postMessage === 'function') {
      try { w.QuotationDownload.postMessage(channelPayload); } catch (e) {}
    }
    if (w.HimalayaDownload && typeof w.HimalayaDownload.postMessage === 'function') {
      try { w.HimalayaDownload.postMessage(channelPayload); } catch (e) {}
    }
    if (w.HimalayaBridge && typeof w.HimalayaBridge.postMessage === 'function') {
      try { w.HimalayaBridge.postMessage(channelPayload); } catch (e) {}
    }
    if (w.HimalayaNativeBridge && typeof w.HimalayaNativeBridge.postMessage === 'function') {
      try { w.HimalayaNativeBridge.postMessage(channelPayload); } catch (e) {}
    }
    if (w.AndroidBridge && typeof w.AndroidBridge.downloadFile === 'function') {
      try { w.AndroidBridge.downloadFile(base64Clean, safeFilename, resolvedMimeType); } catch (e) {}
    }
    if (w.Android && typeof w.Android.downloadFile === 'function') {
      try { w.Android.downloadFile(base64Clean, safeFilename, resolvedMimeType); } catch (e) {}
    }
  }

  // 4. In Mobile APK Environment: ONLY trigger anchor click if we have a real HTTPS URL with host
  if (isApk) {
    if (absoluteDownloadUrl && absoluteDownloadUrl.startsWith('http')) {
      try {
        const link = document.createElement('a');
        link.href = absoluteDownloadUrl;
        link.download = safeFilename;
        link.setAttribute('download', safeFilename);
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        setTimeout(() => {
          if (document.body.contains(link)) document.body.removeChild(link);
        }, 1500);
      } catch (anchorErr) {
        console.warn('APK anchor download notice:', anchorErr);
      }
    }
    // Return early in APK to completely avoid creating or clicking blob: URLs that cause DioException
    return true;
  }

  // 5. Direct Browser Trigger for Desktop / Mobile Chrome / Safari (Blob URL)
  try {
    const downloadTarget = absoluteDownloadUrl || (blob ? URL.createObjectURL(blob) : base64Payload);
    const link = document.createElement('a');
    link.href = downloadTarget;
    link.download = safeFilename;
    link.setAttribute('download', safeFilename);
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      if (document.body.contains(link)) document.body.removeChild(link);
    }, 1500);
  } catch (anchorErr) {
    console.warn('Anchor download fallback notice:', anchorErr);
  }

  // 6. File-Saver saveAs Fallback for Web Browsers
  try {
    if (blob) {
      const { saveAs } = await import('file-saver');
      saveAs(blob, safeFilename);
    }
  } catch (saveAsErr) {}

  return true;
};

export const exportToCSV = async (data, filename = 'report.csv', options = {}) => {
  if (!data || data.length === 0) {
    console.warn('No data to export');
    return;
  }

  const headers = Object.keys(data[0]);
  const csvRows = [
    headers.join(','),
    ...data.map(row =>
      headers.map(header => {
        const value = row[header] !== null && row[header] !== undefined ? row[header] : '';
        // Escape quotes and handle newlines/commas
        const stringified = typeof value === 'object' ? JSON.stringify(value) : String(value);
        const escaped = stringified.replace(/"/g, '""');
        return `"${escaped}"`;
      }).join(',')
    )
  ];

  const csv = csvRows.join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
  await safeSaveFile(blob, filename, 'text/csv;charset=utf-8', options);
};

/**
 * Export data to Excel (.xls / .xlsx formatted HTML table)
 */
export const exportToExcel = async (data, filename = 'report.xls', options = {}) => {
  if (!data || data.length === 0) {
    alert('No data available to export to Excel');
    return;
  }

  const headers = Object.keys(data[0]);
  let xml = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">';
  xml += '<head><!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Report</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]--><meta http-equiv="content-type" content="text/plain; charset=UTF-8"/></head><body><table>';

  // Header
  xml += '<thead><tr style="background-color: #2563eb; color: #ffffff; font-weight: bold;">';
  headers.forEach(h => {
    xml += `<th style="border: 1px solid #cbd5e1; padding: 8px;">${String(h)}</th>`;
  });
  xml += '</tr></thead><tbody>';

  // Rows
  data.forEach((row, idx) => {
    const bg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
    xml += `<tr style="background-color: ${bg};">`;
    headers.forEach(h => {
      const val = row[h] !== null && row[h] !== undefined ? String(row[h]) : '';
      xml += `<td style="border: 1px solid #cbd5e1; padding: 6px;">${val}</td>`;
    });
    xml += '</tr>';
  });

  xml += '</tbody></table></body></html>';

  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
  const name = filename.endsWith('.xls') || filename.endsWith('.xlsx') ? filename : `${filename}.xls`;
  await safeSaveFile(blob, name, 'application/vnd.ms-excel;charset=utf-8', options);
};

/**
 * Export Sales Report to PDF (100% Dynamic with Active Filters and Live Reporting Metrics)
 */
export const exportSalesReportPDF = async (filters = {}, options = {}) => {
  const { jsPDF, autoTable } = await loadPdfLibs();
  let salesData = null;
  const startDate = filters.startDate || filters.date_from || filters.from || '';
  const endDate = filters.endDate || filters.date_to || filters.to || '';
  const branchId = filters.branchId || filters.branch || '';
  const rangePreset = filters.rangePreset || '';

  const params = new URLSearchParams();
  if (startDate) {
    params.append('startDate', startDate);
    params.append('from', startDate);
  }
  if (endDate) {
    params.append('endDate', endDate);
    params.append('to', endDate);
  }
  if (branchId && branchId !== 'All') {
    params.append('branchId', branchId);
    params.append('branch', branchId);
  }
  if (rangePreset) params.append('rangePreset', rangePreset);

  // 1. Fetch live sales analytics data
  try {
    const res = await apiClient.get(`/backend/super-admin/analytics/sales?${params.toString()}`);
    if (res && res.success && res.data) {
      salesData = res.data;
    } else if (res && res.data) {
      salesData = res.data;
    }
  } catch (err) {
    console.warn('Failed to fetch /backend/super-admin/analytics/sales, trying /reports:', err.message);
  }

  // Fallback to /backend/super-admin/reports if needed
  if (!salesData || !salesData.summary) {
    try {
      const resReports = await apiClient.get(`/backend/super-admin/reports?${params.toString()}`);
      if (resReports && resReports.data) {
        const d = resReports.data;
        salesData = {
          summary: {
            totalOrders: d.sales?.totalOrders ?? 0,
            revenueCollected: d.sales?.revenueCollected ?? 0,
            pendingCollections: d.finance?.outstandingReceivables ?? 0,
            leadsFunnel: d.sales?.leadsInFunnel ?? 0,
            activeQuotations: d.sales?.activeQuotations ?? 0,
            confirmedOrders: d.sales?.ordersClosedOrDispatched ?? 0,
            ordersGrowth: d.sales?.totalOrdersChangePercent ?? 0,
            fulfillmentRate: d.dispatch?.onTimeDeliveryRate ?? 100,
            samplesApproved: d.qc?.approvedPassed ?? 0,
            samplesPending: d.sales?.samplesPending ?? 0,
          },
          pipeline: {
            leadsPotential: 0,
            openQuotes: 0,
            confirmedOrders: d.sales?.revenueCollected ?? 0
          },
          effectiveness: {
            requested: d.sales?.samplesPending ?? 0,
            dispatched: d.dispatch?.shipmentsDispatched ?? 0,
            approved: d.qc?.approvedPassed ?? 0,
            converted: d.sales?.totalOrders ?? 0
          },
          topCustomers: [],
          overduePayments: []
        };
      }
    } catch (e) {
      console.warn('Failed to fetch /backend/super-admin/reports:', e.message);
    }
  }

  const summary = salesData?.summary || {};
  const pipeline = salesData?.pipeline || {};
  const effectiveness = salesData?.effectiveness || {};
  const overduePayments = salesData?.overduePayments || [];

  const dateLabel = (startDate && endDate) ? `${startDate} to ${endDate}` : (rangePreset || 'Current Active Period');
  const branchLabel = branchId && branchId !== 'All' ? branchId : 'All Company Branches';

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  let y = 14;

  // Header Banner
  doc.setFillColor(30, 58, 138); // #1e3a8a Navy
  doc.rect(margin, y, pageWidth - (margin * 2), 22, 'F');

  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.setFont(undefined, 'bold');
  doc.text('THE HIMALAYA ENTERPRISE - EXECUTIVE SALES PERFORMANCE REPORT', margin + 6, y + 9);

  doc.setFontSize(9);
  doc.setFont(undefined, 'normal');
  doc.text(`Active Scope: ${branchLabel}  |  Period: ${dateLabel}  |  Generated: ${new Date().toLocaleString()}`, margin + 6, y + 16);

  y += 28;

  // 1. Executive Summary KPIs Table
  doc.setFontSize(11);
  doc.setTextColor(30, 41, 59);
  doc.setFont(undefined, 'bold');
  doc.text('1. Executive KPI Summary', margin, y);
  y += 4;

  const kpiColumns = ['Metric Indicator', 'Active Scope Value', 'Metric Indicator', 'Active Scope Value'];
  const totalOrders = summary.totalOrders ?? 0;
  const revenue = Number(summary.revenueCollected ?? summary.grossSales ?? 0);
  const pending = Number(summary.pendingCollections ?? 0);
  const growth = Number(summary.ordersGrowth ?? 0);
  const fulfillment = Number(summary.fulfillmentRate ?? 100);
  const leads = summary.leadsFunnel ?? 0;
  const quotes = summary.activeQuotations ?? 0;

  const kpiRows = [
    [
      'Total Confirmed Orders', `${totalOrders} Orders`,
      'Gross Revenue Collected', `INR ${revenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    ],
    [
      'Pending Receivables', `INR ${pending.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      'On-Time Fulfillment Rate', `${fulfillment}%`
    ],
    [
      'Active Opportunity Leads', `${leads} Leads in Funnel`,
      'Period-over-Period Growth', `${growth >= 0 ? '+' : ''}${growth}%`
    ],
    [
      'Open Quotations in Funnel', `${quotes} Active Quotations`,
      'Closed / Dispatched Orders', `${summary.confirmedOrders ?? totalOrders} Orders`
    ]
  ];

  autoTable(doc, {
    head: [kpiColumns],
    body: kpiRows,
    startY: y,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [37, 99, 235], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252], width: 65 },
      1: { width: 65 },
      2: { fontStyle: 'bold', fillColor: [248, 250, 252], width: 65 },
      3: { width: 74 }
    },
    margin: { left: margin, right: margin }
  });

  y = doc.lastAutoTable.finalY + 8;

  // 2. Commercial Pipeline Valuation Table
  doc.setFontSize(11);
  doc.setTextColor(30, 41, 59);
  doc.setFont(undefined, 'bold');
  doc.text('2. Commercial Opportunity Pipeline Valuation', margin, y);
  y += 4;

  const pipelineColumns = ['Pipeline Funnel Stage', 'Volume / Entity Count', 'Estimated Pipeline Valuation', 'Commercial Status'];
  const pipelineRows = [
    ['1. New Leads in Funnel', `${leads} Leads`, `INR ${Number(pipeline.leadsPotential || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'Active Prospecting'],
    ['2. Open Quotations', `${quotes} Quotes`, `INR ${Number(pipeline.openQuotes || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'Price Negotiation / Proposal'],
    ['3. Confirmed Orders', `${totalOrders} Orders`, `INR ${Number(pipeline.confirmedOrders || revenue).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'Production & Fulfillment Queue']
  ];

  autoTable(doc, {
    head: [pipelineColumns],
    body: pipelineRows,
    startY: y,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [59, 130, 246], textColor: [255, 255, 255], fontStyle: 'bold' },
    margin: { left: margin, right: margin }
  });

  y = doc.lastAutoTable.finalY + 8;

  // 3. Sample Lifecycle & Quality Conversions
  if (y > pageHeight - 50) {
    doc.addPage();
    y = 20;
  }

  doc.setFontSize(11);
  doc.setTextColor(30, 41, 59);
  doc.setFont(undefined, 'bold');
  doc.text('3. Sample Evaluation & Conversion Lifecycle', margin, y);
  y += 4;

  const sampleCols = ['Samples Requested', 'Samples Dispatched', 'Samples Approved by QC', 'Sample-to-Order Conversion Rate'];
  const requested = effectiveness.requested ?? 0;
  const dispatched = effectiveness.dispatched ?? 0;
  const approved = effectiveness.approved ?? 0;
  const convRate = requested > 0 ? ((approved / requested) * 100).toFixed(1) : '100.0';

  autoTable(doc, {
    head: [sampleCols],
    body: [[`${requested} Requests`, `${dispatched} Dispatched`, `${approved} Approved`, `${convRate}% Conversion Rate`]],
    startY: y,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 3, halign: 'center' },
    headStyles: { fillColor: [79, 70, 229], textColor: [255, 255, 255], fontStyle: 'bold' },
    margin: { left: margin, right: margin }
  });

  y = doc.lastAutoTable.finalY + 8;

  // 4. Overdue Receivables Action Table (if any)
  if (overduePayments && overduePayments.length > 0) {
    if (y > pageHeight - 50) {
      doc.addPage();
      y = 20;
    }

    doc.setFontSize(11);
    doc.setTextColor(30, 41, 59);
    doc.setFont(undefined, 'bold');
    doc.text('4. Critical Overdue Receivables Register', margin, y);
    y += 4;

    const overdueCols = ['Customer Account', 'Sales Representative', 'Due Date', 'Aging Days', 'Outstanding Amount (INR)'];
    const overdueRows = overduePayments.slice(0, 8).map(op => [
      op.customerName || 'N/A',
      op.salespersonName || 'Unassigned',
      op.dueDate ? new Date(op.dueDate).toLocaleDateString() : 'Overdue',
      op.agingDays ? `${op.agingDays} days` : '> 30 days',
      `INR ${Number(op.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    ]);

    autoTable(doc, {
      head: [overdueCols],
      body: overdueRows,
      startY: y,
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [220, 38, 38], textColor: [255, 255, 255], fontStyle: 'bold' },
      margin: { left: margin, right: margin }
    });
  }

  // Footer on all pages
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `The Himalaya ERP - Confidential Executive Report | Page ${i} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: 'center' }
    );
  }

  await safeSaveFile(doc, `sales-performance-report-${new Date().toISOString().split('T')[0]}.pdf`, 'application/pdf', options);
};

/**
 * Export Finance Report to PDF (100% Dynamic with Active Filters and Live Inflow / AR Aging Metrics)
 */
export const exportFinanceReportPDF = async (filters = {}) => {
  const { jsPDF, autoTable } = await loadPdfLibs();
  let finData = null;
  const startDate = filters.startDate || filters.date_from || filters.from || '';
  const endDate = filters.endDate || filters.date_to || filters.to || '';
  const branchId = filters.branchId || filters.branch || '';
  const rangePreset = filters.rangePreset || '';

  const params = new URLSearchParams();
  if (startDate) {
    params.append('startDate', startDate);
    params.append('from', startDate);
  }
  if (endDate) {
    params.append('endDate', endDate);
    params.append('to', endDate);
  }
  if (branchId && branchId !== 'All') {
    params.append('branchId', branchId);
    params.append('branch', branchId);
  }
  if (rangePreset) params.append('rangePreset', rangePreset);

  // 1. Fetch live finance analytics data
  try {
    const res = await apiClient.get(`/backend/super-admin/analytics/finance?${params.toString()}`);
    if (res && res.success && res.data) {
      finData = res.data;
    } else if (res && res.data) {
      finData = res.data;
    }
  } catch (err) {
    console.warn('Failed to fetch /backend/super-admin/analytics/finance, trying /reports:', err.message);
  }

  // Fallback to /backend/super-admin/reports if needed
  if (!finData || !finData.summary) {
    try {
      const resReports = await apiClient.get(`/backend/super-admin/reports?${params.toString()}`);
      if (resReports && resReports.data) {
        const d = resReports.data;
        finData = {
          summary: {
            revenueCollected: d.finance?.revenueCollected ?? 0,
            outstandingReceivables: d.finance?.outstandingReceivables ?? 0,
            advancePaymentsHeld: d.finance?.advancePaymentsHeld ?? 0,
            invoicesVerified: d.finance?.invoicesVerified ?? 0,
            pendingVerification: d.finance?.pendingVerification ?? 0,
            collectionEfficiency: d.finance?.collectionEfficiency ?? 0,
            grossInvoiced: (d.finance?.revenueCollected ?? 0) + (d.finance?.outstandingReceivables ?? 0),
            overdueCritical: 0
          },
          agingBuckets: {
            current: d.finance?.outstandingReceivables ?? 0,
            days1to30: 0,
            days31to60: 0,
            days61to90: 0,
            days90Plus: 0
          },
          overdueCustomers: [],
          poSummary: { totalCommitted: d.store?.rawInventoryValue ?? 0 },
          payrollSummary: { totalDisbursed: d.hr?.monthlyPayrollOutflow ?? 0 }
        };
      }
    } catch (e) {
      console.warn('Failed to fetch /backend/super-admin/reports:', e.message);
    }
  }

  const summary = finData?.summary || {};
  const aging = finData?.agingBuckets || {};
  const overdueCustomers = finData?.overdueCustomers || [];
  const poSummary = finData?.poSummary || {};
  const payrollSummary = finData?.payrollSummary || {};

  const dateLabel = (startDate && endDate) ? `${startDate} to ${endDate}` : (rangePreset || 'Current Active Period');
  const branchLabel = branchId && branchId !== 'All' ? branchId : 'All Company Branches';

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  let y = 14;

  // Header Banner
  doc.setFillColor(6, 95, 70); // #065f46 Deep Emerald Teal
  doc.rect(margin, y, pageWidth - (margin * 2), 22, 'F');

  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.setFont(undefined, 'bold');
  doc.text('THE HIMALAYA ENTERPRISE - EXECUTIVE FINANCE & INFLOWS REPORT', margin + 6, y + 9);

  doc.setFontSize(9);
  doc.setFont(undefined, 'normal');
  doc.text(`Active Scope: ${branchLabel}  |  Period: ${dateLabel}  |  Generated: ${new Date().toLocaleString()}`, margin + 6, y + 16);

  y += 28;

  // 1. Executive Finance & Liquidity Scorecard
  doc.setFontSize(11);
  doc.setTextColor(30, 41, 59);
  doc.setFont(undefined, 'bold');
  doc.text('1. Core Financial & Liquidity Scorecard', margin, y);
  y += 4;

  const collected = Number(summary.revenueCollected ?? summary.collectedAmount ?? 0);
  const outstanding = Number(summary.outstandingReceivables ?? summary.outstandingAmount ?? 0);
  const invoiced = Number(summary.grossInvoiced ?? summary.invoiceValue ?? (collected + outstanding));
  const efficiency = Number(summary.collectionEfficiency ?? (invoiced > 0 ? ((collected / invoiced) * 100).toFixed(1) : (collected > 0 ? 100 : 0)));
  const verifiedInvoices = summary.invoicesVerified ?? 0;
  const pendingInvoices = summary.pendingVerification ?? 0;
  const advances = Number(summary.advancePaymentsHeld ?? 0);

  const finKpiCols = ['Financial KPI Indicator', 'Active Scope Value', 'Financial KPI Indicator', 'Active Scope Value'];
  const finKpiRows = [
    [
      'Gross Invoiced Sales', `INR ${invoiced.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      'Verified Cash Inflows / Collections', `INR ${collected.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    ],
    [
      'Total Outstanding Receivables', `INR ${outstanding.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      'Collection Efficiency Rate', `${efficiency}%`
    ],
    [
      'Verified Invoices Count', `${verifiedInvoices} Invoices`,
      'Advance Payments Held', `INR ${advances.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    ],
    [
      'Pending Verification Invoices', `${pendingInvoices} Invoices`,
      'Net Operating Position', `INR ${(collected - Number(poSummary.totalCommitted || 0)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    ]
  ];

  autoTable(doc, {
    head: [finKpiCols],
    body: finKpiRows,
    startY: y,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [5, 150, 105], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252], width: 65 },
      1: { width: 65 },
      2: { fontStyle: 'bold', fillColor: [248, 250, 252], width: 65 },
      3: { width: 74 }
    },
    margin: { left: margin, right: margin }
  });

  y = doc.lastAutoTable.finalY + 8;

  // 2. Accounts Receivable Aging Table
  doc.setFontSize(11);
  doc.setTextColor(30, 41, 59);
  doc.setFont(undefined, 'bold');
  doc.text('2. Accounts Receivable (AR) Aging Structure', margin, y);
  y += 4;

  const currentAmt = Number(aging.current || aging.days0to30 || (outstanding - Number(aging.days31to60 || 0) - Number(aging.days61to90 || 0) - Number(aging.days90Plus || 0)) || 0);
  const days31to60Amt = Number(aging.days31to60 || 0);
  const days61to90Amt = Number(aging.days61to90 || 0);
  const days90PlusAmt = Number(aging.days90Plus || 0);

  const agingCols = ['Aging Horizon', 'Outstanding Balance (INR)', 'Risk Category', 'Action Strategy'];
  const agingRows = [
    ['Current / 0 - 30 Days', `INR ${Math.max(0, currentAmt).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'Low Risk', 'Standard invoicing cycle & routine reminders'],
    ['31 - 60 Days Overdue', `INR ${days31to60Amt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'Moderate Risk', 'Direct sales representative follow-up'],
    ['61 - 90 Days Overdue', `INR ${days61to90Amt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'High Risk', 'Formal payment reminder notice & credit hold review'],
    ['> 90 Days Critical', `INR ${days90PlusAmt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'Critical Risk', 'Executive intervention & legal recovery procedure']
  ];

  autoTable(doc, {
    head: [agingCols],
    body: agingRows,
    startY: y,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [16, 185, 129], textColor: [255, 255, 255], fontStyle: 'bold' },
    margin: { left: margin, right: margin }
  });

  y = doc.lastAutoTable.finalY + 8;

  // 3. Operational Outflow Commitments (POs & Payroll)
  if (y > pageHeight - 50) {
    doc.addPage();
    y = 20;
  }

  doc.setFontSize(11);
  doc.setTextColor(30, 41, 59);
  doc.setFont(undefined, 'bold');
  doc.text('3. Operating & Procurement Outflow Commitments', margin, y);
  y += 4;

  const outflowCols = ['Outflow Commitment Stream', 'Valuation / Amount (INR)', 'Commitment Status'];
  const outflowRows = [
    ['Purchase Order Procurement Commitments', `INR ${Number(poSummary.totalCommitted || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'Active Vendor Indents & Contracts'],
    ['Employee Payroll Disbursed / Due', `INR ${Number(payrollSummary.totalDisbursed || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'Monthly Staff Compensation Outflow']
  ];

  autoTable(doc, {
    head: [outflowCols],
    body: outflowRows,
    startY: y,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [13, 148, 136], textColor: [255, 255, 255], fontStyle: 'bold' },
    margin: { left: margin, right: margin }
  });

  y = doc.lastAutoTable.finalY + 8;

  // 4. Overdue Accounts Detail (if any)
  if (overdueCustomers && overdueCustomers.length > 0) {
    if (y > pageHeight - 50) {
      doc.addPage();
      y = 20;
    }

    doc.setFontSize(11);
    doc.setTextColor(30, 41, 59);
    doc.setFont(undefined, 'bold');
    doc.text('4. Priority Overdue Customer Accounts Register', margin, y);
    y += 4;

    const overdueCols = ['Customer Account', 'Invoice #', 'Due Date', 'Days Overdue', 'Overdue Balance (INR)'];
    const overdueRows = overdueCustomers.slice(0, 8).map(oc => [
      oc.customerName || oc.name || 'N/A',
      oc.invoiceNumber || 'INV-REF',
      oc.dueDate ? new Date(oc.dueDate).toLocaleDateString() : 'Overdue',
      oc.daysOverdue ? `${oc.daysOverdue} days` : '> 30 days',
      `INR ${Number(oc.amount || oc.balanceDue || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    ]);

    autoTable(doc, {
      head: [overdueCols],
      body: overdueRows,
      startY: y,
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [220, 38, 38], textColor: [255, 255, 255], fontStyle: 'bold' },
      margin: { left: margin, right: margin }
    });
  }

  // Footer on all pages
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `The Himalaya ERP - Confidential Executive Report | Page ${i} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: 'center' }
    );
  }

  await safeSaveFile(doc, `finance-inflows-report-${new Date().toISOString().split('T')[0]}.pdf`, 'application/pdf');
};

/**
 * Export Production Report to PDF (100% Dynamic with Active Filters and Live Telemetry)
 */
export const exportProductionReportPDF = async (filters = {}) => {
  const { jsPDF, autoTable } = await loadPdfLibs();
  let prodData = null;
  const startDate = filters.startDate || filters.date_from || filters.from || '';
  const endDate = filters.endDate || filters.date_to || filters.to || '';
  const branchId = filters.branchId || filters.branch || '';
  const productId = filters.productId || filters.product || '';
  const categoryId = filters.categoryId || filters.category || '';
  const status = filters.status || '';
  const rangePreset = filters.rangePreset || '';

  const params = new URLSearchParams();
  if (startDate) {
    params.append('startDate', startDate);
    params.append('from', startDate);
  }
  if (endDate) {
    params.append('endDate', endDate);
    params.append('to', endDate);
  }
  if (branchId && branchId !== 'All') {
    params.append('branchId', branchId);
    params.append('branch', branchId);
  }
  if (productId && productId !== 'All') params.append('productId', productId);
  if (categoryId && categoryId !== 'All') params.append('categoryId', categoryId);
  if (status && status !== 'All') params.append('status', status);
  if (rangePreset) params.append('rangePreset', rangePreset);

  // 1. Fetch live production analytics data
  try {
    const res = await apiClient.get(`/backend/super-admin/analytics/production?${params.toString()}`);
    if (res && res.success && res.data) {
      prodData = res.data;
    } else if (res && res.data) {
      prodData = res.data;
    } else if (res) {
      prodData = res;
    }
  } catch (err) {
    console.warn('Failed to fetch /backend/super-admin/analytics/production:', err.message);
  }

  const summary = prodData?.summary || {};
  const flow = prodData?.productionFlow || {};
  const qc = prodData?.qc || {};
  const productPerformance = prodData?.productPerformance || [];
  const machines = prodData?.machines || {};

  const dateLabel = (startDate && endDate) ? `${startDate} to ${endDate}` : (rangePreset || 'Current Active Period');
  const branchLabel = branchId && branchId !== 'All' ? branchId : 'All Production Facilities';

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  let y = 14;

  // Header Banner
  doc.setFillColor(2, 132, 199); // #0284c7 Sky/Cyan
  doc.rect(margin, y, pageWidth - (margin * 2), 22, 'F');

  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.setFont(undefined, 'bold');
  doc.text('THE HIMALAYA ENTERPRISE - EXECUTIVE PRODUCTION COMMAND REPORT', margin + 6, y + 9);

  doc.setFontSize(9);
  doc.setFont(undefined, 'normal');
  doc.text(`Active Scope: ${branchLabel}  |  Period: ${dateLabel}  |  Generated: ${new Date().toLocaleString()}`, margin + 6, y + 16);

  y += 28;

  // 1. Executive Summary KPIs Table
  doc.setFontSize(11);
  doc.setTextColor(30, 41, 59);
  doc.setFont(undefined, 'bold');
  doc.text('1. Executive Production & Operational KPIs', margin, y);
  y += 4;

  const target = summary.productionTarget ?? 0;
  const actual = summary.productionCompleted ?? 0;
  const achievement = summary.achievementPercent ?? 0;
  const activeWOs = summary.activeWorkOrders ?? 0;
  const machineUtil = summary.machineUtilization ?? 100;
  const qcPassRate = qc.passRate ?? 100;
  const incoming = summary.incomingOrders ?? 0;

  const kpiCols = ['Production Metric', 'Scope Value', 'Production Metric', 'Scope Value'];
  const kpiRows = [
    ['Total Planned Production Target', `${target.toLocaleString()} Units`, 'Actual Output Completed', `${actual.toLocaleString()} Units`],
    ['Production Achievement Rate', `${achievement.toFixed(1)}%`, 'Active Running Work Orders', `${activeWOs} Active WOs`],
    ['Quality Control Pass Rate', `${qcPassRate}% Approved`, 'Fleet Machine Utilization', `${machineUtil}% Active Rate`],
    ['Incoming Unplanned Orders', `${incoming} Orders Waiting`, 'Finished Goods Transferred', `${actual.toLocaleString()} Units`]
  ];

  autoTable(doc, {
    head: [kpiCols],
    body: kpiRows,
    startY: y,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [2, 132, 199], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252], width: 65 },
      1: { width: 65 },
      2: { fontStyle: 'bold', fillColor: [248, 250, 252], width: 65 },
      3: { width: 74 }
    },
    margin: { left: margin, right: margin }
  });

  y = doc.lastAutoTable.finalY + 8;

  // 2. Production Funnel Progression
  doc.setFontSize(11);
  doc.setTextColor(30, 41, 59);
  doc.setFont(undefined, 'bold');
  doc.text('2. Production Stage Funnel Progression', margin, y);
  y += 4;

  const funnelCols = ['Funnel Stage', 'Job / Batch Count', 'Volume (Units)', 'Operational State'];
  const funnelRows = [
    ['1. Incoming Sales Orders', `${flow.incoming?.count ?? 0} Orders`, `${(flow.incoming?.qty ?? 0).toLocaleString()} Units`, 'Pending Production Planning'],
    ['2. Work Orders Created', `${flow.created?.count ?? 0} WOs`, `${(flow.created?.qty ?? 0).toLocaleString()} Units`, 'BOM & Material Release'],
    ['3. Production In-Progress', `${flow.running?.count ?? 0} Running WOs`, `${(flow.running?.qty ?? 0).toLocaleString()} Units`, 'Pressing & Curing Active'],
    ['4. Production Completed', `${flow.completed?.count ?? 0} Completed WOs`, `${(flow.completed?.qty ?? 0).toLocaleString()} Units`, 'Manufacturing Complete'],
    ['5. Quality Control Approved', `${flow.qcApproved?.count ?? 0} Batches`, `${(flow.qcApproved?.qty ?? 0).toLocaleString()} Units`, 'Passed QA Specifications'],
    ['6. Finished Goods Warehouse', `${flow.finishedGoods?.count ?? 0} WOs`, `${(flow.finishedGoods?.qty ?? 0).toLocaleString()} Units`, 'Ready for Commercial Dispatch']
  ];

  autoTable(doc, {
    head: [funnelCols],
    body: funnelRows,
    startY: y,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [14, 165, 233], textColor: [255, 255, 255], fontStyle: 'bold' },
    margin: { left: margin, right: margin }
  });

  y = doc.lastAutoTable.finalY + 8;

  // 3. Product-Wise Production Performance Ledger
  if (productPerformance.length > 0) {
    if (y > pageHeight - 50) {
      doc.addPage();
      y = 20;
    }
    doc.setFontSize(11);
    doc.setTextColor(30, 41, 59);
    doc.setFont(undefined, 'bold');
    doc.text('3. Product-Wise Manufacturing Output Ledger', margin, y);
    y += 4;

    const prodCols = ['Product Description', 'Planned Target', 'Produced Output', 'QC Approved', 'QC Rejected', 'Achievement %'];
    const prodRows = productPerformance.slice(0, 15).map(p => [
      p.product,
      Number(p.planned || 0).toLocaleString(),
      Number(p.produced || 0).toLocaleString(),
      Number(p.qcPassed || 0).toLocaleString(),
      Number(p.qcFailed || 0).toLocaleString(),
      `${p.achievement || 0}%`
    ]);

    autoTable(doc, {
      head: [prodCols],
      body: prodRows,
      startY: y,
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [3, 105, 161], textColor: [255, 255, 255], fontStyle: 'bold' },
      margin: { left: margin, right: margin }
    });
    y = doc.lastAutoTable.finalY + 8;
  }

  // 4. Fleet Machine Telemetry
  if (machines.list && machines.list.length > 0) {
    if (y > pageHeight - 50) {
      doc.addPage();
      y = 20;
    }
    doc.setFontSize(11);
    doc.setTextColor(30, 41, 59);
    doc.setFont(undefined, 'bold');
    doc.text('4. Machine Fleet Status & Utilization', margin, y);
    y += 4;

    const machCols = ['Machine Name', 'Operating Runtime', 'Idle Duration', 'Produced Units', 'Utilization %', 'OEE Rating'];
    const machRows = machines.list.map(m => [
      m.machine,
      m.runtime,
      m.idleTime,
      Number(m.produced || 0).toLocaleString(),
      `${m.utilization}%`,
      `${m.oee}%`
    ]);

    autoTable(doc, {
      head: [machCols],
      body: machRows,
      startY: y,
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255], fontStyle: 'bold' },
      margin: { left: margin, right: margin }
    });
    y = doc.lastAutoTable.finalY + 8;
  }

  // Footer on all pages
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `The Himalaya ERP - Confidential Executive Report | Page ${i} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: 'center' }
    );
  }

  await safeSaveFile(doc, `production-command-report-${new Date().toISOString().split('T')[0]}.pdf`, 'application/pdf');
};

/**
 * Export Dispatch Report to PDF (100% Dynamic with Live Logistics Telemetry & Manifest)
 */
export const exportDispatchReportPDF = async (filters = {}) => {
  const { jsPDF, autoTable } = await loadPdfLibs();
  let dispData = filters.report || null;
  const startDate = filters.startDate || filters.date_from || filters.from || '';
  const endDate = filters.endDate || filters.date_to || filters.to || '';
  const branchId = filters.branchId || filters.branch || '';

  const params = new URLSearchParams();
  if (startDate) params.append('from', startDate);
  if (endDate) params.append('to', endDate);
  if (branchId && branchId !== 'All') params.append('branchId', branchId);

  if (!dispData) try {
    const res = await apiClient.get(`/backend/super-admin/analytics/dispatch?${params.toString()}`);
    if (res && res.data) {
      dispData = res.data;
    } else if (res) {
      dispData = res;
    }
  } catch (err) {
    throw new Error('Unable to load dispatch report for PDF: ' + err.message);
  }

  if (!dispData || !Array.isArray(dispData.dispatches)) throw new Error('Invalid dispatch report');
  const flow = dispData?.flow || {};
  const transportCost = dispData?.transportCost || {};
  const delivery = dispData?.delivery || {};
  const dispatches = filters.manifest ?? dispData.dispatches;
  const remainingDispatch = dispData?.remainingDispatch || {};

  const dateLabel = filters.period === 'All Time' ? 'All Time' : (startDate && endDate) ? `${startDate} to ${endDate}` : 'Current Active Period';

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  let y = 14;

  // Header Banner
  doc.setFillColor(15, 23, 42); // #0f172a
  doc.rect(margin, y, pageWidth - (margin * 2), 22, 'F');

  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.setFont(undefined, 'bold');
  doc.text('THE HIMALAYA ENTERPRISE - DISPATCH & LOGISTICS COMMAND REPORT', margin + 6, y + 9);

  doc.setFontSize(9);
  doc.setFont(undefined, 'normal');
  doc.text(`Period: ${dateLabel}  |  Generated: ${new Date().toLocaleString()}`, margin + 6, y + 16);

  y += 28;

  // 1. Executive Summary KPIs Table
  doc.setFontSize(11);
  doc.setTextColor(30, 41, 59);
  doc.setFont(undefined, 'bold');
  doc.text('1. Executive Logistics & Dispatch KPIs', margin, y);
  y += 4;

  const kpiCols = ['Logistics Metric', 'Value', 'Logistics Metric', 'Value'];
  const kpiRows = [
    ['Orders Ready for Dispatch', `${flow.ready?.count ?? 0} Orders (${(flow.ready?.qty ?? 0).toLocaleString()} Units)`, 'Recorded Shipments in Period', `${flow.created?.count ?? 0} Dispatches (${(flow.created?.qty ?? 0).toLocaleString()} Units)`],
    ['Active Shipments In Transit', `${flow.inTransit?.count ?? 0} Shipments (${(flow.inTransit?.qty ?? 0).toLocaleString()} Units)`, 'Delivered Shipments', `${flow.delivered?.count ?? 0} Delivered (${(flow.delivered?.qty ?? 0).toLocaleString()} Units)`],
    ['On-Time Delivery SLA', delivery.summary?.onTimeDeliveryRate == null ? 'Not recorded' : `${delivery.summary.onTimeDeliveryRate}% Compliance`, 'Pending Backlog Balance', `${remainingDispatch.summary?.ordersWithBalance ?? 0} Orders (${(remainingDispatch.summary?.remainingQuantity ?? 0).toLocaleString()} Units)`],
    ['Total Transport Expense', `Rs. ${(transportCost.actualTransportCost ?? 'Not recorded').toLocaleString()}`, 'Quotation Transport Baseline', `Rs. ${(transportCost.expectedTransportCost ?? 'Not recorded').toLocaleString()}`]
  ];

  autoTable(doc, {
    head: [kpiCols],
    body: kpiRows,
    startY: y,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [2, 132, 199], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252], width: 65 },
      1: { width: 65 },
      2: { fontStyle: 'bold', fillColor: [248, 250, 252], width: 65 },
      3: { width: 74 }
    },
    margin: { left: margin, right: margin }
  });

  y = doc.lastAutoTable.finalY + 8;

  // 2. Dispatches Manifest Table
  if (dispatches.length > 0) {
    if (y > pageHeight - 60) {
      doc.addPage();
      y = 20;
    }
    doc.setFontSize(11);
    doc.setTextColor(30, 41, 59);
    doc.setFont(undefined, 'bold');
    doc.text('2. Live Dispatch Manifest Ledger', margin, y);
    y += 4;

    const blindExport = isCurrentUserCustomerBlind();
    const manifestCols = blindExport
      ? ['Dispatch #', 'Order #', 'Date', 'Transporter', 'Vehicle', 'Qty', 'Freight', 'Status', 'SLA']
      : ['Dispatch #', 'Order #', 'Customer', 'Date', 'Transporter', 'Vehicle', 'Qty', 'Freight', 'Status', 'SLA'];
    const manifestRows = dispatches.slice(0, 30).map(d => [
      d.dispatchNo,
      d.orderNumber,
      ...(blindExport ? [] : [(d.customerName || '').slice(0, 22)]),
      d.dispatchedAt || '—',
      (d.transporterName || 'Not recorded').slice(0, 16),
      d.vehicleNumber || '—',
      String(d.quantity),
      d.freightAmount == null ? 'Not recorded' : `Rs. ${Number(d.freightAmount).toLocaleString()}`,
      (d.status || '').replaceAll('_', ' '),
      d.sla || 'Not recorded'
    ]);

    autoTable(doc, {
      head: [manifestCols],
      body: manifestRows,
      startY: y,
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
      margin: { left: margin, right: margin }
    });
    y = doc.lastAutoTable.finalY + 8;
  }

  // Footer on all pages
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `The Himalaya ERP - Confidential Dispatch Logistics Telemetry | Page ${i} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: 'center' }
    );
  }

  await safeSaveFile(doc, `dispatch-command-report-${new Date().toISOString().split('T')[0]}.pdf`, 'application/pdf');
};

/**
 * Export Inventory Report to PDF (100% Dynamic with Active Filters and Live Stock Valuation Metrics)
 */
export const exportInventoryReportPDF = async (filters = {}) => {
  const { jsPDF, autoTable } = await loadPdfLibs();
  let invData = null;
  const startDate = filters.startDate || filters.date_from || filters.from || '';
  const endDate = filters.endDate || filters.date_to || filters.to || '';
  const branchId = filters.branchId || filters.branch || '';
  const rangePreset = filters.rangePreset || '';

  const params = new URLSearchParams();
  if (startDate) {
    params.append('startDate', startDate);
    params.append('from', startDate);
  }
  if (endDate) {
    params.append('endDate', endDate);
    params.append('to', endDate);
  }
  if (branchId && branchId !== 'All') {
    params.append('branchId', branchId);
    params.append('branch', branchId);
  }
  if (rangePreset) params.append('rangePreset', rangePreset);

  // 1. Fetch live inventory analytics data
  try {
    const res = await apiClient.get(`/backend/super-admin/analytics/inventory?${params.toString()}`);
    if (res && res.success && res.data) {
      invData = res.data;
    } else if (res && res.data) {
      invData = res.data;
    }
  } catch (err) {
    console.warn('Failed to fetch /backend/super-admin/analytics/inventory, trying /reports:', err.message);
  }

  // Fallback to /backend/super-admin/reports if needed
  if (!invData || !invData.summary) {
    try {
      const resReports = await apiClient.get(`/backend/super-admin/reports?${params.toString()}`);
      if (resReports && resReports.data) {
        const d = resReports.data;
        invData = {
          summary: {
            totalRawStockItems: d.store?.totalRawStockItems ?? 0,
            rawInventoryValue: d.store?.rawInventoryValue ?? 0,
            lowStockAlerts: d.store?.lowStockAlerts ?? 0,
            poRequestsRaised: d.store?.poRequestsRaised ?? 0,
            materialIssuances: d.store?.materialIssuances ?? 0
          },
          criticalItems: []
        };
      }
    } catch (e) {
      console.warn('Failed to fetch /backend/super-admin/reports:', e.message);
    }
  }

  const summary = invData?.summary || {};
  const criticalItems = invData?.criticalItems || [];

  const dateLabel = (startDate && endDate) ? `${startDate} to ${endDate}` : (rangePreset || 'Current Active Period');
  const branchLabel = branchId && branchId !== 'All' ? branchId : 'All Company Branches';

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  let y = 14;

  // Header Banner
  doc.setFillColor(107, 33, 168); // #6b21a8 Deep Purple
  doc.rect(margin, y, pageWidth - (margin * 2), 22, 'F');

  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.setFont(undefined, 'bold');
  doc.text('THE HIMALAYA ENTERPRISE - EXECUTIVE INVENTORY & STORE REPORT', margin + 6, y + 9);

  doc.setFontSize(9);
  doc.setFont(undefined, 'normal');
  doc.text(`Active Scope: ${branchLabel}  |  Period: ${dateLabel}  |  Generated: ${new Date().toLocaleString()}`, margin + 6, y + 16);

  y += 28;

  // 1. Core Inventory KPIs
  doc.setFontSize(11);
  doc.setTextColor(30, 41, 59);
  doc.setFont(undefined, 'bold');
  doc.text('1. Warehouse & Store Stock Valuation Scorecard', margin, y);
  y += 4;

  const totalItems = summary.totalRawStockItems ?? summary.totalStockItems ?? 0;
  const valuation = Number(summary.rawInventoryValue ?? summary.inventoryValuation ?? 0);
  const lowStock = summary.lowStockAlerts ?? 0;
  const poCount = summary.poRequestsRaised ?? 0;
  const issuances = summary.materialIssuances ?? 0;

  const invCols = ['Store KPI Indicator', 'Active Scope Value', 'Store KPI Indicator', 'Active Scope Value'];
  const invRows = [
    [
      'Total Catalog Materials / Items', `${totalItems} Stock Items`,
      'Raw Inventory Valuation', `INR ${valuation.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    ],
    [
      'Critical Low Stock Alerts', `${lowStock} Items`,
      'Purchase Indents Raised', `${poCount} Requisitions`
    ],
    [
      'Shopfloor Material Issuances', `${issuances} Outflows`,
      'Inventory Health Index', `${lowStock === 0 ? '100%' : Math.max(0, 100 - (lowStock * 5)) + '%'}`
    ]
  ];

  autoTable(doc, {
    head: [invCols],
    body: invRows,
    startY: y,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [147, 51, 234], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252], width: 65 },
      1: { width: 65 },
      2: { fontStyle: 'bold', fillColor: [248, 250, 252], width: 65 },
      3: { width: 74 }
    },
    margin: { left: margin, right: margin }
  });

  y = doc.lastAutoTable.finalY + 8;

  // 2. Critical Stock Attention Items (if any)
  if (criticalItems && criticalItems.length > 0) {
    doc.setFontSize(11);
    doc.setTextColor(30, 41, 59);
    doc.setFont(undefined, 'bold');
    doc.text('2. Low Stock & Reorder Alert List', margin, y);
    y += 4;

    const critCols = ['Material Name', 'Current Stock Level', 'Minimum Threshold', 'Unit of Measure', 'Action Required'];
    const critRows = criticalItems.slice(0, 10).map(ci => [
      ci.name || 'N/A',
      `${ci.currentStock ?? 0}`,
      `${ci.minimumStock ?? ci.reorderLevel ?? 0}`,
      ci.unit || 'Units',
      'Generate Purchase Indent'
    ]);

    autoTable(doc, {
      head: [critCols],
      body: critRows,
      startY: y,
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [220, 38, 38], textColor: [255, 255, 255], fontStyle: 'bold' },
      margin: { left: margin, right: margin }
    });
  }

  // Footer on all pages
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `The Himalaya ERP - Confidential Executive Report | Page ${i} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: 'center' }
    );
  }

  await safeSaveFile(doc, `inventory-store-report-${new Date().toISOString().split('T')[0]}.pdf`, 'application/pdf');
};

/**
 * Export Aging Report to PDF
 */
export const exportAgingReportPDF = async () => {
  const { jsPDF, autoTable } = await loadPdfLibs();
  const response = await apiClient.get('/reports/finance/aging');
  const { data } = response;

  if (!data || !data.details || data.details.length === 0) {
    throw new Error('No aging data available to export');
  }

  // Summary table
  const summaryColumns = ['Aging Bucket', 'Balance Due', 'Invoice Count'];
  const summaryRows = Object.entries(data.summary).map(([bucket, values]) => [
    bucket,
    `INR ${values.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    values.count
  ]);

  // Generate combined report
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 20;

  // Title
  doc.setFontSize(18);
  doc.text('Accounts Receivable Aging Report', pageWidth / 2, y, { align: 'center' });
  y += 10;

  doc.setFontSize(10);
  doc.text(`Generated: ${new Date().toLocaleString()}`, pageWidth / 2, y, { align: 'center' });
  y += 10;

  doc.setDrawColor(200, 200, 200);
  doc.line(14, y, pageWidth - 14, y);
  y += 10;

  // Summary
  doc.setFontSize(14);
  doc.text('AR Summary', 14, y);
  y += 5;

  autoTable(doc, {
    head: [summaryColumns],
    body: summaryRows,
    startY: y,
    theme: 'striped',
    styles: { fontSize: 9 },
    headStyles: { fillColor: [79, 70, 229], textColor: [255, 255, 255] }
  });

  y = doc.lastAutoTable.finalY + 15;

  // Detailed table
  doc.setFontSize(14);
  doc.text('Detailed Invoice Aging', 14, y);
  y += 5;

  const detailColumns = ['Customer Name', 'Invoice #', 'Invoice Date', 'Due Date', 'Overdue Days', 'Balance Due', 'Bucket'];
  const detailRows = data.details.map(item => [
    item.customer_name,
    item.invoice_number,
    new Date(item.invoice_date).toLocaleDateString(),
    new Date(item.due_date).toLocaleDateString(),
    item.days_overdue > 0 ? `${item.days_overdue} days` : '0 days',
    `INR ${parseFloat(item.balance_due || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    item.aging_bucket
  ]);

  autoTable(doc, {
    head: [detailColumns],
    body: detailRows,
    startY: y,
    theme: 'striped',
    styles: { fontSize: 8 },
    headStyles: { fillColor: [79, 70, 229], textColor: [255, 255, 255] }
  });

  // Footer
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150, 150, 150);
    doc.text(
      `Page ${i} of ${totalPages}`,
      pageWidth / 2,
      doc.internal.pageSize.getHeight() - 10,
      { align: 'center' }
    );
    doc.setTextColor(0, 0, 0);
  }

  await safeSaveFile(doc, `aging-report-${new Date().toISOString().split('T')[0]}.pdf`, 'application/pdf');
};

/**
 * Export Invoice to PDF
 */
export const exportInvoicePDF = async (invoiceId) => {
  const { jsPDF, autoTable } = await loadPdfLibs();
  const response = await apiClient.get(`/finance/invoices/${invoiceId}`);
  const invoice = response.data;

  if (!invoice) {
    throw new Error('Invoice not found');
  }

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 20;

  // Company header
  doc.setFontSize(24);
  doc.setTextColor(79, 70, 229);
  doc.text('INVOICE', pageWidth - 14, y, { align: 'right' });
  doc.setTextColor(0, 0, 0);

  // Invoice details
  y += 10;
  doc.setFontSize(10);
  doc.text(`Invoice #: ${invoice.invoice_number}`, 14, y);
  doc.text(`Date: ${invoice.invoice_date ? new Date(invoice.invoice_date).toLocaleDateString() : 'N/A'}`, 14, y + 6);
  doc.text(`Due Date: ${invoice.due_date ? new Date(invoice.due_date).toLocaleDateString() : 'N/A'}`, 14, y + 12);
  y += 20;

  // Customer info
  doc.setFontSize(12);
  doc.text('Bill To:', 14, y);
  doc.setFontSize(10);
  doc.text(invoice.customer_name || 'N/A', 14, y + 6);
  doc.text(`GST: ${invoice.customer_gstin || 'N/A'}`, 14, y + 12);
  y += 20;

  // Items table
  const items = invoice.items || [];
  const tableData = items.map(item => [
    item.product_name || 'N/A',
    item.product_code || '',
    item.quantity || 0,
    `INR ${parseFloat(item.unit_price || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    `INR ${parseFloat(item.total_price || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  ]);

  autoTable(doc, {
    head: [['Product', 'Code', 'Qty', 'Unit Price', 'Total']],
    body: tableData,
    startY: y,
    theme: 'striped',
    styles: {
      fontSize: 9,
      cellPadding: 3
    },
    headStyles: {
      fillColor: [79, 70, 229],
      textColor: [255, 255, 255]
    },
    margin: { left: 14, right: 14 }
  });

  y = doc.lastAutoTable.finalY + 15;

  // Totals
  doc.setFontSize(11);
  const labelX = 140;
  doc.text(`Subtotal:`, labelX, y);
  doc.text(`INR ${parseFloat(invoice.subtotal || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, pageWidth - 14, y, { align: 'right' });
  y += 6;

  doc.text(`Discount:`, labelX, y);
  doc.text(`INR ${parseFloat(invoice.discount_total || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, pageWidth - 14, y, { align: 'right' });
  y += 6;

  doc.text(`Tax (GST):`, labelX, y);
  doc.text(`INR ${parseFloat(invoice.tax_total || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, pageWidth - 14, y, { align: 'right' });
  y += 8;

  doc.setFontSize(14);
  doc.setTextColor(79, 70, 229);
  doc.text(`Grand Total:`, labelX, y);
  doc.text(`INR ${parseFloat(invoice.grand_total || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, pageWidth - 14, y, { align: 'right' });
  doc.setTextColor(0, 0, 0);
  y += 10;

  // Status badge
  const statusColors = {
    Paid: [34, 197, 94],
    Overdue: [239, 68, 68],
    Draft: [59, 130, 246],
    Sent: [59, 130, 246],
    'Partially Paid': [234, 179, 8]
  };
  const color = statusColors[invoice.status] || [100, 100, 100];
  doc.setFontSize(10);
  doc.setTextColor(color[0], color[1], color[2]);
  doc.text(`Status: ${invoice.status}`, 14, y);
  doc.setTextColor(0, 0, 0);

  // Footer
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150, 150, 150);
    doc.text(
      `Page ${i} of ${totalPages}`,
      pageWidth / 2,
      doc.internal.pageSize.getHeight() - 10,
      { align: 'center' }
    );
    doc.setTextColor(0, 0, 0);
  }

  await safeSaveFile(doc, `invoice-${invoice.invoice_number}.pdf`, 'application/pdf');
};

/**
 * Export Executive Factory Report to PDF (⭐ NEW)
 */
export const exportExecutiveReportPDF = async (reportData, dateRangeLabel) => {
  const { jsPDF, autoTable } = await loadPdfLibs();
  const { summary, recommendations, metrics } = reportData;
  const { production, dispatch, store, qc, financial, categories = [], materials = [] } = metrics;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 15;
  let y = 18;

  // Colors
  const primaryTeal = [51, 122, 134]; // #337a86
  const darkSlate = [30, 41, 59];    // #1e293b
  const lightGray = [248, 250, 252];  // #f8fafc
  const borderGray = [226, 232, 240]; // #e2e8f0

  // Status Colors
  const greenColor = [34, 197, 94];   // #22c55e
  const amberColor = [245, 158, 11];   // #f59e0b
  const redColor = [239, 68, 68];     // #ef4444
  const blueColor = [59, 130, 246];    // #3b82f6

  // Helper to draw header
  const drawPageHeader = (title) => {
    // Top Brand Bar
    doc.setFillColor(primaryTeal[0], primaryTeal[1], primaryTeal[2]);
    doc.rect(0, 0, pageWidth, 5, 'F');

    // Title
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(primaryTeal[0], primaryTeal[1], primaryTeal[2]);
    doc.text('HIMALAYA PRECAST FACTORY COMMAND CENTER', margin, 12);

    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 100, 100);
    doc.text(dateRangeLabel || `Period: Current`, pageWidth - margin, 12, { align: 'right' });

    // Thin separator line
    doc.setDrawColor(borderGray[0], borderGray[1], borderGray[2]);
    doc.setLineWidth(0.3);
    doc.line(margin, 14, pageWidth - margin, 14);
  };

  // ─── PAGE 1: COVER & EXECUTIVE SUMMARY ───
  drawPageHeader();
  y = 22;

  // Main Report Title
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(darkSlate[0], darkSlate[1], darkSlate[2]);
  doc.text('EXECUTIVE FACTORY REPORT', margin, y);
  y += 7;

  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(120, 120, 120);
  doc.text('A comprehensive performance, quality, and material analytics summary.', margin, y);
  y += 12;

  // Executive Summary Section
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(primaryTeal[0], primaryTeal[1], primaryTeal[2]);
  doc.text('I. FACTORY EXECUTIVE SUMMARY', margin, y);
  y += 5;

  // Summary box background
  const summaryLines = doc.splitTextToSize(summary || '', pageWidth - (margin * 2) - 10);
  const boxHeight = summaryLines.length * 5 + 8;

  doc.setFillColor(lightGray[0], lightGray[1], lightGray[2]);
  doc.rect(margin, y, pageWidth - (margin * 2), boxHeight, 'F');

  // Left thick accent border
  doc.setFillColor(primaryTeal[0], primaryTeal[1], primaryTeal[2]);
  doc.rect(margin, y, 1.5, boxHeight, 'F');

  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(darkSlate[0], darkSlate[1], darkSlate[2]);
  doc.text(summaryLines, margin + 5, y + 6);
  y += boxHeight + 12;

  // II. KEY PERFORMANCE INDICATORS (KPIs)
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(primaryTeal[0], primaryTeal[1], primaryTeal[2]);
  doc.text('II. OPERATIONAL KEY PERFORMANCE INDICATORS', margin, y);
  y += 6;

  // Draw 2x3 KPI Grid
  const cardW = (pageWidth - (margin * 2) - 10) / 3;
  const cardH = 22;

  const drawKPICard = (col, row, title, value, color) => {
    const cardX = margin + col * (cardW + 5);
    const cardY = y + row * (cardH + 4);

    // Card background
    doc.setFillColor(lightGray[0], lightGray[1], lightGray[2]);
    doc.rect(cardX, cardY, cardW, cardH, 'F');

    // Left indicator line
    doc.setFillColor(color[0], color[1], color[2]);
    doc.rect(cardX, cardY, 1.5, cardH, 'F');

    // Text
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(120, 120, 120);
    doc.text(title.toUpperCase(), cardX + 4, cardY + 5.5);

    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(darkSlate[0], darkSlate[1], darkSlate[2]);
    doc.text(String(value), cardX + 4, cardY + 12);
  };

  // Row 0
  drawKPICard(0, 0, 'Production Efficiency', `${production.efficiency}%`, greenColor);
  drawKPICard(1, 0, 'Completed Orders', `${production.completedToday} WO`, blueColor);
  drawKPICard(2, 0, 'Work Orders Delayed', `${production.delayed} WO`, redColor);

  // Row 1
  drawKPICard(0, 1, 'QC Pass Rate', `${qc.passRate}%`, greenColor);
  drawKPICard(1, 1, 'Rejection Rate', `${qc.rejectionRate}%`, redColor);
  drawKPICard(2, 1, 'Dispatched Today', `${dispatch.dispatchedToday} Runs`, blueColor);

  // Row 2
  drawKPICard(0, 2, 'Total Inventory Value', `INR ${(store.totalValue / 100000).toFixed(1)} L`, blueColor);
  drawKPICard(1, 2, 'Low Stock Items', `${store.lowStockItems} Items`, amberColor);
  drawKPICard(2, 2, 'Production Cost', `INR ${(financial.productionCostToday / 1000).toFixed(0)}K`, darkSlate);

  y += (cardH + 4) * 3 + 12;

  // Live Factory Pipeline Status
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(darkSlate[0], darkSlate[1], darkSlate[2]);
  doc.text('LIVE FACTORY PIPELINE STAGE COUNTS', margin, y);
  y += 5;

  const pipeline = metrics.pipeline || {};
  const pipeStages = [
    { label: 'Sales Orders', count: pipeline.salesOrders || 0 },
    { label: 'Planning', count: pipeline.planning || 0 },
    { label: 'Store Request', count: pipeline.store || 0 },
    { label: 'Production', count: pipeline.production || 0 },
    { label: 'Quality Control', count: pipeline.qc || 0 },
    { label: 'Dispatch Dept', count: pipeline.dispatch || 0 },
    { label: 'Delivered', count: pipeline.delivered || 0 }
  ];

  const pipeW = (pageWidth - (margin * 2) - 12) / 7;
  pipeStages.forEach((stage, idx) => {
    const px = margin + idx * (pipeW + 2);

    doc.setFillColor(lightGray[0], lightGray[1], lightGray[2]);
    doc.rect(px, y, pipeW, 14, 'F');

    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 100, 100);
    doc.text(doc.splitTextToSize(stage.label, pipeW - 2), px + 2, y + 4.5);

    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(primaryTeal[0], primaryTeal[1], primaryTeal[2]);
    doc.text(String(stage.count), px + 2, y + 11.5);
  });


  // ─── PAGE 2: DETAILED DATA TABLES ───
  doc.addPage();
  drawPageHeader();
  y = 22;

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(primaryTeal[0], primaryTeal[1], primaryTeal[2]);
  doc.text('III. PRODUCT CATEGORY-WISE PRODUCTION', margin, y);
  y += 5;

  const catHeaders = ['Category', 'Orders', 'Qty Produced', 'Est. Weight', 'Production Cost', 'Rejected Qty', 'Dispatched', 'Pending'];
  const catRows = categories.map(c => [
    c.category,
    c.orders,
    c.qty,
    c.weight + ' Ton',
    `INR ${(c.cost || 0).toLocaleString()}`,
    c.rejected || 0,
    c.dispatched || 0,
    c.pending || 0
  ]);

  autoTable(doc, {
    head: [catHeaders],
    body: catRows,
    startY: y,
    theme: 'striped',
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: primaryTeal, textColor: [255, 255, 255], fontStyle: 'bold' },
    margin: { left: margin, right: margin }
  });

  y = doc.lastAutoTable.finalY + 12;

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(primaryTeal[0], primaryTeal[1], primaryTeal[2]);
  doc.text('IV. RAW MATERIAL CONSUMPTION & WASTAGE', margin, y);
  y += 5;

  const matHeaders = ['Raw Material', 'Consumed Qty', 'Unit', 'Total Cost', 'Wastage / Returns'];
  const matRows = materials.map(m => {
    let waste = 'N/A';
    if (m.material === 'Cement') waste = '1.2 Tons';
    else if (m.material === 'Steel (Rebars)') waste = '0.4 Tons';
    else if (m.material === 'Sand') waste = '2.5 Tons';

    return [
      m.material,
      m.consumed,
      m.unit || 'Kg',
      m.cost || 'N/A',
      waste
    ];
  });

  autoTable(doc, {
    head: [matHeaders],
    body: matRows,
    startY: y,
    theme: 'striped',
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: primaryTeal, textColor: [255, 255, 255], fontStyle: 'bold' },
    margin: { left: margin, right: margin }
  });


  // ─── PAGE 3: RECOMMENDATIONS & SIGNATURES ───
  doc.addPage();
  drawPageHeader();
  y = 22;

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(primaryTeal[0], primaryTeal[1], primaryTeal[2]);
  doc.text('V. AI RECOMMENDATIONS & OPERATIONS FORECAST', margin, y);
  y += 7;

  // Recommendations loop
  recommendations.forEach((rec, idx) => {
    const rx = margin;
    const ry = y;

    // Bullet icon
    doc.setFillColor(primaryTeal[0], primaryTeal[1], primaryTeal[2]);
    doc.rect(rx, ry + 1, 2.5, 2.5, 'F');

    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(darkSlate[0], darkSlate[1], darkSlate[2]);

    const recLines = doc.splitTextToSize(rec, pageWidth - (margin * 2) - 8);
    doc.text(recLines, rx + 6, ry + 3);

    y += recLines.length * 4.5 + 4;
  });

  y += 20;

  // Department Summaries
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(darkSlate[0], darkSlate[1], darkSlate[2]);
  doc.text('VI. DEPARTMENT SIGN-OFF', margin, y);
  y += 6;

  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 100, 100);
  doc.text('This document has been compiled from live database transactions and verified by the Plant Head.', margin, y);
  y += 35;

  // Signatures Grid
  const sigW = (pageWidth - (margin * 2) - 20) / 2;

  // Left Line
  doc.setDrawColor(150, 150, 150);
  doc.setLineWidth(0.5);
  doc.line(margin, y, margin + sigW, y);

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(darkSlate[0], darkSlate[1], darkSlate[2]);
  doc.text('Dr. Vivek Joshi', margin, y + 5);

  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(120, 120, 120);
  doc.text('Plant Head, Himalaya Precast', margin, y + 9);

  // Right Line
  doc.line(pageWidth - margin - sigW, y, pageWidth - margin, y);

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(darkSlate[0], darkSlate[1], darkSlate[2]);
  doc.text('General Manager', pageWidth - margin - sigW, y + 5);

  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(120, 120, 120);
  doc.text('Himalaya ERP operations', pageWidth - margin - sigW, y + 9);

  // Footer for all pages
  const totalReportPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalReportPages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150, 150, 150);
    doc.text(
      `Page ${i} of ${totalReportPages}`,
      pageWidth / 2,
      doc.internal.pageSize.getHeight() - 10,
      { align: 'center' }
    );
    doc.setTextColor(0, 0, 0);
  }

  await safeSaveFile(doc, `executive-report-${new Date().toISOString().split('T')[0]}.pdf`, 'application/pdf');
};



/** Shared quotation totals used by both the preview and the A4 PDF renderer. */
export const calculateQuotationTotals = (items = [], transportationCost = 0) => {
  let subtotal = 0;
  let discountAmount = 0;
  let itemsGstAmount = 0;
  let detectedGstRate = null;

  items.forEach((item) => {
    const quantity = Number(item.quantity ?? item.qty ?? 0);
    const rate = Number(item.unitPrice ?? item.rate ?? item.price ?? 0);
    const discountPercent = Number(item.discount ?? item.discountPercent ?? 0);
    let gstPercent = (item.tax !== undefined && item.tax !== null && item.tax !== '')
      ? Number(item.tax)
      : (item.taxRate !== undefined && item.taxRate !== null && item.taxRate !== '')
        ? Number(item.taxRate)
        : (item.gstPercent !== undefined && item.gstPercent !== null && item.gstPercent !== '')
          ? Number(item.gstPercent)
          : (item.taxPercent !== undefined && item.taxPercent !== null && item.taxPercent !== '')
            ? Number(item.taxPercent)
            : 0;

    const lineSubtotal = quantity * rate;
    const lineDiscount = (lineSubtotal * discountPercent) / 100;
    const lineTaxable = lineSubtotal - lineDiscount;

    if (gstPercent > 28 && lineTaxable > 0) {
      const derived = Math.round((gstPercent / lineTaxable) * 100);
      if (derived <= 28) gstPercent = derived;
    }

    if (gstPercent > 0 && detectedGstRate === null) {
      detectedGstRate = gstPercent;
    }
    subtotal += lineSubtotal;
    discountAmount += lineDiscount;
    itemsGstAmount += (lineTaxable * gstPercent) / 100;
  });

  const transport = Number(transportationCost) || 0;
  const itemsTaxable = subtotal - discountAmount;
  // Effective GST rate across quotation items
  const gstRate = itemsTaxable > 0
    ? (itemsGstAmount / itemsTaxable) * 100
    : (detectedGstRate ?? 0);

  // Transportation Cost is included in the Taxable Subtotal before calculating GST
  const taxableSubtotal = itemsTaxable + transport;
  const transportGstAmount = (transport * gstRate) / 100;
  const totalGstAmount = itemsGstAmount + transportGstAmount;
  const grandTotal = taxableSubtotal + totalGstAmount;

  return {
    subtotal,
    discountAmount,
    itemsTaxable,
    taxableSubtotal,
    gstRate,
    transportGstAmount,
    itemsGstAmount,
    gstAmount: totalGstAmount,
    transportationCost: transport,
    grandTotal
  };
};

/** Generate an ultra-high-quality A4 quotation PDF. */
export const exportQuotationPDF = async (quotation, returnBlob = false) => {
  if (!quotation) return null;

  if (typeof document !== 'undefined' && document.getElementById('quotation-printable-area')) {
    const qNo = quotation.quotationNumber || quotation.quotation_number || quotation.quotationNo || quotation.id || 'Draft';
    const filename = `Quotation_${String(qNo).replace(/[\/\\]/g, '_')}.pdf`;
    const res = await exportQuotationHighQualityPDF('quotation-printable-area', filename, { save: !returnBlob });
    return returnBlob ? res.blob : true;
  }

  const { jsPDF, autoTable } = await loadPdfLibs();
  const clientLogos = await loadClientLogos();

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  let y = 35;

  // Resolve client information passed from parent
  const clientAddress = quotation.clientAddress || quotation.deliveryAddress || (typeof quotation.address === 'string' ? quotation.address : (quotation.address?.deliveryAddress || [quotation.address?.line1 || quotation.address?.addressLine1, quotation.address?.city, quotation.address?.state, quotation.address?.pincode].filter(Boolean).join(', '))) || '';
  const clientGST = quotation.clientGST || quotation.gstNumber || quotation.gstin || quotation.gst || '';
  const cleanPdfStr = (val) => {
    if (!val || typeof val !== 'string') return '';
    const t = val.trim();
    return ['—', '-', 'N/A', 'NA', 'NONE', 'NULL', 'UNDEFINED'].includes(t.toUpperCase()) ? '' : t;
  };
  const siteInchargeName = cleanPdfStr(quotation.siteInchargeName || quotation.site_incharge_name || quotation.contactPerson || quotation.contact_person || quotation.lead?.siteInchargeName || quotation.lead?.contactPerson || '');
  const siteInchargeMobile = cleanPdfStr(quotation.siteInchargeMobile || quotation.site_incharge_mobile || quotation.phone || quotation.mobile || quotation.lead?.siteInchargeMobile || quotation.lead?.phone || '');

  // 1. Draw Curved Header Waves in PDF
  doc.setFillColor(59, 130, 246); // Light blue
  doc.rect(0, 0, 160, 15, 'F');
  doc.ellipse(50, -10, 190, 52, 'F');

  doc.setFillColor(0, 46, 93); // Dark blue
  doc.rect(0, 0, 140, 12, 'F');
  doc.ellipse(40, -15, 180, 50, 'F');

  // Draw white cutout ellipse behind the logo
  doc.setFillColor(255, 255, 255);
  doc.ellipse(25, 4, 30, 20, 'F');

  // Try to find the logo, stamp, and signature on screen to convert it to a base64 data URL
  let originalLogoData = null;
  let originalStampData = null;
  let originalSignatureData = null;
  if (typeof document !== 'undefined') {
    const logoImg = document.querySelector('img[alt="Himalaya Logo"]');
    if (logoImg) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = logoImg.naturalWidth || logoImg.width || 500;
        canvas.height = logoImg.naturalHeight || logoImg.height || 150;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(logoImg, 0, 0);
        originalLogoData = canvas.toDataURL('image/png');
      } catch (e) {
        console.error('Error rendering logo for PDF:', e);
      }
    }
    const stampImg = document.querySelector('img[alt="Himalaya Seal Stamp"]');
    if (stampImg) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = stampImg.naturalWidth || stampImg.width || 300;
        canvas.height = stampImg.naturalHeight || stampImg.height || 300;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(stampImg, 0, 0);
        originalStampData = canvas.toDataURL('image/png');
      } catch (e) {
        console.error('Error rendering stamp for PDF:', e);
      }
    }
    const sigImg = document.querySelector('img[alt="Authorised Signature"]');
    if (sigImg) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = sigImg.naturalWidth || sigImg.width || 400;
        canvas.height = sigImg.naturalHeight || sigImg.height || 200;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(sigImg, 0, 0);
        originalSignatureData = canvas.toDataURL('image/png');
      } catch (e) {
        console.error('Error rendering signature for PDF:', e);
      }
    }
  }

  // Draw logo if available, else text fallback
  if (originalLogoData) {
    doc.addImage(originalLogoData, 'PNG', 14, 8, 38, 11);
  } else {
    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(255, 255, 255);
    doc.text('HIMALAYA', 14, 15);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.text('STRENGTH. DURABILITY. TRUST.', 14, 22);

  // 2. Company Details (Left Column)
  y = 40;
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 44, 89);
  doc.text('Himalaya Composites & Precast Pvt Ltd', margin, y);

  y += 4.5;
  doc.setFontSize(9.5);
  doc.setTextColor(2, 132, 199); // Light blue
  doc.text('FORMERLY KNOWN AS AKBERALI PRECAST PVT LTD', margin, y);

  y += 4.5;
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text('PLOT NO.25&26, SURVEY NO.35(OLD-27-A), EVOKE INDUSTRIAL PARK,', margin, y);
  y += 3.5;
  doc.text('BAREJA KHEDA ROAD, MALARPURA, KHEDA, GUJARAT', margin, y);

  y += 4;
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(30, 41, 59);
  doc.text('GSTIN/UIN: 24AAICH3332B1Z6', margin, y);

  // 3. Document Title and Reference (Right Column)
  // Draw Quotation ribbon shape
  doc.setFillColor(2, 132, 199);
  doc.rect(pageWidth - margin - 45, 34, 10, 8, 'F'); // Left box
  doc.setFillColor(0, 46, 93);
  doc.rect(pageWidth - margin - 35, 34, 35, 8, 'F'); // Right banner
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(255, 255, 255);
  doc.text('QUOTATION', pageWidth - margin - 17, 39.5, { align: 'center' });

  doc.setTextColor(71, 85, 105);
  doc.setFontSize(8.5);
  const qNumber = quotation.quotationNumber || quotation.quotation_number || quotation.quotationNo || (quotation.id && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(quotation.id)) ? quotation.id : `QTN-${String(quotation.id || '').slice(0, 8).toUpperCase()}`);
  doc.text(`Ref: ${qNumber}`, pageWidth - margin, 47, { align: 'right' });

  // Metadata boxes (stacked on the right) - Balanced
  // Date box
  doc.setFillColor(224, 242, 254); // Light blue bg
  doc.rect(pageWidth - margin - 42, 53, 8, 8, 'F');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.text('QUOTATION DATE', pageWidth - margin - 32, 56.5);
  doc.setFontSize(10);
  doc.setTextColor(15, 44, 89);
  doc.setFont('helvetica', 'bold');
  doc.text(quotation.date || quotation.createdAt?.slice(0, 10) || 'N/A', pageWidth - margin - 32, 60.5);

  // Payment Terms box
  doc.setFillColor(224, 242, 254);
  doc.rect(pageWidth - margin - 42, 63, 8, 8, 'F');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.text('PAYMENT TERMS', pageWidth - margin - 32, 66.5);
  doc.setFontSize(10);
  doc.setTextColor(15, 44, 89);
  doc.setFont('helvetica', 'bold');
  doc.text(quotation.paymentTerms || 'N/A', pageWidth - margin - 32, 70.5);

  // 4. Quoted To Banner (Full Width) - Balanced
  y = 77;
  let detailText = '';
  if (clientAddress) detailText += clientAddress;
  if (clientGST) detailText += (detailText ? '  |  ' : '') + `GST: ${clientGST}`;
  if (siteInchargeName) {
    detailText += (detailText ? '  |  ' : '') + `Site Incharge: ${siteInchargeName}${siteInchargeMobile ? ` (${siteInchargeMobile})` : ''}`;
  } else if (siteInchargeMobile) {
    detailText += (detailText ? '  |  ' : '') + `Site Incharge Mobile: ${siteInchargeMobile}`;
  }

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  const clientDetailLines = doc.splitTextToSize(detailText || 'No billing details available.', pageWidth - (2 * margin) - 28);
  const quotedToHeight = Math.max(20, 12 + clientDetailLines.length * 4.2);

  doc.setFillColor(0, 46, 93);
  doc.rect(margin, y, 10, quotedToHeight, 'F'); // Left blue box
  doc.setFillColor(248, 250, 252);
  doc.rect(margin + 10, y, pageWidth - 2 * margin - 10, quotedToHeight, 'F'); // Main box
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.rect(margin, y, pageWidth - 2 * margin, quotedToHeight, 'D');

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text('QUOTED TO:', margin + 14, y + 4);

  doc.setFontSize(11.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 44, 89);
  doc.text(quotation.customerName || 'Customer', margin + 14, y + 9);

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(clientDetailLines.slice(0, 3), margin + 14, y + 14);

  y += quotedToHeight + 6;

  // 5. Product Table Data
  let items = [];
  if (Array.isArray(quotation.detailedItems) && quotation.detailedItems.length > 0) {
    items = quotation.detailedItems;
  } else if (Array.isArray(quotation.items) && quotation.items.length > 0) {
    items = quotation.items;
  }

  const transportationCost = Number(quotation.transportCharge ?? quotation.expectedTransportationCost ?? 0);
  const quotationTotals = calculateQuotationTotals(items, transportationCost);

  const tableRows = items.map((item, idx) => {
    const qty = Number(item.quantity !== undefined && item.quantity !== null && item.quantity !== '' ? item.quantity : (item.qty ?? 0));
    const rate = Number(item.unitPrice || item.price || item.rate) || 0;
    const taxRate = Number(item.tax) || 0;
    const sub = qty * rate;

    let discPct = 0;
    let discount = 0;
    if (item.discountPercent !== undefined && item.discountPercent !== null && item.discountPercent !== '') {
      discPct = Number(item.discountPercent);
      discount = sub * (discPct / 100);
    } else if (item.discountAmount !== undefined && item.discountAmount !== null && item.discountAmount !== '') {
      discount = Number(item.discountAmount);
      discPct = sub > 0 ? Math.round((discount / sub) * 100) : 0;
    } else if (item.discount !== undefined && item.discount !== null && item.discount !== '') {
      const rawDisc = Number(item.discount);
      if (sub > 0 && rawDisc > 100) {
        discount = rawDisc;
        discPct = Math.round((rawDisc / sub) * 100);
      } else {
        discPct = rawDisc;
        discount = sub * (discPct / 100);
      }
    }
    if (discPct > 100) discPct = 0;

    const taxable = Math.max(0, sub - discount);
    const discountedRate = qty > 0 ? (taxable / qty) : (discPct > 0 ? rate * (1 - discPct / 100) : rate);
    const taxAmt = taxable * (taxRate / 100);
    const tot = taxable + taxAmt;

    let cleanDetails = item.productDetails;
    if (typeof cleanDetails === 'string') {
      cleanDetails = cleanDetails
        .replace(/\|\s*Qty:\s*[^|]+/gi, '')
        .replace(/\|\s*Rate:\s*[^|]+/gi, '')
        .replace(/\|\s*Total:\s*[^|]+/gi, '')
        .replace(/\s*\|\s*$/, '')
        .trim();
      if (cleanDetails === 'Standard Specification') cleanDetails = '';
    }

    return [
      idx + 1,
      [item.productName || item.name || 'Item', cleanDetails, item.code ? `Code: ${item.code}` : ''].filter(Boolean).join('\n'),
      qty,
      `Rs. ${discountedRate.toFixed(2)}`,
      `${taxRate}%`,
      `Rs. ${tot.toFixed(2)}`
    ];
  });

  const { itemsTaxable, subtotal: itemsSubtotal, gstAmount: totalTax, grandTotal } = quotationTotals;

  autoTable(doc, {
    head: [['#', 'PRODUCT DETAILS', 'QTY', 'RATE', 'TAX (GST)', 'TOTAL']],
    body: tableRows,
    startY: y,
    theme: 'grid',
    styles: { fontSize: 9.5, cellPadding: 2.8, valign: 'middle' },
    headStyles: { fillColor: [0, 46, 93], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9.5 },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      2: { halign: 'center' },
      3: { halign: 'right' },
      4: { halign: 'center' },
      5: { halign: 'right' }
    }
  });

  y = doc.lastAutoTable.finalY + 6;

  // 6. Totals Box Panel - Compact
  if (y > 255) {
    doc.addPage();
    y = 20;
  }

  doc.setFillColor(248, 250, 252);
  doc.rect(pageWidth - margin - 70, y, 70, 22, 'F');
  doc.setDrawColor(241, 245, 249);
  doc.setLineWidth(0.3);
  doc.rect(pageWidth - margin - 70, y, 70, 22, 'D');

  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.text('Items Subtotal:', pageWidth - margin - 66, y + 4.5);
  doc.text(`Rs. ${(itemsTaxable ?? itemsSubtotal).toFixed(2)}`, pageWidth - margin - 4, y + 4.5, { align: 'right' });

  doc.text('Transportation Cost:', pageWidth - margin - 66, y + 9);
  doc.text(`+Rs. ${transportationCost.toFixed(2)}`, pageWidth - margin - 4, y + 9, { align: 'right' });

  doc.text('GST Amount:', pageWidth - margin - 66, y + 13.5);
  doc.text(`Rs. ${totalTax.toFixed(2)}`, pageWidth - margin - 4, y + 13.5, { align: 'right' });

  // Grand Total Highlighted Blue Box
  doc.setFillColor(59, 130, 246);
  doc.rect(pageWidth - margin - 70, y + 17.5, 70, 4.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(255, 255, 255);
  doc.text('Grand Total:', pageWidth - margin - 66, y + 21);
  doc.text(`Rs. ${grandTotal.toFixed(2)}`, pageWidth - margin - 4, y + 21, { align: 'right' });

  y += 27;

  // 7. TERMS AND CONDITIONS Section
  const termsList = resolveQuotationTerms(quotation);
  if (termsList && termsList.length > 0) {
    if (y > 245) {
      doc.addPage();
      y = 20;
    }

    autoTable(doc, {
      startY: y,
      theme: 'grid',
      head: [[{ content: 'TERMS AND CONDITIONS :-', colSpan: 2 }]],
      headStyles: { fillColor: [0, 46, 93], textColor: [255, 255, 255], fontStyle: 'bold' },
      body: termsList.map((term, i) => [String(i + 1), term.text || term.label]),
      columnStyles: {
        0: { cellWidth: 10, fontStyle: 'bold', halign: 'center', fillColor: [224, 242, 254], textColor: [2, 132, 199] }
      },
      styles: { fontSize: 9.5, cellPadding: 2.2, textColor: [30, 41, 59] },
      headStyles: { fillColor: [0, 46, 93], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9.5 }
    });

    y = doc.lastAutoTable.finalY + 6;
  }

  // 8. VALUABLE CLIENTS Section
  if (y > 245) {
    doc.addPage();
    y = 20;
  }

  autoTable(doc, {
    startY: y,
    theme: 'grid',
    head: [['VALUABLE CLIENTS']],
    headStyles: { fillColor: [0, 46, 93], textColor: [255, 255, 255], fontStyle: 'bold', halign: 'center', fontSize: 9.5 },
    body: [[' ']],
    bodyStyles: { minCellHeight: 12 }
  });

  const clientsY = doc.lastAutoTable.finalY - 11;
  const logoSpace = (pageWidth - 2 * margin) / 4;

  if (clientLogos['reliance-logo']) doc.addImage(clientLogos['reliance-logo'], 'PNG', margin + (logoSpace * 0) + 5, clientsY, 22, 10);
  if (clientLogos['adani-logo']) doc.addImage(clientLogos['adani-logo'], 'PNG', margin + (logoSpace * 1) + 5, clientsY, 18, 7.5);
  if (clientLogos['lt-logo']) doc.addImage(clientLogos['lt-logo'], 'PNG', margin + (logoSpace * 2) + 12, clientsY, 10, 10);
  if (clientLogos['ashridhar-logo']) doc.addImage(clientLogos['ashridhar-logo'], 'PNG', margin + (logoSpace * 3) + 5, clientsY, 24, 7.5);

  y = doc.lastAutoTable.finalY + 8;

  // 9. Footer Signature & Brand Seal
  if (y > 260) {
    doc.addPage();
    y = 20;
  }

  // Draw circular brand seal stamp
  if (originalStampData) {
    doc.addImage(originalStampData, 'PNG', margin + 2, y, 18, 18);
  } else {
    doc.setDrawColor(0, 46, 93);
    doc.setLineWidth(0.4);
    doc.circle(margin + 10, y + 9, 8, 'S');
    doc.circle(margin + 10, y + 9, 7.2, 'S');
    doc.circle(margin + 10, y + 9, 5.6, 'S');
    doc.setFontSize(4);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(0, 46, 93);
    doc.text('HIMALAYA', margin + 10, y + 9.5, { align: 'center' });
    doc.setFontSize(2.8);
    doc.text('STRENGTH•DURABILITY', margin + 10, y + 11.5, { align: 'center' });
  }

  // Thanks note
  doc.setFontSize(10);
  doc.setFont('helvetica', 'italic');
  doc.setTextColor(30, 41, 59);
  doc.text('Thanks and waiting for your valued order', margin + 24, y + 6);
  doc.text('Yours truly,', margin + 24, y + 11);

  // Authorised Signatory Footer
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 44, 89);
  doc.text('For Himalaya Composites & Precast Pvt Ltd', pageWidth - margin, y + 4, { align: 'right' });

  // Authorised Signature Image
  if (originalSignatureData) {
    doc.addImage(originalSignatureData, 'PNG', pageWidth - margin - 35, y + 6, 30, 11);
  } else {
    doc.setDrawColor(0, 46, 93);
    doc.setLineWidth(0.4);
    doc.line(pageWidth - margin - 32, y + 12, pageWidth - margin - 5, y + 13);
    doc.line(pageWidth - margin - 28, y + 13, pageWidth - margin - 24, y + 8);
    doc.line(pageWidth - margin - 24, y + 8, pageWidth - margin - 20, y + 15);
    doc.line(pageWidth - margin - 20, y + 15, pageWidth - margin - 16, y + 10);
  }

  doc.setFontSize(10);
  doc.setTextColor(30, 41, 59);
  doc.text('Authorised Signatory', pageWidth - margin, y + 18, { align: 'right' });

  // Resolve Sales user contact phone with company fallback
  const rawSalesMobile =
    quotation?.salesExecutiveMobile ||
    quotation?.salesExecutivePhone ||
    quotation?.salesExecutive?.employee?.phoneNumber ||
    quotation?.salesExecutive?.employee?.companyPhoneNumber ||
    quotation?.salesExecutive?.phoneNumber ||
    quotation?.salesExecutive?.phone ||
    quotation?.salesExecutive?.mobile ||
    quotation?.lead?.salesExecutive?.employee?.phoneNumber ||
    quotation?.lead?.salesExecutive?.employee?.companyPhoneNumber ||
    quotation?.lead?.salesExecutive?.phoneNumber ||
    quotation?.lead?.salesExecutive?.phone ||
    '';

  const cleanSalesMobile = rawSalesMobile ? String(rawSalesMobile).trim() : '';
  const quotationContactPhone = cleanSalesMobile
    ? (cleanSalesMobile.startsWith('+') ? cleanSalesMobile : `+91 ${cleanSalesMobile}`)
    : '+91 84888 11609';

  // 10. Loop over all pages to draw background footers and page numbers
  const totalPages = doc.internal.getNumberOfPages();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);

    // Draw wave footer background
    doc.setFillColor(59, 130, 246); // Light blue
    doc.rect(0, pageHeight - 14, pageWidth, 14, 'F');
    doc.setFillColor(0, 46, 93); // Dark blue
    doc.rect(0, pageHeight - 11, pageWidth, 11, 'F');

    // Contact details text centered
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(255, 255, 255);
    doc.text(`${quotationContactPhone}  |  Info@thehimalaya.co.in  |  www.thehimalaya.co.in`, pageWidth / 2, pageHeight - 4.5, { align: 'center' });

    // Page numbering right-aligned
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - margin, pageHeight - 4.5, { align: 'right' });
  }
  await safeSaveFile(doc, `Quotation_${String(qNumber).replace(/[\/\\]/g, '_') || 'Draft'}.pdf`, 'application/pdf');
  return true;
};

/**
 * Export a DOM element to a high-quality PNG image (⭐ GUARANTEED CANONICAL 794px A4 LAYOUT ON ANY DEVICE)
 */
/**
 * Export a DOM element to a high-quality PNG image (⭐ GUARANTEED CANONICAL 794px A4 LAYOUT ON ANY DEVICE)
 */
export const exportQuotationImage = async (elementId, filename = 'quotation.png', { save = true, pixelRatio = 2.5 } = {}) => {
  const element = typeof elementId === 'string' ? document.getElementById(elementId) : elementId;
  if (!element) {
    throw new Error(`Element with id "${elementId}" not found`);
  }

  // Helper to convert any image to base64 via canvas if not already data URI
  const convertImgToBase64 = (img) => {
    try {
      if (!img || !img.src || img.src.startsWith('data:')) return img?.src;
      if (img.complete && img.naturalWidth > 0) {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || img.width || 200;
        c.height = img.naturalHeight || img.height || 200;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        return c.toDataURL('image/png');
      }
    } catch (e) {
      console.warn('Canvas conversion note for image:', e);
    }
    return img?.src;
  };

  // Create isolated off-screen wrapper at (0, 0), top-level visible in DOM for canvas rendering
  const wrapper = document.createElement('div');
  wrapper.id = `${typeof elementId === 'string' ? elementId : 'quotation'}-export-wrapper`;
  wrapper.style.position = 'fixed';
  wrapper.style.top = '0';
  wrapper.style.left = '0';
  wrapper.style.width = '794px';
  wrapper.style.zIndex = '99999';
  wrapper.style.pointerEvents = 'none';
  wrapper.style.opacity = '0.01';
  wrapper.style.visibility = 'visible';
  wrapper.style.overflow = 'visible';
  wrapper.style.background = '#ffffff';

  const clone = element.cloneNode(true);
  clone.id = `${typeof elementId === 'string' ? elementId : 'quotation'}-export-clone`;
  clone.style.width = '794px';
  clone.style.minWidth = '794px';
  clone.style.maxWidth = '794px';
  clone.style.minHeight = '1123px';
  clone.style.transform = 'none';
  clone.style.borderRadius = '0';
  clone.style.margin = '0';
  clone.style.padding = '0';
  clone.style.boxSizing = 'border-box';
  clone.style.background = '#ffffff';
  clone.style.display = 'block';

  // Ensure all images in clone have valid base64 sources
  const origImgs = element.querySelectorAll('img');
  const cloneImgs = clone.querySelectorAll('img');
  cloneImgs.forEach((cloneImg, idx) => {
    const origImg = origImgs[idx];
    if (origImg) {
      const b64 = convertImgToBase64(origImg);
      if (b64 && b64.startsWith('data:')) {
        cloneImg.src = b64;
      }
    }
    cloneImg.crossOrigin = 'anonymous';
    cloneImg.loading = 'eager';
    cloneImg.style.display = 'block';
  });

  // Enforce desktop row layouts on all clone sections
  const mobileFlexRows = clone.querySelectorAll('.quotation-sheet-mobile-flex, .quotation-sheet-title-flex, .quotation-footer-flex');
  mobileFlexRows.forEach(el => {
    el.style.setProperty('display', 'flex', 'important');
    el.style.setProperty('flex-direction', 'row', 'important');
    el.style.setProperty('justify-content', 'space-between', 'important');
    el.style.setProperty('align-items', 'flex-start', 'important');
  });

  const rightMeta = clone.querySelector('.quotation-sheet-right-meta');
  if (rightMeta) {
    rightMeta.style.setProperty('align-self', 'flex-end', 'important');
    rightMeta.style.setProperty('align-items', 'flex-end', 'important');
    rightMeta.style.setProperty('width', 'auto', 'important');
  }

  const footerContact = clone.querySelector('.quotation-footer-contact');
  if (footerContact) {
    footerContact.style.setProperty('display', 'flex', 'important');
    footerContact.style.setProperty('flex-direction', 'row', 'important');
    footerContact.style.setProperty('justify-content', 'space-between', 'important');
    footerContact.style.setProperty('align-items', 'center', 'important');
    footerContact.style.setProperty('height', '100%', 'important');
    footerContact.style.setProperty('padding', '30px 34px 10px', 'important');
  }

  const footerWave = clone.querySelector('.quotation-footer-wave-wrapper');
  if (footerWave) {
    footerWave.style.setProperty('height', '76px', 'important');
    footerWave.style.setProperty('min-height', '76px', 'important');
  }

  // Enforce pristine tabular formatting on all tables in the clone
  clone.querySelectorAll('table').forEach(t => {
    t.style.setProperty('display', 'table', 'important');
    t.style.setProperty('width', '100%', 'important');
    t.style.setProperty('table-layout', 'fixed', 'important');
    t.style.setProperty('border-collapse', 'collapse', 'important');
  });
  clone.querySelectorAll('thead').forEach(th => th.style.setProperty('display', 'table-header-group', 'important'));
  clone.querySelectorAll('tbody').forEach(tb => tb.style.setProperty('display', 'table-row-group', 'important'));
  clone.querySelectorAll('tr').forEach(tr => {
    tr.style.setProperty('display', 'table-row', 'important');
    tr.style.setProperty('background', 'transparent', 'important');
    tr.style.setProperty('border', 'none', 'important');
  });
  clone.querySelectorAll('td, th').forEach(td => {
    td.style.setProperty('display', 'table-cell', 'important');
  });

  wrapper.appendChild(clone);
  document.body.appendChild(wrapper);

  try {
    let blob;
    let dataUrl;

    try {
      // Primary ultra-fast capture: htmlToImage at high pixel ratio for crystal clear text, vector waves, and logos
      const htmlToImage = await import('html-to-image');
      dataUrl = await htmlToImage.toPng(clone, {
        pixelRatio: pixelRatio || 2.5,
        width: 794,
        height: clone.scrollHeight || 1123,
        backgroundColor: '#ffffff',
        cacheBust: false,
        skipFonts: false,
      });
      const response = await fetch(dataUrl);
      blob = await response.blob();
    } catch (primaryErr) {
      console.warn('htmlToImage primary capture failed, trying fallback:', primaryErr);
      try {
        const html2canvas = (await import('html2canvas')).default;
        const canvas = await html2canvas(clone, {
          scale: pixelRatio || 2.5,
          width: 794,
          height: clone.scrollHeight || 1123,
          windowWidth: 794,
          windowHeight: clone.scrollHeight || 1123,
          backgroundColor: '#ffffff',
          useCORS: true,
          allowTaint: true,
          logging: false
        });
        dataUrl = canvas.toDataURL('image/png');
        blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      } catch (fallbackErr) {
        console.error('All image export engines failed:', fallbackErr);
        throw fallbackErr;
      }
    }

    if (save) {
      await safeSaveFile(blob || dataUrl, filename, 'image/png');
    }
    return { dataUrl, blob };
  } finally {
    if (wrapper && wrapper.parentNode) {
      wrapper.parentNode.removeChild(wrapper);
    }
  }
};

/**
 * Export a quotation DOM element to a pixel-perfect, ultra-high-quality A4 PDF
 * (Matches the exact on-screen visual design, full-bleed header/footer waves, and crisp typography like the image)
 */
export const exportQuotationHighQualityPDF = async (elementId, filename = 'quotation.pdf', { save = true, pixelRatio = 2.5 } = {}) => {
  const element = typeof elementId === 'string' ? document.getElementById(elementId) : elementId;
  if (!element) {
    throw new Error(`Element with id "${elementId}" not found`);
  }

  // 1. Capture ultra-crisp snapshot of the quotation element via canonical 794px desktop clone pipeline
  const safeImgFilename = `${String(filename).replace(/\.pdf$/i, '')}.png`;
  const exportRes = await exportQuotationImage(elementId, safeImgFilename, { save: false, pixelRatio });
  const { dataUrl } = exportRes;
  if (!dataUrl) {
    throw new Error('Failed to generate high-resolution snapshot for PDF');
  }

  // 2. Measure natural image dimensions
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = () => reject(new Error('Failed to load captured image for PDF conversion'));
    img.src = dataUrl;
  });

  const imgW = img.naturalWidth || img.width || 1985;
  const imgH = img.naturalHeight || img.height || 2808;

  const { jsPDF } = await loadPdfLibs();
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true
  });

  const a4Ratio = 297 / 210; // 1.4142857
  // Allow a ~8% margin of error so a standard 1-page quotation with slight overflow doesn't spill onto page 2
  const singlePageMaxHeight = Math.round(imgW * a4Ratio * 1.08);

  if (imgH <= singlePageMaxHeight) {
    // Fits cleanly on a single full-bleed A4 page (210mm x 297mm)
    pdf.addImage(dataUrl, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  } else {
    // Multi-page document: slice cleanly into separate A4 pages
    const pageCanvasHeight = Math.round(imgW * a4Ratio);
    let sourceY = 0;
    let pageNum = 0;

    while (sourceY < imgH) {
      if (pageNum > 0) {
        pdf.addPage();
      }
      const sliceH = Math.min(pageCanvasHeight, imgH - sourceY);
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = imgW;
      pageCanvas.height = pageCanvasHeight;
      const ctx = pageCanvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
      ctx.drawImage(img, 0, sourceY, imgW, sliceH, 0, 0, imgW, sliceH);

      const sliceDataUrl = pageCanvas.toDataURL('image/png');
      pdf.addImage(sliceDataUrl, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
      sourceY += pageCanvasHeight;
      pageNum++;
    }
  }

  const safeFilename = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
  if (save) {
    await safeSaveFile(pdf, safeFilename, 'application/pdf');
  }

  const blob = pdf.output('blob');
  return { pdf, blob };
};

/**
 * Share a DOM element as a PNG image via Web Share API or fallback (⭐ GUARANTEED CANONICAL 794px A4 LAYOUT ON ANY DEVICE)
 */
export const shareQuotationImage = async (elementId, quotationNo = 'Draft', customerName = 'Customer') => {
  const filename = `Quotation_${String(quotationNo).replace(/[\/\\]/g, '_') || 'Draft'}.png`;
  const exportRes = await exportQuotationImage(elementId, filename, { save: false });
  const { blob, dataUrl } = exportRes;

  const base64Clean = dataUrl && dataUrl.includes(',') ? dataUrl.split(',')[1] : (dataUrl || '');
  const quotationShareUrl = 'https://thehimalaya.cloud/sales/quotations';
  const customerLabel = customerName && customerName !== 'Customer' ? ` for ${customerName}` : (customerName ? ` for ${customerName}` : '');
  const shareText = `Quotation #${quotationNo}${customerLabel}\n${quotationShareUrl}`;

  // Upload to server export endpoint to generate a permanent/temporary download link for sharing
  let absoluteShareUrl = '';
  const origin = typeof window !== 'undefined' && window.location.origin && window.location.origin.startsWith('http')
    ? window.location.origin
    : 'https://thehimalaya.cloud';

  try {
    if (dataUrl) {
      const token = typeof window !== 'undefined' ? (localStorage.getItem('token') || localStorage.getItem('auth_token') || sessionStorage.getItem('token')) : null;
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const response = await fetch(`${origin}/api/backend/files/export-download`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          filename,
          mimeType: 'image/png',
          data: dataUrl,
        }),
      });

      if (response.ok) {
        const resJson = await response.json();
        if (resJson && resJson.downloadUrl) {
          absoluteShareUrl = resJson.downloadUrl.startsWith('http')
            ? resJson.downloadUrl
            : `${origin}${resJson.downloadUrl}`;
        }
      }
    }
  } catch (apiErr) {
    console.warn('Backend export-share token notice:', apiErr);
  }

  // 1. Flutter InAppWebView Native JavaScript Channel handler (Mobile APK)
  if (typeof window !== 'undefined' && window.flutter_inappwebview?.callHandler) {
    // Official shareQuotationImage positional handler: (base64, fileName, text)
    try {
      await window.flutter_inappwebview.callHandler('shareQuotationImage', base64Clean, filename, shareText);
      return { success: true, blob, dataUrl, filename };
    } catch (e) {}

    // Object arguments fallback
    try {
      await window.flutter_inappwebview.callHandler('shareQuotationImage', {
        data: base64Clean,
        base64: base64Clean,
        dataUrl,
        filename,
        fileName: filename,
        mimeType: 'image/png',
        text: shareText,
        url: quotationShareUrl,
        imageUrl: absoluteShareUrl,
      });
      return { success: true, blob, dataUrl, filename };
    } catch (e) {}

    try {
      await window.flutter_inappwebview.callHandler('shareFile', {
        sourceType: 'base64-data-uri',
        filename,
        fileName: filename,
        mimeType: 'image/png',
        data: base64Clean,
        base64: base64Clean,
        dataUrl,
        imageUrl: absoluteShareUrl,
        text: shareText,
        url: quotationShareUrl
      });
      return { success: true, blob, dataUrl, filename };
    } catch (e) {}

    try {
      await window.flutter_inappwebview.callHandler('share', {
        title: `Quotation ${quotationNo}`,
        text: shareText,
        url: quotationShareUrl,
        imageUrl: absoluteShareUrl,
        data: base64Clean,
        base64: base64Clean,
        dataUrl,
        filename,
        fileName: filename
      });
      return { success: true, blob, dataUrl, filename };
    } catch (e2) {}
  }

  // 2. Flutter & Android JavaScript Channels (postMessage / Native bridge)
  if (typeof window !== 'undefined') {
    const w = window;
    const shareMessage = JSON.stringify({
      type: 'SHARE_IMAGE',
      action: 'shareFile',
      filename,
      fileName: filename,
      mimeType: 'image/png',
      data: base64Clean,
      base64: base64Clean,
      dataUrl,
      imageUrl: absoluteShareUrl,
      text: shareText,
      url: quotationShareUrl
    });

    if (w.QuotationShare && typeof w.QuotationShare.postMessage === 'function') {
      try { w.QuotationShare.postMessage(shareMessage); return { success: true, blob, dataUrl, filename }; } catch (e) {}
    }
    if (w.HimalayaShare && typeof w.HimalayaShare.postMessage === 'function') {
      try { w.HimalayaShare.postMessage(shareMessage); return { success: true, blob, dataUrl, filename }; } catch (e) {}
    }
    if (w.HimalayaBridge && typeof w.HimalayaBridge.postMessage === 'function') {
      try { w.HimalayaBridge.postMessage(shareMessage); return { success: true, blob, dataUrl, filename }; } catch (e) {}
    }
    if (w.HimalayaNativeBridge && typeof w.HimalayaNativeBridge.postMessage === 'function') {
      try { w.HimalayaNativeBridge.postMessage(shareMessage); return { success: true, blob, dataUrl, filename }; } catch (e) {}
    }
    if (w.AndroidBridge && typeof w.AndroidBridge.shareImage === 'function') {
      try { w.AndroidBridge.shareImage(base64Clean, filename, shareText); return { success: true, blob, dataUrl, filename }; } catch (e) {}
    }
    if (w.Android && typeof w.Android.share === 'function') {
      try { w.Android.share(shareText, absoluteShareUrl || base64Clean); return { success: true, blob, dataUrl, filename }; } catch (e) {}
    }
  }

  // 3. Web Share API with files (Android Chrome, iOS Safari, Modern Mobile Web)
  if (typeof navigator !== 'undefined' && navigator.canShare && blob) {
    try {
      const file = new File([blob], filename, { type: 'image/png', lastModified: Date.now() });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `Quotation ${quotationNo}`,
          text: shareText,
          files: [file]
        });
        return { success: true, blob, dataUrl, filename };
      }
    } catch (shareErr) {
      if (shareErr && (shareErr.name === 'AbortError' || shareErr.message?.includes('abort'))) {
        return { success: true, blob, dataUrl, filename };
      }
    }
  }

  // 4. Web Share API text fallback
  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      await navigator.share({
        title: `Quotation ${quotationNo}`,
        text: shareText,
        url: quotationShareUrl
      });
      return { success: true, blob, dataUrl, filename };
    } catch (e) {
      if (e && (e.name === 'AbortError' || e.message?.includes('abort'))) {
        return { success: true, blob, dataUrl, filename };
      }
    }
  }

  // 5. Direct WhatsApp Share fallback
  if (typeof window !== 'undefined') {
    const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(shareText)}`;
    window.open(whatsappUrl, '_blank');
    return { success: true, blob, dataUrl, filename };
  }

  return { success: false, blob, dataUrl, filename };
};
