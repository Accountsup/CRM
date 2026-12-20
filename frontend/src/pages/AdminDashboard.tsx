import React, { useEffect, useState } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend
} from 'recharts';
import {
  Users, Contact, PhoneCall, PhoneForwarded, CalendarClock,
  Award, Clock, Activity, Download, LogIn
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';

const COLORS = ['#1d4ed8', '#059669', '#d97706', '#dc2626', '#7c3aed', '#0f213d', '#0891b2', '#db2777'];

interface Props {
  onNavigate?: (page: string) => void;
}

export const AdminDashboard: React.FC<Props> = ({ onNavigate }) => {
  const { switchToStaff } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/api/dashboard/admin')
      .then((res) => setData(res.data))
      .finally(() => setLoading(false));
  }, []);

  const exportDailyReport = async () => {
    const res = await api.get('/api/dashboard/admin/report/csv', { responseType: 'blob' });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const a = document.createElement('a');
    a.href = url;
    a.download = `mo_crm_daily_report_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  if (loading) return <div className="text-sm text-slate-500 p-6">Loading dashboard...</div>;
  if (!data) return <div className="text-sm text-rose-600 p-6">Failed to load dashboard.</div>;

  const c = data.cards;
  const cards = [
    {
      label: 'All Leads',
      value: c.total_leads,
      sub: 'Assigned CRM leads',
      icon: Users,
      bg: 'bg-sky-50 text-sky-700',
      target: 'leads',
    },
    {
      label: 'Contact List',
      value: c.contact_list ?? 0,
      sub: 'Synced phone contacts',
      icon: Contact,
      bg: 'bg-indigo-50 text-indigo-700',
      target: 'contacts',
    },
    {
      label: 'Dialed Numbers',
      value: c.total_calls ?? 0,
      sub: 'Total call history',
      icon: PhoneCall,
      bg: 'bg-slate-100 text-slate-700',
      target: 'calls',
    },
    {
      label: 'Calls Today',
      value: c.calls_today,
      sub: 'Placed today',
      icon: PhoneForwarded,
      bg: 'bg-emerald-50 text-emerald-700',
      target: 'calls',
    },
    {
      label: 'Pending Callbacks',
      value: c.pending_callbacks ?? c.followups_due_today ?? 0,
      sub: 'Scheduled follow-ups',
      icon: CalendarClock,
      bg: 'bg-purple-50 text-purple-700',
      target: 'followups',
    },
    {
      label: 'Account Opened',
      value: c.converted_leads,
      sub: 'Active client codes',
      icon: Award,
      bg: 'bg-lime-50 text-emerald-700',
      target: 'account_opened',
    },
    {
      label: 'Avg. Call Duration',
      value: c.avg_call_duration_formatted || '00:00:00',
      sub: 'Connected calls avg',
      icon: Clock,
      bg: 'bg-amber-50 text-amber-700',
      target: 'calls',
    },
    {
      label: 'Active Advisors',
      value: c.active_staff,
      sub: 'Team members active',
      icon: Activity,
      bg: 'bg-rose-50 text-rose-700',
      target: 'staff',
    },
  ];

  const dispositionData = data.charts.dispositions || [];

  return (
    <div className="space-y-5">
      {/* Clean 2x4 KPI Grid — Exact Match With Sidebar Counts */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              type="button"
              key={card.label}
              onClick={() => onNavigate?.(card.target)}
              className="text-left bg-white rounded-2xl border border-slate-200 p-4 shadow-sm hover:shadow-md hover:border-indigo-300 transition flex items-start justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-500">{card.label}</div>
                <div className="text-2xl font-bold text-slate-900 mt-1.5 tracking-tight">
                  {card.value}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5 truncate">{card.sub}</div>
              </div>
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${card.bg}`}>
                <Icon className="w-4 h-4" />
              </div>
            </button>
          );
        })}
      </div>

      {/* Weekly Call Activity */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Weekly Call Activity</h3>
            <p className="text-[11px] text-slate-500">Total calls placed over the last 7 days</p>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
            Live
          </span>
        </div>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.charts.daily_calls || []}>
              <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="calls" fill="#1d4ed8" name="Calls" radius={[10, 10, 4, 4]} maxBarSize={60} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 mb-3">Advisor Activity Today</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.charts.staff_allocation}>
                <XAxis dataKey="name" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="calls" fill="#059669" name="Calls Today" radius={[6, 6, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 mb-3">Call Disposition Breakdown</h3>
          {dispositionData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-400">
              No call dispositions logged yet.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={dispositionData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="48%"
                    innerRadius={48}
                    outerRadius={80}
                    paddingAngle={2}
                  >
                    {dispositionData.map((_: any, i: number) => (
                      <Cell key={i} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Advisor Activity Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Advisor Performance &amp; Live Status</h3>
            <p className="text-[11px] text-slate-500">Click Open Advisor View to inspect any advisor&apos;s full CRM</p>
          </div>
          <button
            onClick={exportDailyReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold transition"
          >
            <Download className="w-3.5 h-3.5" />
            Export Daily Report (CSV)
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-5 py-3 font-semibold">Advisor</th>
                <th className="px-4 py-3 font-semibold">Calls Today</th>
                <th className="px-4 py-3 font-semibold">Talk Time</th>
                <th className="px-4 py-3 font-semibold">Callbacks</th>
                <th className="px-4 py-3 font-semibold">Account Opened</th>
                <th className="px-4 py-3 font-semibold">Device</th>
                <th className="px-5 py-3 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.staff_activity.map((s: any) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-5 py-3">
                    <div className="font-semibold text-slate-900">{s.full_name}</div>
                    <div className="text-[11px] text-slate-400">@{s.username}</div>
                  </td>
                  <td className="px-4 py-3 font-semibold text-slate-800">{s.calls_today}</td>
                  <td className="px-4 py-3 font-mono text-slate-700">{s.talk_time_formatted || '00:00:00'}</td>
                  <td className="px-4 py-3 text-slate-700">{s.pending_followups}</td>
                  <td className="px-4 py-3 text-emerald-700 font-bold">{s.converted_leads}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                      s.device_online ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${s.device_online ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                      {s.device_online ? 'Online' : 'Offline'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button
                      onClick={async () => {
                        await switchToStaff(s.id);
                        onNavigate?.('dashboard');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold transition"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Open Advisor View
                    </button>
                  </td>
                </tr>
              ))}
              {data.staff_activity.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-slate-400">
                    No advisor accounts created yet. Go to Advisors &amp; Devices to add advisors.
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
