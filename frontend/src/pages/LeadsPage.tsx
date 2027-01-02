import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  Search, Plus, Phone, Trash2, Upload, Download, UserCheck, X, Send, Clock, Save, Filter, ChevronLeft, ChevronRight, Users
} from 'lucide-react';
import { WhatsAppIcon } from '../components/WhatsAppIcon';
import { api } from '../services/api';
import { Lead, User, DiallerTarget } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { useAdvisorUi } from '../contexts/AdvisorUiContext';
import { sendWhatsAppSmart } from '../components/ContactDetailDrawer';
import { WhatsAppModal, WhatsAppTarget } from '../components/WhatsAppModal';
import { formatPhone, formatTime12h } from '../utils/format';

interface Props {
  filterMode?: 'all' | 'unassigned' | 'hot' | 'contacts' | 'interested' | 'not_interested' | 'others';
  onCallLead: (target: DiallerTarget) => void;
  onOpenContact?: (leadId: number) => void;
}

const SOURCES = ['Manual', 'WhatsApp', 'Website', 'Facebook', 'Instagram', 'Referral', 'Campaign', 'Other'];
const STATUSES = ['New', 'Not Picked', 'Interested', 'Not Interested', 'Follow-up Required', 'Busy / Switched Off', 'Not Reachable', 'Call Cut', 'Regular Client', 'Account Opened'];
const OTHERS_TABS = ['All', 'Not Picked', 'Regular Client', 'Call Cut', 'Busy / Switched Off', 'Not Reachable'] as const;
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];

