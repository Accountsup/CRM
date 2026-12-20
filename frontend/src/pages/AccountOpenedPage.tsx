import React, { useEffect, useState, useMemo } from 'react';
import { Phone, MessageCircle, Plus, Search, Award, X } from 'lucide-react';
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
  const [waModalTarget, setWaModalTarget] = useState<WhatsAppTarget | null>(null);
  const [form, setForm] = useState({
    client_code: '',
    customer_name: '',
    mobile_number: '',
    account_sub_status: 'Working',
    city: '',
  });

  const load = async () => {
    const res = await api.get('/api/leads');
    setAccounts((res.data as Lead[]).filter((l) => OPENED_STATUSES.has(l.lead_status)));
  };

  useEffect(() => {
    load();
  }, []);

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
    load();
  };

  const updateSubStatus = async (leadId: number, subStatus: string) => {
    await api.patch(`/api/leads/${leadId}`, { account_sub_status: subStatus });
    load();
  };

  const updateClientCode = async (leadId: number, currentCode: string) => {
    const next = prompt('Enter Motilal Oswal Client Code:', currentCode || '');
    if (next === null) return;
    await api.patch(`/api/leads/${leadId}`, { client_code: next.trim().toUpperCase() || null });
    load();
  };

  const formatWA = (mobile: string) => {
    const d = mobile.replace(/\D/g, '');
    return `https://wa.me/${d.length === 10 ? `91${d}` : d}`;
  };

  return (
    <div className="space-y-4">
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

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-2" />
            <input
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
                      onClick={() => updateClientCode(a.id, a.client_code || '')}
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
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-green-50 hover:bg-green-100 text-green-700 text-[11px] font-semibold"
                    >
                      <MessageCircle className="w-3 h-3" />
                      WA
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
    </div>
  );
};
