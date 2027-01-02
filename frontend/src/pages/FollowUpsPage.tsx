import React, { useEffect, useState, useMemo } from 'react';
import { CheckCircle2, Phone, Search, CalendarClock, Pencil, X } from 'lucide-react';
import { api } from '../services/api';
import { FollowUp, DiallerTarget } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { formatDate, formatPhone, formatTime12h } from '../utils/format';
import { CallbackDateTimePicker, CALLBACK_REASONS } from '../components/CallbackDateTimePicker';
import { WhatsAppModal, WhatsAppTarget } from '../components/WhatsAppModal';
import { WhatsAppIcon } from '../components/WhatsAppIcon';

interface Props {
  onCallLead: (target: DiallerTarget) => void;
  onOpenContact?: (leadId: number) => void;
}

const TABS = ['today', 'upcoming', 'overdue', 'completed'] as const;
type TabKey = (typeof TABS)[number];

export const FollowUpsPage: React.FC<Props> = ({ onCallLead, onOpenContact }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [filter, setFilter] = useState<TabKey>('today');
  const [items, setItems] = useState<any[]>([]);
  const [tabCounts, setTabCounts] = useState<Record<TabKey, number>>({
    today: 0,
    upcoming: 0,
    overdue: 0,
    completed: 0,
  });
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [editItem, setEditItem] = useState<any | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [editRemarks, setEditRemarks] = useState('');
  const [editError, setEditError] = useState('');
  const [editConflict, setEditConflict] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [notice, setNotice] = useState('');
  const [waModalTarget, setWaModalTarget] = useState<WhatsAppTarget | null>(null);

  const loadCounts = async () => {
    try {
      const results = await Promise.all(
        TABS.map((t) => api.get('/api/followups', { params: { filter_type: t } }))
      );
      setTabCounts({
        today: (results[0].data || []).length,
        upcoming: (results[1].data || []).length,
        overdue: (results[2].data || []).length,
        completed: (results[3].data || []).length,
      });
    } catch {
      // ignore count error
    }
  };

  const load = async (targetTab: TabKey = filter) => {
    setLoading(true);
    try {
      const res = await api.get('/api/followups', { params: { filter_type: targetTab } });
      setItems(res.data || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(filter);
  }, [filter]);

  useEffect(() => {
    loadCounts();
    const onUpdated = () => {
      load(filter);
      loadCounts();
    };
    window.addEventListener('mo-crm:leads-updated', onUpdated);
    return () => window.removeEventListener('mo-crm:leads-updated', onUpdated);
  }, [filter]);

  useEffect(() => {
    if (!editItem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditItem(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editItem]);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3000);
  };

  const markComplete = async (id: number) => {
    await api.patch(`/api/followups/${id}`, { is_completed: true });
    flashNotice('Follow-up marked complete.');
    window.dispatchEvent(new CustomEvent('mo-crm:leads-updated'));
    await Promise.all([load(filter), loadCounts()]);
  };

  const openReschedule = (f: FollowUp) => {
    setEditItem(f);
    setEditDate(f.followup_date || new Date().toISOString().slice(0, 10));
    setEditTime(f.followup_time ? String(f.followup_time).slice(0, 5) : '11:00');
    setEditRemarks(f.remarks || '');
    setEditError('');
    setEditConflict(null);
  };

  const saveReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editItem || !editDate) return;
    if (!editTime) {
      setEditError('Please select a callback time.');
      return;
    }
    if (editConflict) {
      setEditError(editConflict);
      return;
    }
    setEditError('');
    setSavingEdit(true);
    try {
      await api.patch(`/api/followups/${editItem.id}`, {
        followup_date: editDate,
        followup_time: editTime,
        remarks: editRemarks.trim() || null,
      });
      flashNotice(`Rescheduled ${editItem.customer_name} to ${formatDate(editDate)}${editTime ? ` at ${formatTime12h(editTime)}` : ''}.`);
      setEditItem(null);
      window.dispatchEvent(new CustomEvent('mo-crm:leads-updated'));
      await Promise.all([load(filter), loadCounts()]);
    } catch (err: any) {
      setEditError(err.response?.data?.detail || 'Could not reschedule follow-up. Please choose a different time.');
    } finally {
      setSavingEdit(false);
    }
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((f) => {
      const hay = `${f.customer_name || ''} ${f.mobile_number || ''} ${f.assigned_to_name || ''} ${f.followup_type || ''} ${f.remarks || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [items, search]);

  return (
    <div className="space-y-4">
      {notice && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {TABS.map((tab) => {
            const active = filter === tab;
            const color =
              tab === 'overdue'
                ? 'bg-rose-600 text-white'
                : tab === 'completed'
                ? 'bg-emerald-600 text-white'
                : tab === 'upcoming'
                ? 'bg-purple-600 text-white'
                : 'bg-indigo-950 text-white';
            return (
              <button
                type="button"
                key={tab}
                onClick={() => setFilter(tab)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold capitalize transition border ${
                  active
                    ? `${color} border-transparent shadow-sm`
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span>{tab}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                    active ? 'bg-white/25 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {tabCounts[tab] ?? 0}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            id="followups-search"
            name="followups_search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, mobile, reason..."
            className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Customer</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Mobile</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Date &amp; Time</th>
                {isAdmin && <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Advisor</th>}
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Remarks</th>
                <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && (
                <tr>
                  <td colSpan={isAdmin ? 6 : 5} className="px-4 py-8 text-center text-slate-400">
                    Loading follow-ups...
                  </td>
                </tr>
              )}
              {!loading && filteredItems.map((f) => (
                <tr key={f.id} className="hover:bg-slate-50">
                  <td
                    onClick={() => f.lead_id && onOpenContact?.(f.lead_id)}
                    className={`px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap ${f.lead_id ? 'cursor-pointer hover:text-indigo-600 hover:underline' : ''}`}
                    title="Click to open contact profile"
                  >
                    {f.customer_name}
                  </td>
                  <td
                    onClick={() => f.lead_id && onOpenContact?.(f.lead_id)}
                    className={`px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap ${f.lead_id ? 'cursor-pointer hover:text-indigo-700 hover:underline' : ''}`}
                    title="Click to open contact profile"
                  >
                    {formatPhone(f.mobile_number)}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <div className="font-medium text-slate-800">{formatDate(f.followup_date)}</div>
                    {f.followup_time && (
                      <div className="text-[11px] text-purple-700 font-bold">
                        {formatTime12h(f.followup_time)}
                      </div>
                    )}
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                      {f.assigned_to_name || '-'}
                    </td>
                  )}
                  <td className="px-4 py-2.5 text-slate-600 max-w-xs truncate">{f.remarks || '-'}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onCallLead({
                            leadId: f.lead_id,
                            customerName: f.customer_name,
                            phoneNumber: f.mobile_number,
                          })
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
                            phoneNumber: f.mobile_number,
                            customerName: f.customer_name,
                            leadId: f.lead_id,
                          })
                        }
                        title="Send WhatsApp"
                        className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#25D366] hover:bg-[#1ebe57] text-white shadow-sm transition"
                      >
                        <WhatsAppIcon className="w-4 h-4" />
                      </button>
                      {!f.is_completed && (
                        <>
                          <button
                            type="button"
                            onClick={() => openReschedule(f)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-[11px] font-semibold"
                            title="Reschedule date, time or reason"
                          >
                            <Pencil className="w-3 h-3" />
                            Reschedule
                          </button>
                          <button
                            type="button"
                            onClick={() => markComplete(f.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white text-[11px] font-semibold"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            Done
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && filteredItems.length === 0 && (
                <tr>
                  <td colSpan={isAdmin ? 6 : 5} className="px-4 py-10 text-center">
                    <CalendarClock className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <div className="text-xs font-semibold text-slate-600">
                      No {filter} follow-ups found
                    </div>
                    {filter === 'today' && tabCounts.upcoming > 0 && (
                      <button
                        type="button"
                        onClick={() => setFilter('upcoming')}
                        className="mt-2 px-3 py-1 rounded-lg bg-purple-50 text-purple-700 border border-purple-200 text-[11px] font-semibold hover:bg-purple-100"
                      >
                        View {tabCounts.upcoming} upcoming follow-up{tabCounts.upcoming > 1 ? 's' : ''}
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Reschedule / Edit Follow-up Modal */}
      {editItem && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] overflow-y-auto">
            <div className="bg-indigo-950 text-white px-5 py-3.5 flex items-center justify-between">
              <div>
                <div className="text-sm font-bold">Reschedule Follow-up</div>
                <div className="text-[11px] text-indigo-200">
                  {editItem.customer_name} • {formatPhone(editItem.mobile_number)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditItem(null)}
                className="p-1 rounded hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={saveReschedule} className="p-5 space-y-4">
              {editError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                  {editError}
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  New Callback Date &amp; Time
                </label>
                <CallbackDateTimePicker
                  date={editDate}
                  time={editTime}
                  excludeFollowUpId={editItem.id}
                  leadId={editItem.lead_id}
                  onChange={(d, t) => {
                    setEditDate(d);
                    setEditTime(t);
                    setEditError('');
                  }}
                  onConflictChange={setEditConflict}
                />
              </div>

              <div>
                <label htmlFor="edit-fu-remarks" className="block text-xs font-bold text-slate-700 mb-1.5">
                  Callback Reason / Notes
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {CALLBACK_REASONS.map((r) => (
                    <button
                      type="button"
                      key={r}
                      onClick={() => setEditRemarks(r)}
                      className={`px-2 py-1 rounded-full text-[10px] font-semibold border transition ${
                        editRemarks === r
                          ? 'bg-purple-600 text-white border-purple-600'
                          : 'bg-purple-50 text-purple-800 border-purple-200 hover:bg-purple-100'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
                <input
                  id="edit-fu-remarks"
                  name="edit_fu_remarks"
                  type="text"
                  value={editRemarks}
                  onChange={(e) => setEditRemarks(e.target.value)}
                  placeholder="Enter callback reason..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-300"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditItem(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit || Boolean(editConflict)}
                  className="px-5 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl shadow-sm disabled:opacity-50"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <WhatsAppModal target={waModalTarget} onClose={() => setWaModalTarget(null)} />
    </div>
  );
};
