import React, { useState } from 'react';
import {
  LayoutDashboard, Users, UserPlus, PhoneCall, CalendarClock,
  Flame, CheckCircle2, FileSpreadsheet, Settings, LogOut,
  Menu, X, ShieldCheck, Smartphone
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { FloatingDialler } from '../components/FloatingDialler';
import { DiallerTarget } from '../types';

interface Props {
  activePage: string;
  onNavigate: (page: string) => void;
  diallerTarget: DiallerTarget | null;
  onClearDiallerTarget: () => void;
  children: React.ReactNode;
}

export const DashboardLayout: React.FC<Props> = ({
  activePage,
  onNavigate,
  diallerTarget,
  onClearDiallerTarget,
  children,
}) => {
  const { user, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const adminNav = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'leads', label: 'All Leads', icon: Users },
    { id: 'unassigned', label: 'Unassigned Leads', icon: UserPlus },
    { id: 'hot', label: 'Hot Follow-ups', icon: Flame },
    { id: 'followups', label: 'Follow-ups', icon: CalendarClock },
    { id: 'calls', label: 'Calling & Pitch', icon: PhoneCall },
    { id: 'staff', label: 'Staff & Devices', icon: ShieldCheck },
    { id: 'settings', label: 'Settings & Backups', icon: Settings },
  ];

  const staffNav = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'leads', label: 'My Leads', icon: Users },
    { id: 'hot', label: 'Hot Leads', icon: Flame },
    { id: 'followups', label: 'My Follow-ups', icon: CalendarClock },
    { id: 'calls', label: 'Calling History', icon: PhoneCall },
  ];

  const navItems = user?.role === 'ADMIN' ? adminNav : staffNav;

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-60 bg-navy-900 text-white flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-5 py-4 border-b border-navy-700 flex items-center justify-between">
          <div>
            <div className="text-lg font-bold tracking-wide text-white">AMAN CRM</div>
            <div className="text-[11px] text-slate-400">Financial Services</div>
          </div>
          <button onClick={() => setSidebarOpen(false)} className="lg:hidden text-slate-300">
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onNavigate(item.id);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                  active
                    ? 'bg-navy-700 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-navy-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-navy-700">
          <div className="text-xs font-semibold text-white truncate">{user?.full_name}</div>
          <div className="text-[11px] text-slate-400 mb-3">
            {user?.role} • @{user?.username}
          </div>
          <button
            onClick={logout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-navy-800 hover:bg-rose-700 text-xs font-semibold text-slate-200 transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-4 lg:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-1.5 rounded-lg hover:bg-slate-100"
            >
              <Menu className="w-5 h-5 text-slate-700" />
            </button>
            <h1 className="text-base font-semibold text-slate-800 capitalize">
              {navItems.find((n) => n.id === activePage)?.label || 'AMAN CRM'}
            </h1>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Smartphone className="w-4 h-4 text-navy-700" />
            <span>LAN Mode</span>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 overflow-x-auto pb-24">
          {children}
        </main>
      </div>

      <FloatingDialler target={diallerTarget} onClearTarget={onClearDiallerTarget} />
    </div>
  );
};
