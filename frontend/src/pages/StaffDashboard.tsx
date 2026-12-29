import React, { useEffect, useState } from 'react';
import {
  Users, Contact, ThumbsUp, ThumbsDown, CalendarClock,
  PhoneCall, Clock, Smartphone, X, Wifi, WifiOff
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { ActivityAnalytics } from '../components/ActivityAnalytics';
import { formatDateTime } from '../utils/format';

interface Props {
  onNavigate?: (page: string) => void;
}

export const StaffDashboard: React.FC<Props> = ({ onNavigate }) => {
  const { user } = useAuth();
  const [data, setData] = useState<any>(null);
  const [devices, setDevices] = useState<any[]>([]);
  const [showDeviceModal, setShowDeviceModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = () => {
    setLoading(true);
    setError('');
    Promise.all([
      api.get('/api/dashboard/staff'),
      api.get('/api/devices').catch(() => ({ data: [] })),
    ])
      .then(([dashRes, devRes]) => {
        setData(dashRes.data);
        const allDevs = Array.isArray(devRes.data) ? devRes.data : [];
        const mine = user ? allDevs.filter((d: any) => d.user_id === user.id) : allDevs;
        setDevices(mine);
      })
      .catch((err: any) => setError(err?.response?.data?.detail || 'Failed to load dashboard.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadDashboard();
  }, [user?.id]);

  useEffect(() => {
    if (!showDeviceModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowDeviceModal(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showDeviceModal]);

  if (loading) return <div className="text-sm text-slate-500 p-6">Loading dashboard...</div>;
  if (!data) {
    return (
      <div className="p-6 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700 flex items-center justify-between gap-2">
        <span>{error || 'Failed to load dashboard.'}</span>
        <button type="button" onClick={loadDashboard} className="px-3 py-1 rounded-lg bg-white border border-rose-300 text-[11px] font-bold">Retry</button>
      </div>
    );
  }

  const activeDevice = devices.find((d) => d.is_active && d.is_online) || devices.find((d) => d.is_active) || devices[0] || null;
  const c = data.cards;

  const cards = [
    { label: 'My Leads', value: c.my_total_leads ?? 0, sub: 'New & Not Contacted', icon: Users, bg: 'bg-sky-50 text-sky-700', onClick: () => onNavigate?.('leads') },
    { label: 'Contact List', value: c.contact_list ?? 0, sub: 'Synced phone contacts', icon: Contact, bg: 'bg-indigo-50 text-indigo-700', onClick: () => onNavigate?.('contacts') },
    { label: 'Interested', value: c.interested_leads ?? 0, sub: 'Active prospects', icon: ThumbsUp, bg: 'bg-amber-50 text-amber-700', onClick: () => onNavigate?.('interested') },
    { label: 'Not Interested', value: c.not_interested_leads ?? 0, sub: 'Closed prospects', icon: ThumbsDown, bg: 'bg-rose-50 text-rose-700', onClick: () => onNavigate?.('not_interested') },
    { label: 'Calls Today', value: c.calls_today ?? 0, sub: '12:00 AM – 11:59 PM', icon: PhoneCall, bg: 'bg-emerald-50 text-emerald-700', onClick: () => onNavigate?.('calls') },
    { label: 'Follow-ups', value: c.followups_pending ?? c.followups_today ?? 0, sub: `${c.followups_today ?? 0} due today`, icon: CalendarClock, bg: 'bg-purple-50 text-purple-700', onClick: () => onNavigate?.('followups') },
    { label: 'Talk Time', value: c.talk_time_formatted || '00:00:00', sub: 'Click for full analytics', icon: Clock, bg: 'bg-amber-50 text-amber-700', onClick: () => onNavigate?.('talk_time') },
    {
      label: 'Device Status',
      value: data.device_online ? 'Online' : 'Offline',
      sub: activeDevice ? activeDevice.device_name : 'No device paired',
      icon: Smartphone,
      bg: data.device_online ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500',
      onClick: () => setShowDeviceModal(true),
    },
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
              onClick={card.onClick}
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

      {/* Device Details Modal */}
      {showDeviceModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-indigo-950 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold">
                <Smartphone className="w-4 h-4 text-sky-300" />
                Connected Device Details
              </div>
              <button
                type="button"
                onClick={() => setShowDeviceModal(false)}
                className="p-1 rounded hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              {devices.length === 0 ? (
                <div className="text-center py-6 space-y-2">
                  <WifiOff className="w-8 h-8 text-slate-300 mx-auto" />
                  <div className="text-sm font-semibold text-slate-700">No Android device paired</div>
                  <p className="text-xs text-slate-500">
                    Download the <strong>Mobile APK</strong> from the top bar and sign in with your account to connect your phone.
                  </p>
                </div>
              ) : (
                devices.map((d) => (
                  <div
                    key={d.id}
                    className={`rounded-xl border p-4 space-y-2.5 ${
                      d.is_online ? 'bg-emerald-50/50 border-emerald-200' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-slate-900">{d.device_name || 'Android Device'}</div>
                        <div className="text-xs text-slate-500">{d.device_model || 'Unknown model'}</div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                          d.is_online
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {d.is_online ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                        {d.is_active ? (d.is_online ? 'Online' : 'Offline') : 'Revoked'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200/70 text-xs">
                      <div>
                        <div className="text-[10px] font-semibold text-slate-400 uppercase">Advisor</div>
                        <div className="font-semibold text-slate-800">{d.full_name || user?.full_name}</div>
                      </div>
                      <div>
                        <div className="text-[10px] font-semibold text-slate-400 uppercase">Username</div>
                        <div className="font-mono text-slate-700">@{d.username || user?.username}</div>
                      </div>
                      <div>
                        <div className="text-[10px] font-semibold text-slate-400 uppercase">Paired At</div>
                        <div className="text-slate-700">{d.paired_at ? formatDateTime(d.paired_at) : '-'}</div>
                      </div>
                      <div>
                        <div className="text-[10px] font-semibold text-slate-400 uppercase">Last Seen</div>
                        <div className="text-slate-700">{d.last_seen_at ? formatDateTime(d.last_seen_at) : '-'}</div>
                      </div>
                      <div className="col-span-2">
                        <div className="text-[10px] font-semibold text-slate-400 uppercase">Device ID</div>
                        <div className="font-mono text-[11px] text-slate-600 truncate">{d.device_uid || '-'}</div>
                      </div>
                    </div>
                  </div>
                ))
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setShowDeviceModal(false)}
                  className="px-4 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
