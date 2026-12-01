'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Target, TrendingUp, DollarSign, Users,
  Plus, Search, RefreshCw, Eye, Edit2, Trash2, CheckCircle2,
  FileSpreadsheet, ArrowUpRight, ShieldCheck, UserX
} from 'lucide-react';
import './TargetManagement.css';
import { exportToExcel } from '../../../../services/export.service';

const WORD_TO_NUM = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20
};

function formatLocalDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getPeriodDateRange(period) {
  const now = new Date();
  if (period === 'Quarterly') {
    const q = Math.floor(now.getMonth() / 3);
    return {
      startDate: formatLocalDate(new Date(now.getFullYear(), q * 3, 1)),
      endDate: formatLocalDate(new Date(now.getFullYear(), q * 3 + 3, 0))
    };
  }
  if (period === 'Yearly') {
    const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    return {
      startDate: formatLocalDate(new Date(fyStartYear, 3, 1)),
      endDate: formatLocalDate(new Date(fyStartYear + 1, 2, 31))
    };
  }
  // Monthly (default)
  return {
    startDate: formatLocalDate(new Date(now.getFullYear(), now.getMonth(), 1)),
    endDate: formatLocalDate(new Date(now.getFullYear(), now.getMonth() + 1, 0))
  };
}

function normalizeDate(d) {
  if (!d) return '';
  if (typeof d === 'string') return d.slice(0, 10);
  try {
    return formatLocalDate(new Date(d));
  } catch {
    return '';
  }
}

