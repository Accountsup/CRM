import React, { useEffect, useState, useCallback } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell
} from 'recharts';
import { ChevronLeft, ChevronRight, X, Phone } from 'lucide-react';
import { api } from '../services/api';

interface Props {
  isAdmin: boolean;
}

const DISPOSITION_COLORS: Record<string, string> = {
  'No Answer': '#dc2626',
  'No Response': '#dc2626',
  'Missed Call': '#dc2626',
  'Connected': '#2563eb',
  'Interested': '#ea580c',
  'Call Back': '#059669',
  'Follow-up Required': '#059669',
  'Meeting Scheduled': '#7c3aed',
  'Converted': '#10b981',
  'Busy': '#d97706',
  'Switched Off': '#334155',
  'Not Interested': '#0f172a',
  'Wrong Number': '#475569',
  'Other': '#64748b',
};

function getColor(name: string): string {
  return DISPOSITION_COLORS[name] || '#64748b';
}

function shiftDate(iso: string, mode: 'month' | 'week' | 'day', dir: number): string {
  const d = new Date(`${iso}T12:00:00`);
  if (mode === 'month') {
    d.setMonth(d.getMonth() + dir);
  } else if (mode === 'week') {
    d.setDate(d.getDate() + dir * 7);
  } else {
    d.setDate(d.getDate() + dir);
  }
  return d.toISOString().slice(0, 10);
}

