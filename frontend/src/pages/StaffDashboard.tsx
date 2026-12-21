import React, { useEffect, useState } from 'react';
import {
  Users, Contact, ThumbsUp, ThumbsDown, CalendarClock,
  PhoneCall, Award, Smartphone
} from 'lucide-react';
import { api } from '../services/api';
import { ActivityAnalytics } from '../components/ActivityAnalytics';

interface Props {
  onNavigate?: (page: string) => void;
}

export const StaffDashboard: React.FC<Props> = ({ onNavigate }) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/api/dashboard/staff')
      .then((res) => setData(res.data))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="text-sm text-slate-500 p-6">Loading dashboard...</div>;
  if (!data) return <div className="text-sm text-rose-600 p-6">Failed to load dashboard.</div>;

  const c = data.cards;
  const cards = [
    { label: 'My Leads', value: c.my_total_leads ?? 0, sub: 'New & Not Contacted', icon: Users, bg: 'bg-sky-50 text-sky-700', target: 'leads' },
    { label: 'Contact List', value: c.contact_list ?? 0, sub: 'Synced phone contacts', icon: Contact, bg: 'bg-indigo-50 text-indigo-700', target: 'contacts' },
    { label: 'Interested', value: c.interested_leads ?? 0, sub: 'Active prospects', icon: ThumbsUp, bg: 'bg-amber-50 text-amber-700', target: 'interested' },
    { label: 'Not Interested', value: c.not_interested_leads ?? 0, sub: 'Closed prospects', icon: ThumbsDown, bg: 'bg-rose-50 text-rose-700', target: 'not_interested' },
    { label: 'Calls Today', value: c.calls_today ?? 0, sub: 'Placed today', icon: PhoneCall, bg: 'bg-emerald-50 text-emerald-700', target: 'calls' },
    { label: 'Follow-ups', value: c.followups_pending ?? c.followups_today ?? 0, sub: `${c.followups_today ?? 0} due today`, icon: CalendarClock, bg: 'bg-purple-50 text-purple-700', target: 'followups' },
    { label: 'Account Opened', value: c.converted_leads ?? 0, sub: 'Converted clients', icon: Award, bg: 'bg-lime-50 text-emerald-700', target: 'account_opened' },
    { label: 'Device Status', value: data.device_online ? 'Online' : 'Offline', sub: data.device_online ? 'Ready to dial' : 'Open mobile app', icon: Smartphone, bg: data.device_online ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500', target: 'calls' },
  ];

  return (
    <div className="space-y-5">
      {/* Clean 2x4 KPI Grid — Exact Match With Sidebar Counts & Pages */}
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

      {/* Advisor's Own Interactive Call Activity & Disposition Breakdown */}
      <ActivityAnalytics isAdmin={false} />
    </div>
  );
};
