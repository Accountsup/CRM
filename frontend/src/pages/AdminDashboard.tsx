import React, { useEffect, useState } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell
} from 'recharts';
import { Users, UserCheck, UserMinus, PhoneCall, CalendarClock, AlertTriangle, CheckCircle2, UserPlus, Activity, Eye, X, Smartphone, Download, LogIn, TrendingUp, Clock } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';

const COLORS = ['#0f213d', '#059669', '#d97706', '#2563eb', '#dc2626', '#7c3aed'];

interface Props {
  onNavigate?: (page: string) => void;
}

export const AdminDashboard: React.FC<Props> = ({ onNavigate }) => {
  const { switchToStaff } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [staffDash, setStaffDash] = useState<any>(null);

  const openStaffDashboard = async (staffId: number) => {
    const res = await api.get(`/api/dashboard/staff/${staffId}`);
    setStaffDash(res.data);
  };

  const exportDailyReport = async () => {
    const res = await api.get('/api/dashboard/admin/report/csv', { responseType: 'blob' });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const a = document.createElement('a');
    a.href = url;
    a.download = `mo_crm_daily_report_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  useEffect(() => {
    api.get('/api/dashboard/admin')
      .then((res) => setData(res.data))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="text-sm text-slate-500 p-4">Loading dashboard...</div>;
  if (!data) return <div className="text-sm text-rose-600 p-4">Failed to load dashboard.</div>;

  const c = data.cards;
  const cards = [
    { label: 'Total Leads', value: c.total_leads, icon: Users, color: 'text-navy-800', target: 'leads' },
    { label: 'Unassigned Leads', value: c.unassigned_leads, icon: UserMinus, color: 'text-amber-600', target: 'unassigned' },
    { label: 'Assigned Leads', value: c.assigned_leads, icon: UserCheck, color: 'text-blue-600', target: 'leads' },
    { label: 'Added Today', value: c.leads_added_today, icon: UserPlus, color: 'text-emerald-600', target: 'leads' },
    { label: 'Calls Today', value: c.calls_today, icon: PhoneCall, color: 'text-indigo-600', target: 'calls' },
    { label: 'Follow-ups Today', value: c.followups_due_today, icon: CalendarClock, color: 'text-sky-600', target: 'followups' },
    { label: 'Overdue Follow-ups', value: c.overdue_followups, icon: AlertTriangle, color: 'text-rose-600', target: 'followups' },
    { label: 'Conversion Rate', value: `${c.conversion_rate ?? 0}%`, icon: TrendingUp, color: 'text-emerald-600', target: 'account_opened' },
    { label: 'Avg. Call Duration', value: c.avg_call_duration_formatted || '00:00:00', icon: Clock, color: 'text-amber-600', target: 'calls' },
    { label: 'Converted Leads', value: c.converted_leads, icon: CheckCircle2, color: 'text-emerald-700', target: 'account_opened' },
    { label: 'Active Advisors', value: c.active_staff, icon: Activity, color: 'text-navy-700', target: 'staff' },
  ];

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              type="button"
              key={card.label}
              onClick={() => onNavigate?.(card.target)}
              className="text-left bg-white rounded-xl border border-slate-200 p-4 shadow-sm hover:shadow-md hover:border-indigo-300 transition cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{card.label}</span>
                <Icon className={`w-4 h-4 ${card.color}`} />
              </div>
              <div className="text-2xl font-bold text-slate-900 mt-2">{card.value}</div>
            </button>
          );
        })}
      </div>

      {/* Advanced Analytics: Weekly Call Volume (Rounded Bars) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">MO CRM — Weekly Call Activity</h3>
            <p className="text-[11px] text-slate-500">Total calls placed over the last 7 days</p>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
            Live Data
          </span>
        </div>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.charts.daily_calls || []}>
              <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="calls" fill="#1d4ed8" name="Calls" radius={[10, 10, 6, 6]} maxBarSize={64} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-slate-800 mb-3">Advisor-wise Lead Allocation & Calls</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.charts.staff_allocation}>
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="leads" fill="#0f213d" name="Assigned Leads" radius={[6, 6, 0, 0]} />
                <Bar dataKey="calls" fill="#059669" name="Calls Today" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-slate-800 mb-3">Call Disposition Breakdown</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={(data.charts.dispositions || []).length > 0 ? data.charts.dispositions : data.charts.lead_sources}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  outerRadius={85}
                  label
                >
                  {((data.charts.dispositions || []).length > 0 ? data.charts.dispositions : data.charts.lead_sources).map((_: any, i: number) => (
                    <Cell key={i} fill={COLORS[i % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Staff Activity Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-800">Advisor Activity & Device Status</h3>
          <button
            onClick={exportDailyReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            Export Daily Report (CSV)
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Employee Name</th>
                <th className="px-4 py-2.5 font-semibold">Username</th>
                <th className="px-4 py-2.5 font-semibold">Assigned Leads</th>
                <th className="px-4 py-2.5 font-semibold">Calls Today</th>
                <th className="px-4 py-2.5 font-semibold">Talk Time</th>
                <th className="px-4 py-2.5 font-semibold">Pending Follow-ups</th>
                <th className="px-4 py-2.5 font-semibold">Converted</th>
                <th className="px-4 py-2.5 font-semibold">Android Device</th>
                <th className="px-4 py-2.5 font-semibold text-right">Dashboard</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.staff_activity.map((s: any) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{s.full_name}</td>
                  <td className="px-4 py-2.5 text-slate-500">@{s.username}</td>
                  <td className="px-4 py-2.5 font-semibold">{s.assigned_leads}</td>
                  <td className="px-4 py-2.5">{s.calls_today}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-700">{s.talk_time_formatted || '00:00:00'}</td>
                  <td className="px-4 py-2.5">{s.pending_followups}</td>
                  <td className="px-4 py-2.5 text-emerald-700 font-semibold">{s.converted_leads}</td>
                  <td className="px-4 py-2.5">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium ${
                      s.device_online ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                    }`}>
                      {s.device_online ? 'Online' : 'Offline'}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      onClick={() => openStaffDashboard(s.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Summary
                    </button>
                    <button
                      onClick={async () => {
                        await switchToStaff(s.id);
                        onNavigate?.('dashboard');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Open Advisor View
                    </button>
                  </td>
                </tr>
              ))}
              {data.staff_activity.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-slate-400">
                    No advisor accounts created yet. Go to Advisors & Devices to add advisors.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Admin View Staff Dashboard Modal */}
      {staffDash && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-indigo-950 text-white px-5 py-3.5 flex items-center justify-between">
              <div>
                <div className="text-sm font-bold">{staffDash.staff?.full_name} — Advisor Dashboard</div>
                <div className="text-[11px] text-indigo-200">@{staffDash.staff?.username}</div>
              </div>
              <button onClick={() => setStaffDash(null)} className="p-1 rounded hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl p-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <Smartphone className={`w-4 h-4 ${staffDash.device_online ? 'text-emerald-600' : 'text-slate-400'}`} />
                  Android Calling Device
                </div>
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                  staffDash.device_online ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                }`}>
                  {staffDash.device_online ? 'Connected' : 'Offline'}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Total Leads', val: staffDash.cards.my_total_leads },
                  { label: 'New Leads', val: staffDash.cards.new_leads },
                  { label: 'Interested', val: staffDash.cards.interested_leads },
                  { label: 'Hot Leads', val: staffDash.cards.hot_leads },
                  { label: 'Follow-ups Today', val: staffDash.cards.followups_today },
                  { label: 'Overdue', val: staffDash.cards.overdue_followups },
                  { label: 'Calls Today', val: staffDash.cards.calls_today },
                  { label: 'Converted', val: staffDash.cards.converted_leads },
                ].map((item) => (
                  <div key={item.label} className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                    <div className="text-[11px] text-slate-500">{item.label}</div>
                    <div className="text-xl font-bold text-slate-900 mt-1">{item.val}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
