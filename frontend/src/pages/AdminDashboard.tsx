import React, { useEffect, useState } from 'react';
import {
  Users, Contact, PhoneCall, PhoneForwarded, CalendarClock,
  Award, Clock, Activity, Download, LogIn
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { ActivityAnalytics } from '../components/ActivityAnalytics';

interface Props {
  onNavigate?: (page: string) => void;
}

export const AdminDashboard: React.FC<Props> = ({ onNavigate }) => {
  const { switchToStaff } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = () => {
    setLoading(true);
    setError('');
    api.get('/api/dashboard/admin')
      .then((res) => setData(res.data))
      .catch((err: any) => setError(err?.response?.data?.detail || 'Failed to load dashboard.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadDashboard();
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
  if (!data) {
    return (
      <div className="p-6 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700 flex items-center justify-between gap-2">
        <span>{error || 'Failed to load dashboard.'}</span>
        <button type="button" onClick={loadDashboard} className="px-3 py-1 rounded-lg bg-white border border-rose-300 text-[11px] font-bold">Retry</button>
      </div>
    );
  }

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
      label: 'Talk Time Today',
      value: c.talk_time_today_formatted || c.avg_call_duration_formatted || '00:00:00',
      sub: 'Click for Callyzer analytics',
      icon: Clock,
      bg: 'bg-amber-50 text-amber-700',
      target: 'talk_time',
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

      {/* Interactive Month / Week / Day Call Activity + Synced Charts */}
      <ActivityAnalytics isAdmin={true} />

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
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-slate-900">{s.full_name}</span>
                      {s.role === 'ADMIN' && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold">
                          ADMIN
                        </span>
                      )}
                    </div>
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
                    {s.role === 'ADMIN' ? (
                      <span className="text-[11px] font-semibold text-slate-400">Current Admin</span>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          await switchToStaff(s.id);
                          onNavigate?.('dashboard');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold transition"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        Open Advisor View
                      </button>
                    )}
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