export default function SalesTargetManagementView({
  salesTargets = [],
  setSalesTargets,
  salesReps = [],
  unassignedReps = [],
  isLoading = false,
  usersList = [],
  apiClient,
  showToast,
  fireSwal,
  queryClient,
  onRefresh
}) {
  const [activeTab, setActiveTab] = useState('ASSIGNED'); // 'ASSIGNED' | 'UNASSIGNED'
  const [searchQuery, setSearchQuery] = useState('');
  const [periodFilter, setPeriodFilter] = useState('ALL'); // 'ALL' | 'Monthly' | 'Quarterly' | 'Yearly'
  const [statusFilter, setStatusFilter] = useState('ALL'); // 'ALL' | 'ACHIEVED' | 'ON_TRACK' | 'ATTENTION' | 'BEHIND'
  const [salespersonFilter, setSalespersonFilter] = useState('ALL'); // 'ALL' | 'CORE' | 'SUPER' | salespersonId

  // Fallback live users fetch ONLY if backend salesReps wasn't provided by parent
  const [fallbackUsers, setFallbackUsers] = useState([]);

  useEffect(() => {
    let isMounted = true;
    if (apiClient && (!Array.isArray(salesReps) || salesReps.length === 0)) {
      apiClient.get('/admin/users')
        .then(res => {
          const raw = res.data?.data || res.data?.users || res.data || [];
          if (isMounted && Array.isArray(raw)) {
            setFallbackUsers(raw);
          }
        })
        .catch(() => {});
    }
    return () => { isMounted = false; };
  }, [apiClient, salesReps]);

  // Modals state
  const [showTargetModal, setShowTargetModal] = useState(false);
  const [modalMode, setModalMode] = useState('create'); // 'create' | 'edit'
  const [selectedTarget, setSelectedTarget] = useState(null);
  const [showOrdersModal, setShowOrdersModal] = useState(false);
  const [showVelocityModal, setShowVelocityModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const defaultMonthRange = useMemo(() => getPeriodDateRange('Monthly'), []);

  // Target Form state (no hardcoded fake default amount — user enters real target)
  const [formData, setFormData] = useState({
    id: '',
    salespersonId: '',
    salespersonName: '',
    period: 'Monthly',
    startDate: defaultMonthRange.startDate,
    endDate: defaultMonthRange.endDate,
    targetAmount: '',
    remarks: ''
  });

  // Currency Formatter
  const formatCurrency = useCallback((val) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(Number(val) || 0);
  }, []);

  // Structured & Naturally Sorted Real Active Sales Personnel (ZERO hardcoded mock fallback!)
  const salesPersonnelData = useMemo(() => {
    const isArchived = (u) => {
      if (!u) return true;
      if (u.deletedAt || u.isArchived === true || u.isActive === false) return true;
      if (String(u.status || '').toLowerCase() === 'archived') return true;
      const email = String(u.email || '').toLowerCase();
      const name = String(u.name || '').toLowerCase();
      return email.includes('archived') || name.includes('archived');
    };

    const isSales = (u) => {
      if (isArchived(u)) return false;
      const roleCode = String(u.role?.code || '').toUpperCase();
      const roleName = String(u.role?.name || (typeof u.role === 'string' ? u.role : '')).toLowerCase();
      const email = String(u.email || '').toLowerCase();

      const nonSalesKeywords = [
        'store', 'dispatch', 'finance', 'account', 'production', 'planner',
        'plant', 'hr', 'quality', 'qc', 'back office', 'back_office',
        'super_admin', 'super admin', 'director'
      ];
      if (nonSalesKeywords.some(kw => roleName.includes(kw) || roleCode.includes(kw.toUpperCase().replace(/\s+/g, '_')))) {
        return false;
      }
      if (roleCode === 'ADMIN' || roleName === 'admin') return false;

      return roleCode.includes('SALES') || roleName.includes('sales') || email.includes('sales') || email.includes('supersales');
    };

    const rawList = (Array.isArray(salesReps) && salesReps.length > 0)
      ? salesReps
      : ((fallbackUsers.length > 0 ? fallbackUsers : (Array.isArray(usersList) ? usersList : [])).filter(isSales));

    const core = [];
    const superList = [];
    const other = [];

    rawList.forEach(u => {
      const name = String(u.name || '').trim();
      const email = String(u.email || '').trim().toLowerCase();
      const nameLower = name.toLowerCase();
      const roleCode = String(u.role?.code || '').toUpperCase();

      const isSuper = roleCode.includes('SUPER_SALES') || roleCode.includes('SUPERSALES') ||
        email.includes('supersales') || nameLower.includes('super sales') || nameLower.includes('supersales');

      if (isSuper) {
        let num = 99;
        const matchNum = email.match(/supersales(\d+)/) || nameLower.match(/supersales\s*(\d+)/);
        if (matchNum) {
          num = parseInt(matchNum[1], 10);
        } else {
          for (const [w, n] of Object.entries(WORD_TO_NUM)) {
            if (nameLower.includes(w) || email.includes(w)) {
              num = n;
              break;
            }
          }
        }
        superList.push({
          id: u.id,
          name: u.name,
          email: u.email,
          num,
          group: 'SUPER',
          displayLabel: `${name} (${email || 'Super Sales'})`
        });
        return;
      }

      let coreNum = null;
      const matchCoreEmail = email.match(/^sales(\d+)@/);
      if (matchCoreEmail) {
        coreNum = parseInt(matchCoreEmail[1], 10);
      } else if (nameLower.startsWith('sales ') || nameLower.includes(' sales ') || nameLower === 'sales') {
        const matchNameNum = nameLower.match(/sales\s*(\d+)/);
        if (matchNameNum) {
          coreNum = parseInt(matchNameNum[1], 10);
        } else {
          for (const [w, n] of Object.entries(WORD_TO_NUM)) {
            if (nameLower === `sales ${w}` || nameLower.startsWith(`sales ${w} `) || nameLower.endsWith(` sales ${w}`) || nameLower.endsWith(` ${w}`)) {
              coreNum = n;
              break;
            }
          }
        }
      }

      if (coreNum !== null) {
        core.push({
          id: u.id,
          name: u.name,
          email: u.email,
          num: coreNum,
          group: 'CORE',
          displayLabel: `${name} (${email || 'Sales'})`
        });
        return;
      }

      other.push({
        id: u.id,
        name: u.name,
        email: u.email,
        num: 999,
        group: 'OTHER',
        displayLabel: `${name} (${email || 'Sales Rep'})`
      });
    });

    core.sort((a, b) => a.num - b.num);
    superList.sort((a, b) => a.num - b.num);
    other.sort((a, b) => a.name.localeCompare(b.name));

    return {
      all: [...core, ...superList, ...other],
      core,
      superList,
      other
    };
  }, [salesReps, fallbackUsers, usersList]);

  const salesPersonnel = salesPersonnelData.all;

  // Authoritative Server-Computed Target Rows ONLY (ZERO fake ₹50L benchmark fabrication!)
  const enrichedTargets = useMemo(() => {
    const existingTargets = Array.isArray(salesTargets)
      ? salesTargets.filter(t => t && t.status !== 'CANCELLED')
      : [];

    return existingTargets.map(t => {
      const salespersonId = String(t.salespersonId || t.salesperson_id || t.userId || '');
      const repMatch = salesPersonnel.find(u => String(u.id) === salespersonId);
      const salespersonName = t.salespersonName || t.salesperson?.name || repMatch?.name || 'Unknown Salesperson';
      const salespersonEmail = t.salespersonEmail || t.salesperson?.email || repMatch?.email || '';
      const startDate = normalizeDate(t.startDate || t.start_date || t.periodStart);
      const endDate = normalizeDate(t.endDate || t.end_date || t.periodEnd);
      const targetAmount = Number(t.revenueTarget ?? t.targetAmount ?? 0);
      const achieved = Number(t.achieved ?? 0);
      const remaining = Math.max(0, targetAmount - achieved);
      const pct = targetAmount > 0 ? Math.round((achieved / targetAmount) * 100) : 0;
      const pctExact = targetAmount > 0 ? Number(((achieved / targetAmount) * 100).toFixed(1)) : 0;

      // Use authoritative server day calculations when available, else compute cleanly
      let totalDays = Number(t.totalDays || 0);
      let daysRemaining = Number(t.daysRemaining ?? -1);
      if (!totalDays && startDate && endDate) {
        const sMs = Date.parse(`${startDate}T00:00:00Z`);
        const eMs = Date.parse(`${endDate}T00:00:00Z`);
        totalDays = Math.max(1, Math.round((eMs - sMs) / 86400000) + 1);
      }
      if (daysRemaining < 0 && endDate) {
        const todayStr = formatLocalDate(new Date());
        const eMs = Date.parse(`${endDate}T00:00:00Z`);
        const tMs = Date.parse(`${todayStr}T00:00:00Z`);
        daysRemaining = Math.max(0, Math.round((eMs - tMs) / 86400000));
      }
      const requiredDaily = Number(
        t.requiredDaily ?? (daysRemaining > 0 ? Math.round(remaining / daysRemaining) : Math.round(remaining))
      );

      let statusInfo = { label: 'Behind Pace', color: '#ef4444', bg: 'rgba(239, 68, 68, 0.12)', class: 'tm-badge-behind' };
      if (pct >= 100) {
        statusInfo = { label: 'Achieved', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)', class: 'tm-badge-achieved' };
      } else if (pct >= 80) {
        statusInfo = { label: 'On Track', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)', class: 'tm-badge-ontrack' };
      } else if (pct >= 50) {
        statusInfo = { label: 'Needs Attention', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.15)', class: 'tm-badge-attention' };
      }

      const qualifyingOrders = Array.isArray(t.qualifyingOrders) ? t.qualifyingOrders : [];
      const qualifyingOrdersCount = Number(t.qualifyingOrdersCount ?? qualifyingOrders.length);

      return {
        ...t,
        id: t.id,
        salespersonId,
        salespersonName,
        salespersonEmail,
        period: t.targetPeriod || t.period || 'Monthly',
        startDate,
        endDate,
        targetAmount,
        achieved,
        remaining,
        pct,
        pctExact,
        totalDays: totalDays || 1,
        daysRemaining: Math.max(0, daysRemaining),
        requiredDaily,
        status: statusInfo,
        qualifyingOrders,
        qualifyingOrdersCount,
        remarks: t.remarks || ''
      };
    });
  }, [salesTargets, salesPersonnel]);

  // Real Unassigned Sales Personnel (no fake target amounts)
  const realUnassignedReps = useMemo(() => {
    if (Array.isArray(unassignedReps) && unassignedReps.length > 0) {
      return unassignedReps;
    }
    const assignedIds = new Set(enrichedTargets.map(t => String(t.salespersonId)));
    const { startDate, endDate } = getPeriodDateRange('Monthly');
    return salesPersonnel
      .filter(rep => !assignedIds.has(String(rep.id)))
      .map(rep => ({
        salespersonId: rep.id,
        salespersonName: rep.name,
        salespersonEmail: rep.email || '',
        salespersonRole: rep.group === 'SUPER' ? 'Super Sales' : 'Sales',
        startDate,
        endDate,
        achieved: 0,
        qualifyingOrdersCount: 0,
        qualifyingOrders: []
      }));
  }, [unassignedReps, enrichedTargets, salesPersonnel]);

  // Filtered target list
  const filteredTargets = useMemo(() => {
    return enrichedTargets.filter(t => {
      const periodStr = String(t.period || 'Monthly').toLowerCase();
      if (periodFilter !== 'ALL' && periodStr !== periodFilter.toLowerCase()) {
        return false;
      }
      if (statusFilter === 'ACHIEVED' && t.pct < 100) return false;
      if (statusFilter === 'ON_TRACK' && (t.pct < 80 || t.pct >= 100)) return false;
      if (statusFilter === 'ATTENTION' && (t.pct < 50 || t.pct >= 80)) return false;
      if (statusFilter === 'BEHIND' && t.pct >= 50) return false;

      if (salespersonFilter === 'CORE') {
        const isCore = salesPersonnelData.core.some(c => String(c.id) === String(t.salespersonId));
        if (!isCore) return false;
      } else if (salespersonFilter === 'SUPER') {
        const isSuper = salesPersonnelData.superList.some(s => String(s.id) === String(t.salespersonId));
        if (!isSuper) return false;
      } else if (salespersonFilter !== 'ALL') {
        if (String(t.salespersonId) !== String(salespersonFilter)) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = String(t.salespersonName || '').toLowerCase().includes(q);
        const matchesEmail = String(t.salespersonEmail || '').toLowerCase().includes(q);
        const matchesRemarks = String(t.remarks || '').toLowerCase().includes(q);
        const matchesPeriod = periodStr.includes(q);
        if (!matchesName && !matchesEmail && !matchesRemarks && !matchesPeriod) return false;
      }

      return true;
    });
  }, [enrichedTargets, periodFilter, statusFilter, salespersonFilter, searchQuery, salesPersonnelData]);

  // Filtered unassigned reps
  const filteredUnassigned = useMemo(() => {
    return realUnassignedReps.filter(rep => {
      if (salespersonFilter === 'CORE') {
        const isCore = salesPersonnelData.core.some(c => String(c.id) === String(rep.salespersonId));
        if (!isCore) return false;
      } else if (salespersonFilter === 'SUPER') {
        const isSuper = salesPersonnelData.superList.some(s => String(s.id) === String(rep.salespersonId));
        if (!isSuper) return false;
      } else if (salespersonFilter !== 'ALL') {
        if (String(rep.salespersonId) !== String(salespersonFilter)) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = String(rep.salespersonName || '').toLowerCase().includes(q);
        const matchesEmail = String(rep.salespersonEmail || '').toLowerCase().includes(q);
        if (!matchesName && !matchesEmail) return false;
      }

      return true;
    });
  }, [realUnassignedReps, salespersonFilter, searchQuery, salesPersonnelData]);

  // 100% Accurate Aggregate KPI Metrics (reflect active filters across real assigned targets only!)
  const totalTarget = useMemo(() => filteredTargets.reduce((s, t) => s + t.targetAmount, 0), [filteredTargets]);
  const totalAchieved = useMemo(() => filteredTargets.reduce((s, t) => s + t.achieved, 0), [filteredTargets]);
  const totalShortfall = useMemo(() => filteredTargets.reduce((s, t) => s + t.remaining, 0), [filteredTargets]);
  const overallAchievement = totalTarget > 0 ? Number(((totalAchieved / totalTarget) * 100).toFixed(1)) : 0;
  const countAchieved = filteredTargets.filter(t => t.pct >= 100).length;
  const countOnTrack = filteredTargets.filter(t => t.pct >= 80 && t.pct < 100).length;
  const countBehind = filteredTargets.filter(t => t.pct < 80).length;

  // Open Create Modal (optionally prefilled for a specific unassigned rep)
  const handleOpenCreate = (prefillRep = null) => {
    const defaultPerson = prefillRep
      ? { id: prefillRep.salespersonId, name: prefillRep.salespersonName }
      : (salesPersonnelData.core[0] || salesPersonnelData.all[0] || { id: '', name: '' });
    const { startDate, endDate } = getPeriodDateRange('Monthly');

    setFormData({
      id: '',
      salespersonId: defaultPerson.id,
      salespersonName: defaultPerson.name,
      period: 'Monthly',
      startDate,
      endDate,
      targetAmount: '',
      remarks: ''
    });
    setModalMode('create');
    setShowTargetModal(true);
  };

  // Open Edit Modal
  const handleOpenEdit = (row) => {
    setFormData({
      id: row.id,
      salespersonId: row.salespersonId,
      salespersonName: row.salespersonName,
      period: row.period,
      startDate: row.startDate,
      endDate: row.endDate,
      targetAmount: row.targetAmount,
      remarks: row.remarks || ''
    });
    setModalMode('edit');
    setShowTargetModal(true);
  };

  // Save Target API
  const handleSaveTarget = async (e) => {
    e.preventDefault();
    const numericTarget = Number(formData.targetAmount);
    if (!formData.salespersonId) {
      showToast('Please select a salesperson.', 'error');
      return;
    }
    if (!numericTarget || numericTarget <= 0) {
      showToast('Please enter a valid revenue target greater than ₹0.', 'error');
      return;
    }
    if (formData.endDate < formData.startDate) {
      showToast('End date must be on or after start date.', 'error');
      return;
    }

    setIsSubmitting(true);

    const payload = {
      salespersonId: formData.salespersonId,
      targetPeriod: formData.period,
      startDate: formData.startDate,
      endDate: formData.endDate,
      revenueTarget: numericTarget,
      remarks: formData.remarks || ''
    };

    try {
      if (modalMode === 'create' && (formData.salespersonId === 'ALL_SALES' || formData.salespersonId === 'ALL_SUPERSALES')) {
        const targetReps = formData.salespersonId === 'ALL_SUPERSALES'
          ? salesPersonnelData.superList
          : [...salesPersonnelData.core, ...salesPersonnelData.other];

        if (targetReps.length === 0) {
          throw new Error('No active sales representatives found in this group.');
        }

        let successCount = 0;
        let alreadyActiveCount = 0;

        for (const rep of targetReps) {
          try {
            const res = await apiClient.post('/backend/sales-targets', {
              ...payload,
              salespersonId: rep.id
            });
            if (res.success && res.data?.data) {
              successCount++;
            }
          } catch (repErr) {
            const msg = repErr.response?.data?.message || repErr.message || '';
            if (msg.includes('already exists') || msg.includes('overlapping')) {
              alreadyActiveCount++;
            }
          }
        }

        if (queryClient) {
          queryClient.invalidateQueries({ queryKey: ['sales-target-dashboard'] });
        }
        setShowTargetModal(false);
        if (onRefresh) onRefresh();

        if (successCount > 0) {
          showToast(
            `Allocated revenue quota across ${successCount} sales personnel.` +
            (alreadyActiveCount > 0 ? ` (${alreadyActiveCount} already had active targets)` : ''),
            'success'
          );
        } else if (alreadyActiveCount > 0) {
          fireSwal({
            title: 'Targets Already Active',
            text: `All ${alreadyActiveCount} selected sales representatives already have active targets during this date window.`,
            icon: 'info'
          });
        }
        return;
      }

      if (modalMode === 'create') {
        const res = await apiClient.post('/backend/sales-targets', payload);
        if (!res.success) {
          throw new Error(res.message || 'Failed to create sales target.');
        }
        showToast(res.data?.message || 'Revenue target allocated successfully.', 'success');
      } else {
        const res = await apiClient.patch(`/backend/sales-targets/${formData.id}`, payload);
        if (!res.success) {
          throw new Error(res.message || 'Failed to update sales target.');
        }
        showToast(res.data?.message || 'Revenue target updated successfully.', 'success');
      }

      if (queryClient) {
        queryClient.invalidateQueries({ queryKey: ['sales-target-dashboard'] });
      }
      setShowTargetModal(false);
      if (onRefresh) onRefresh();
    } catch (err) {
      fireSwal({
        title: 'Target Save Failed',
        text: err.response?.data?.message || err.message || 'An error occurred while saving the target.',
        icon: 'error'
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Delete Target API
  const handleDeleteTarget = async (row) => {
    const confirmed = await fireSwal({
      title: 'Remove Target?',
      text: `Are you sure you want to cancel the revenue target for ${row.salespersonName} (${row.startDate} to ${row.endDate})?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      confirmButtonText: 'Yes, Remove Target'
    });

    if (!confirmed.isConfirmed) return;

    try {
      await apiClient.delete(`/backend/sales-targets/${row.id}`);
      if (setSalesTargets) {
        setSalesTargets(prev => prev.filter(t => t.id !== row.id));
      }
      if (queryClient) {
        queryClient.invalidateQueries({ queryKey: ['sales-target-dashboard'] });
      }
      showToast('Sales target cancelled successfully.', 'success');
      if (onRefresh) onRefresh();
    } catch (err) {
      showToast('Failed to remove target: ' + (err.response?.data?.message || err.message), 'error');
    }
  };

  // Export Table to Excel
  const handleExport = () => {
    if (filteredTargets.length === 0) {
      showToast('No assigned sales targets to export.', 'info');
      return;
    }
    const exportData = filteredTargets.map(t => ({
      Salesperson: t.salespersonName,
      Email: t.salespersonEmail,
      Period: t.period,
      'Start Date': t.startDate,
      'End Date': t.endDate,
      'Revenue Target (INR)': t.targetAmount,
      'Confirmed Sales (INR)': t.achieved,
      'Remaining Deficit (INR)': t.remaining,
      'Achievement %': `${t.pctExact}%`,
      'Status': t.status.label,
      'Eligible Orders Count': t.qualifyingOrdersCount,
      'Remarks': t.remarks || ''
    }));

    exportToExcel(exportData, `Sales_Targets_Export_${formatLocalDate(new Date())}`);
    showToast('Sales targets exported to Excel.', 'success');
  };

  // Live Velocity Calculator in Modal
  const modalLiveVelocity = useMemo(() => {
    const amt = Number(formData.targetAmount) || 0;
    if (!formData.startDate || !formData.endDate || amt <= 0) {
      return { totalDays: 0, dailyRequired: 0 };
    }
    const sMs = Date.parse(`${formData.startDate}T00:00:00Z`);
    const eMs = Date.parse(`${formData.endDate}T00:00:00Z`);
    if (Number.isNaN(sMs) || Number.isNaN(eMs) || eMs < sMs) {
      return { totalDays: 0, dailyRequired: 0 };
    }
    const totalDays = Math.max(1, Math.round((eMs - sMs) / 86400000) + 1);
    const dailyRequired = Math.round(amt / totalDays);
    return { totalDays, dailyRequired };
  }, [formData.startDate, formData.endDate, formData.targetAmount]);

  const hasActiveFilters = periodFilter !== 'ALL' || statusFilter !== 'ALL' || salespersonFilter !== 'ALL' || Boolean(searchQuery.trim());

  return (
    <div className="tm-container">
      {/* ── Executive Hero Banner ── */}
      <div className="tm-hero">
        <div className="tm-hero-content">
          <div className="tm-hero-badge">
            <ShieldCheck size={13} /> Live Server Telemetry · Zero Mock Data
          </div>
          <h1 className="tm-hero-title">
            <Target size={28} style={{ color: '#38bdf8' }} />
            Sales Revenue Targets & Quota Command
          </h1>
          <p className="tm-hero-subtitle">
            Real-time confirmed order tracking against database-assigned revenue quotas across active sales personnel.
          </p>
        </div>

        <div className="tm-hero-actions">
          <button className="tm-btn-secondary" onClick={handleExport} title="Export assigned targets to Excel">
            <FileSpreadsheet size={16} /> Export Quotas
          </button>
          <button className="tm-btn-primary" onClick={() => handleOpenCreate(null)}>
            <Plus size={16} /> Assign Revenue Target
          </button>
        </div>
      </div>

      {/* ── KPI Deck (100% Real Assigned Quotas) ── */}
      <div className="tm-kpi-grid">
        {/* Total Target */}
        <div className="tm-kpi-card" style={{ '--card-accent': 'var(--tm-primary)' }}>
          <div className="tm-kpi-top">
            <span className="tm-kpi-label">Cumulative Goal</span>
            <div className="tm-kpi-icon-wrap" style={{ '--icon-bg': 'rgba(59, 130, 246, 0.12)', '--icon-color': '#3b82f6' }}>
              <Target size={20} />
            </div>
          </div>
          <div>
            <div className="tm-kpi-value">{formatCurrency(totalTarget)}</div>
          </div>
          <div className="tm-kpi-footer">
            <span>{filteredTargets.length} Assigned {filteredTargets.length === 1 ? 'Quota' : 'Quotas'}</span>
            <span className="tm-trend-badge tm-trend-neutral">{hasActiveFilters ? 'Filtered' : 'Active Pool'}</span>
          </div>
        </div>

        {/* Confirmed Achieved */}
        <div className="tm-kpi-card" style={{ '--card-accent': 'var(--tm-emerald)' }}>
          <div className="tm-kpi-top">
            <span className="tm-kpi-label">Confirmed Revenue</span>
            <div className="tm-kpi-icon-wrap" style={{ '--icon-bg': 'rgba(16, 185, 129, 0.12)', '--icon-color': '#10b981' }}>
              <DollarSign size={20} />
            </div>
          </div>
          <div>
            <div className="tm-kpi-value" style={{ color: '#10b981' }}>{formatCurrency(totalAchieved)}</div>
          </div>
          <div className="tm-kpi-footer">
            <span>{overallAchievement}% Overall Attainment</span>
            <span className="tm-trend-badge tm-trend-positive">
              <ArrowUpRight size={12} /> {overallAchievement >= 100 ? 'Achieved' : overallAchievement >= 80 ? 'On Track' : 'Live'}
            </span>
          </div>
        </div>

        {/* Remaining Deficit */}
        <div className="tm-kpi-card" style={{ '--card-accent': 'var(--tm-rose)' }}>
          <div className="tm-kpi-top">
            <span className="tm-kpi-label">Remaining Shortfall</span>
            <div className="tm-kpi-icon-wrap" style={{ '--icon-bg': 'rgba(244, 63, 94, 0.12)', '--icon-color': '#f43f5e' }}>
              <TrendingUp size={20} />
            </div>
          </div>
          <div>
            <div className="tm-kpi-value" style={{ color: totalShortfall > 0 ? '#f43f5e' : '#10b981' }}>
              {formatCurrency(totalShortfall)}
            </div>
          </div>
          <div className="tm-kpi-footer">
            <span>Awaiting Confirmed Orders</span>
            <span className="tm-trend-badge tm-trend-negative">Gap To Goal</span>
          </div>
        </div>

        {/* Quota Health Distribution */}
        <div className="tm-kpi-card" style={{ '--card-accent': 'var(--tm-indigo)' }}>
          <div className="tm-kpi-top">
            <span className="tm-kpi-label">Team Quota Health</span>
            <div className="tm-kpi-icon-wrap" style={{ '--icon-bg': 'rgba(99, 102, 241, 0.12)', '--icon-color': '#6366f1' }}>
              <Users size={20} />
            </div>
          </div>
          <div>
            <div className="tm-kpi-value" style={{ color: '#6366f1' }}>
              {countAchieved + countOnTrack} / {filteredTargets.length}
            </div>
          </div>
          <div className="tm-kpi-footer">
            <span>{countAchieved} Hit · {countOnTrack} Track · {countBehind} Lag</span>
            <span className="tm-trend-badge tm-trend-neutral">
              {realUnassignedReps.length > 0 ? `${realUnassignedReps.length} Unassigned` : 'All Assigned'}
            </span>
          </div>
        </div>
      </div>

      {/* ── Filter & Search Toolbar ── */}
      <div className="tm-filter-bar">
        <div className="tm-filter-pills">
          <button
            className={`tm-filter-pill ${activeTab === 'ASSIGNED' ? 'active' : ''}`}
            onClick={() => setActiveTab('ASSIGNED')}
          >
            Assigned Quotas ({enrichedTargets.length})
          </button>
          <button
            className={`tm-filter-pill ${activeTab === 'UNASSIGNED' ? 'active' : ''}`}
            onClick={() => setActiveTab('UNASSIGNED')}
          >
            Unassigned Reps ({realUnassignedReps.length})
          </button>

          {activeTab === 'ASSIGNED' && (
            <>
              <span style={{ fontSize: '12px', fontWeight: '700', color: '#64748b', margin: '0 4px 0 10px' }}>PERIOD:</span>
              {['ALL', 'Monthly', 'Quarterly', 'Yearly'].map(p => (
                <button
                  key={p}
                  className={`tm-filter-pill ${periodFilter === p ? 'active' : ''}`}
                  onClick={() => setPeriodFilter(p)}
                >
                  {p}
                </button>
              ))}

              <span style={{ fontSize: '12px', fontWeight: '700', color: '#64748b', margin: '0 4px 0 10px' }}>STATUS:</span>
              {[
                { id: 'ALL', label: 'All' },
                { id: 'ACHIEVED', label: 'Achieved (≥100%)' },
                { id: 'ON_TRACK', label: 'On Track (≥80%)' },
                { id: 'ATTENTION', label: 'Needs Attention' },
                { id: 'BEHIND', label: 'Behind (<50%)' }
              ].map(s => (
                <button
                  key={s.id}
                  className={`tm-filter-pill ${statusFilter === s.id ? 'active' : ''}`}
                  onClick={() => setStatusFilter(s.id)}
                >
                  {s.label}
                </button>
              ))}
            </>
          )}

          <span style={{ fontSize: '12px', fontWeight: '700', color: '#64748b', margin: '0 4px 0 10px' }}>SALESPERSON:</span>
          <select
            className="tm-form-select"
            style={{ width: 'auto', minWidth: '190px', padding: '5px 12px', borderRadius: '9999px', fontSize: '12px', fontWeight: '600' }}
            value={salespersonFilter}
            onChange={(e) => setSalespersonFilter(e.target.value)}
          >
            <option value="ALL">All Sales Users ({salesPersonnel.length})</option>
            {salesPersonnelData.core.length > 0 && (
              <option value="CORE">Core Sales ({salesPersonnelData.core.length})</option>
            )}
            {salesPersonnelData.superList.length > 0 && (
              <option value="SUPER">Super Sales ({salesPersonnelData.superList.length})</option>
            )}
            {salesPersonnelData.core.length > 0 && (
              <optgroup label="Core Sales Reps">
                {salesPersonnelData.core.map(p => (
                  <option key={p.id} value={p.id}>{p.displayLabel}</option>
                ))}
              </optgroup>
            )}
            {salesPersonnelData.superList.length > 0 && (
              <optgroup label="Super Sales Reps">
                {salesPersonnelData.superList.map(p => (
                  <option key={p.id} value={p.id}>{p.displayLabel}</option>
                ))}
              </optgroup>
            )}
            {salesPersonnelData.other.length > 0 && (
              <optgroup label="Other Sales">
                {salesPersonnelData.other.map(p => (
                  <option key={p.id} value={p.id}>{p.displayLabel}</option>
                ))}
              </optgroup>
            )}
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div className="tm-search-wrap">
            <Search size={15} className="tm-search-icon" />
            <input
              type="text"
              className="tm-search-input"
              placeholder="Search by salesperson or period..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          {onRefresh && (
            <button
              className="tm-action-btn"
              onClick={onRefresh}
              title="Refresh live telemetry"
              disabled={isLoading}
            >
              <RefreshCw size={15} color="#64748b" className={isLoading ? 'animate-spin' : ''} />
            </button>
          )}
        </div>
      </div>

      {/* ── Assigned Quotas Registry ── */}
      {activeTab === 'ASSIGNED' ? (
        <div className="tm-card">
          <div className="tm-card-header">
            <div>
              <h3 className="tm-card-title">Active Sales Quotas &amp; Velocity Registry</h3>
              <div className="tm-card-subtitle">
                {isLoading
                  ? 'Syncing live targets and confirmed orders from server...'
                  : `Showing ${filteredTargets.length} of ${enrichedTargets.length} database-assigned targets`}
              </div>
            </div>
          </div>

          {/* Desktop Table View */}
          <div className="tm-desktop-only">
            <div className="tm-table-wrap">
              <table className="tm-table">
                <thead>
                  <tr>
                    <th>Salesperson</th>
                    <th>Target Period</th>
                    <th>Target Amount</th>
                    <th>Confirmed Revenue</th>
                    <th>Remaining Deficit</th>
                    <th style={{ width: '180px' }}>Achievement Rate</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading && filteredTargets.length === 0 ? (
                    <tr>
                      <td colSpan="8" style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>
                        Loading live sales targets...
                      </td>
                    </tr>
                  ) : filteredTargets.length === 0 ? (
                    <tr>
                      <td colSpan="8" style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
                        {enrichedTargets.length === 0
                          ? 'No sales targets have been assigned yet. Click "Assign Revenue Target" to set quotas for your sales team.'
                          : 'No sales targets match your active filter criteria.'}
                      </td>
                    </tr>
                  ) : (
                    filteredTargets.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div className="tm-leader-avatar" style={{ width: '32px', height: '32px', fontSize: '12px' }}>
                              {(row.salespersonName || 'S').charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <strong style={{ color: '#0f172a' }}>{row.salespersonName}</strong>
                              <div style={{ fontSize: '11px', color: '#64748b' }}>
                                {row.startDate} → {row.endDate}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="tm-filter-pill" style={{ padding: '3px 10px', fontSize: '11px', background: '#f8fafc' }}>
                            {row.period}
                          </span>
                        </td>
                        <td>
                          <strong style={{ color: '#0f172a' }}>{formatCurrency(row.targetAmount)}</strong>
                        </td>
                        <td>
                          <strong style={{ color: '#10b981' }}>{formatCurrency(row.achieved)}</strong>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>
                            {row.qualifyingOrdersCount} Confirmed {row.qualifyingOrdersCount === 1 ? 'Order' : 'Orders'}
                          </div>
                        </td>
                        <td>
                          <span style={{ color: row.remaining > 0 ? '#ef4444' : '#10b981', fontWeight: '600' }}>
                            {row.remaining > 0 ? formatCurrency(row.remaining) : 'Fulfilled'}
                          </span>
                          {row.remaining > 0 && row.daysRemaining > 0 && (
                            <div style={{ fontSize: '10.5px', color: '#94a3b8' }}>
                              Req: {formatCurrency(row.requiredDaily)}/day ({row.daysRemaining}d left)
                            </div>
                          )}
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <div className="tm-progress-bar-wrap">
                              <div
                                className="tm-progress-bar-fill"
                                style={{
                                  width: `${Math.min(100, row.pct)}%`,
                                  background: row.pct >= 100
                                    ? 'linear-gradient(90deg, #10b981, #059669)'
                                    : row.pct >= 80
                                      ? 'linear-gradient(90deg, #3b82f6, #2563eb)'
                                      : row.pct >= 50
                                        ? 'linear-gradient(90deg, #f59e0b, #d97706)'
                                        : 'linear-gradient(90deg, #ef4444, #dc2626)'
                                }}
                              />
                            </div>
                            <span style={{ fontSize: '12px', fontWeight: '800', minWidth: '42px' }}>{row.pctExact}%</span>
                          </div>
                        </td>
                        <td>
                          <span className={`tm-badge ${row.status?.class || 'tm-badge-behind'}`}>
                            {row.status?.label}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', gap: '6px' }}>
                            <button
                              className="tm-action-btn tm-action-orders"
                              onClick={() => {
                                setSelectedTarget(row);
                                setShowOrdersModal(true);
                              }}
                              title="View Contributing Confirmed Orders"
                            >
                              <Eye size={14} />
                            </button>
                            <button
                              className="tm-action-btn tm-action-velocity"
                              onClick={() => {
                                setSelectedTarget(row);
                                setShowVelocityModal(true);
                              }}
                              title="Pacing & Run-rate Telemetry"
                            >
                              <TrendingUp size={14} />
                            </button>
                            <button
                              className="tm-action-btn tm-action-edit"
                              onClick={() => handleOpenEdit(row)}
                              title="Edit Target Allocation"
                            >
                              <Edit2 size={14} />
                            </button>
                            <button
                              className="tm-action-btn tm-action-delete"
                              onClick={() => handleDeleteTarget(row)}
                              title="Cancel Target"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards View */}
          <div className="tm-mobile-only" style={{ padding: '16px' }}>
            {filteredTargets.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>
                {enrichedTargets.length === 0
                  ? 'No sales targets assigned yet.'
                  : 'No targets match your active filters.'}
              </div>
            ) : (
              filteredTargets.map(row => (
                <div
                  key={row.id}
                  style={{
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '12px',
                    padding: '16px',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <strong style={{ fontSize: '15px', color: '#0f172a' }}>{row.salespersonName}</strong>
                      <div style={{ fontSize: '12px', color: '#64748b' }}>{row.period} · {row.startDate} to {row.endDate}</div>
                    </div>
                    <span className={`tm-badge ${row.status?.class || 'tm-badge-behind'}`}>
                      {row.status?.label}
                    </span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', background: '#f8fafc', padding: '10px', borderRadius: '8px' }}>
                    <div>
                      <div style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 'bold' }}>TARGET</div>
                      <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#0f172a' }}>{formatCurrency(row.targetAmount)}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 'bold' }}>ACHIEVED</div>
                      <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#10b981' }}>{formatCurrency(row.achieved)}</div>
                    </div>
                  </div>

                  <div className="tm-progress-bar-wrap">
                    <div
                      className="tm-progress-bar-fill"
                      style={{
                        width: `${Math.min(100, row.pct)}%`,
                        background: row.pct >= 100 ? '#10b981' : row.pct >= 80 ? '#3b82f6' : row.pct >= 50 ? '#f59e0b' : '#ef4444'
                      }}
                    />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '12px', fontWeight: 'bold' }}>
                      {row.pctExact}% · {row.qualifyingOrdersCount} Orders
                    </span>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        className="tm-action-btn tm-action-orders"
                        onClick={() => { setSelectedTarget(row); setShowOrdersModal(true); }}
                        title="View Confirmed Orders"
                      >
                        <Eye size={14} />
                      </button>
                      <button
                        className="tm-action-btn tm-action-edit"
                        onClick={() => handleOpenEdit(row)}
                        title="Edit Target"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        className="tm-action-btn tm-action-delete"
                        onClick={() => handleDeleteTarget(row)}
                        title="Cancel Target"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        /* ── Unassigned Sales Personnel (Real Users + Real Current-Month Confirmed Orders, ZERO Fake Target!) ── */
        <div className="tm-card">
          <div className="tm-card-header">
            <div>
              <h3 className="tm-card-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <UserX size={18} style={{ color: '#64748b' }} />
                Active Sales Personnel Without Assigned Quota
              </h3>
              <div className="tm-card-subtitle">
                Showing {filteredUnassigned.length} active sales reps with no active target — real current-month confirmed sales shown
              </div>
            </div>
          </div>

          <div className="tm-table-wrap">
            <table className="tm-table">
              <thead>
                <tr>
                  <th>Salesperson</th>
                  <th>Role</th>
                  <th>Assigned Quota</th>
                  <th>This Month Confirmed Revenue</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredUnassigned.length === 0 ? (
                  <tr>
                    <td colSpan="5" style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>
                      All active sales representatives currently have assigned targets.
                    </td>
                  </tr>
                ) : (
                  filteredUnassigned.map(rep => (
                    <tr key={rep.salespersonId}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div className="tm-leader-avatar" style={{ width: '32px', height: '32px', fontSize: '12px' }}>
                            {(rep.salespersonName || 'S').charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <strong style={{ color: '#0f172a' }}>{rep.salespersonName}</strong>
                            {rep.salespersonEmail && (
                              <div style={{ fontSize: '11px', color: '#64748b' }}>{rep.salespersonEmail}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="tm-filter-pill" style={{ padding: '3px 10px', fontSize: '11px', background: '#f8fafc' }}>
                          {rep.salespersonRole || 'Sales'}
                        </span>
                      </td>
                      <td>
                        <span style={{
                          fontSize: '11px',
                          padding: '3px 9px',
                          borderRadius: '9999px',
                          background: '#f1f5f9',
                          color: '#475569',
                          fontWeight: '700'
                        }}>
                          Not Assigned
                        </span>
                      </td>
                      <td>
                        <strong style={{ color: '#10b981' }}>{formatCurrency(rep.achieved)}</strong>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>
                          {rep.qualifyingOrdersCount || 0} Confirmed Orders ({rep.startDate} → {rep.endDate})
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '6px' }}>
                          {(rep.qualifyingOrdersCount || 0) > 0 && (
                            <button
                              className="tm-action-btn tm-action-orders"
                              onClick={() => {
                                setSelectedTarget({
                                  ...rep,
                                  targetAmount: 0,
                                  qualifyingOrders: rep.qualifyingOrders || []
                                });
                                setShowOrdersModal(true);
                              }}
                              title="View Current Month Confirmed Orders"
                            >
                              <Eye size={14} />
                            </button>
                          )}
                          <button
                            className="tm-btn-primary"
                            style={{ padding: '6px 12px', fontSize: '12px' }}
                            onClick={() => handleOpenCreate(rep)}
                          >
                            <Plus size={14} /> Assign Quota
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Assign / Edit Target Modal (with Live Pacing Calculator) ── */}
      {showTargetModal && (
        <div className="tm-modal-overlay">
          <div className="tm-modal-card">
            <div className="tm-modal-header">
              <div className="tm-modal-header-left">
                <div className="tm-modal-icon-badge">
                  <Target size={22} />
                </div>
                <div>
                  <h3 className="tm-modal-title">
                    {modalMode === 'create' ? 'Assign Sales Revenue Quota' : 'Modify Revenue Quota'}
                  </h3>
                  <p className="tm-modal-subtitle">
                    Configure milestone quota and calculate required daily run-rate
                  </p>
                </div>
              </div>
              <button className="tm-modal-close" onClick={() => setShowTargetModal(false)} type="button">✕</button>
            </div>

            <form onSubmit={handleSaveTarget}>
              <div className="tm-modal-body">
                {/* Salesperson Selector */}
                <div className="tm-form-group">
                  <label className="tm-form-label">
                    Salesperson <span className="tm-required">*</span>
                  </label>
                  <select
                    className="tm-form-select"
                    required
                    disabled={modalMode === 'edit'}
                    value={formData.salespersonId}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'ALL_SALES') {
                        setFormData({
                          ...formData,
                          salespersonId: 'ALL_SALES',
                          salespersonName: 'All Core Sales Personnel'
                        });
                      } else if (val === 'ALL_SUPERSALES') {
                        setFormData({
                          ...formData,
                          salespersonId: 'ALL_SUPERSALES',
                          salespersonName: 'All Super Sales Team'
                        });
                      } else {
                        const sel = salesPersonnel.find(p => String(p.id) === String(val));
                        setFormData({
                          ...formData,
                          salespersonId: val,
                          salespersonName: sel?.name || ''
                        });
                      }
                    }}
                  >
                    <option value="">-- Select Sales Representative --</option>

                    {modalMode === 'create' && (salesPersonnelData.core.length + salesPersonnelData.other.length > 0 || salesPersonnelData.superList.length > 0) && (
                      <optgroup label="Team-Wide Quota Presets">
                        {salesPersonnelData.core.length + salesPersonnelData.other.length > 0 && (
                          <option value="ALL_SALES">
                            All Sales Personnel ({salesPersonnelData.core.length + salesPersonnelData.other.length} Reps)
                          </option>
                        )}
                        {salesPersonnelData.superList.length > 0 && (
                          <option value="ALL_SUPERSALES">
                            All Super Sales ({salesPersonnelData.superList.length} Reps)
                          </option>
                        )}
                      </optgroup>
                    )}

                    {salesPersonnelData.core.length > 0 && (
                      <optgroup label="Core Sales Representatives">
                        {salesPersonnelData.core.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.displayLabel}
                          </option>
                        ))}
                      </optgroup>
                    )}

                    {salesPersonnelData.superList.length > 0 && (
                      <optgroup label="Super Sales Executive Team">
                        {salesPersonnelData.superList.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.displayLabel}
                          </option>
                        ))}
                      </optgroup>
                    )}

                    {salesPersonnelData.other.length > 0 && (
                      <optgroup label="Other Sales Personnel">
                        {salesPersonnelData.other.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.displayLabel}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>

                {/* Period Preset & Target Amount */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                  <div className="tm-form-group">
                    <label className="tm-form-label">
                      Target Period <span className="tm-required">*</span>
                    </label>
                    <select
                      className="tm-form-select"
                      value={formData.period}
                      onChange={(e) => {
                        const period = e.target.value;
                        const { startDate, endDate } = getPeriodDateRange(period);
                        setFormData({ ...formData, period, startDate, endDate });
                      }}
                    >
                      <option value="Monthly">Monthly</option>
                      <option value="Quarterly">Quarterly</option>
                      <option value="Yearly">Yearly</option>
                    </select>
                  </div>

                  <div className="tm-form-group">
                    <label className="tm-form-label">
                      Revenue Target (INR) <span className="tm-required">*</span>
                    </label>
                    <input
                      className="tm-form-input"
                      type="number"
                      required
                      min="1"
                      step="1"
                      placeholder="Enter target in ₹ (e.g. 2500000)"
                      value={formData.targetAmount}
                      onChange={(e) => setFormData({ ...formData, targetAmount: e.target.value })}
                    />
                  </div>
                </div>

                {/* Dates */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                  <div className="tm-form-group">
                    <label className="tm-form-label">
                      Start Date <span className="tm-required">*</span>
                    </label>
                    <input
                      className="tm-form-input"
                      type="date"
                      required
                      value={formData.startDate}
                      onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                    />
                  </div>
                  <div className="tm-form-group">
                    <label className="tm-form-label">
                      End Date <span className="tm-required">*</span>
                    </label>
                    <input
                      className="tm-form-input"
                      type="date"
                      required
                      value={formData.endDate}
                      onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                    />
                  </div>
                </div>

                {/* Live Pacing Calculation Box */}
                <div className="tm-velocity-widget">
                  <div className="tm-velocity-header">
                    <span className="tm-velocity-title">
                      <TrendingUp size={13} style={{ color: '#2563eb' }} />
                      Live Pacing &amp; Velocity Telemetry
                    </span>
                    <span style={{ fontSize: '11px', color: '#64748b', fontWeight: '600' }}>
                      {formData.salespersonId === 'ALL_SALES'
                        ? `Allocating across ${salesPersonnelData.core.length + salesPersonnelData.other.length} Reps`
                        : formData.salespersonId === 'ALL_SUPERSALES'
                          ? `Allocating across ${salesPersonnelData.superList.length} Super Sales`
                          : 'Auto-calculated'}
                    </span>
                  </div>
                  <div className="tm-velocity-grid">
                    <div className="tm-velocity-pill">
                      <span className="tm-velocity-pill-label">Window Duration</span>
                      <span className="tm-velocity-pill-value">{modalLiveVelocity.totalDays} Days</span>
                      <span className="tm-velocity-pill-sub">Target period</span>
                    </div>
                    <div className="tm-velocity-pill">
                      <span className="tm-velocity-pill-label">
                        {formData.salespersonId === 'ALL_SALES' || formData.salespersonId === 'ALL_SUPERSALES'
                          ? 'Target / Rep'
                          : 'Target Revenue'}
                      </span>
                      <span className="tm-velocity-pill-value highlight-primary">
                        {formatCurrency(Number(formData.targetAmount) || 0)}
                      </span>
                      <span className="tm-velocity-pill-sub">
                        {formData.salespersonId === 'ALL_SALES'
                          ? `Pool: ${formatCurrency((Number(formData.targetAmount) || 0) * (salesPersonnelData.core.length + salesPersonnelData.other.length))}`
                          : formData.salespersonId === 'ALL_SUPERSALES'
                            ? `Pool: ${formatCurrency((Number(formData.targetAmount) || 0) * salesPersonnelData.superList.length)}`
                            : 'Total quota'}
                      </span>
                    </div>
                    <div className="tm-velocity-pill">
                      <span className="tm-velocity-pill-label">Required Velocity</span>
                      <span className="tm-velocity-pill-value highlight-emerald">
                        {formatCurrency(modalLiveVelocity.dailyRequired)}
                      </span>
                      <span className="tm-velocity-pill-sub">
                        {formData.salespersonId === 'ALL_SALES' || formData.salespersonId === 'ALL_SUPERSALES'
                          ? 'Per rep / day'
                          : 'Per day required'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Remarks */}
                <div className="tm-form-group">
                  <label className="tm-form-label">Strategic Remarks / Notes</label>
                  <textarea
                    className="tm-form-textarea"
                    rows={2}
                    placeholder="Optional notes or focus areas for this quota..."
                    value={formData.remarks}
                    onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                  />
                </div>
              </div>

              <div className="tm-modal-footer">
                <button
                  type="button"
                  className="tm-btn-ghost"
                  onClick={() => setShowTargetModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="tm-btn-primary" disabled={isSubmitting}>
                  {isSubmitting ? 'Saving Target...' : modalMode === 'create' ? 'Assign Target' : 'Update Target'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Contributing Confirmed Orders Modal ── */}
      {showOrdersModal && selectedTarget && (
        <div className="tm-modal-overlay">
          <div className="tm-modal-card tm-modal-card-lg">
            <div className="tm-modal-header">
              <div className="tm-modal-header-left">
                <div className="tm-modal-icon-badge emerald">
                  <CheckCircle2 size={22} />
                </div>
                <div>
                  <h3 className="tm-modal-title">
                    Confirmed Orders — {selectedTarget.salespersonName}
                  </h3>
                  <p className="tm-modal-subtitle">
                    Period: {selectedTarget.startDate} to {selectedTarget.endDate} · {formatCurrency(selectedTarget.achieved)} Confirmed ({(selectedTarget.qualifyingOrders || []).length} Orders)
                  </p>
                </div>
              </div>
              <button className="tm-modal-close" onClick={() => setShowOrdersModal(false)} type="button">✕</button>
            </div>

            <div className="tm-modal-body" style={{ maxHeight: '60vh', padding: '0' }}>
              <table className="tm-table">
                <thead>
                  <tr>
                    <th>Order No</th>
                    <th>Customer Name</th>
                    <th>Order Date</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Order Total</th>
                  </tr>
                </thead>
                <tbody>
                  {(selectedTarget.qualifyingOrders || []).length === 0 ? (
                    <tr>
                      <td colSpan="5" style={{ textAlign: 'center', padding: '36px', color: '#94a3b8' }}>
                        No eligible confirmed sales orders recorded for this rep in this period window.
                      </td>
                    </tr>
                  ) : (
                    selectedTarget.qualifyingOrders.map((ord, idx) => (
                      <tr key={ord.id || idx}>
                        <td>
                          <strong style={{ color: '#2563eb' }}>{ord.orderNumber || ord.id}</strong>
                        </td>
                        <td>
                          <div>{ord.customerName || 'Direct Customer'}</div>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>{ord.productName || 'Sales Order Item'}</div>
                        </td>
                        <td>
                          {normalizeDate(ord.orderDate || ord.createdAt)}
                        </td>
                        <td>
                          <span className="tm-badge tm-badge-active" style={{ fontSize: '10.5px' }}>
                            {ord.status || 'CONFIRMED'}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <strong style={{ color: '#0f172a' }}>
                            {formatCurrency(ord.totalAmount || 0)}
                          </strong>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="tm-modal-footer">
              <button className="tm-btn-primary" onClick={() => setShowOrdersModal(false)}>
                Done Viewing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Pacing & Velocity Telemetry Modal ── */}
      {showVelocityModal && selectedTarget && (
        <div className="tm-modal-overlay">
          <div className="tm-modal-card">
            <div className="tm-modal-header">
              <div className="tm-modal-header-left">
                <div className="tm-modal-icon-badge">
                  <TrendingUp size={22} />
                </div>
                <div>
                  <h3 className="tm-modal-title">
                    Pacing Telemetry: {selectedTarget.salespersonName}
                  </h3>
                  <p className="tm-modal-subtitle">
                    Live velocity run-rate and milestone trajectory
                  </p>
                </div>
              </div>
              <button className="tm-modal-close" onClick={() => setShowVelocityModal(false)} type="button">✕</button>
            </div>

            <div className="tm-modal-body">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div style={{ padding: '16px', background: '#f8fafc', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 'bold' }}>QUOTA ASSIGNMENT</div>
                  <div style={{ fontSize: '20px', fontWeight: '800', color: '#0f172a', marginTop: '4px' }}>
                    {formatCurrency(selectedTarget.targetAmount)}
                  </div>
                  <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>
                    {selectedTarget.period} · {selectedTarget.startDate} → {selectedTarget.endDate}
                  </div>
                </div>

                <div style={{ padding: '16px', background: '#f8fafc', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 'bold' }}>ACHIEVED SALES</div>
                  <div style={{ fontSize: '20px', fontWeight: '800', color: '#10b981', marginTop: '4px' }}>
                    {formatCurrency(selectedTarget.achieved)}
                  </div>
                  <div style={{ fontSize: '11px', color: '#10b981', fontWeight: 'bold', marginTop: '2px' }}>
                    {selectedTarget.pctExact}% Completed ({selectedTarget.qualifyingOrdersCount} Orders)
                  </div>
                </div>
              </div>

              <div className="tm-velocity-widget">
                <div className="tm-velocity-header">
                  <span className="tm-velocity-title">
                    <TrendingUp size={13} style={{ color: '#2563eb' }} />
                    Run-Rate Breakdown
                  </span>
                  <span style={{ fontSize: '11px', color: '#64748b', fontWeight: '600' }}>
                    Active Window
                  </span>
                </div>
                <div className="tm-velocity-grid">
                  <div className="tm-velocity-pill">
                    <span className="tm-velocity-pill-label">Days Total</span>
                    <span className="tm-velocity-pill-value">{selectedTarget.totalDays} Days</span>
                    <span className="tm-velocity-pill-sub">Full duration</span>
                  </div>
                  <div className="tm-velocity-pill">
                    <span className="tm-velocity-pill-label">Days Left</span>
                    <span className="tm-velocity-pill-value" style={{ color: selectedTarget.daysRemaining > 0 ? '#ef4444' : '#64748b' }}>
                      {selectedTarget.daysRemaining} Days
                    </span>
                    <span className="tm-velocity-pill-sub">Remaining</span>
                  </div>
                  <div className="tm-velocity-pill">
                    <span className="tm-velocity-pill-label">Required Daily</span>
                    <span className="tm-velocity-pill-value highlight-primary">
                      {formatCurrency(selectedTarget.requiredDaily)}
                    </span>
                    <span className="tm-velocity-pill-sub">Per day to hit goal</span>
                  </div>
                </div>
              </div>

              <div style={{ padding: '14px', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px', fontSize: '13px', color: '#166534' }}>
                <strong>Summary:</strong> Verified confirmed revenue is <strong>{formatCurrency(selectedTarget.achieved)}</strong> across <strong>{selectedTarget.qualifyingOrdersCount}</strong> eligible orders ({selectedTarget.status?.label}).
              </div>
            </div>

            <div className="tm-modal-footer">
              <button className="tm-btn-primary" onClick={() => setShowVelocityModal(false)}>
                Close Telemetry
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