export const ActivityAnalytics: React.FC<Props> = ({ isAdmin }) => {
  const [mode, setMode] = useState<'month' | 'week' | 'day'>('week');
  const [anchorDate, setAnchorDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [stepHours, setStepHours] = useState<1 | 2 | 3>(1);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [drillOutcome, setDrillOutcome] = useState<string | null>(null);
  const [drillCalls, setDrillCalls] = useState<any[]>([]);
  const [drillLoading, setDrillLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/api/dashboard/activity', {
        params: { mode, date_str: anchorDate, step_hours: stepHours },
      });
      setData(res.data);
    } finally {
      setLoading(false);
    }
  }, [mode, anchorDate, stepHours]);

  useEffect(() => {
    load();
  }, [load]);

  const openDispositionDrill = async (outcomeName: string) => {
    if (!data) return;
    setDrillOutcome(outcomeName);
    setDrillLoading(true);
    try {
      const res = await api.get('/api/dashboard/activity/calls', {
        params: {
          start_date: data.start_date,
          end_date: data.end_date,
          outcome: outcomeName,
        },
      });
      setDrillCalls(res.data || []);
    } finally {
      setDrillLoading(false);
    }
  };

  const handleBarClick = (entry: any) => {
    if (!entry) return;
    if (entry.drill_mode && entry.drill_date) {
      setMode(entry.drill_mode);
      setAnchorDate(entry.drill_date);
    }
  };

  const dispositions: { name: string; value: number }[] = data?.dispositions || [];
  const advisorCalls: { id: number; name: string; calls: number; talk_time_formatted: string }[] = data?.advisor_calls || [];

  return (
    <div className="space-y-4">
      {/* Main Interactive Call Activity Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">MO CRM — Call Activity</h3>
              <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px] font-bold">
                {data?.label || '...'}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                {data?.total_calls ?? 0} calls
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {mode === 'month'
                ? 'Click any week bar to drill into Mon–Sun daily calls'
                : mode === 'week'
                ? 'Click any day bar (Mon–Sun) to drill into hourly activity'
                : `Showing ${stepHours}-hourly activity for ${data?.label || ''}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Prev / Date Picker / Next */}
            <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
              <button
                type="button"
                onClick={() => setAnchorDate((d) => shiftDate(d, mode, -1))}
                className="p-1.5 hover:bg-slate-200 text-slate-600"
                title="Previous"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <label className="inline-flex items-center px-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  id="activity-anchor-date"
                  name="activity_anchor_date"
                  type="date"
                  value={anchorDate}
                  onChange={(e) => e.target.value && setAnchorDate(e.target.value)}
                  className="bg-transparent text-xs font-mono focus:outline-none cursor-pointer w-[122px]"
                />
              </label>
              <button
                type="button"
                onClick={() => setAnchorDate((d) => shiftDate(d, mode, 1))}
                className="p-1.5 hover:bg-slate-200 text-slate-600"
                title="Next"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Month | Week | Day Switcher */}
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5">
              {(['month', 'week', 'day'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold capitalize transition ${
                    mode === m ? 'bg-indigo-950 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            {/* Hourly Granularity (only in Day mode) */}
            {mode === 'day' && (
              <div className="inline-flex rounded-xl border border-sky-200 bg-sky-50 p-0.5">
                {([1, 2, 3] as const).map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setStepHours(h)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                      stepHours === h ? 'bg-sky-600 text-white' : 'text-sky-700 hover:bg-sky-100'
                    }`}
                  >
                    {h} Hr
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Drill-back breadcrumb */}
        {mode !== 'month' && (
          <div className="mb-2 flex items-center gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => setMode('month')}
              className="text-indigo-700 hover:underline font-semibold"
            >
              ← View Month
            </button>
            {mode === 'day' && (
              <button
                type="button"
                onClick={() => setMode('week')}
                className="text-indigo-700 hover:underline font-semibold"
              >
                ← Back to Week (Mon–Sun)
              </button>
            )}
          </div>
        )}

        <div className="h-60">
          {loading ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-400">
              Loading activity...
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.buckets || []}>
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip
                  formatter={(v: any) => [`${v} calls`, 'Calls']}
                  labelFormatter={(lbl: any, payload: any) => {
                    const r = payload?.[0]?.payload?.range;
                    return r ? `${lbl} (${r})` : lbl;
                  }}
                />
                <Bar
                  dataKey="calls"
                  fill="#1d4ed8"
                  name="Calls"
                  radius={[10, 10, 4, 4]}
                  maxBarSize={60}
                  cursor={mode === 'day' ? 'default' : 'pointer'}
                  onClick={(_, index) => handleBarClick(data?.buckets?.[index])}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Synced Charts Row: Advisor Calls (Admin) & Clickable Disposition Breakdown */}
      <div className={`grid grid-cols-1 ${isAdmin ? 'lg:grid-cols-2' : ''} gap-4`}>
        {isAdmin && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-900">Advisor-wise Calls</h3>
              <span className="text-[11px] font-medium text-slate-500">{data?.label}</span>
            </div>
            <div className="h-64">
              {advisorCalls.length === 0 || advisorCalls.every((a) => !a.calls) ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  No advisor calls recorded for {data?.label}.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={advisorCalls}>
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip formatter={(v: any) => [`${v} calls`, 'Calls']} />
                    <Bar dataKey="calls" fill="#0f213d" name="Calls" radius={[8, 8, 0, 0]} maxBarSize={48} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        )}

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Call Disposition Breakdown</h3>
              <p className="text-[11px] text-slate-500">
                Click any slice or color label to view those calls ({data?.label})
              </p>
            </div>
          </div>
          {dispositions.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400">
              No call dispositions logged in this period.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={dispositions}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={42}
                      outerRadius={76}
                      paddingAngle={2}
                      cursor="pointer"
                      onClick={(entry: any) => entry?.name && openDispositionDrill(entry.name)}
                    >
                      {dispositions.map((d) => (
                        <Cell key={d.name} fill={getColor(d.name)} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v: any, name: any) => [`${v} calls`, name]} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              {/* Explicit Color-Coded Clickable Legend */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-100">
                {dispositions.map((d) => (
                  <button
                    key={d.name}
                    type="button"
                    onClick={() => openDispositionDrill(d.name)}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-indigo-300 hover:bg-slate-50 text-left transition"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: getColor(d.name) }}
                      />
                      <span className="text-[11px] font-semibold text-slate-700 truncate">{d.name}</span>
                    </span>
                    <span className="text-[11px] font-bold text-slate-900">{d.value}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Disposition Drill-down Modal */}
      {drillOutcome && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div
              className="px-5 py-3.5 text-white flex items-center justify-between shrink-0"
              style={{ backgroundColor: getColor(drillOutcome) }}
            >
              <div>
                <div className="text-sm font-bold flex items-center gap-2">
                  <Phone className="w-4 h-4" />
                  {drillOutcome} Calls ({drillCalls.length})
                </div>
                <div className="text-[11px] opacity-90">{data?.label}</div>
              </div>
              <button
                type="button"
                onClick={() => setDrillOutcome(null)}
                className="p-1 rounded hover:bg-white/20"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto flex-1">
              {drillLoading ? (
                <div className="p-8 text-center text-xs text-slate-400">Loading calls...</div>
              ) : drillCalls.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">No calls found.</div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Contact / Number</th>
                      {isAdmin && <th className="px-4 py-2.5 font-semibold">Advisor</th>}
                      <th className="px-4 py-2.5 font-semibold">Duration</th>
                      <th className="px-4 py-2.5 font-semibold">Remarks</th>
                      <th className="px-4 py-2.5 font-semibold">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {drillCalls.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">
                            {c.customer_name?.startsWith('Unknown (') ? 'Unknown Number' : c.customer_name}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">{c.phone_number}</div>
                        </td>
                        {isAdmin && <td className="px-4 py-2.5 text-slate-600">{c.advisor_name}</td>}
                        <td className="px-4 py-2.5 font-mono text-slate-700">{c.duration_formatted}</td>
                        <td className="px-4 py-2.5 text-slate-600 max-w-[180px] truncate">{c.remarks || '-'}</td>
                        <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">
                          {new Date(c.requested_at).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
