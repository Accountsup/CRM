import React, { useEffect, useState } from 'react';
import {
  Search, Plus, Phone, MessageCircle, Trash2, Upload, Download, UserCheck
} from 'lucide-react';
import { api } from '../services/api';
import { Lead, User, DiallerTarget } from '../types';
import { useAuth } from '../contexts/AuthContext';

interface Props {
  filterMode?: 'all' | 'unassigned' | 'hot';
  onCallLead: (target: DiallerTarget) => void;
}

const SOURCES = ['Manual', 'WhatsApp', 'Website', 'Facebook', 'Instagram', 'Referral', 'Campaign', 'Other'];
const STATUSES = ['New', 'Not Contacted', 'Contacted', 'Interested', 'Follow-up Required', 'Hot Lead', 'Not Interested', 'Converted', 'Onboarding', 'Success', 'Lost'];
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];

export const LeadsPage: React.FC<Props> = ({ filterMode = 'all', onCallLead }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [leads, setLeads] = useState<Lead[]>([]);
  const [staffList, setStaffList] = useState<User[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(filterMode === 'hot' ? 'Hot Lead' : '');
  const [sourceFilter, setSourceFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [assignToId, setAssignToId] = useState<string>('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [dupWarning, setDupWarning] = useState('');

  const [form, setForm] = useState({
    customer_name: '',
    mobile_number: '',
    email: '',
    city: '',
    lead_source: 'Manual',
    product_interest: '',
    lead_priority: 'Medium',
    lead_status: 'New',
    remarks: '',
  });

  const loadLeads = async () => {
    const params: any = {};
    if (search) params.search = search;
    if (statusFilter) params.status = statusFilter;
    if (sourceFilter) params.source = sourceFilter;
    if (filterMode === 'unassigned') params.unassigned_only = true;

    const res = await api.get('/api/leads', { params });
    setLeads(res.data);
  };

  useEffect(() => {
    loadLeads();
    if (isAdmin) {
      api.get('/api/users').then((res) => setStaffList(res.data.filter((u: User) => u.role === 'STAFF' && u.is_active)));
    }
  }, [filterMode, statusFilter, sourceFilter]);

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
  };

  const handleDelete = async (leadId: number) => {
    if (!confirm('Delete this lead permanently?')) return;
    await api.delete(`/api/leads/${leadId}`);
    loadLeads();
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    const res = await api.post('/api/leads/import', fd);
    alert(`Imported ${res.data.imported} leads.`);
    loadLeads();
  };

  const handleExport = async () => {
    const res = await api.get('/api/leads/export/csv', { responseType: 'blob' });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aman_crm_leads.csv';
    a.click();
  };

  const formatWhatsApp = (mobile: string) => {
    const digits = mobile.replace(/\D/g, '');
    const withCountry = digits.length === 10 ? `91${digits}` : digits;
    return `https://wa.me/${withCountry}`;
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center gap-2 justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadLeads()}
              placeholder="Search name or mobile..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-52"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
          >
            <option value="">All Statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
          >
            <option value="">All Sources</option>
            {SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <button
            onClick={loadLeads}
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-xs font-semibold rounded-lg"
          >
            Search
          </button>
        </div>

        <div className="flex items-center gap-2">
          {isAdmin && (
            <>
              <label className="cursor-pointer flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-xs font-semibold rounded-lg">
                <Upload className="w-3.5 h-3.5" />
                Import CSV/XLSX
                <input type="file" accept=".csv,.xlsx" onChange={handleImport} className="hidden" />
              </label>
              <button
                onClick={handleExport}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-xs font-semibold rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                Export
              </button>
            </>
          )}
          <button
            onClick={() => setShowAddModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Lead
          </button>
        </div>
      </div>

      {/* Bulk Assignment Bar (Admin Only) */}
      {isAdmin && selectedIds.length > 0 && (
        <div className="bg-navy-900 text-white rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold">{selectedIds.length} lead(s) selected</span>
          <div className="flex items-center gap-2">
            <select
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
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                {isAdmin && (
                  <th className="px-3 py-2.5 w-8">
                    <input
                      type="checkbox"
                      checked={leads.length > 0 && selectedIds.length === leads.length}
                      onChange={(e) => setSelectedIds(e.target.checked ? leads.map((l) => l.id) : [])}
                    />
                  </th>
                )}
                <th className="px-3 py-2.5 font-semibold">Customer</th>
                <th className="px-3 py-2.5 font-semibold">Mobile</th>
                <th className="px-3 py-2.5 font-semibold">Source</th>
                <th className="px-3 py-2.5 font-semibold">Priority</th>
                <th className="px-3 py-2.5 font-semibold">Status</th>
                <th className="px-3 py-2.5 font-semibold">Assigned To</th>
                <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {leads.map((lead) => (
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
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-slate-900">{lead.customer_name}</div>
                    {lead.city && <div className="text-[11px] text-slate-400">{lead.city}</div>}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-slate-700">{lead.mobile_number}</td>
                  <td className="px-3 py-2.5">{lead.lead_source}</td>
                  <td className="px-3 py-2.5">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                      lead.lead_priority === 'Urgent' || lead.lead_priority === 'High'
                        ? 'bg-rose-50 text-rose-700'
                        : 'bg-slate-100 text-slate-700'
                    }`}>
                      {lead.lead_priority}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <select
                      value={lead.lead_status}
                      onChange={(e) => handleStatusChange(lead.id, e.target.value)}
                      className="text-xs border border-slate-200 rounded px-1.5 py-1 bg-white"
                    >
                      {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </td>
                  <td className="px-3 py-2.5 text-slate-600">
                    {lead.assigned_to_name || <span className="text-amber-600 font-medium">Unassigned</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      onClick={() =>
                        onCallLead({
                          leadId: lead.id,
                          customerName: lead.customer_name,
                          phoneNumber: lead.mobile_number,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                    >
                      <Phone className="w-3 h-3" />
                      Call
                    </button>
                    <a
                      href={formatWhatsApp(lead.mobile_number)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-green-50 hover:bg-green-100 text-green-700 text-[11px] font-semibold"
                    >
                      <MessageCircle className="w-3 h-3" />
                      WA
                    </a>
                    {isAdmin && (
                      <button
                        onClick={() => handleDelete(lead.id)}
                        className="inline-flex items-center p-1 rounded text-rose-600 hover:bg-rose-50"
                        title="Delete Lead"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {leads.length === 0 && (
                <tr>
                  <td colSpan={isAdmin ? 8 : 7} className="px-4 py-8 text-center text-slate-400">
                    No leads found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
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
    </div>
  );
};