export const LeadsPage: React.FC<Props> = ({ filterMode = 'all', onCallLead, onOpenContact }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [leads, setLeads] = useState<Lead[]>([]);
  const [othersSubTab, setOthersSubTab] = useState<string>('All');
  const [staffList, setStaffList] = useState<User[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(filterMode === 'hot' ? 'Hot Lead' : '');
  const [sourceFilter, setSourceFilter] = useState('');
  const [selectedSources, setSelectedSources] = useState<string[]>([]);
  const [selectedPriorities, setSelectedPriorities] = useState<string[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>(filterMode === 'hot' ? ['Hot Lead'] : []);
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>([]);
  const [openFilterCol, setOpenFilterCol] = useState<'source' | 'priority' | 'status' | 'assigned' | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [assignToId, setAssignToId] = useState<string>('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [dupWarning, setDupWarning] = useState('');
  const [detailData, setDetailData] = useState<any | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editName, setEditName] = useState('');
  const [editAltMobile, setEditAltMobile] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editProduct, setEditProduct] = useState('');
  const [waMessage, setWaMessage] = useState('');
  const [noteText, setNoteText] = useState('');
  const [cbDate, setCbDate] = useState('');
  const [cbTime, setCbTime] = useState('');
  const [cbReason, setCbReason] = useState('');
  const [cbSaving, setCbSaving] = useState(false);
  const [cbError, setCbError] = useState('');
  const [cbBookedSlots, setCbBookedSlots] = useState<{ id: number; time: string; customer_name: string }[]>([]);
  const [waModalTarget, setWaModalTarget] = useState<WhatsAppTarget | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [loadingLeads, setLoadingLeads] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Lead | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const reqIdRef = useRef(0);
  const { uiConfig } = useAdvisorUi();

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3500);
  };

  const canSeeFilters = isAdmin || uiConfig.show_filters !== false;
  const shouldMask = !isAdmin && uiConfig.mask_numbers === true;
  const canAddLead = isAdmin || uiConfig.allow_add_lead !== false;
  const canWhatsApp = isAdmin || uiConfig.allow_whatsapp !== false;
  const canExport = isAdmin || uiConfig.allow_export === true;
  const canDelete = isAdmin || uiConfig.allow_delete === true;

  const displayPhone = (mobile: string) => {
    if (!shouldMask) return formatPhone(mobile);
    const digits = mobile.replace(/\D/g, '');
    return digits.length >= 4 ? `XXXXXX${digits.slice(-4)}` : 'XXXXXX';
  };

  const [form, setForm] = useState({
    customer_name: '',
    mobile_number: '',
    alternate_mobile: '',
    email: '',
    city: '',
    lead_source: 'Manual',
    product_interest: '',
    lead_priority: 'Medium',
    lead_status: 'New',
    remarks: '',
  });

  const loadLeads = async () => {
    // Cancel any in-flight tab request so rapid tab switching NEVER shows stale rows
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;

    setLoadingLeads(true);
    setLoadError('');
    try {
      const params: any = { filter_mode: filterMode };
      const res = await api.get('/api/leads', { params, signal: controller.signal });
      if (reqId !== reqIdRef.current) return;
      const rows: Lead[] = Array.isArray(res.data) ? res.data : (res.data?.items || []);
      setLeads(rows);
    } catch (err: any) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError') return;
      if (reqId !== reqIdRef.current) return;
      setLoadError(err?.response?.data?.detail || 'Failed to load leads. Please retry.');
    } finally {
      if (reqId === reqIdRef.current) setLoadingLeads(false);
    }
  };

  useEffect(() => {
    // Clear stale rows immediately on tab change so old tab's leads never flash under the new heading
    setLeads([]);
    setSelectedIds([]);
    setOthersSubTab('All');
    setSelectedStatuses(filterMode === 'hot' ? ['Hot Lead'] : []);
    loadLeads();
    if (isAdmin) {
      api.get('/api/users').then((res) => setStaffList(res.data.filter((u: User) => u.role === 'STAFF' && u.is_active))).catch(() => {});
    }
    const onUpdated = () => loadLeads();
    window.addEventListener('mo-crm:leads-updated', onUpdated);
    return () => {
      abortRef.current?.abort();
      window.removeEventListener('mo-crm:leads-updated', onUpdated);
    };
  }, [filterMode]);

  useEffect(() => {
    if (!showAddModal && !deleteTarget && !detailData) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowAddModal(false);
        setDeleteTarget(null);
        setDetailData(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showAddModal, deleteTarget, detailData]);

  const toggleMulti = (list: string[], value: string, setter: (v: string[]) => void) => {
    setter(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  };

  const uniqueSources = useMemo(() => Array.from(new Set([...SOURCES, 'Google Sheet', 'Phone Sync', 'Direct Dial', ...leads.map((l) => l.lead_source).filter(Boolean)])), [leads]);
  const uniquePriorities = useMemo(() => Array.from(new Set([...PRIORITIES, ...leads.map((l) => l.lead_priority).filter(Boolean)])), [leads]);
  const uniqueStatuses = useMemo(() => Array.from(new Set([...STATUSES, ...leads.map((l) => l.lead_status).filter(Boolean)])), [leads]);
  const uniqueAssignees = useMemo(() => {
    const names = Array.from(new Set(leads.map((l) => l.assigned_to_name || 'Unassigned')));
    return names.sort();
  }, [leads]);

  const othersTabCounts = useMemo(() => {
    const counts: Record<string, number> = {
      All: leads.length,
      'Not Picked': 0,
      'Regular Client': 0,
      'Call Cut': 0,
      'Busy / Switched Off': 0,
      'Not Reachable': 0,
    };
    if (filterMode !== 'others') return counts;
    for (const l of leads) {
      const s = l.lead_status;
      if (s === 'Not Picked' || s === 'Not Connected' || s === 'Not Contacted') counts['Not Picked']++;
      else if (s === 'Regular Client') counts['Regular Client']++;
      else if (s === 'Call Cut') counts['Call Cut']++;
      else if (s === 'Busy / Switched Off' || s === 'Busy' || s === 'Switched Off') counts['Busy / Switched Off']++;
      else if (s === 'Not Reachable') counts['Not Reachable']++;
    }
    return counts;
  }, [leads, filterMode]);

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (filterMode === 'others' && othersSubTab !== 'All') {
        const s = l.lead_status;
        if (othersSubTab === 'Not Picked' && s !== 'Not Picked' && s !== 'Not Connected' && s !== 'Not Contacted') return false;
        if (othersSubTab === 'Busy / Switched Off' && s !== 'Busy / Switched Off' && s !== 'Busy' && s !== 'Switched Off') return false;
        if (othersSubTab !== 'Not Picked' && othersSubTab !== 'Busy / Switched Off' && s !== othersSubTab) return false;
      }
      if (q) {
        const hay = `${l.customer_name} ${l.mobile_number} ${l.alternate_mobile || ''} ${l.city || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (selectedSources.length > 0 && !selectedSources.includes(l.lead_source)) return false;
      if (selectedPriorities.length > 0 && !selectedPriorities.includes(l.lead_priority)) return false;
      if (selectedStatuses.length > 0 && !selectedStatuses.includes(l.lead_status)) return false;
      if (selectedAssignees.length > 0 && !selectedAssignees.includes(l.assigned_to_name || 'Unassigned')) return false;
      return true;
    });
  }, [leads, search, selectedSources, selectedPriorities, selectedStatuses, selectedAssignees, filterMode, othersSubTab]);

  const activeFilterCount = selectedSources.length + selectedPriorities.length + selectedStatuses.length + selectedAssignees.length;

  const checkDuplicate = async (mobile: string) => {
    if (mobile.length < 7) {
      setDupWarning('');
      return;
    }
    const res = await api.get('/api/leads/check-duplicate', { params: { mobile } });
    if (res.data.is_duplicate) {
      setDupWarning(`Warning: ${res.data.count} existing lead(s) found with this mobile number.`);
    } else {
      setDupWarning('');
    }
  };

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/api/leads', form);
    setShowAddModal(false);
    setForm({
      customer_name: '',
      mobile_number: '',
      alternate_mobile: '',
      email: '',
      city: '',
      lead_source: 'Manual',
      product_interest: '',
      lead_priority: 'Medium',
      lead_status: 'New',
      remarks: '',
    });
    setDupWarning('');
    loadLeads();
  };

  const handleBulkAssign = async () => {
    if (selectedIds.length === 0) return;
    await api.post('/api/leads/assign', {
      lead_ids: selectedIds,
      assigned_to_id: assignToId ? Number(assignToId) : null,
      remarks: 'Manual assignment by Admin',
    });
    setSelectedIds([]);
    loadLeads();
  };

  const handleStatusChange = async (leadId: number, newStatus: string) => {
    await api.patch(`/api/leads/${leadId}`, { lead_status: newStatus });
    loadLeads();
    window.dispatchEvent(new CustomEvent('mo-crm:leads-updated'));
  };

  const handleDelete = (lead: Lead) => {
    setDeleteTarget(lead);
  };

  const confirmDeleteLead = async () => {
    if (!deleteTarget) return;
    await api.delete(`/api/leads/${deleteTarget.id}`);
    if (detailData?.lead?.id === deleteTarget.id) setDetailData(null);
    flashNotice(`Deleted ${deleteTarget.customer_name}.`);
    setDeleteTarget(null);
    loadLeads();
    window.dispatchEvent(new CustomEvent('mo-crm:leads-updated'));
  };

  const openLeadDetail = async (leadId: number) => {
    setDetailLoading(true);
    try {
      const res = await api.get(`/api/leads/${leadId}`);
      setDetailData(res.data);
      setEditName(res.data.lead.customer_name || '');
      setEditAltMobile(res.data.lead.alternate_mobile || '');
      setEditCity(res.data.lead.city || '');
      setEditProduct(res.data.lead.product_interest || '');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSaveContactDetails = async () => {
    if (!detailData?.lead?.id || !editName.trim()) return;
    await api.patch(`/api/leads/${detailData.lead.id}`, {
      customer_name: editName.trim(),
      alternate_mobile: editAltMobile.trim() || null,
      city: editCity.trim() || null,
      product_interest: editProduct.trim() || null,
    });
    await openLeadDetail(detailData.lead.id);
    loadLeads();
  };

  const handleSendWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailData?.lead || !waMessage.trim()) return;
    const msg = waMessage.trim();
    const res = await api.post('/api/calls/whatsapp', {
      lead_id: detailData.lead.id,
      phone_number: detailData.lead.mobile_number,
      message: msg,
    });
    if (res.data?.status !== 'sent_to_phone') {
      const formatted = res.data?.formatted_phone || detailData.lead.mobile_number.replace(/\D/g, '');
      window.open(`https://wa.me/${formatted}?text=${encodeURIComponent(msg)}`, '_blank', 'noreferrer');
    }
    setWaMessage('');
    await openLeadDetail(detailData.lead.id);
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailData?.lead || !noteText.trim()) return;
    await api.post(`/api/leads/${detailData.lead.id}/remarks`, {
      remark: noteText.trim(),
    });
    setNoteText('');
    await openLeadDetail(detailData.lead.id);
  };

  useEffect(() => {
    if (!cbDate || !detailData?.lead?.id) {
      setCbBookedSlots([]);
      return;
    }
    let active = true;
    api
      .get('/api/followups/booked-slots', {
        params: { followup_date: cbDate, lead_id: detailData.lead.id },
      })
      .then((res) => {
        if (active) setCbBookedSlots(Array.isArray(res.data?.slots) ? res.data.slots : []);
      })
      .catch(() => {
        if (active) setCbBookedSlots([]);
      });
    return () => {
      active = false;
    };
  }, [cbDate, detailData?.lead?.id]);

  const cbNormalizedTime = cbTime ? String(cbTime).slice(0, 5) : '';
  const cbConflict = cbNormalizedTime
    ? cbBookedSlots.find((s) => s.time === cbNormalizedTime) || null
    : null;

  const handleScheduleCallback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailData?.lead || !cbDate || !cbTime) {
      setCbError('Please select both callback date and time.');
      return;
    }
    if (cbConflict) {
      setCbError(`${formatTime12h(cbConflict.time)} is already booked with ${cbConflict.customer_name}. Please choose another time.`);
      return;
    }
    setCbError('');
    setCbSaving(true);
    try {
      await api.post('/api/followups', {
        lead_id: detailData.lead.id,
        followup_date: cbDate,
        followup_time: cbTime,
        followup_type: 'Phone Call',
        remarks: cbReason.trim() || 'Scheduled Callback',
      });
      setCbDate('');
      setCbTime('');
      setCbReason('');
      setCbBookedSlots([]);
      window.dispatchEvent(new CustomEvent('mo-crm:leads-updated'));
      await openLeadDetail(detailData.lead.id);
      loadLeads();
    } catch (err: any) {
      setCbError(err.response?.data?.detail || 'Could not schedule callback. Please pick a different time slot.');
    } finally {
      setCbSaving(false);
    }
  };

  const setQuickDrawerCallback = (preset: '1h' | 'tomorrow' | '2days') => {
    const d = new Date();
    if (preset === '1h') {
      d.setHours(d.getHours() + 1);
    } else if (preset === 'tomorrow') {
      d.setDate(d.getDate() + 1);
      d.setHours(11, 0, 0, 0);
    } else {
      d.setDate(d.getDate() + 2);
      d.setHours(11, 0, 0, 0);
    }
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    setCbDate(`${yyyy}-${mm}-${dd}`);
    setCbTime(`${hh}:${min}`);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.post('/api/leads/import', fd);
      flashNotice(`Imported ${res.data.imported} lead(s) successfully.`);
      loadLeads();
      window.dispatchEvent(new CustomEvent('mo-crm:leads-updated'));
    } catch (err: any) {
      setLoadError(err?.response?.data?.detail || 'Import failed. Please check your CSV/XLSX file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleExport = async () => {
    const res = await api.get('/api/leads/export/csv', { responseType: 'blob' });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mo_crm_leads.csv';
    a.click();
    window.URL.revokeObjectURL(url);
  };

  useEffect(() => {
    setPage(1);
  }, [search, selectedSources, selectedPriorities, selectedStatuses, selectedAssignees, filterMode, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredLeads.length / pageSize));
  const paginatedLeads = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredLeads.slice(start, start + pageSize);
  }, [filteredLeads, page, pageSize]);

  return (
    <div className="space-y-4">
      {notice && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}
      {loadError && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 flex items-center justify-between gap-2">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={loadLeads}
            className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-rose-700 hover:bg-rose-100 text-[11px] font-bold"
          >
            Retry
          </button>
        </div>
      )}
      {/* Sub-Tabs for Others Section (Follow-ups style) */}
      {filterMode === 'others' && (
        <div className="flex flex-wrap gap-2">
          {OTHERS_TABS.map((tab) => {
            const active = othersSubTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setOthersSubTab(tab);
                  setPage(1);
                }}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition border ${
                  active
                    ? 'bg-indigo-950 text-white border-transparent shadow-sm'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span>{tab}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                    active ? 'bg-white/25 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {othersTabCounts[tab] ?? 0}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center gap-2 justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {canSeeFilters && (
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-2" />
              <input
                id={`leads-search-${filterMode}`}
                name="leads_search"
                aria-label="Search leads"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Live search name, mobile or city..."
                className="pl-8 pr-8 py-1.5 text-xs border border-slate-300 rounded-lg w-64 focus:outline-none focus:ring-2 focus:ring-indigo-200"
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-700"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
          {activeFilterCount > 0 && (
            <button
              onClick={() => {
                setSelectedSources([]);
                setSelectedPriorities([]);
                setSelectedStatuses([]);
                setSelectedAssignees([]);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold"
            >
              Clear Filters ({activeFilterCount})
            </button>
          )}
          <span className="text-[11px] text-slate-500 font-medium">
            Showing {filteredLeads.length} of {leads.length}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isAdmin && (
            <label
              role="button"
              tabIndex={0}
              className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 text-xs font-semibold rounded-lg transition"
            >
              <Upload className="w-3.5 h-3.5" />
              Import CSV/XLSX
              <input id="leads-import-file" name="leads_import_file" type="file" accept=".csv,.xlsx" onChange={handleImport} className="hidden" />
            </label>
          )}
          {canExport && (
            <button
              onClick={handleExport}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-xs font-semibold rounded-lg"
            >
              <Download className="w-3.5 h-3.5" />
              Export
            </button>
          )}
          {canAddLead && (
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Lead
            </button>
          )}
        </div>
      </div>

      {/* Bulk Assignment Bar (Admin Only) */}
      {isAdmin && selectedIds.length > 0 && (
        <div className="bg-indigo-950 text-white rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold">{selectedIds.length} lead(s) selected</span>
          <div className="flex items-center gap-2">
            <select
              id="bulk-assign-select"
              name="bulk_assign_to"
              aria-label="Select advisor to assign leads"
              value={assignToId}
              onChange={(e) => setAssignToId(e.target.value)}
              className="text-xs text-slate-900 rounded-lg px-2.5 py-1.5"
            >
              <option value="">-- Move to Unassigned --</option>
              {staffList.map((s) => (
                <option key={s.id} value={s.id}>{s.full_name} (@{s.username})</option>
              ))}
            </select>
            <button
              onClick={handleBulkAssign}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold rounded-lg"
            >
              <UserCheck className="w-3.5 h-3.5" />
              Assign Selected
            </button>
          </div>
        </div>
      )}

      {/* Leads Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-visible">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 text-xs uppercase tracking-wider">
              <tr>
                {isAdmin && (
                  <th className="px-4 py-3.5 w-10">
                    <input
                      type="checkbox"
                      checked={filteredLeads.length > 0 && selectedIds.length === filteredLeads.length}
                      onChange={(e) => setSelectedIds(e.target.checked ? filteredLeads.map((l) => l.id) : [])}
                    />
                  </th>
                )}
                <th className="px-3 py-2.5 font-semibold">Customer</th>
                <th className="px-3 py-2.5 font-semibold">Mobile</th>
                {[
                  ...(isAdmin ? [{ key: 'source' as const, label: 'Source', options: uniqueSources, selected: selectedSources, setter: setSelectedSources }] : []),
                  { key: 'status' as const, label: 'Status', options: uniqueStatuses, selected: selectedStatuses, setter: setSelectedStatuses },
                  ...(isAdmin && filterMode !== 'unassigned'
                    ? [{ key: 'assigned' as const, label: 'Assigned To', options: uniqueAssignees, selected: selectedAssignees, setter: setSelectedAssignees }]
                    : []),
                ].map((col) => (
                  <th key={col.key} className="px-3 py-2.5 font-semibold relative">
                    <button
                      type="button"
                      onClick={() => setOpenFilterCol(openFilterCol === col.key ? null : col.key)}
                      className={`inline-flex items-center gap-1 hover:text-indigo-700 ${col.selected.length > 0 ? 'text-indigo-700' : ''}`}
                    >
                      <span>{col.label}</span>
                      <Filter className={`w-3 h-3 ${col.selected.length > 0 ? 'fill-indigo-600 text-indigo-600' : 'text-slate-400'}`} />
                      {col.selected.length > 0 && (
                        <span className="text-[10px] px-1 rounded-full bg-indigo-100 text-indigo-700">{col.selected.length}</span>
                      )}
                    </button>
                    {openFilterCol === col.key && (
                      <div className="absolute left-0 top-full mt-1 z-30 w-48 bg-white border border-slate-200 rounded-xl shadow-xl p-2 space-y-1 font-normal">
                        <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                          <button
                            type="button"
                            onClick={() => col.setter([])}
                            className="text-[11px] font-bold text-indigo-700 hover:underline"
                          >
                            All
                          </button>
                          <button
                            type="button"
                            onClick={() => setOpenFilterCol(null)}
                            className="text-[11px] text-slate-400 hover:text-slate-700"
                          >
                            Done
                          </button>
                        </div>
                        <div className="max-h-48 overflow-y-auto space-y-0.5">
                          {col.options.map((opt) => (
                            <label key={opt} className="flex items-center gap-2 px-1.5 py-1 rounded hover:bg-slate-50 cursor-pointer text-xs text-slate-700">
                              <input
                                type="checkbox"
                                checked={col.selected.includes(opt)}
                                onChange={() => toggleMulti(col.selected, opt, col.setter)}
                              />
                              <span className="truncate">{opt}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                  </th>
                ))}
                <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedLeads.map((lead) => (
                <tr key={lead.id} className="hover:bg-slate-50">
                  {isAdmin && (
                    <td className="px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(lead.id)}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, lead.id] : prev.filter((id) => id !== lead.id)
                          )
                        }
                      />
                    </td>
                  )}
                  <td
                    onClick={() => (onOpenContact ? onOpenContact(lead.id) : openLeadDetail(lead.id))}
                    className="px-4 py-3.5 cursor-pointer group"
                    title="Click to view full details, call history & WhatsApp chat"
                  >
                    <div className="font-semibold text-sm text-indigo-950 group-hover:text-indigo-600 group-hover:underline">
                      {lead.customer_name}
                    </div>
                    {lead.city && <div className="text-xs text-slate-400">{lead.city}</div>}
                  </td>
                  <td
                    onClick={() => (onOpenContact ? onOpenContact(lead.id) : openLeadDetail(lead.id))}
                    className="px-4 py-3.5 font-mono text-sm text-slate-700 hover:text-indigo-700 cursor-pointer whitespace-nowrap"
                    title="Click to view full details, call history & WhatsApp chat"
                  >
                    <div className="hover:underline">{displayPhone(lead.mobile_number)}</div>
                    {lead.alternate_mobile && (
                      <div className="text-xs text-slate-500">+ {displayPhone(lead.alternate_mobile)}</div>
                    )}
                  </td>
                  {isAdmin && <td className="px-4 py-3.5 text-sm whitespace-nowrap">{lead.lead_source}</td>}
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <select
                      id={`lead-status-${lead.id}`}
                      name={`lead_status_${lead.id}`}
                      aria-label={`Lead status for ${lead.customer_name}`}
                      value={lead.lead_status}
                      onChange={(e) => handleStatusChange(lead.id, e.target.value)}
                      className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white font-medium text-slate-800"
                    >
                      {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </td>
                  {isAdmin && filterMode !== 'unassigned' && (
                    <td className="px-4 py-3.5 text-sm text-slate-600 whitespace-nowrap">
                      {lead.assigned_to_name || <span className="text-amber-600 font-medium">Unassigned</span>}
                    </td>
                  )}
                  <td className="px-4 py-3.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onCallLead({
                            leadId: lead.id,
                            customerName: lead.customer_name,
                            phoneNumber: lead.mobile_number,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        Call
                      </button>
                      {canWhatsApp && (
                        <button
                          type="button"
                          onClick={() =>
                            setWaModalTarget({
                              phoneNumber: lead.mobile_number,
                              customerName: lead.customer_name,
                              leadId: lead.id,
                            })
                          }
                          className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#25D366] hover:bg-[#1ebe57] text-white shadow-sm transition"
                          title="Send WhatsApp (Phone first, browser fallback)"
                        >
                          <WhatsAppIcon className="w-4 h-4" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDelete(lead)}
                          className="inline-flex items-center p-1.5 ml-2 rounded-lg text-rose-600 hover:bg-rose-50"
                          title="Delete Lead"
                          aria-label={`Delete ${lead.customer_name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {loadingLeads && (
                <tr>
                  <td colSpan={isAdmin ? (filterMode === 'unassigned' ? 6 : 7) : 4} className="px-4 py-10 text-center text-xs text-slate-400">
                    Loading...
                  </td>
                </tr>
              )}
              {!loadingLeads && filteredLeads.length === 0 && (
                <tr>
                  <td colSpan={isAdmin ? (filterMode === 'unassigned' ? 6 : 7) : 4} className="px-4 py-10 text-center">
                    <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <div className="text-xs font-semibold text-slate-600">
                      {filterMode === 'unassigned'
                        ? 'All leads are assigned!'
                        : filterMode === 'contacts'
                        ? 'No synced phone contacts found.'
                        : filterMode === 'interested'
                        ? 'No interested leads yet.'
                        : filterMode === 'not_interested'
                        ? 'No not-interested leads yet.'
                        : filterMode === 'others'
                        ? 'No Busy / Switched Off / Not Reachable leads yet.'
                        : 'No leads found.'}
                    </div>
                    {filterMode === 'all' && canAddLead && (
                      <button
                        type="button"
                        onClick={() => setShowAddModal(true)}
                        className="mt-2 px-3 py-1.5 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white text-[11px] font-semibold"
                      >
                        + Add First Lead
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {filteredLeads.length > 0 && (
          <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <span>Rows per page:</span>
              <select
                id="leads-page-size"
                name="leads_page_size"
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="border border-slate-300 rounded-lg px-2 py-1 bg-white text-xs"
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <span>Page {page} of {totalPages}</span>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40"
                aria-label="Next page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add Lead Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={handleCreateLead} className="bg-white rounded-xl w-full max-w-lg p-5 space-y-3 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900">Add New Lead</h3>
            {dupWarning && (
              <div className="p-2.5 rounded bg-amber-50 border border-amber-200 text-xs text-amber-800">
                {dupWarning}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Customer Name *</label>
                <input
                  required
                  value={form.customer_name}
                  onChange={(e) => setForm({ ...form, customer_name: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Mobile Number *</label>
                <input
                  required
                  value={form.mobile_number}
                  onChange={(e) => {
                    setForm({ ...form, mobile_number: e.target.value });
                    checkDuplicate(e.target.value);
                  }}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Alternate Mobile</label>
                <input
                  value={form.alternate_mobile}
                  onChange={(e) => setForm({ ...form, alternate_mobile: e.target.value })}
                  placeholder="Optional 2nd number"
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Email</label>
                <input
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">City</label>
                <input
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Lead Source</label>
                <select
                  value={form.lead_source}
                  onChange={(e) => setForm({ ...form, lead_source: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                >
                  {SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Priority</label>
                <select
                  value={form.lead_priority}
                  onChange={(e) => setForm({ ...form, lead_priority: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                >
                  {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Remarks</label>
              <textarea
                rows={2}
                value={form.remarks}
                onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-semibold bg-navy-900 text-white rounded-lg hover:bg-navy-800"
              >
                Save Lead
              </button>
            </div>
          </form>
        </div>
      )}
      {/* 360° Lead Detail, Call History & WhatsApp Chat Drawer */}
      {(detailData || detailLoading) && (
        <div className="fixed inset-0 z-50 bg-black/40 flex justify-end">
          <div className="w-full max-w-lg bg-white h-full shadow-2xl flex flex-col overflow-hidden">
            <div className="bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-900 text-white px-5 py-4 flex items-center justify-between shrink-0">
              <div className="min-w-0 pr-3">
                <div className="text-[10px] uppercase tracking-wider text-indigo-300 font-semibold">
                  Contact Profile
                </div>
                <h3 className="text-base font-bold truncate">
                  {detailData?.lead?.customer_name || 'Loading...'}
                </h3>
                <div className="text-xs text-indigo-200 font-mono">
                  {detailData?.lead?.mobile_number} • {detailData?.lead?.lead_source}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {detailData?.lead && (
                  <button
                    onClick={() =>
                      onCallLead({
                        leadId: detailData.lead.id,
                        customerName: detailData.lead.customer_name,
                        phoneNumber: detailData.lead.mobile_number,
                      })
                    }
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-semibold text-white"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    Call
                  </button>
                )}
                <button
                  onClick={() => setDetailData(null)}
                  className="p-1.5 rounded-lg hover:bg-white/10"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {detailLoading ? (
              <div className="p-8 text-center text-xs text-slate-500">Loading contact details...</div>
            ) : (
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {/* Editable Contact Details */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                  <div className="text-xs font-bold text-slate-700 uppercase">Contact Details</div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="Full Name"
                      className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                    />
                    <input
                      type="text"
                      value={editCity}
                      onChange={(e) => setEditCity(e.target.value)}
                      placeholder="City"
                      className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={editAltMobile}
                      onChange={(e) => setEditAltMobile(e.target.value)}
                      placeholder="Alternate / 2nd Mobile Number"
                      className="flex-1 text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                    />
                    {editAltMobile.trim().length >= 7 && detailData?.lead && (
                      <button
                        type="button"
                        onClick={() =>
                          onCallLead({
                            leadId: detailData.lead.id,
                            customerName: detailData.lead.customer_name,
                            phoneNumber: editAltMobile.trim(),
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                      >
                        <Phone className="w-3 h-3" />
                        Call 2nd
                      </button>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={editProduct}
                      onChange={(e) => setEditProduct(e.target.value)}
                      placeholder="Product Interest (e.g., Demat, PMS, MF)"
                      className="flex-1 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                    />
                    <button
                      onClick={handleSaveContactDetails}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-950 text-white text-xs font-semibold hover:bg-indigo-900"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Save
                    </button>
                  </div>
                </div>

                {/* Schedule Callback Card (Digital UI matching Disposition) */}
                <form onSubmit={handleScheduleCallback} className="border border-purple-200 rounded-xl overflow-hidden bg-purple-50/50 shadow-sm">
                  <div className="bg-gradient-to-r from-fuchsia-600 to-purple-600 text-white px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold flex items-center gap-1.5">
                      <Clock className="w-4 h-4" />
                      Callback Date &amp; Time
                    </span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => setQuickDrawerCallback('1h')}
                        className="text-[10px] px-2 py-0.5 rounded-full bg-white/20 hover:bg-white/30 font-semibold"
                      >
                        +1 Hr
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuickDrawerCallback('tomorrow')}
                        className="text-[10px] px-2 py-0.5 rounded-full bg-white/20 hover:bg-white/30 font-semibold"
                      >
                        Tomorrow
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuickDrawerCallback('2days')}
                        className="text-[10px] px-2 py-0.5 rounded-full bg-white/20 hover:bg-white/30 font-semibold"
                      >
                        +2 Days
                      </button>
                    </div>
                  </div>
                  <div className="p-3.5 space-y-2.5">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="bg-white border border-purple-200 rounded-xl px-3 py-2">
                        <label className="block text-[10px] font-bold text-purple-700 uppercase mb-0.5">Callback Date *</label>
                        <input
                          type="date"
                          required
                          value={cbDate}
                          onChange={(e) => {
                            setCbDate(e.target.value);
                            setCbError('');
                          }}
                          className="w-full text-sm font-mono font-semibold text-slate-900 bg-transparent focus:outline-none"
                        />
                      </div>
                      <div className={`bg-white border rounded-xl px-3 py-2 ${cbConflict ? 'border-rose-500 ring-2 ring-rose-100' : 'border-purple-200'}`}>
                        <label className="block text-[10px] font-bold text-purple-700 uppercase mb-0.5">Callback Time *</label>
                        <input
                          type="time"
                          required
                          value={cbTime}
                          onChange={(e) => {
                            setCbTime(e.target.value);
                            setCbError('');
                          }}
                          className="w-full text-sm font-mono font-semibold text-slate-900 bg-transparent focus:outline-none"
                        />
                      </div>
                    </div>
                    {cbBookedSlots.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] font-bold text-slate-500 uppercase mr-0.5">Booked:</span>
                        {cbBookedSlots.slice(0, 8).map((s) => (
                          <span
                            key={s.id}
                            title={`Already booked with ${s.customer_name}`}
                            className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold border ${
                              s.time === cbNormalizedTime
                                ? 'bg-rose-100 text-rose-800 border-rose-300'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {formatTime12h(s.time)}
                          </span>
                        ))}
                      </div>
                    )}
                    {(cbConflict || cbError) && (
                      <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] font-semibold text-rose-700">
                        {cbError || (cbConflict ? `${formatTime12h(cbConflict.time)} is already booked with ${cbConflict.customer_name}. Please choose another time.` : '')}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {['Call back later', 'Discuss Demat opening', 'Share brochure', 'Confirm meeting'].map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setCbReason(r)}
                          className="text-[10px] px-2.5 py-0.5 rounded-full bg-white border border-purple-200 text-purple-800 hover:bg-purple-100 font-medium"
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={cbReason}
                      onChange={(e) => setCbReason(e.target.value)}
                      placeholder="Callback reason..."
                      className="w-full text-xs border border-purple-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-purple-200"
                    />
                    <button
                      type="submit"
                      disabled={cbSaving || Boolean(cbConflict)}
                      className="w-full py-2.5 rounded-xl bg-gradient-to-r from-fuchsia-600 to-purple-600 hover:from-fuchsia-500 hover:to-purple-500 text-white text-xs font-bold shadow-md transition disabled:opacity-50"
                    >
                      {cbSaving ? 'Scheduling...' : 'Schedule Callback'}
                    </button>
                    {(detailData?.followups || []).filter((f: any) => !f.is_completed).length > 0 && (
                      <div className="pt-1 space-y-1">
                        {(detailData.followups || [])
                          .filter((f: any) => !f.is_completed)
                          .slice(0, 3)
                          .map((f: any) => (
                            <div key={f.id} className="text-[11px] bg-white border border-purple-100 rounded-lg px-2.5 py-1 flex items-center justify-between">
                              <span className="font-semibold text-purple-900">
                                {f.followup_date} {f.followup_time ? `• ${String(f.followup_time).slice(0, 5)}` : ''}
                              </span>
                              <span className="text-slate-500 truncate ml-2">{f.remarks || 'Callback'}</span>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                </form>

                {/* WhatsApp Chat Panel */}
                {canWhatsApp && (
                <div className="border border-emerald-200 rounded-xl overflow-hidden">
                  <div className="bg-[#075E54] text-white px-3.5 py-2 flex items-center justify-between">
                    <span className="text-xs font-bold flex items-center gap-1.5">
                      <WhatsAppIcon className="w-4 h-4 text-[#25D366]" />
                      WhatsApp Chat Log &amp; Quick Send
                    </span>
                    <span className="text-[10px] text-emerald-100">Motilal Oswal</span>
                  </div>
                  <div className="bg-emerald-50/40 p-3 max-h-48 overflow-y-auto space-y-2">
                    {(detailData?.remarks || []).filter((r: any) => r.remark?.startsWith('[WA]')).length === 0 ? (
                      <div className="text-[11px] text-slate-400 text-center py-3">
                        No WhatsApp messages logged yet. Send a template or message below.
                      </div>
                    ) : (
                      (detailData?.remarks || [])
                        .filter((r: any) => r.remark?.startsWith('[WA]'))
                        .map((r: any) => (
                          <div key={r.id} className="ml-auto max-w-[85%] bg-emerald-100 border border-emerald-200 rounded-xl px-3 py-2 text-xs text-slate-800">
                            <div>{r.remark.replace(/^\[WA\]\s*/, '')}</div>
                            <div className="text-[10px] text-emerald-700 mt-0.5 text-right">
                              {new Date(r.created_at).toLocaleString()}
                            </div>
                          </div>
                        ))
                    )}
                  </div>
                  <div className="p-2.5 bg-white border-t border-emerald-100 space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        `Hello ${detailData?.lead?.customer_name || ''}, greetings from Motilal Oswal!`,
                        'Sharing Demat & Trading account opening details with you.',
                        'Following up on our call regarding investment opportunities.',
                      ].map((tpl, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setWaMessage(tpl)}
                          className="text-[10px] px-2 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200"
                        >
                          {tpl.slice(0, 32)}...
                        </button>
                      ))}
                    </div>
                    <form onSubmit={handleSendWhatsApp} className="flex gap-1.5">
                      <input
                        type="text"
                        value={waMessage}
                        onChange={(e) => setWaMessage(e.target.value)}
                        placeholder="Type WhatsApp message..."
                        className="flex-1 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                      />
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Send
                      </button>
                    </form>
                  </div>
                </div>
                )}

                {/* Last Call History */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    Last Call History ({detailData?.calls?.length || 0})
                  </div>
                  <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto">
                    {(detailData?.calls || []).length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-400">No calls made yet.</div>
                    ) : (
                      (detailData?.calls || []).map((c: any) => (
                        <div key={c.id} className="px-3.5 py-2.5 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-emerald-700">{c.outcome || c.status}</span>
                            <span className="text-[10px] text-slate-400">
                              {new Date(c.requested_at).toLocaleString()}
                            </span>
                          </div>
                          {c.remarks && <div className="text-slate-600 mt-0.5">{c.remarks}</div>}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* General Remarks / Notes */}
                <div className="border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                  <div className="text-xs font-bold text-slate-700">Notes & Remarks</div>
                  <form onSubmit={handleAddNote} className="flex gap-1.5">
                    <input
                      type="text"
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="Add internal note..."
                      className="flex-1 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold"
                    >
                      Add
                    </button>
                  </form>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {(detailData?.remarks || [])
                      .filter((r: any) => !r.remark?.startsWith('[WA]'))
                      .map((r: any) => (
                        <div key={r.id} className="text-xs bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-100">
                          <div className="text-slate-800">{r.remark}</div>
                          <div className="text-[10px] text-slate-400">{new Date(r.created_at).toLocaleString()}</div>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      <WhatsAppModal target={waModalTarget} onClose={() => setWaModalTarget(null)} />

      {/* Delete Lead Confirmation Modal (replaces native browser confirm) */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setDeleteTarget(null)}>
          <div className="bg-white rounded-2xl w-full max-w-sm p-5 space-y-3 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-bold text-slate-900">Delete Lead Permanently?</h3>
            <p className="text-xs text-slate-600">
              Are you sure you want to delete <strong>{deleteTarget.customer_name}</strong> ({displayPhone(deleteTarget.mobile_number)})? This cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteLead}
                className="px-4 py-1.5 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded-lg"
              >
                Delete Lead
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
