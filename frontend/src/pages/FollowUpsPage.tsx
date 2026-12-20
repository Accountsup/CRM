import React, { useEffect, useState, useMemo } from 'react';
import { CheckCircle2, Phone, Search, CalendarClock } from 'lucide-react';
import { api } from '../services/api';
import { FollowUp, DiallerTarget } from '../types';
import { formatDate, formatPhone } from '../utils/format';

interface Props {
  onCallLead: (target: DiallerTarget) => void;
}

const TABS = ['today', 'upcoming', 'overdue', 'completed'] as const;
type TabKey = (typeof TABS)[number];

export const FollowUpsPage: React.FC<Props> = ({ onCallLead }) => {
  const [filter, setFilter] = useState<TabKey>('today');
  const [items, setItems] = useState<FollowUp[]>([]);
  const [tabCounts, setTabCounts] = useState<Record<TabKey, number>>({
    today: 0,
    upcoming: 0,
    overdue: 0,
    completed: 0,
  });
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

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
  }, []);

  const markComplete = async (id: number) => {
    await api.patch(`/api/followups/${id}`, { is_completed: true });
    await Promise.all([load(filter), loadCounts()]);
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((f) => {
      const hay = `${f.customer_name || ''} ${f.mobile_number || ''} ${f.followup_type || ''} ${f.remarks || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [items, search]);

  return (
    <div className="space-y-4">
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
                <th className="px-4 py-2.5 font-semibold">Customer</th>
                <th className="px-4 py-2.5 font-semibold">Mobile</th>
                <th className="px-4 py-2.5 font-semibold">Date &amp; Time</th>
                <th className="px-4 py-2.5 font-semibold">Type</th>
                <th className="px-4 py-2.5 font-semibold">Remarks</th>
                <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    Loading follow-ups...
                  </td>
                </tr>
              )}
              {!loading && filteredItems.map((f) => (
                <tr key={f.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                    {f.customer_name}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                    {formatPhone(f.mobile_number)}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <div className="font-medium text-slate-800">{formatDate(f.followup_date)}</div>
                    {f.followup_time && (
                      <div className="text-[11px] text-purple-700 font-semibold">
                        {String(f.followup_time).slice(0, 5)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <span className="inline-flex px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-medium">
                      {f.followup_type}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-600 max-w-xs truncate">{f.remarks || '-'}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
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
                    {!f.is_completed && (
                      <button
                        type="button"
                        onClick={() => markComplete(f.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white text-[11px] font-semibold"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Done
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && filteredItems.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center">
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
    </div>
  );
};
