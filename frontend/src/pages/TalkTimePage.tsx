import React, { useEffect, useState, useCallback } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell
} from 'recharts';
import {
  Clock, ChevronLeft, ChevronRight, ArrowLeft, PhoneCall,
  ArrowUpRight, ArrowDownLeft, PhoneMissed
} from 'lucide-react';
import { api } from '../services/api';
import { formatPhone } from '../utils/format';
import { DiallerTarget } from '../types';

interface Props {
  isAdmin: boolean;
  onBack?: () => void;
  onCallLead?: (target: DiallerTarget) => void;
}

const DIR_COLORS: Record<string, string> = {
  Outgoing: '#2563eb',
  Incoming: '#10b981',
  Missed: '#dc2626',
};

function shiftDate(iso: string, mode: 'month' | 'week' | 'day', dir: number): string {
  const d = new Date(`${iso}T12:00:00`);
  if (mode === 'month') d.setMonth(d.getMonth() + dir);
  else if (mode === 'week') d.setDate(d.getDate() + dir * 7);
  else d.setDate(d.getDate() + dir);
  return d.toISOString().slice(0, 10);
}

export const TalkTimePage: React.FC<Props> = ({ isAdmin, onBack, onCallLead }) => {
  const [mode, setMode] = useState<'month' | 'week' | 'day'>('week');
  const [anchorDate, setAnchorDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/api/dashboard/talk-time', {
        params: { mode, date_str: anchorDate },
      });
      setData(res.data);
    } finally {
      setLoading(false);
    }
  }, [mode, anchorDate]);

  useEffect(() => {
    load();
  }, [load]);

  const directions: any[] = data?.direction_breakdown || [];
  const buckets: any[] = data?.buckets || [];
  const topNumbers: any[] = data?.top_numbers || [];
  const advisors: any[] = data?.advisor_breakdown || [];

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
              title="Back to Dashboard"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div>
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-indigo-700" />
              <h2 className="text-base font-bold text-slate-900">Talk Time Analytics</h2>
              <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 text-[11px] font-bold">
                {data?.label || '...'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Exact durations fetched directly from Android Call Logs (12:00 AM – 11:59 PM IST)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
            <button
              type="button"
              onClick={() => setAnchorDate((d) => shiftDate(d, mode, -1))}
              className="p-1.5 hover:bg-slate-200 text-slate-600"
              title="Previous"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <input
              id="talktime-date"
              name="talktime_date"
              type="date"
              value={anchorDate}
              onChange={(e) => e.target.value && setAnchorDate(e.target.value)}
              className="bg-transparent text-xs font-mono px-2 focus:outline-none cursor-pointer"
            />
            <button
              type="button"
              onClick={() => setAnchorDate((d) => shiftDate(d, mode, 1))}
              className="p-1.5 hover:bg-slate-200 text-slate-600"
              title="Next"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
            {(['day', 'week', 'month'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`px-3 py-1 rounded-lg capitalize transition ${
                  mode === m ? 'bg-indigo-950 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">Total Talk Time</div>
          <div className="text-2xl font-bold font-mono text-indigo-950 mt-1">{data?.total_formatted || '00:00:00'}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">{data?.connected_calls ?? 0} connected calls</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">Total Calls</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{data?.total_calls ?? 0}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Dialed, received &amp; missed</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">Average Talk Time</div>
          <div className="text-2xl font-bold font-mono text-emerald-700 mt-1">{data?.avg_formatted || '00:00:00'}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Per connected call</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">Unique Numbers</div>
          <div className="text-2xl font-bold text-purple-700 mt-1">{topNumbers.length}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Top active callers</div>
        </div>
      </div>

      {/* Main Talk Time Bar Chart */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {mode === 'day' ? 'Hourly Talk Time (Minutes)' : mode === 'week' ? 'Daily Talk Time — Mon to Sun (Minutes)' : 'Weekly Talk Time This Month (Minutes)'}
            </h3>
            <p className="text-[11px] text-slate-500">Hover any bar for exact HH:MM:SS duration and call count</p>
          </div>
        </div>
        <div className="h-64">
          {loading ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-400">Loading talk time...</div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={buckets}>
                <XAxis dataKey="name" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} unit="m" />
                <Tooltip
                  formatter={(_v: any, _n: any, props: any) => [
                    `${props.payload.formatted} (${props.payload.calls} calls)`,
                    'Talk Time',
                  ]}
                />
                <Bar dataKey="minutes" fill="#4f46e5" radius={[8, 8, 2, 2]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Direction Pie Chart & Advisor Breakdown / Top Numbers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Call Type Pie Chart */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 mb-1">Call Type Breakdown</h3>
          <p className="text-[11px] text-slate-500 mb-3">Outgoing (Dialed) vs Incoming (Received) vs Missed</p>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={directions.filter((d) => d.calls > 0)}
                  dataKey="calls"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={44}
                  outerRadius={78}
                  paddingAngle={3}
                >
                  {directions.filter((d) => d.calls > 0).map((d) => (
                    <Cell key={d.name} fill={DIR_COLORS[d.name] || '#64748b'} />
                  ))}
                </Pie>
                <Tooltip formatter={(v: any, name: any) => [`${v} calls`, name]} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 text-xs">
            {directions.map((d) => (
              <div key={d.name} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-center">
                <div className="inline-flex items-center gap-1 font-semibold" style={{ color: DIR_COLORS[d.name] }}>
                  {d.name === 'Outgoing' && <ArrowUpRight className="w-3.5 h-3.5" />}
                  {d.name === 'Incoming' && <ArrowDownLeft className="w-3.5 h-3.5" />}
                  {d.name === 'Missed' && <PhoneMissed className="w-3.5 h-3.5" />}
                  <span>{d.name}</span>
                </div>
                <div className="font-bold text-slate-900 mt-1">{d.calls} calls</div>
                <div className="text-[11px] font-mono text-slate-500">{d.formatted}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Advisor-wise Talk Time (Admin) */}
        {isAdmin ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 mb-1">Advisor Talk Time</h3>
            <p className="text-[11px] text-slate-500 mb-3">Team comparison for {data?.label}</p>
            <div className="h-64">
              {advisors.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  No advisor talk time recorded in this period.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={advisors} layout="vertical">
                    <XAxis type="number" tick={{ fontSize: 11 }} unit="m" />
                    <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={100} />
                    <Tooltip
                      formatter={(_v: any, _n: any, props: any) => [
                        `${props.payload.formatted} (${props.payload.calls} calls)`,
                        'Talk Time',
                      ]}
                    />
                    <Bar dataKey="minutes" fill="#059669" radius={[0, 8, 8, 0]} maxBarSize={32} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-center">
            <h3 className="text-sm font-bold text-slate-900 mb-2">Most Talked Numbers</h3>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {topNumbers.slice(0, 6).map((t) => (
                <div key={t.phone_number} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{t.customer_name}</div>
                    <div className="font-mono text-[11px] text-slate-500">{formatPhone(t.phone_number)}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono font-bold text-indigo-900">{t.formatted}</div>
                    <div className="text-[10px] text-slate-400">{t.calls} calls</div>
                  </div>
                </div>
              ))}
              {topNumbers.length === 0 && (
                <div className="text-xs text-slate-400 text-center py-6">No calls recorded in this period.</div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Top Phone Numbers Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
          <PhoneCall className="w-4 h-4 text-indigo-700" />
          <h3 className="text-sm font-bold text-slate-900">Top Contacts by Talk Time</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-5 py-3 font-semibold">#</th>
                <th className="px-4 py-3 font-semibold">Contact / Number</th>
                <th className="px-4 py-3 font-semibold">Calls</th>
                <th className="px-4 py-3 font-semibold">Total Talk Time</th>
                <th className="px-5 py-3 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {topNumbers.map((t, idx) => (
                <tr key={`${t.phone_number}-${idx}`} className="hover:bg-slate-50">
                  <td className="px-5 py-3 font-bold text-slate-400">{idx + 1}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{t.customer_name}</div>
                    <div className="font-mono text-[11px] text-slate-500">{formatPhone(t.phone_number)}</div>
                  </td>
                  <td className="px-4 py-3 font-semibold text-slate-700">{t.calls}</td>
                  <td className="px-4 py-3 font-mono font-bold text-indigo-900">{t.formatted}</td>
                  <td className="px-5 py-3 text-right">
                    {onCallLead && (
                      <button
                        type="button"
                        onClick={() => onCallLead({ leadId: 0, customerName: t.customer_name, phoneNumber: t.phone_number })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                      >
                        <PhoneCall className="w-3 h-3" />
                        Call
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {topNumbers.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-slate-400">
                    No calls found in this period.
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
