import React, { useEffect, useState } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell
} from 'recharts';
import { Users, UserCheck, UserMinus, PhoneCall, CalendarClock, AlertTriangle, Flame, CheckCircle2, UserPlus, Activity } from 'lucide-react';
import { api } from '../services/api';

const COLORS = ['#0f213d', '#059669', '#d97706', '#2563eb', '#dc2626', '#7c3aed'];

export const AdminDashboard: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/api/dashboard/admin')
      .then((res) => setData(res.data))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="text-sm text-slate-500 p-4">Loading dashboard...</div>;
  if (!data) return <div className="text-sm text-rose-600 p-4">Failed to load dashboard.</div>;

  const c = data.cards;
  const cards = [
    { label: 'Total Leads', value: c.total_leads, icon: Users, color: 'text-navy-800' },
    { label: 'Unassigned Leads', value: c.unassigned_leads, icon: UserMinus, color: 'text-amber-600' },
    { label: 'Assigned Leads', value: c.assigned_leads, icon: UserCheck, color: 'text-blue-600' },
    { label: 'Added Today', value: c.leads_added_today, icon: UserPlus, color: 'text-emerald-600' },
    { label: 'Calls Today', value: c.calls_today, icon: PhoneCall, color: 'text-indigo-600' },
    { label: 'Follow-ups Today', value: c.followups_due_today, icon: CalendarClock, color: 'text-sky-600' },
    { label: 'Overdue Follow-ups', value: c.overdue_followups, icon: AlertTriangle, color: 'text-rose-600' },
    { label: 'Hot Leads', value: c.hot_leads, icon: Flame, color: 'text-orange-600' },
    { label: 'Converted Leads', value: c.converted_leads, icon: CheckCircle2, color: 'text-emerald-700' },
    { label: 'Active Staff', value: c.active_staff, icon: Activity, color: 'text-navy-700' },
  ];

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{card.label}</span>
                <Icon className={`w-4 h-4 ${card.color}`} />
              </div>
              <div className="text-2xl font-bold text-slate-900 mt-2">{card.value}</div>
            </div>
          );
        })}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-slate-800 mb-3">Staff-wise Lead Allocation & Calls</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.charts.staff_allocation}>
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="leads" fill="#0f213d" name="Assigned Leads" radius={[4, 4, 0, 0]} />
                <Bar dataKey="calls" fill="#059669" name="Calls Today" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-slate-800 mb-3">Lead Source Distribution</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.charts.lead_sources}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  outerRadius={85}
                  label
                >
                  {data.charts.lead_sources.map((_: any, i: number) => (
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
        <div className="px-4 py-3 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-800">Staff Activity & Device Status</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Employee Name</th>
                <th className="px-4 py-2.5 font-semibold">Username</th>
                <th className="px-4 py-2.5 font-semibold">Assigned Leads</th>
                <th className="px-4 py-2.5 font-semibold">Calls Today</th>
                <th className="px-4 py-2.5 font-semibold">Pending Follow-ups</th>
                <th className="px-4 py-2.5 font-semibold">Converted</th>
                <th className="px-4 py-2.5 font-semibold">Android Device</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.staff_activity.map((s: any) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{s.full_name}</td>
                  <td className="px-4 py-2.5 text-slate-500">@{s.username}</td>
                  <td className="px-4 py-2.5 font-semibold">{s.assigned_leads}</td>
                  <td className="px-4 py-2.5">{s.calls_today}</td>
                  <td className="px-4 py-2.5">{s.pending_followups}</td>
                  <td className="px-4 py-2.5 text-emerald-700 font-semibold">{s.converted_leads}</td>
                  <td className="px-4 py-2.5">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium ${
                      s.device_online ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                    }`}>
                      {s.device_online ? 'Online' : 'Offline'}
                    </span>
                  </td>
                </tr>
              ))}
              {data.staff_activity.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                    No staff accounts created yet. Go to Staff & Devices to add staff.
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
