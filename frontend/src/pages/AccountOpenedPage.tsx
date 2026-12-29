import React, { useEffect, useState, useMemo } from 'react';
import { Phone, Plus, Search, Award, X } from 'lucide-react';
import { WhatsAppIcon } from '../components/WhatsAppIcon';
import { api } from '../services/api';
import { Lead, DiallerTarget } from '../types';
import { WhatsAppModal, WhatsAppTarget } from '../components/WhatsAppModal';

interface Props {
  onCallLead: (target: DiallerTarget) => void;
  onOpenContact?: (leadId: number) => void;
}

const SUB_STATUSES = ['Working', 'Follow Up', 'Not Interested'] as const;
const OPENED_STATUSES = new Set(['Account Opened', 'Converted', 'Success']);

export const AccountOpenedPage: React.FC<Props> = ({ onCallLead, onOpenContact }) => {
  const [accounts, setAccounts] = useState<Lead[]>([]);
  const [subFilter, setSubFilter] = useState<string>('All');
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [codeEditTarget, setCodeEditTarget] = useState<{ id: number; name: string; code: string } | null>(null);
  const [codeEditValue, setCodeEditValue] = useState('');
  const [error, setError] = useState('');
  const [waModalTarget, setWaModalTarget] = useState<WhatsAppTarget | null>(null);
  const [form, setForm] = useState({
    client_code: '',
    customer_name: '',
    mobile_number: '',
    account_sub_status: 'Working',
    city: '',
  });

  const load = async () => {
    setError('');
    try {
      const res = await api.get('/api/leads', { params: { filter_mode: 'account_opened' } });
      setAccounts(Array.isArray(res.data) ? res.data.filter((l: Lead) => OPENED_STATUSES.has(l.lead_status)) : []);
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to load opened accounts.');
    }
  };

  useEffect(() => {
    load();
    const onUpdated = () => load();
    window.addEventListener('mo-crm:leads-updated', onUpdated);
    return () => window.removeEventListener('mo-crm:leads-updated', onUpdated);
  }, []);

  useEffect(() => {
    if (!showAdd && !codeEditTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowAdd(false);
        setCodeEditTarget(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showAdd, codeEditTarget]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { All: accounts.length, Working: 0, 'Follow Up': 0, 'Not Interested': 0 };
    for (const a of accounts) {
      const s = a.account_sub_status || 'Working';
      if (s in c) c[s]++;
    }
    return c;
  }, [accounts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((a) => {
      const sub = a.account_sub_status || 'Working';
      if (subFilter !== 'All' && sub !== subFilter) return false;
      if (q) {
        const hay = `${a.client_code || ''} ${a.customer_name} ${a.mobile_number} ${a.city || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [accounts, subFilter, search]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/api/leads', {
      client_code: form.client_code.trim().toUpperCase(),
      customer_name: form.customer_name.trim(),
      mobile_number: form.mobile_number.trim(),
      city: form.city.trim() || null,
      lead_source: 'Manual',
      lead_status: 'Account Opened',
      account_sub_status: form.account_sub_status,
    });
    setShowAdd(false);
    setForm({ client_code: '', customer_name: '', mobile_number: '', account_sub_status: 'Working', city: '' });
    window.dispatchEvent(new CustomEvent('mo-crm:leads-updated'));
    load();
  };

  const updateSubStatus = async (leadId: number, subStatus: string) => {
    await api.patch(`/api/leads/${leadId}`, { account_sub_status: subStatus });
    window.dispatchEvent(new CustomEvent('mo-crm:leads-updated'));
    load();
  };

  const openClientCodeModal = (lead: Lead) => {
    setCodeEditTarget({ id: lead.id, name: lead.customer_name, code: lead.client_code || '' });
    setCodeEditValue(lead.client_code || '');
  };

  const saveClientCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeEditTarget) return;
    await api.patch(`/api/leads/${codeEditTarget.id}`, { client_code: codeEditValue.trim().toUpperCase() || null });
    setCodeEditTarget(null);
    window.dispatchEvent(new CustomEvent('mo-crm:leads-updated'));
    load();
  };

  return (
    <div className="space-y-4">
      {error && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={load} className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-[11px] font-bold">Retry</button>
        </div>
      )}
      {/* Sub-status Filter Tabs with Live Counts */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(['All', ...SUB_STATUSES] as const).map((tab) => {
            const active = subFilter === tab;
            const color =
              tab === 'Working'
                ? 'bg-emerald-600 text-white'
                : tab === 'Follow Up'
                ? 'bg-purple-600 text-white'
                : tab === 'Not Interested'
                ? 'bg-rose-600 text-white'
                : 'bg-indigo-950 text-white';
            return (
              <button
                key={tab}
                onClick={() => setSubFilter(tab)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition border ${
                  active ? `${color} border-transparent shadow-sm` : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span>{tab}</span>
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${active ? 'bg-white/25' : 'bg-slate-100 text-slate-700'}`}>
                  {counts[tab] ?? 0}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-slate-500 font-medium">
            Showing {filtered.length} of {accounts.length}
          </span>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-2" />
            <input
              id="account-opened-search"
              name="account_opened_search"
              aria-label="Search opened accounts"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Live search code, name, mobile..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-60 bg-white"
            />
          </div>
          <button
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Opened Account
          </button>
        </div>
      </div>

      {/* Accounts Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Client Code</th>
                <th className="px-4 py-2.5 font-semibold">Customer Name</th>
                <th className="px-4 py-2.5 font-semibold">Mobile Number</th>
                <th className="px-4 py-2.5 font-semibold">Account Status</th>
                <th className="px-4 py-2.5 font-semibold">Advisor</th>
                <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((a) => (
                <tr key={a.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => openClientCodeModal(a)}
                      className="font-mono font-bold text-indigo-800 hover:underline inline-flex items-center gap-1"
                      title="Click to edit Client Code"
                    >
                      <Award className="w-3.5 h-3.5 text-amber-500" />
                      {a.client_code || 'Add Code'}
                    </button>
                  </td>
                  <td
                    onClick={() => onOpenContact?.(a.id)}
                    className="px-4 py-2.5 font-semibold text-indigo-950 hover:text-indigo-600 cursor-pointer underline decoration-dotted"
                  >
                    <div>{a.customer_name}</div>
                    {a.city && <div className="text-[11px] text-slate-400">{a.city}</div>}
                  </td>
                  <td
                    onClick={() => onOpenContact?.(a.id)}
                    className="px-4 py-2.5 font-mono text-indigo-800 hover:text-indigo-600 cursor-pointer underline decoration-dotted"
                  >
                    {a.mobile_number}
                  </td>
                  <td className="px-4 py-2.5">
                    <select
                      id={`ao-sub-${a.id}`}
                      name={`account_sub_status_${a.id}`}
                      aria-label={`Account status for ${a.customer_name}`}
                      value={a.account_sub_status || 'Working'}
                      onChange={(e) => updateSubStatus(a.id, e.target.value)}
                      className="text-xs font-semibold border border-slate-200 rounded-lg px-2 py-1 bg-white"
                    >
                      {SUB_STATUSES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{a.assigned_to_name || '-'}</td>
                  <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      onClick={() =>
                        onCallLead({ leadId: a.id, customerName: a.customer_name, phoneNumber: a.mobile_number })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                    >
                      <Phone className="w-3 h-3" />
                      Call
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setWaModalTarget({
                          phoneNumber: a.mobile_number,
                          customerName: a.customer_name,
                          leadId: a.id,
                        })
                      }
                      title="Send WhatsApp (Phone first, browser fallback)"
                      className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#25D366] hover:bg-[#1ebe57] text-white shadow-sm transition"
                    >
                      <WhatsAppIcon className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    No opened accounts in this category yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Opened Account Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-emerald-700 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="text-sm font-bold">Add Opened Account</div>
              <button type="button" onClick={() => setShowAdd(false)} className="p-1 rounded hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Client Code *</label>
                <input
                  required
                  value={form.client_code}
                  onChange={(e) => setForm({ ...form, client_code: e.target.value })}
                  placeholder="e.g. MO123456"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Customer Name *</label>
                <input
                  required
                  value={form.customer_name}
                  onChange={(e) => setForm({ ...form, customer_name: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mobile Number *</label>
                <input
                  required
                  value={form.mobile_number}
                  onChange={(e) => setForm({ ...form, mobile_number: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                  <select
                    value={form.account_sub_status}
                    onChange={(e) => setForm({ ...form, account_sub_status: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  >
                    {SUB_STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">City</label>
                  <input
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg">
                  Save Account
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
      <WhatsAppModal target={waModalTarget} onClose={() => setWaModalTarget(null)} />

      {/* Edit Client Code Modal (replaces native browser prompt) */}
      {codeEditTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setCodeEditTarget(null)}>
          <form onSubmit={saveClientCode} className="bg-white rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="bg-indigo-950 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="text-sm font-bold">Edit Client Code</div>
              <button type="button" onClick={() => setCodeEditTarget(null)} aria-label="Close modal" className="p-1 rounded hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="text-xs text-slate-600">
                Motilal Oswal Client Code for <strong>{codeEditTarget.name}</strong>
              </div>
              <input
                id="edit-client-code-input"
                name="edit_client_code"
                aria-label="Motilal Oswal Client Code"
                type="text"
                autoFocus
                value={codeEditValue}
                onChange={(e) => setCodeEditValue(e.target.value)}
                placeholder="e.g. MO123456"
                className="w-full px-3 py-2 text-xs font-mono uppercase border border-slate-300 rounded-lg"
              />
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setCodeEditTarget(null)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold rounded-lg">
                  Save Code
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
