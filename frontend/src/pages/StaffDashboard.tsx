import React, { useEffect, useState } from 'react';
import { Users, Sparkles, ThumbsUp, Flame, CalendarClock, AlertTriangle, PhoneCall, CheckCircle2, Smartphone } from 'lucide-react';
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

  if (loading) return <div className="text-sm text-slate-500 p-4">Loading dashboard...</div>;
  if (!data) return <div className="text-sm text-rose-600 p-4">Failed to load dashboard.</div>;

  const c = data.cards;
  const cards = [
    { label: 'My Total Leads', value: c.my_total_leads, icon: Users, color: 'text-navy-800', target: 'leads' },
    { label: 'New Leads', value: c.new_leads, icon: Sparkles, color: 'text-blue-600', target: 'leads' },
    { label: 'Interested Leads', value: c.interested_leads, icon: ThumbsUp, color: 'text-emerald-600', target: 'leads' },
    { label: 'Hot Leads', value: c.hot_leads, icon: Flame, color: 'text-orange-600', target: 'hot' },
    { label: 'Follow-ups Today', value: c.followups_today, icon: CalendarClock, color: 'text-sky-600', target: 'followups' },
    { label: 'Overdue Follow-ups', value: c.overdue_followups, icon: AlertTriangle, color: 'text-rose-600', target: 'followups' },
    { label: 'Calls Today', value: c.calls_today, icon: PhoneCall, color: 'text-indigo-600', target: 'calls' },
    { label: 'Converted Leads', value: c.converted_leads, icon: CheckCircle2, color: 'text-emerald-700', target: 'leads' },
  ];

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Smartphone className={`w-5 h-5 ${data.device_online ? 'text-emerald-600' : 'text-slate-400'}`} />
          <div>
            <div className="text-sm font-semibold text-slate-800">Android Calling Device</div>
            <div className="text-xs text-slate-500">
              {data.device_online
                ? 'Connected and ready to receive click-to-dial requests.'
                : 'Offline — Open MO CRM app on your Android phone to enable click-to-dial.'}
            </div>
          </div>
        </div>
        <span className={`px-3 py-1 rounded-full text-xs font-semibold ${
          data.device_online ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
        }`}>
          {data.device_online ? 'Connected' : 'Offline'}
        </span>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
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

      {/* Advisor's Own Interactive Call Activity & Disposition Breakdown */}
      <ActivityAnalytics isAdmin={false} />
    </div>
  );
};
