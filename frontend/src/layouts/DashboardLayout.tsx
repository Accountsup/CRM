import React, { useState, useEffect, useRef } from 'react';
import {
  LayoutDashboard, Users, UserPlus, PhoneCall, CalendarClock,
  Settings, LogOut, Menu, X, ShieldCheck, Smartphone, Contact, Bell, Award,
  ThumbsUp, ThumbsDown, PhoneOff, MessageSquareText, Search
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useAdvisorUi } from '../contexts/AdvisorUiContext';
import { api } from '../services/api';
import { FloatingDialler } from '../components/FloatingDialler';
import { DiallerTarget } from '../types';
import { formatTime12h, formatPhone } from '../utils/format';

interface Props {
  activePage: string;
  onNavigate: (page: string) => void;
  diallerTarget: DiallerTarget | null;
  onClearDiallerTarget: () => void;
  onOpenContact?: (leadId: number) => void;
  children: React.ReactNode;
}

export const DashboardLayout: React.FC<Props> = ({
  activePage,
  onNavigate,
  diallerTarget,
  onClearDiallerTarget,
  onOpenContact,
  children,
}) => {
  const { user, logout, isImpersonating, returnToAdmin } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [dueReminder, setDueReminder] = useState<any | null>(null);
  const [dismissedIds, setDismissedIds] = useState<number[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [globalQuery, setGlobalQuery] = useState('');
  const [globalResults, setGlobalResults] = useState<any[]>([]);
  const [showGlobalDrop, setShowGlobalDrop] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const globalInputRef = useRef<HTMLInputElement | null>(null);
  const { uiConfig } = useAdvisorUi();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        globalInputRef.current?.focus();
      }
      if (e.key === 'Escape') {
        setShowGlobalDrop(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const q = globalQuery.trim();
    if (q.length < 2) {
      setGlobalResults([]);
      setShowGlobalDrop(false);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/api/leads', { params: { search: q } });
        const rows = Array.isArray(res.data) ? res.data.slice(0, 8) : [];
        setGlobalResults(rows);
        setShowGlobalDrop(true);
      } catch {
        setGlobalResults([]);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [globalQuery]);

  useEffect(() => {
    if (!user) return;
    const loadCounts = async () => {
      try {
        const res = await api.get('/api/dashboard/sidebar-counts');
        setCounts(res.data || {});
      } catch {
        // ignore
      }
    };
    loadCounts();
    const onUpdated = () => loadCounts();
    const onVis = () => {
      if (document.visibilityState === 'visible') loadCounts();
    };
    window.addEventListener('mo-crm:leads-updated', onUpdated);
    document.addEventListener('visibilitychange', onVis);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') loadCounts();
    }, 30000);
    return () => {
      window.removeEventListener('mo-crm:leads-updated', onUpdated);
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(timer);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;
    const checkReminders = async () => {
      try {
        const res = await api.get('/api/followups', { params: { filter_type: 'today' } });
        const now = new Date();
        const due = (res.data || []).find((f: any) => {
          if (f.is_completed || dismissedIds.includes(f.id)) return false;
          if (!f.followup_time) return false;
          const [hh, mm] = String(f.followup_time).split(':').map(Number);
          const fuTime = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh || 0, mm || 0);
          const diffMin = (fuTime.getTime() - now.getTime()) / 60000;
          return diffMin <= 5 && diffMin >= -60;
        });
        setDueReminder(due || null);
      } catch {
        // ignore reminder poll error
      }
    };
    checkReminders();
    const onVis = () => {
      if (document.visibilityState === 'visible') checkReminders();
    };
    document.addEventListener('visibilitychange', onVis);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') checkReminders();
    }, 60000);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(timer);
    };
  }, [user, dismissedIds]);

  const adminNav = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, dot: '', badge: '', countKey: '' },
    { id: 'leads', label: 'All Leads', icon: Users, dot: 'bg-sky-500', badge: 'bg-sky-100 text-sky-800', countKey: 'leads' },
    { id: 'contacts', label: 'Contact List', icon: Contact, dot: 'bg-indigo-500', badge: 'bg-indigo-100 text-indigo-800', countKey: 'contacts' },
    { id: 'calls', label: 'Call History', icon: PhoneCall, dot: 'bg-slate-500', badge: 'bg-slate-200 text-slate-800', countKey: 'calls' },
    { id: 'unassigned', label: 'Unassigned', icon: UserPlus, dot: 'bg-orange-500', badge: 'bg-orange-100 text-orange-800', countKey: 'unassigned' },
    { id: 'followups', label: 'Follow-ups', icon: CalendarClock, dot: 'bg-purple-500', badge: 'bg-purple-100 text-purple-800', countKey: 'followups' },
    { id: 'interested', label: 'Interested', icon: ThumbsUp, dot: 'bg-amber-500', badge: 'bg-amber-100 text-amber-800', countKey: 'interested' },
    { id: 'not_interested', label: 'Not Interested', icon: ThumbsDown, dot: 'bg-rose-500', badge: 'bg-rose-100 text-rose-800', countKey: 'not_interested' },
    { id: 'others', label: 'Others', icon: PhoneOff, dot: 'bg-slate-500', badge: 'bg-slate-200 text-slate-700', countKey: 'others' },
    { id: 'account_opened', label: 'Account Opened', icon: Award, dot: 'bg-emerald-500', badge: 'bg-emerald-100 text-emerald-800', countKey: 'account_opened' },
    { id: 'chat', label: 'Team Chat', icon: MessageSquareText, dot: 'bg-teal-500', badge: 'bg-teal-100 text-teal-800', countKey: '' },
    { id: 'staff', label: 'Advisors & Devices', icon: ShieldCheck, dot: '', badge: '', countKey: '' },
    { id: 'settings', label: 'Settings & Backups', icon: Settings, dot: '', badge: '', countKey: '' },
  ];

  const staffNavAll = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, dot: '', badge: '', countKey: '', perm: '' },
    { id: 'leads', label: 'My Leads', icon: Users, dot: 'bg-emerald-500', badge: 'bg-emerald-100 text-emerald-800', countKey: 'leads', perm: 'show_leads' },
    { id: 'contacts', label: 'Contact List', icon: Contact, dot: 'bg-indigo-500', badge: 'bg-indigo-100 text-indigo-800', countKey: 'contacts', perm: 'show_contacts' },
    { id: 'calls', label: 'Call History', icon: PhoneCall, dot: 'bg-slate-500', badge: 'bg-slate-200 text-slate-800', countKey: 'calls', perm: 'show_dialed' },
    { id: 'followups', label: 'Follow-ups', icon: CalendarClock, dot: 'bg-purple-500', badge: 'bg-purple-100 text-purple-800', countKey: 'followups', perm: 'show_followups' },
    { id: 'interested', label: 'Interested', icon: ThumbsUp, dot: 'bg-amber-500', badge: 'bg-amber-100 text-amber-800', countKey: 'interested', perm: 'show_leads' },
    { id: 'not_interested', label: 'Not Interested', icon: ThumbsDown, dot: 'bg-rose-500', badge: 'bg-rose-100 text-rose-800', countKey: 'not_interested', perm: 'show_leads' },
    { id: 'others', label: 'Others', icon: PhoneOff, dot: 'bg-slate-500', badge: 'bg-slate-200 text-slate-700', countKey: 'others', perm: 'show_leads' },
    { id: 'account_opened', label: 'Account Opened', icon: Award, dot: 'bg-emerald-500', badge: 'bg-emerald-100 text-emerald-800', countKey: 'account_opened', perm: 'show_account_opened' },
    { id: 'chat', label: 'Team Chat', icon: MessageSquareText, dot: 'bg-teal-500', badge: 'bg-teal-100 text-teal-800', countKey: '', perm: '' },
  ];
  const staffNav = staffNavAll.filter((n) => !n.perm || uiConfig[n.perm] !== false);

  const navItems = user?.role === 'ADMIN' ? adminNav : staffNav;

  return (
    <div className="min-h-screen flex bg-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* White Branded Sticky Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-60 bg-white border-r border-slate-200 text-slate-800 flex flex-col transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 shrink-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-2 py-2 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex-1 flex items-center justify-center min-w-0">
            <img
              src="./motilal-oswal-logo.png?v=2"
              alt="Motilal Oswal"
              className="w-full max-h-[82px] object-contain"
            />
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1 rounded-lg hover:bg-slate-100 text-slate-500 shrink-0"
            aria-label="Close menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                type="button"
                key={item.id}
                onClick={() => {
                  onNavigate(item.id);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                  active
                    ? 'bg-indigo-950 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-500'}`} />
                  <span className="truncate">{item.label}</span>
                  {!active && item.dot && (counts[item.countKey] ?? 0) > 0 && (
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${item.dot}`} />
                  )}
                </span>
                {item.countKey && (
                  <span
                    className={`text-[10px] min-w-[24px] text-center px-1.5 py-0.5 rounded-full font-bold shrink-0 ${
                      active
                        ? 'bg-white/20 text-white'
                        : item.badge || 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {counts[item.countKey] ?? 0}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3.5 border-t border-slate-200 bg-slate-50 shrink-0">
          <div className="text-xs font-bold text-slate-800 truncate">{user?.full_name}</div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200 px-4 lg:px-6 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-1.5 rounded-lg hover:bg-slate-100"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5 text-slate-700" />
            </button>
            <div className="min-w-0 shrink-0">
              <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {navItems.find((n) => n.id === activePage)?.label || 'MO CRM'}
              </h1>
            </div>
          </div>

          {/* Global Instant Search Bar (Ctrl + K) */}
          <div className="relative flex-1 max-w-md hidden sm:block mx-2">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={globalInputRef}
              id="global-crm-search"
              name="global_crm_search"
              type="text"
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              onFocus={() => globalResults.length > 0 && setShowGlobalDrop(true)}
              onBlur={() => setTimeout(() => setShowGlobalDrop(false), 180)}
              placeholder="Search any name, phone or client code... (Ctrl+K)"
              className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-100 hover:bg-slate-200/70 focus:bg-white border border-slate-200 focus:border-indigo-400 rounded-full focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
            />
            {globalQuery && (
              <button
                type="button"
                onClick={() => {
                  setGlobalQuery('');
                  setGlobalResults([]);
                  setShowGlobalDrop(false);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            {showGlobalDrop && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden max-h-80 overflow-y-auto">
                {globalResults.length === 0 ? (
                  <div className="px-4 py-3 text-xs text-slate-400 text-center">No matching contacts found.</div>
                ) : (
                  globalResults.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        onOpenContact?.(r.id);
                        setShowGlobalDrop(false);
                        setGlobalQuery('');
                      }}
                      className="w-full px-4 py-2.5 text-left hover:bg-indigo-50 border-b border-slate-100 last:border-b-0 flex items-center justify-between gap-2 transition"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {r.customer_name}
                          {r.client_code && (
                            <span className="ml-1.5 font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {r.client_code}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">{formatPhone(r.mobile_number)}</div>
                      </div>
                      <span className="shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                        {r.lead_source === 'Phone Sync' ? 'Contact' : r.lead_status}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobileSearchOpen((v) => !v)}
              aria-label="Toggle search"
              className="sm:hidden p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700"
            >
              <Search className="w-4 h-4" />
            </button>
            <a
              href="./mo-crm.apk"
              download="MO-CRM.apk"
              title="Download MO CRM Mobile APK"
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-600 hover:to-blue-700 text-xs font-semibold text-white shadow-sm transition whitespace-nowrap"
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span>Mobile APK</span>
            </a>
            <span className="hidden md:inline-flex items-center px-3 py-1.5 rounded-full bg-slate-100 border border-slate-200 text-xs font-bold text-slate-800 whitespace-nowrap">
              {user?.full_name}
            </span>
            <button
              type="button"
              onClick={logout}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-rose-600 hover:bg-rose-700 text-xs font-semibold text-white shadow-sm transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              Logout
            </button>
          </div>
        </header>

        {mobileSearchOpen && (
          <div className="sm:hidden px-4 py-2 bg-white border-b border-slate-200 relative z-20">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="mobile-global-crm-search"
                name="mobile_global_crm_search"
                type="text"
                autoFocus
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
                placeholder="Search name, phone or client code..."
                className="w-full pl-8 pr-7 py-2 text-xs bg-slate-100 border border-slate-200 rounded-full focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
              {globalQuery && (
                <button
                  type="button"
                  aria-label="Clear mobile search"
                  onClick={() => {
                    setGlobalQuery('');
                    setGlobalResults([]);
                    setShowGlobalDrop(false);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {showGlobalDrop && (
              <div className="mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-lg overflow-hidden max-h-64 overflow-y-auto">
                {globalResults.length === 0 ? (
                  <div className="px-4 py-3 text-xs text-slate-400 text-center">No matching contacts found.</div>
                ) : (
                  globalResults.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        onOpenContact?.(r.id);
                        setShowGlobalDrop(false);
                        setMobileSearchOpen(false);
                        setGlobalQuery('');
                      }}
                      className="w-full px-4 py-2.5 text-left hover:bg-indigo-50 border-b border-slate-100 last:border-b-0 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">{r.customer_name}</div>
                        <div className="text-[11px] font-mono text-slate-500">{formatPhone(r.mobile_number)}</div>
                      </div>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                        {r.lead_source === 'Phone Sync' ? 'Contact' : r.lead_status}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        <main className="flex-1 p-4 lg:p-6 overflow-x-auto pb-28">
          {isImpersonating && (
            <div className="mb-4 bg-indigo-950 text-white rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-sm">
              <div className="text-xs font-medium">
                Admin Preview Mode — Viewing full CRM as <strong>{user?.full_name}</strong> (@{user?.username})
              </div>
              <button
                onClick={() => {
                  returnToAdmin();
                  onNavigate('dashboard');
                }}
                className="px-3 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-indigo-950 text-xs font-bold transition"
              >
                ← Return to Admin
              </button>
            </div>
          )}
          {dueReminder && (
            <div className="mb-4 bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 shadow-sm">
              <div className="flex items-center gap-2.5 text-xs text-amber-950">
                <Bell className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  <strong>Follow-up Due:</strong> {dueReminder.customer_name} ({dueReminder.mobile_number}) at{' '}
                  <strong>{formatTime12h(dueReminder.followup_time)}</strong>
                  {dueReminder.remarks ? ` — ${dueReminder.remarks}` : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => onNavigate('followups')}
                  className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold"
                >
                  Open Follow-ups
                </button>
                <button
                  onClick={() => {
                    setDismissedIds((prev) => [...prev, dueReminder.id]);
                    setDueReminder(null);
                  }}
                  className="p-1 text-amber-700 hover:bg-amber-100 rounded"
                  title="Dismiss"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
          {children}
        </main>
      </div>

      <FloatingDialler target={diallerTarget} onClearTarget={onClearDiallerTarget} />
    </div>
  );
};
