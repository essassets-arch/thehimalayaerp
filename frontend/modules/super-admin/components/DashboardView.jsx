import React, { useState, useEffect, useRef, useMemo } from 'react';
import * as Lucide from 'lucide-react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  LineChart, Line, AreaChart, Area, PieChart, Pie, Cell, ComposedChart 
} from 'recharts';
import { motion } from 'framer-motion';
import { useERP } from '@/shared/context/ERPContext';
import { backendFetch } from '@/lib/backendFetch';
import { formatCurrency, formatNumber, formatPercent } from '../utils/financialCalculations';
import { useSuperAdminFilter } from '../context/SuperAdminFilterContext';
import SuperAdminAnalyticsFilter from './SuperAdminAnalyticsFilter';
import "./dashboard.css";

const ResponsiveWrapper = ({ height = 300, children }) => {
  const containerRef = useRef(null);
  const [dimensions, setDimensions] = useState({ width: 0, height });

  useEffect(() => {
    if (!containerRef.current) return;
    const updateSize = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        if (rect.width > 0) {
          setDimensions({ 
            width: Math.floor(rect.width), 
            height: rect.height > 0 ? Math.floor(rect.height) : height 
          });
        }
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [height]);

  return (
    <div 
      ref={containerRef} 
      className="responsive-chart-container"
      style={{ 
        width: '100%', 
        '--default-chart-height': `${height}px`,
        height: 'var(--chart-height, var(--default-chart-height))',
        minWidth: 0, 
        overflow: 'hidden' 
      }}
    >
      {children(dimensions.width > 0 ? dimensions.width : 600, dimensions.height)}
    </div>
  );
};

// Custom Recharts Tooltip Component for clean, legible charts
const CustomTooltip = ({ active, payload, label, formatter }) => {
  if (active && payload && payload.length) {
    return (
      <div style={{
        background: 'rgba(15, 23, 42, 0.96)',
        backdropFilter: 'blur(12px)',
        border: '1px solid rgba(255, 255, 255, 0.12)',
        padding: '12px 14px',
        borderRadius: '12px',
        color: '#ffffff',
        minWidth: '160px',
        boxShadow: '0 10px 25px rgba(0, 0, 0, 0.3)',
        zIndex: 50
      }}>
        <p style={{ margin: '0 0 8px 0', fontSize: '12px', fontWeight: 700, color: '#94a3b8', borderBottom: '1px solid rgba(255, 255, 255, 0.1)', paddingBottom: '6px' }}>{label}</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {payload.map((entry, index) => (
            <div key={index} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', fontSize: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: entry.color || entry.fill }} />
                <span style={{ color: '#cbd5e1', fontWeight: 600 }}>{entry.name}:</span>
              </div>
              <span style={{ fontWeight: 750, color: '#ffffff' }}>
                {formatter ? formatter(entry.value, entry.name) : entry.value}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  return null;
};

export default function DashboardView({
  timeFilter: parentTimeFilter = 'This Month',
  setTimeFilter: setParentTimeFilter = () => {},
  onNavigateView = null
}) {
  const { period, startDate, endDate, activeDates, filters } = useSuperAdminFilter();
  const [mounted, setMounted] = useState(false);
  const [backendStats, setBackendStats] = useState(null);
  const [availableBranches, setAvailableBranches] = useState([]);
  const [loadingStats, setLoadingStats] = useState(true);
  const [statsError, setStatsError] = useState(null);
  const [retryCounter, setRetryCounter] = useState(0);
  const [lastRefreshedAt, setLastRefreshedAt] = useState(null);

  // UI Interactive States
  const [selectedOrderStage, setSelectedOrderStage] = useState('All');
  const [profitabilityTab, setProfitabilityTab] = useState('All');
  const [orderSearch, setOrderSearch] = useState('');
  const [selectedSpecOrder, setSelectedSpecOrder] = useState(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Real-time backend API synchronization with active filter parameters
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let isCancelled = false;

    async function fetchDashboardStats() {
      setLoadingStats(true);
      setBackendStats(null);
      setStatsError(null);
      try {
        const queryParams = new URLSearchParams();
        if (period) queryParams.append('period', period);
        if (filters?.branch && filters.branch !== 'All') queryParams.append('branch', filters.branch);
        if (startDate) queryParams.append('startDate', startDate);
        if (endDate) queryParams.append('endDate', endDate);

        const url = `/api/backend/super-admin/dashboard-stats?${queryParams.toString()}`;
        const res = await backendFetch(url, { cacheTtlMs: 5000 });
        if (!isCancelled && res) {
          const data = res.data || res;
          if (data?.financial && data?.operational) {
            setBackendStats(data);
            setAvailableBranches(data.branches || []);
            setLastRefreshedAt(new Date());
          } else {
            throw new Error("The dashboard API did not return a complete result.");
          }
        }
      } catch (err) {
        console.warn('[DashboardView] Backend stats fetch warning:', err);
        if (!isCancelled) {
          setStatsError(err?.message || 'Unable to load live dashboard metrics.');
        }
      } finally {
        if (!isCancelled) setLoadingStats(false);
      }
    }

    fetchDashboardStats();
    return () => { isCancelled = true; };
  }, [period, startDate, endDate, filters?.branch, retryCounter]);

  // Unified Telemetry Data (100% Dynamic, 0% Mock)
  const fin = useMemo(() => {
    const k = backendStats?.kpis || {};
    const f = backendStats?.financial || {};
    const op = backendStats?.operational || {};
    const app = backendStats?.pendingApprovals || {};

    const totalSales = f.totalSales ?? k.totalSalesVal ?? 0;
    const paymentReceived = f.paymentReceived ?? k.revenueCollected ?? 0;
    const totalExpense = f.totalExpense ?? k.totalBusinessExpense ?? 0;
    const outstanding = f.outstanding ?? k.outstandingReceivables ?? 0;
    const overdue = f.overdue ?? k.overdueAmount ?? 0;
    const netProfit = k.estimatedNetProfit ?? (totalSales - totalExpense);
    const profitMargin = totalSales > 0 ? Number(((netProfit / totalSales) * 100).toFixed(1)) : null;
    const collectionEfficiency = totalSales > 0 ? Number(((paymentReceived / totalSales) * 100).toFixed(1)) : null;

    return {
      totalSalesVal: totalSales,
      totalOrdersCount: f.confirmedOrders ?? k.totalOrdersCount ?? 0,
      bookedOrderCount: f.bookedOrderCount,
      bookedOrderValue: f.bookedOrderValue,
      hasPostedInvoiceHistory: f.hasPostedInvoiceHistory !== false,
      salesGrowthPercent: f.salesGrowthPercent ?? k.salesGrowthPercent ?? null,
      revenueCollected: paymentReceived,
      collectionEfficiency,
      outstandingReceivables: outstanding,
      overdueAmount: overdue,
      receivablesAsOf: f.receivablesAsOf,
      pendingInvoicesCount: f.pendingInvoices ?? k.pendingInvoicesCount ?? 0,
      activeCustomersCount: f.debtorCustomers ?? k.activeCustomersCount ?? 0,
      totalBusinessExpense: totalExpense,
      grossProfit: k.grossProfit ?? Math.max(0, totalSales - (k.dispatchCost || 0)),
      estimatedNetProfit: netProfit,
      profitMarginPercent: profitMargin,

      // Operational
      dailyProductionVal: op.dailyProduction ?? k.dailyProductionVal ?? 0,
      dailyProductionTarget: op.productionTarget ?? k.dailyProductionTarget ?? 0,
      dailyProductionProgress: op.productionAchievement ?? k.dailyProductionProgress ?? 0,
      dailyDispatchCount: op.dispatchCount ?? k.dailyDispatchCount ?? 0,
      dailyUnitsDispatched: op.dispatchedQuantity ?? k.dailyUnitsDispatched ?? 0,
      dailyDispatchPending: op.pendingDispatchOrders ?? k.dailyDispatchPending ?? 0,
      dailySalesVal: op.dailySales ?? k.dailySalesVal ?? 0,
      dailySalesOrders: op.dailySalesOrders ?? k.dailySalesOrders ?? 0,
      dailySalesGrowth: op.dailySalesGrowth ?? k.dailySalesGrowth ?? null,
      pendingOrdersCount: op.pendingOrders ?? k.pendingOrdersCount ?? 0,
      urgentOrdersCount: op.urgentOrders ?? k.urgentOrdersCount ?? 0,
      lowStockCount: op.lowStockItems !== undefined ? (op.lowStockItems + (op.outOfStockItems || 0)) : (k.lowStockCount ?? 0),
      criticalStockCount: op.outOfStockItems ?? k.criticalStockCount ?? 0,

      // Approvals
      pendingApprovals: {
        totalCount: app.totalCount ?? 0,
        purchaseOrders: app.purchaseOrders ?? { count: 0, items: [] },
        salaryBatches: app.salaryBatches ?? { count: 0 },
        downloadRequests: app.downloadRequests ?? { count: 0 },
        creditOverrides: app.creditOverrides ?? { count: 0 },
      },

      // Collections & Lists
      lowStockAlertList: backendStats?.lowStockAlertList || [],
      monthlyPerformance: (backendStats?.monthlyPerformance ?? []).map((month) =>
        month.hasPostedInvoices === false ? { ...month, estimatedProfit: null } : month
      ),
      monthlyRevenueData: backendStats?.monthlyRevenueData || [],
      monthlyProductionData: backendStats?.monthlyProductionData || [],
      salesDispatchTrendData: backendStats?.salesDispatchTrendData || [],
      expenseBreakdown: backendStats?.expenseBreakdown || [],
      departmentCosts: backendStats?.departmentCosts || [],
      orderProfitabilityByFilter: backendStats?.orderProfitabilityByFilter,
      orderProfitability: backendStats?.orderProfitability || [],
      topCustomers: backendStats?.topCustomers || [],
      topProductsData: backendStats?.topProductsData || [],
      ageingData: backendStats?.ageingData || [],
      recentOrders: backendStats?.recentOrders || [],
      executiveAlerts: backendStats?.executiveAlerts || [],
      productionData: backendStats?.productionData || [
        { name: 'Target', value: op.productionTarget ?? 0, fill: '#CBD5E1' },
        { name: 'Produced', value: op.dailyProduction ?? 0, fill: '#10b981' }
      ]
    };
  }, [backendStats]);

  const filteredRecentOrders = useMemo(() => {
    return fin.recentOrders.filter(o => {
      const q = orderSearch.trim().toLowerCase();
      const matchesSearch = !q || 
        o.id.toLowerCase().includes(q) || 
        o.cust.toLowerCase().includes(q) ||
        o.prod.toLowerCase().includes(q);
      const matchesStage = selectedOrderStage === 'All' || o.stage === selectedOrderStage;
      return matchesSearch && matchesStage;
    });
  }, [fin.recentOrders, orderSearch, selectedOrderStage]);

  const filteredProfitabilityList = useMemo(() => {
    if (fin.orderProfitabilityByFilter) {
      return fin.orderProfitabilityByFilter[profitabilityTab] || [];
    }
    return (fin.orderProfitability || []).filter(item => {
      if (profitabilityTab === 'All') return true;
      if (profitabilityTab === 'Most Profitable') return item.margin >= 30;
      if (profitabilityTab === 'Loss-Making') return item.margin < 0 || item.grossProfit < 0;
      if (profitabilityTab === 'High Transport') return item.category === 'High Transport' || (Number(item.directCost) > 10000);
      return true;
    });
  }, [fin.orderProfitability, fin.orderProfitabilityByFilter, profitabilityTab]);

  const handleNavigate = (view, sub) => {
    if (onNavigateView) {
      onNavigateView(view, sub);
    } else if (typeof window !== 'undefined') {
      window.location.assign(`/super-admin/${view}/${sub}`);
    }
  };

  return (
    <main className="super-dashboard super-admin-dashboard executive-command-center">
      
      {/* 1. Executive Dashboard Header */}
      <header className="dashboard-header" style={{ marginBottom: '16px' }}>
        <div className="dashboard-header-left">
          <div className="dashboard-header-icon" style={{ background: '#1e3a8a', color: '#60a5fa' }}>
            <Lucide.ShieldCheck size={28} />
          </div>
          <div className="dashboard-heading">
            <div className="dashboard-heading-row" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <h1>Super Admin Executive Command</h1>
              <span className="dashboard-badge badge-success" style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <span className="live-indicator-dot" />
                Live ERP Telemetry • Real-Time
              </span>
            </div>
            <p>Unified enterprise overview: revenue realization, expenditure control, factory output & approval workflows</p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {lastRefreshedAt && (
            <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>
              Updated {lastRefreshedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
          )}
          <button
            type="button"
            onClick={() => setRetryCounter(c => c + 1)}
            disabled={loadingStats}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '10px',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: '#1e293b',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: loadingStats ? 'not-allowed' : 'pointer',
              boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
              transition: 'all 0.2s ease'
            }}
          >
            <Lucide.RefreshCw size={14} className={loadingStats ? 'spin-animation' : ''} />
            <span>{loadingStats ? 'Syncing...' : 'Sync Telemetry'}</span>
          </button>
        </div>
      </header>

      {/* Filter Control Header */}
      <SuperAdminAnalyticsFilter
        title="Business Command Filter Control"
        showBranch={true}
        filterOptions={{
          branches: availableBranches
        }}
      />

      {/* Temporary Error Notice */}
      {statsError && (
        <div role="alert" style={{
          background: '#fef2f2',
          border: '1px solid #fecaca',
          color: '#b91c1c',
          borderRadius: '12px',
          padding: '12px 16px',
          marginBottom: '16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          fontSize: '13px',
          fontWeight: 600,
        }}>
          <span>⚠️ Live dashboard metrics sync warning: {statsError}</span>
          <button
            type="button"
            onClick={() => setRetryCounter(c => c + 1)}
            style={{
              background: '#dc2626',
              color: '#fff',
              border: 'none',
              borderRadius: '8px',
              padding: '6px 14px',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Retry Connection
          </button>
        </div>
      )}

      {loadingStats && !backendStats && <p role="status">Loading dashboard metrics…</p>}
      {backendStats && <>
      {/* 2. Executive Action Hub: Super Admin Approvals & Critical Items */}
      <section className="executive-action-hub" style={{ marginBottom: '22px' }}>
        <div className="sa-section-header" style={{ marginBottom: '12px' }}>
          <div className="sa-section-title-group">
            <Lucide.BellRing size={20} color="#dc2626" />
            <h2 className="sa-section-title">Executive Action Hub & Approvals</h2>
          </div>
          <span className="dashboard-badge badge-danger">
            {fin.pendingApprovals.totalCount + fin.executiveAlerts.filter(alert => !['po-approvals', 'salary-approvals', 'download-approvals'].includes(alert.id)).length} Action Items Active
          </span>
        </div>

        <div className="action-hub-grid" style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
          gap: '12px',
        }}>
          {/* Purchase Orders Pending Super Admin Approval */}
          <div className="action-hub-card" style={{
            background: fin.pendingApprovals.purchaseOrders.count > 0 ? '#fffbeb' : '#f8fafc',
            border: `1.5px solid ${fin.pendingApprovals.purchaseOrders.count > 0 ? '#fde68a' : '#e2e8f0'}`,
            borderRadius: '14px',
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#92400e' }}>Purchase Orders (PO)</span>
              <Lucide.FileCheck size={18} color="#d97706" />
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
              <span style={{ fontSize: '24px', fontWeight: 800, color: '#1e293b' }}>
                {fin.pendingApprovals.purchaseOrders.count}
              </span>
              <span style={{ fontSize: '12px', color: '#64748b' }}>Awaiting Sign-off</span>
            </div>
            <p style={{ margin: 0, fontSize: '11.5px', color: '#78350f', lineHeight: 1.3 }}>
              High-value purchase orders requiring Super Admin authorization
            </p>
            <button
              type="button"
              onClick={() => handleNavigate('procurement', 'super-admin')}
              style={{
                marginTop: 'auto',
                padding: '6px 12px',
                borderRadius: '8px',
                border: 'none',
                background: '#d97706',
                color: '#ffffff',
                fontSize: '11.5px',
                fontWeight: 750,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px'
              }}
            >
              Review PO Approvals →
            </button>
          </div>

          {/* Salary Payout Approvals */}
          <div className="action-hub-card" style={{
            background: fin.pendingApprovals.salaryBatches.count > 0 ? '#f0fdf4' : '#f8fafc',
            border: `1.5px solid ${fin.pendingApprovals.salaryBatches.count > 0 ? '#bbf7d0' : '#e2e8f0'}`,
            borderRadius: '14px',
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#166534' }}>Payroll & Salary</span>
              <Lucide.DollarSign size={18} color="#16a34a" />
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
              <span style={{ fontSize: '24px', fontWeight: 800, color: '#1e293b' }}>
                {fin.pendingApprovals.salaryBatches.count}
              </span>
              <span style={{ fontSize: '12px', color: '#64748b' }}>Disbursements Pending</span>
            </div>
            <p style={{ margin: 0, fontSize: '11.5px', color: '#14532d', lineHeight: 1.3 }}>
              Verified employee salaries pending Super Admin disbursement approval
            </p>
            <button
              type="button"
              onClick={() => handleNavigate('super-admin', 'salary-approvals')}
              style={{
                marginTop: 'auto',
                padding: '6px 12px',
                borderRadius: '8px',
                border: 'none',
                background: '#16a34a',
                color: '#ffffff',
                fontSize: '11.5px',
                fontWeight: 750,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px'
              }}
            >
              Review Salary Queue →
            </button>
          </div>

          {/* Export Download Approvals */}
          <div className="action-hub-card" style={{
            background: fin.pendingApprovals.downloadRequests.count > 0 ? '#eff6ff' : '#f8fafc',
            border: `1.5px solid ${fin.pendingApprovals.downloadRequests.count > 0 ? '#bfdbfe' : '#e2e8f0'}`,
            borderRadius: '14px',
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#1e40af' }}>Data Exports</span>
              <Lucide.Download size={18} color="#2563eb" />
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
              <span style={{ fontSize: '24px', fontWeight: 800, color: '#1e293b' }}>
                {fin.pendingApprovals.downloadRequests.count}
              </span>
              <span style={{ fontSize: '12px', color: '#64748b' }}>Export Requests</span>
            </div>
            <p style={{ margin: 0, fontSize: '11.5px', color: '#1e3a8a', lineHeight: 1.3 }}>
              Audit & approve staff requests to download customer, order or finance data
            </p>
            <button
              type="button"
              onClick={() => handleNavigate('super-admin', 'download-approvals')}
              style={{
                marginTop: 'auto',
                padding: '6px 12px',
                borderRadius: '8px',
                border: 'none',
                background: '#2563eb',
                color: '#ffffff',
                fontSize: '11.5px',
                fontWeight: 750,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px'
              }}
            >
              Manage Export Approvals →
            </button>
          </div>

          {/* Stockout Alert Card */}
          <div className="action-hub-card" style={{
            background: fin.criticalStockCount > 0 ? '#fff1f2' : '#f8fafc',
            border: `1.5px solid ${fin.criticalStockCount > 0 ? '#fecdd3' : '#e2e8f0'}`,
            borderRadius: '14px',
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#9f1239' }}>Inventory Health</span>
              <Lucide.AlertTriangle size={18} color="#e11d48" />
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
              <span style={{ fontSize: '24px', fontWeight: 800, color: fin.criticalStockCount > 0 ? '#e11d48' : '#1e293b' }}>
                {fin.criticalStockCount}
              </span>
              <span style={{ fontSize: '12px', color: '#64748b' }}>Zero-Stock Items</span>
            </div>
            <p style={{ margin: 0, fontSize: '11.5px', color: '#881337', lineHeight: 1.3 }}>
              {fin.lowStockCount} total items currently at or below minimum buffer threshold
            </p>
            <button
              type="button"
              onClick={() => handleNavigate('super-admin', 'all-stock')}
              style={{
                marginTop: 'auto',
                padding: '6px 12px',
                borderRadius: '8px',
                border: 'none',
                background: '#e11d48',
                color: '#ffffff',
                fontSize: '11.5px',
                fontWeight: 750,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px'
              }}
            >
              Inspect All Stock →
            </button>
          </div>
        </div>
      </section>

      {/* 3. Executive Core Financial Metrics (6 KPIs) */}
      <div className="sa-section-header">
        <div className="sa-section-title-group">
          <Lucide.Landmark size={20} color="#2563eb" />
          <h2 className="sa-section-title">Financial Telemetry & Revenue Realization</h2>
        </div>
        <span className="dashboard-badge badge-info">
          {loadingStats && !backendStats ? 'Syncing...' : activeDates.label}
        </span>
      </div>

      <section className="sa-financial-grid" style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
        gap: '16px',
        marginBottom: '24px'
      }}>
        {/* Posted invoices and booked orders */}
        <div className="sa-financial-card" style={{ '--kpi-accent': '#2563eb', borderTop: '4px solid #2563eb' }}>
          <div className="sa-card-top">
            <span className="sa-card-label">Total Invoiced Sales</span>
            <div className="sa-card-icon" style={{ color: '#2563eb', background: 'rgba(37, 99, 235, 0.1)' }}>
              <Lucide.IndianRupee size={16} />
            </div>
          </div>
          <div className="sa-card-val-row">
            <span className="sa-card-val">{formatCurrency(fin.totalSalesVal)}</span>
          </div>
          <div className="sa-card-subtext">
            {fin.totalOrdersCount > 0
              ? `${fin.totalOrdersCount} orders with posted invoices`
              : 'No posted invoices in this period'}
          </div>
          {fin.bookedOrderCount !== undefined && (
            <div className="sa-card-subtext">
              {formatNumber(fin.bookedOrderCount)} booked orders · {formatCurrency(fin.bookedOrderValue)}
            </div>
          )}
          <div className="sa-card-footer">
            <span className={fin.salesGrowthPercent !== null && fin.salesGrowthPercent < 0 ? "kpi-danger" : "kpi-success"}>
              {fin.salesGrowthPercent !== null
                ? `${fin.salesGrowthPercent >= 0 ? '↑ +' : '↓ '}${fin.salesGrowthPercent}% vs Prior Period`
                : 'Based on invoice posting dates'}
            </span>
          </div>
        </div>

        {/* Realized Cash Collected */}
        <div className="sa-financial-card" style={{ '--kpi-accent': '#10b981', borderTop: '4px solid #10b981' }}>
          <div className="sa-card-top">
            <span className="sa-card-label">Verified Cash Collections</span>
            <div className="sa-card-icon" style={{ color: '#10b981', background: 'rgba(16, 185, 129, 0.1)' }}>
              <Lucide.CheckCircle size={16} />
            </div>
          </div>
          <div className="sa-card-val-row">
            <span className="sa-card-val">{formatCurrency(fin.revenueCollected)}</span>
          </div>
          <div className="sa-card-subtext">Finance-Verified Cash Realized</div>
          <div className="sa-card-footer">
            <span className={fin.collectionEfficiency === null ? 'kpi-warning' : 'kpi-success'} style={{ fontWeight: 700 }}>
              {fin.collectionEfficiency === null
                ? 'Collection ratio unavailable without invoiced sales'
                : `${fin.collectionEfficiency}% of period invoiced sales`}
            </span>
          </div>
        </div>

        {/* Outstanding Receivables */}
        <div className="sa-financial-card" title={fin.receivablesAsOf ? `As of ${fin.receivablesAsOf}` : undefined} style={{ '--kpi-accent': '#f43f5e', borderTop: '4px solid #f43f5e' }}>
          <div className="sa-card-top">
            <span className="sa-card-label">Outstanding Receivables</span>
            <div className="sa-card-icon" style={{ color: '#f43f5e', background: 'rgba(244, 63, 94, 0.1)' }}>
              <Lucide.Clock size={16} />
            </div>
          </div>
          <div className="sa-card-val-row">
            <span className="sa-card-val">{fin.hasPostedInvoiceHistory ? formatCurrency(fin.outstandingReceivables) : 'Unavailable'}</span>
          </div>
          <div className="sa-card-subtext">
            {fin.hasPostedInvoiceHistory
              ? `${fin.pendingInvoicesCount} open invoices across ${fin.activeCustomersCount} customers`
              : 'No posted invoices in the ERP register'}
            {fin.receivablesAsOf && ` as of ${fin.receivablesAsOf}`}
          </div>
          {fin.hasPostedInvoiceHistory && (
            <div className="sa-card-footer">
              <span className={fin.overdueAmount > 0 ? 'kpi-danger' : 'kpi-success'}>
                {fin.overdueAmount > 0 ? `${formatCurrency(fin.overdueAmount)} overdue on posted invoices` : 'No overdue posted invoices'}
              </span>
            </div>
          )}
        </div>

        {/* Total Operating Expense */}
        <div className="sa-financial-card" style={{ '--kpi-accent': '#8b5cf6', borderTop: '4px solid #8b5cf6' }}>
          <div className="sa-card-top">
            <span className="sa-card-label">Total Company Expenditure</span>
            <div className="sa-card-icon" style={{ color: '#8b5cf6', background: 'rgba(139, 92, 246, 0.1)' }}>
              <Lucide.CreditCard size={16} />
            </div>
          </div>
          <div className="sa-card-val-row">
            <span className="sa-card-val">{formatCurrency(fin.totalBusinessExpense)}</span>
          </div>
          <div className="sa-card-subtext">Recorded Finance Expenses and Paid or Approved Claims</div>
          <div className="sa-card-footer">
            <span className="kpi-warning">ERP Tracked Outflows Only</span>
          </div>
        </div>

        {/* Invoiced sales less tracked expenses */}
        <div className="sa-financial-card" style={{ '--kpi-accent': '#6366f1', borderTop: '4px solid #6366f1' }}>
          <div className="sa-card-top">
            <span className="sa-card-label">Sales Less Tracked Expenses</span>
            <div className="sa-card-icon" style={{ color: '#6366f1', background: 'rgba(99, 102, 241, 0.1)' }}>
              <Lucide.TrendingUp size={16} />
            </div>
          </div>
          <div className="sa-card-val-row">
            <span className="sa-card-val" style={{ color: fin.totalOrdersCount === 0 ? undefined : fin.estimatedNetProfit >= 0 ? '#10b981' : '#ef4444' }}>
              {fin.totalOrdersCount > 0 ? formatCurrency(fin.estimatedNetProfit) : 'Unavailable'}
            </span>
          </div>
          <div className="sa-card-subtext">Invoiced Sales Less Recorded Expenses</div>
          <div className="sa-card-footer">
            <span className={fin.profitMarginPercent === null ? 'kpi-warning' : fin.profitMarginPercent >= 20 ? 'kpi-success' : fin.profitMarginPercent >= 0 ? 'kpi-warning' : 'kpi-danger'}>
              {fin.profitMarginPercent === null
                ? 'Margin unavailable without invoiced sales'
                : `${fin.profitMarginPercent}% of invoiced sales`}
            </span>
          </div>
        </div>

        {/* Factory Output & Active Orders */}
        <div className="sa-financial-card" style={{ '--kpi-accent': '#0891b2', borderTop: '4px solid #0891b2' }}>
          <div className="sa-card-top">
            <span className="sa-card-label">Factory & Order Pipeline</span>
            <div className="sa-card-icon" style={{ color: '#0891b2', background: 'rgba(8, 145, 178, 0.1)' }}>
              <Lucide.Factory size={16} />
            </div>
          </div>
          <div className="sa-card-val-row">
            <span className="sa-card-val">{formatNumber(fin.dailyProductionVal)} Units</span>
          </div>
          <div className="sa-card-subtext">{fin.pendingOrdersCount} Open Orders ({fin.urgentOrdersCount} Urgent)</div>
          <div className="sa-card-footer">
            <span className={fin.dailyProductionProgress >= 80 ? 'kpi-success' : 'kpi-warning'}>
              ★ {fin.dailyProductionProgress}% of Plant Quota
            </span>
          </div>
        </div>
      </section>

      {/* 4. Fiscal Performance (P&L Chart & Table) + Dynamic Receivables Aging Grid */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: '20px', marginBottom: '24px' }}>
        
        {/* Monthly P&L Overview (Span 7) */}
        <div className="dashboard-card" style={{ gridColumn: 'span 7', padding: '20px' }}>
          <div className="card-header" style={{ marginBottom: '14px' }}>
            <div className="card-heading">
              <h3 className="card-title">Fiscal Performance: Revenue vs Realization vs Costs</h3>
              <p className="card-subtitle">Recognized Sales vs Verified Cash vs Tracked Costs (₹ in Lakhs)</p>
            </div>
            <span className="dashboard-badge badge-info">Last 4 Months</span>
          </div>

          <div style={{ width: '100%', minWidth: 0, height: '300px' }}>
            {mounted && (
              <ResponsiveWrapper height={300}>
                {(w, h) => (
                  <ComposedChart width={w} height={h} data={fin.monthlyPerformance} margin={{ top: 12, right: 12, left: -6, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="month" tick={{ fontSize: 12, fontWeight: 700, fill: '#475569' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={42} tickFormatter={(val) => `₹${val}L`} />
                    <Tooltip content={<CustomTooltip formatter={(val) => `₹${val} Lakh`} />} />
                    <Legend />
                    <Bar dataKey="revenue" name="Invoiced Sales (₹L)" fill="#2563eb" radius={[4, 4, 0, 0]} barSize={22} />
                    <Bar dataKey="collected" name="Cash Collected (₹L)" fill="#10b981" radius={[4, 4, 0, 0]} barSize={22} />
                    <Bar dataKey="expense" name="Expenditure (₹L)" fill="#ef4444" radius={[4, 4, 0, 0]} barSize={22} />
                    <Line type="monotone" dataKey="estimatedProfit" name="Sales Less Tracked Expenses (₹L)" stroke="#8b5cf6" strokeWidth={3} dot={{ r: 4 }} />
                  </ComposedChart>
                )}
              </ResponsiveWrapper>
            )}
          </div>

          {/* Tabular P&L Summary */}
          <div className="dashboard-table-wrapper" style={{ marginTop: '16px' }}>
            <table>
              <thead>
                <tr>
                  <th>Fiscal Month</th>
                  <th style={{ textAlign: 'right' }}>Invoiced Sales</th>
                  <th style={{ textAlign: 'right' }}>Cash Collected</th>
                  <th style={{ textAlign: 'right' }}>Total Expense</th>
                  <th style={{ textAlign: 'right' }}>Sales Less Tracked Expenses</th>
                </tr>
              </thead>
              <tbody>
                {fin.monthlyPerformance.map((row, i) => (
                  <tr key={i}>
                    <td style={{ fontWeight: 750, color: '#1e293b' }}>{row.month}</td>
                    <td style={{ textAlign: 'right', fontWeight: 750, color: '#2563eb' }}>₹{row.revenue} L</td>
                    <td style={{ textAlign: 'right', fontWeight: 750, color: '#10b981' }}>₹{row.collected} L</td>
                    <td style={{ textAlign: 'right', color: '#ef4444' }}>₹{row.expense} L</td>
                    <td style={{ textAlign: 'right', fontWeight: 800, color: row.estimatedProfit === null ? undefined : row.estimatedProfit >= 0 ? '#8b5cf6' : '#dc2626' }}>
                      {row.estimatedProfit === null ? 'Unavailable' : `₹${row.estimatedProfit} L`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Dynamic Receivables Aging (Span 5) */}
        <div className="dashboard-card" style={{ gridColumn: 'span 5', padding: '20px' }}>
          <div className="card-header" style={{ marginBottom: '14px' }}>
            <div className="card-heading">
              <h3 className="card-title">Receivables Aging Analysis</h3>
              <p className="card-subtitle">
                {fin.hasPostedInvoiceHistory
                  ? `Outstanding posted invoices by age (total ${formatCurrency(fin.outstandingReceivables)})`
                  : 'No posted invoices available to age for this date'}
              </p>
            </div>
            {fin.hasPostedInvoiceHistory && (
              <span className={`dashboard-badge ${fin.overdueAmount > 0 ? 'badge-danger' : 'badge-success'}`}>
                {fin.overdueAmount > 0 ? `${formatCurrency(fin.overdueAmount)} overdue` : 'No overdue posted invoices'}
              </span>
            )}
          </div>

          {fin.hasPostedInvoiceHistory && <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', marginBottom: '18px' }}>
            <div style={{ width: '140px', height: '140px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {mounted && (
                <PieChart width={140} height={140}>
                  <Pie data={fin.ageingData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={38} outerRadius={62} paddingAngle={3}>
                    {fin.ageingData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} stroke="#ffffff" strokeWidth={2} />
                    ))}
                  </Pie>
                  <Tooltip content={<CustomTooltip formatter={(val) => `₹${val} Lakh`} />} />
                </PieChart>
              )}
            </div>

            <div style={{ flex: 1, minWidth: '180px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {fin.ageingData.map((b, i) => (
                <div key={i} style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '6px 10px',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  border: '1px solid #f1f5f9'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: b.color }} />
                    <span style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>{b.name}</span>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <strong style={{ fontSize: '12px', color: '#1e293b' }}>₹{b.value} L</strong>
                    <span style={{ fontSize: '10.5px', color: '#64748b', display: 'block' }}>({b.count} invoices)</span>
                  </div>
                </div>
              ))}
            </div>
          </div>}

          <div style={{
            background: '#eff6ff',
            border: '1px solid #dbeafe',
            borderRadius: '10px',
            padding: '10px 14px',
            fontSize: '12px',
            color: '#1e40af',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px'
          }}>
            {fin.hasPostedInvoiceHistory && <span>{fin.activeCustomersCount} customers with open posted invoices</span>}
            <button
              type="button"
              onClick={() => handleNavigate('analytics', 'finance')}
              style={{
                background: '#2563eb',
                color: '#ffffff',
                border: 'none',
                padding: '4px 10px',
                borderRadius: '6px',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              Finance Ledger →
            </button>
          </div>
        </div>

      </section>

      {/* 5. Operational Velocity (Production Yield vs Target & 14-Day Sales/Dispatch Trend) */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: '20px', marginBottom: '24px' }}>
        
        {/* Daily Production vs Quota (Span 5) */}
        <div className="dashboard-card" style={{ gridColumn: 'span 5', padding: '20px' }}>
          <div className="card-header" style={{ marginBottom: '14px' }}>
            <div className="card-heading">
              <h3 className="card-title">Daily Factory Output vs Target</h3>
              <p className="card-subtitle">Real production reports vs active plant quota ({formatNumber(fin.dailyProductionTarget)} Units)</p>
            </div>
            <span className="dashboard-badge badge-success">{fin.dailyProductionProgress}% Yield</span>
          </div>

          <div style={{ width: '100%', minWidth: 0, height: '220px' }}>
            {mounted && (
              <ResponsiveWrapper height={220}>
                {(w, h) => (
                  <BarChart width={w} height={h} data={fin.productionData} margin={{ top: 18, right: 16, left: -10, bottom: 4 }}>
                    <CartesianGrid vertical={false} stroke="#f1f5f9" strokeDasharray="3 3" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "#64748b", fontSize: 11, fontWeight: 650 }} />
                    <YAxis axisLine={false} tickLine={false} width={40} tick={{ fill: "#64748b", fontSize: 11 }} />
                    <Tooltip content={<CustomTooltip formatter={(val) => `${formatNumber(val)} Units`} />} />
                    <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={60}>
                      {fin.productionData.map((entry, idx) => (
                        <Cell key={`cell-${idx}`} fill={entry.fill || '#10b981'} />
                      ))}
                    </Bar>
                  </BarChart>
                )}
              </ResponsiveWrapper>
            )}
          </div>

          <div style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '10px',
            marginTop: '12px',
            paddingTop: '12px',
            borderTop: '1px solid #f1f5f9'
          }}>
            <div style={{ background: '#f8fafc', padding: '8px 12px', borderRadius: '8px' }}>
              <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>Daily Target</span>
              <strong style={{ fontSize: '14px', color: '#1e293b' }}>{formatNumber(fin.dailyProductionTarget)} Units</strong>
            </div>
            <div style={{ background: '#f0fdf4', padding: '8px 12px', borderRadius: '8px' }}>
              <span style={{ fontSize: '11px', color: '#166534', display: 'block' }}>Actual Output</span>
              <strong style={{ fontSize: '14px', color: '#16a34a' }}>{formatNumber(fin.dailyProductionVal)} Units</strong>
            </div>
          </div>
        </div>

        {/* 14-Day Sales & Dispatch Velocity (Span 7) */}
        <div className="dashboard-card" style={{ gridColumn: 'span 7', padding: '20px' }}>
          <div className="card-header" style={{ marginBottom: '14px' }}>
            <div className="card-heading">
              <h3 className="card-title">14-Day Sales & Dispatch Velocity</h3>
              <p className="card-subtitle">Invoiced Sales (₹L) vs Dispatched Units vs Confirmed Orders</p>
            </div>
            <span className="dashboard-badge badge-info">14-Day Trajectory</span>
          </div>

          <div style={{ width: '100%', minWidth: 0, height: '260px' }}>
            {mounted && (
              <ResponsiveWrapper height={260}>
                {(w, h) => (
                  <ComposedChart width={w} height={h} data={fin.salesDispatchTrendData} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "#64748b" }} minTickGap={20} />
                    <YAxis yAxisId="sales" axisLine={false} tickLine={false} width={34} tick={{ fontSize: 11, fill: "#64748b" }} tickFormatter={(v) => `₹${v}L`} />
                    <YAxis yAxisId="units" orientation="right" axisLine={false} tickLine={false} width={36} tick={{ fontSize: 11, fill: "#64748b" }} />
                    <Tooltip content={<CustomTooltip />} />
                    <Legend />
                    <Area yAxisId="sales" type="monotone" dataKey="sales" name="Sales (₹ Lakh)" fill="rgba(37, 99, 235, 0.12)" stroke="#2563eb" strokeWidth={2.5} />
                    <Line yAxisId="units" type="monotone" dataKey="dispatch" name="Dispatched Units" stroke="#10b981" strokeWidth={2.5} dot={{ r: 3 }} />
                    <Line yAxisId="sales" type="monotone" dataKey="orders" name="Orders Count" stroke="#8b5cf6" strokeWidth={2} strokeDasharray="4 4" dot={{ r: 3 }} />
                  </ComposedChart>
                )}
              </ResponsiveWrapper>
            )}
          </div>
        </div>

      </section>

      {/* 6. Expenditure Centers & Department Cost Breakdown */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: '20px', marginBottom: '24px' }}>
        
        {/* Real Expense Breakdown (Span 5) */}
        <div className="dashboard-card" style={{ gridColumn: 'span 5', padding: '20px' }}>
          <div className="card-header" style={{ marginBottom: '14px' }}>
            <div className="card-heading">
              <h3 className="card-title">Corporate Expenditure Breakdown</h3>
              <p className="card-subtitle">Verified expense allocation ({formatCurrency(fin.totalBusinessExpense)})</p>
            </div>
            <span className="dashboard-badge badge-info">Expense Categories</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
            <div style={{ width: '140px', height: '140px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {mounted && (
                <PieChart width={140} height={140}>
                  <Pie data={fin.expenseBreakdown} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={38} outerRadius={62} paddingAngle={3}>
                    {fin.expenseBreakdown.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} stroke="#ffffff" strokeWidth={2} />
                    ))}
                  </Pie>
                  <Tooltip content={<CustomTooltip formatter={(val) => `₹${val} Lakh`} />} />
                </PieChart>
              )}
            </div>

            <div style={{ flex: 1, minWidth: '160px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {fin.expenseBreakdown.length === 0 ? (
                <span style={{ fontSize: '12px', color: '#64748b' }}>No expense claims recorded for this period.</span>
              ) : (
                fin.expenseBreakdown.map((ex, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden' }}>
                      <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: ex.color, flexShrink: 0 }} />
                      <span style={{ color: '#334155', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{ex.name}</span>
                    </div>
                    <strong style={{ color: '#1e293b' }}>{ex.percent}%</strong>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Department Operational Cost Centers (Span 7) */}
        <div className="dashboard-card" style={{ gridColumn: 'span 7', padding: '20px' }}>
          <div className="card-header" style={{ marginBottom: '14px' }}>
            <div className="card-heading">
              <h3 className="card-title">Department Operational Cost Centers</h3>
              <p className="card-subtitle">Real expenses logged across company operational units</p>
            </div>
            <span className="dashboard-badge badge-warning">Internal Cost Centers</span>
          </div>

          <div className="dashboard-table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Department / Operating Unit</th>
                  <th style={{ textAlign: 'right' }}>Tracked Cost (₹)</th>
                </tr>
              </thead>
              <tbody>
                {fin.departmentCosts.length === 0 ? (
                  <tr>
                    <td colSpan={2} style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>
                      No department expenses recorded for the selected period.
                    </td>
                  </tr>
                ) : (
                  fin.departmentCosts.map((d, idx) => (
                    <tr key={idx}>
                      <td style={{ fontWeight: 700, color: d.accent || '#1e293b' }}>{d.name}</td>
                      <td style={{ textAlign: 'right', fontWeight: 750, color: '#1e293b' }}>
                        {d.cost || (typeof d.costVal === 'string' ? d.costVal : formatCurrency(d.costVal || 0))}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

      </section>

      {/* 7. Client & Product Performance Leaders (Top 5 Customers & Top 5 Products) */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: '20px', marginBottom: '24px' }}>
        
        {/* Top 5 Customers (Span 6) */}
        <div className="dashboard-card" style={{ gridColumn: 'span 6', padding: '20px' }}>
          <div className="card-header" style={{ marginBottom: '14px' }}>
            <div className="card-heading">
              <h3 className="card-title">Top Performing Clients</h3>
              <p className="card-subtitle">Highest invoiced volume clients this period</p>
            </div>
            <span className="dashboard-badge badge-success">Top 5 Clients</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {fin.topCustomers.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '32px 16px', color: '#64748b', fontSize: '13px' }}>
                No customer sales found for the selected period.
              </div>
            ) : (
              fin.topCustomers.map((cust, idx) => (
                <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b' }}>{cust.name}</span>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#2563eb' }}>{cust.revenue}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '11px', color: '#64748b' }}>{cust.orders} Invoiced Orders</span>
                    <span style={{ fontSize: '11px', color: '#10b981', fontWeight: 700 }}>Active Debtor Account</span>
                  </div>
                  <div className="kpi-progress" style={{ height: '4px', marginTop: '2px', background: '#f1f5f9' }}>
                    <div className="kpi-progress-value" style={{ '--progress': `${Math.max(25, 100 - idx * 16)}%`, background: '#2563eb' }} />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Top 5 Products (Span 6) */}
        <div className="dashboard-card" style={{ gridColumn: 'span 6', padding: '20px' }}>
          <div className="card-header" style={{ marginBottom: '14px' }}>
            <div className="card-heading">
              <h3 className="card-title">Top Products by Booked Sales</h3>
              <p className="card-subtitle">Share of booked order value</p>
            </div>
            <span className="dashboard-badge badge-info">Top 5 Items</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
            <div style={{ width: '140px', height: '140px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {mounted && (
                <PieChart width={140} height={140}>
                  <Pie data={fin.topProductsData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={38} outerRadius={62} paddingAngle={3}>
                    {fin.topProductsData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} stroke="#ffffff" strokeWidth={2} />
                    ))}
                  </Pie>
                  <Tooltip content={<CustomTooltip formatter={(val) => `₹${val} Lakh`} />} />
                </PieChart>
              )}
            </div>

            <div style={{ flex: 1, minWidth: '180px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {fin.topProductsData.length === 0 ? (
                <span style={{ fontSize: '12px', color: '#64748b' }}>No product order lines found for this period.</span>
              ) : (
                fin.topProductsData.map((prod, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden' }}>
                      <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: prod.color, flexShrink: 0 }} />
                      <span style={{ fontSize: '12px', fontWeight: 650, color: '#334155', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {prod.name}
                      </span>
                    </div>
                    <span style={{ fontSize: '12px', fontWeight: 800, color: '#1e293b' }}>{prod.percent}%</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

      </section>

      {/* 8. Order-Wise Profitability Control */}
      <section className="order-profitability-section" style={{ marginBottom: '24px' }}>
        <div className="sa-section-header">
          <div className="sa-section-title-group">
            <Lucide.DollarSign size={20} color="#10b981" />
            <h2 className="sa-section-title">Order-Wise Profitability Telemetry</h2>
          </div>
        </div>

        <div className="dashboard-card" style={{ padding: '20px' }}>
          <div className="card-header" style={{ flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
            <div>
              <h3 className="card-title">Recent Booked Order Value After Freight</h3>
              <p className="card-subtitle">Latest 15 matching orders by order date</p>
            </div>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {['All', 'Most Profitable', 'Loss-Making', 'High Transport'].map(tab => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setProfitabilityTab(tab)}
                  className={`dashboard-filter-button ${profitabilityTab === tab ? 'is-active' : ''}`}
                  style={{
                    padding: '6px 12px',
                    fontSize: '12px',
                    borderRadius: '8px',
                    background: profitabilityTab === tab ? '#2563eb' : '#f1f5f9',
                    color: profitabilityTab === tab ? '#ffffff' : '#475569',
                    fontWeight: 700
                  }}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          <div className="dashboard-table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Order No</th>
                  <th>Customer</th>
                  <th>Item Description</th>
                  <th>Qty</th>
                  <th>Booked Value</th>
                  <th>Freight / Cost</th>
                  <th>Value After Freight</th>
                  <th>Margin %</th>
                  <th>Category</th>
                </tr>
              </thead>
              <tbody>
                {filteredProfitabilityList.length === 0 ? (
                  <tr>
                    <td colSpan={9} style={{ textAlign: 'center', padding: '32px', color: '#64748b' }}>
                      No orders match this filter in the selected period.
                    </td>
                  </tr>
                ) : (
                  filteredProfitabilityList.slice(0, 15).map((ord, idx) => (
                    <tr key={idx}>
                      <td style={{ fontWeight: 750, color: '#2563eb' }}>{ord.id}</td>
                      <td style={{ fontWeight: 700, color: '#1e293b' }}>{ord.cust}</td>
                      <td style={{ color: '#475569', maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {ord.prod}
                      </td>
                      <td style={{ fontWeight: 650 }}>{ord.qty}</td>
                      <td style={{ fontWeight: 750, color: '#1e293b' }}>₹{formatNumber(ord.sales)}</td>
                      <td style={{ fontWeight: 650, color: '#475569' }}>₹{formatNumber(ord.directCost || ord.totalCost || 0)}</td>
                      <td style={{ fontWeight: 800, color: ord.grossProfit < 0 ? '#ef4444' : '#10b981' }}>
                        ₹{formatNumber(ord.grossProfit)}
                      </td>
                      <td>
                        <span className={`dashboard-badge ${ord.margin < 0 ? 'badge-danger' : ord.margin >= 30 ? 'badge-success' : 'badge-warning'}`}>
                          {formatPercent(ord.margin)}
                        </span>
                      </td>
                      <td>
                        <span className="dashboard-badge badge-info">{ord.category}</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* 9. Recent Orders Live Queue & Real Specifications */}
      <section className="dashboard-card" style={{ padding: '20px', marginBottom: '24px' }}>
        <div className="card-header" style={{ flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
          <div className="card-heading">
            <h3 className="card-title">Recent Orders Queue & Technical Specifications</h3>
            <p className="card-subtitle">Real-time fulfillment tracking across plant departments</p>
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative' }}>
              <input
                type="text"
                placeholder="Search order or client..."
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                style={{
                  height: '34px',
                  padding: '0 10px 0 32px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  fontSize: '12.5px',
                  minWidth: '200px'
                }}
              />
              <Lucide.Search size={14} color="#94a3b8" style={{ position: 'absolute', left: '10px', top: '10px' }} />
            </div>

            <select
              value={selectedOrderStage}
              onChange={(e) => setSelectedOrderStage(e.target.value)}
              style={{
                height: '34px',
                padding: '0 10px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                fontSize: '12.5px',
                fontWeight: 700,
                backgroundColor: '#ffffff'
              }}
            >
              {['All', 'Production', 'QC', 'Dispatch', 'Delivered'].map(stage => (
                <option key={stage} value={stage}>{stage} Stage</option>
              ))}
            </select>
          </div>
        </div>

        <div className="dashboard-table-wrapper">
          <table className="dashboard-table">
            <thead>
              <tr>
                <th>Order No</th>
                <th>Client / Customer</th>
                <th>Primary Item</th>
                <th>Quantity</th>
                <th>Workflow Stage</th>
                <th>Order Value</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredRecentOrders.length > 0 ? (
                filteredRecentOrders.map((ord, idx) => (
                  <tr key={idx}>
                    <td style={{ fontWeight: 750, color: '#2563eb' }}>{ord.id}</td>
                    <td style={{ fontWeight: 700, color: '#1e293b' }}>{ord.cust}</td>
                    <td style={{ color: '#475569', maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {ord.prod}
                    </td>
                    <td style={{ fontWeight: 650 }}>{ord.qty}</td>
                    <td>
                      <span className={`dashboard-badge ${
                        ord.stage === 'Delivered' ? 'badge-success' :
                        ord.stage === 'Production' ? 'badge-info' :
                        ord.stage === 'QC' ? 'badge-warning' : 'badge-danger'
                      }`}>
                        {ord.stage}
                      </span>
                    </td>
                    <td style={{ fontWeight: 800, color: '#1e293b' }}>{ord.amount}</td>
                    <td>
                      <button
                        type="button"
                        onClick={() => setSelectedSpecOrder(ord)}
                        style={{
                          padding: '6px 12px',
                          borderRadius: '8px',
                          border: '1px solid #bfdbfe',
                          background: '#eff6ff',
                          color: '#1d4ed8',
                          fontSize: '11.5px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}
                      >
                        <Lucide.Eye size={12} />
                        <span>View Specs</span>
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '32px', color: '#64748b' }}>
                    No recent orders match your criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 10. Dynamic Product Specification Modal (100% Real Database Items) */}
      {selectedSpecOrder && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.7)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div style={{
            background: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: '20px',
            width: '100%',
            maxWidth: '620px',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column'
          }}>
            {/* Modal Header */}
            <div style={{
              padding: '20px 24px',
              borderBottom: '1px solid #e2e8f0',
              background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
              color: '#ffffff',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <div>
                <span style={{ fontSize: '11px', fontWeight: 'bold', color: '#38bdf8', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                  Live Technical Specification Profile
                </span>
                <h3 style={{ margin: '4px 0 0 0', fontSize: '18px', fontWeight: '800' }}>
                  Order {selectedSpecOrder.id}
                </h3>
              </div>
              <button 
                type="button"
                onClick={() => setSelectedSpecOrder(null)}
                style={{
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: 'none',
                  color: '#ffffff',
                  fontSize: '18px',
                  cursor: 'pointer',
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '18px', overflowY: 'auto', maxHeight: '65vh' }}>
              {/* Order Meta Info */}
              <div style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '12px',
                padding: '14px 18px',
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '12px'
              }}>
                <div>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>Client / Customer</span>
                  <strong style={{ fontSize: '14px', color: '#1e293b' }}>{selectedSpecOrder.cust}</strong>
                </div>
                <div>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>Workflow Stage</span>
                  <strong style={{ fontSize: '14px', color: '#2563eb' }}>{selectedSpecOrder.stage}</strong>
                </div>
                <div>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>Payment Terms</span>
                  <strong style={{ fontSize: '13px', color: '#1e293b' }}>{selectedSpecOrder.paymentTermsDays} Days</strong>
                </div>
                <div>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>Delivery Terms</span>
                  <strong style={{ fontSize: '13px', color: '#1e293b' }}>{selectedSpecOrder.deliveryTerms}</strong>
                </div>
              </div>

              {/* Real Order Items Specs */}
              <div>
                <h4 style={{ margin: '0 0 10px 0', fontSize: '13px', fontWeight: '800', color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Order Line Items & Specifications
                </h4>

                {selectedSpecOrder.totalItemCount > selectedSpecOrder.items.length && (
                  <p>Showing {selectedSpecOrder.items.length} of {selectedSpecOrder.totalItemCount} line items.</p>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {(selectedSpecOrder.items && selectedSpecOrder.items.length > 0) ? (
                    selectedSpecOrder.items.map((it, idx) => (
                      <div key={idx} style={{
                        border: '1px solid #e2e8f0',
                        borderRadius: '10px',
                        padding: '12px 16px',
                        background: '#ffffff'
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                          <strong style={{ fontSize: '14px', color: '#1e293b' }}>{it.name}</strong>
                          <span style={{ fontSize: '12px', fontWeight: 750, color: '#2563eb' }}>
                            {formatNumber(it.quantity)} {it.unit}
                          </span>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', fontSize: '12px', color: '#64748b' }}>
                          <div>Unit Price: <strong style={{ color: '#1e293b' }}>₹{formatNumber(it.unitPrice)}</strong></div>
                          <div>Line Total: <strong style={{ color: '#1e293b' }}>₹{formatNumber(it.lineTotal)}</strong></div>
                          <div>Category: <strong style={{ color: '#1e293b' }}>{it.category || 'Standard'}</strong></div>
                        </div>

                        {it.specifications && typeof it.specifications === 'object' && Object.keys(it.specifications).length > 0 && (
                          <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px dashed #e2e8f0' }}>
                            <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', display: 'block', marginBottom: '4px' }}>
                              Engineered Parameters
                            </span>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                              {Object.entries(it.specifications).map(([k, v], sIdx) => (
                                <div key={sIdx} style={{ fontSize: '11.5px', color: '#334155' }}>
                                  <span style={{ color: '#64748b' }}>{k}:</span> <strong>{String(v)}</strong>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ))
                  ) : (
                    <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px', fontSize: '13px', color: '#64748b' }}>
                      Primary Product: <strong style={{ color: '#1e293b' }}>{selectedSpecOrder.prod}</strong> ({selectedSpecOrder.qty})
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div style={{
              padding: '16px 24px',
              borderTop: '1px solid #e2e8f0',
              background: '#f8fafc',
              display: 'flex',
              justifyContent: 'flex-end'
            }}>
              <button 
                type="button"
                onClick={() => setSelectedSpecOrder(null)}
                style={{
                  padding: '8px 18px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#475569',
                  fontWeight: '700',
                  fontSize: '12.5px',
                  cursor: 'pointer'
                }}
              >
                Close Specification
              </button>
            </div>
          </div>
        </div>
      )}

      </>}
    </main>
  );
}
