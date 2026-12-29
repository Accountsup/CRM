import React, { Suspense, lazy, useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AdvisorUiProvider } from './contexts/AdvisorUiContext';
import { LoginPage } from './pages/LoginPage';
import { DashboardLayout } from './layouts/DashboardLayout';
import { ContactDetailDrawer } from './components/ContactDetailDrawer';
import { DiallerTarget } from './types';

// Lazy-load pages so initial login & dashboard load much faster on mobile data
const AdminDashboard = lazy(() => import('./pages/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const StaffDashboard = lazy(() => import('./pages/StaffDashboard').then((m) => ({ default: m.StaffDashboard })));
const LeadsPage = lazy(() => import('./pages/LeadsPage').then((m) => ({ default: m.LeadsPage })));
const FollowUpsPage = lazy(() => import('./pages/FollowUpsPage').then((m) => ({ default: m.FollowUpsPage })));
const CallHistoryPage = lazy(() => import('./pages/CallHistoryPage').then((m) => ({ default: m.CallHistoryPage })));
const StaffManagementPage = lazy(() => import('./pages/StaffManagementPage').then((m) => ({ default: m.StaffManagementPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const AccountOpenedPage = lazy(() => import('./pages/AccountOpenedPage').then((m) => ({ default: m.AccountOpenedPage })));
const TalkTimePage = lazy(() => import('./pages/TalkTimePage').then((m) => ({ default: m.TalkTimePage })));
const TeamChatPage = lazy(() => import('./pages/TeamChatPage').then((m) => ({ default: m.TeamChatPage })));

const PageFallback = () => (
  <div className="p-8 text-center text-xs font-medium text-slate-400">Loading...</div>
);

const MainApp: React.FC = () => {
  const { user, loading } = useAuth();
  const [activePage, setActivePage] = useState('dashboard');
  const [diallerTarget, setDiallerTarget] = useState<DiallerTarget | null>(null);
  const [activeContactId, setActiveContactId] = useState<number | null>(null);

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 text-indigo-950 gap-3">
        <img src="./motilal-oswal-logo.png" alt="MO CRM" className="h-14 object-contain" />
        <div className="text-sm font-semibold tracking-wide">Loading MO CRM...</div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const renderPage = () => {
    switch (activePage) {
      case 'dashboard':
        return user.role === 'ADMIN' ? <AdminDashboard onNavigate={setActivePage} /> : <StaffDashboard onNavigate={setActivePage} />;
      case 'leads':
        return <LeadsPage filterMode="all" onCallLead={setDiallerTarget} onOpenContact={setActiveContactId} />;
      case 'contacts':
        return <LeadsPage filterMode="contacts" onCallLead={setDiallerTarget} onOpenContact={setActiveContactId} />;
      case 'unassigned':
        return <LeadsPage filterMode="unassigned" onCallLead={setDiallerTarget} onOpenContact={setActiveContactId} />;
      case 'hot':
        return <LeadsPage filterMode="hot" onCallLead={setDiallerTarget} onOpenContact={setActiveContactId} />;
      case 'followups':
        return <FollowUpsPage onCallLead={setDiallerTarget} onOpenContact={setActiveContactId} />;
      case 'interested':
        return <LeadsPage filterMode="interested" onCallLead={setDiallerTarget} onOpenContact={setActiveContactId} />;
      case 'not_interested':
        return <LeadsPage filterMode="not_interested" onCallLead={setDiallerTarget} onOpenContact={setActiveContactId} />;
      case 'others':
        return <LeadsPage filterMode="others" onCallLead={setDiallerTarget} onOpenContact={setActiveContactId} />;
      case 'calls':
        return <CallHistoryPage onCallLead={setDiallerTarget} onOpenContact={setActiveContactId} />;
      case 'account_opened':
        return <AccountOpenedPage onCallLead={setDiallerTarget} onOpenContact={setActiveContactId} />;
      case 'talk_time':
        return <TalkTimePage isAdmin={user.role === 'ADMIN'} onBack={() => setActivePage('dashboard')} onCallLead={setDiallerTarget} />;
      case 'chat':
        return <TeamChatPage />;
      case 'staff':
        return user.role === 'ADMIN' ? <StaffManagementPage /> : <StaffDashboard onNavigate={setActivePage} />;
      case 'settings':
        return user.role === 'ADMIN' ? <SettingsPage /> : <StaffDashboard onNavigate={setActivePage} />;
      default:
        return user.role === 'ADMIN' ? <AdminDashboard onNavigate={setActivePage} /> : <StaffDashboard onNavigate={setActivePage} />;
    }
  };

  return (
    <AdvisorUiProvider>
      <DashboardLayout
        activePage={activePage}
        onNavigate={setActivePage}
        diallerTarget={diallerTarget}
        onClearDiallerTarget={() => setDiallerTarget(null)}
        onOpenContact={setActiveContactId}
      >
        <Suspense fallback={<PageFallback />}>{renderPage()}</Suspense>
        <ContactDetailDrawer
          leadId={activeContactId}
          onClose={() => setActiveContactId(null)}
          onCallLead={setDiallerTarget}
        />
      </DashboardLayout>
    </AdvisorUiProvider>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <MainApp />
    </AuthProvider>
  );
}
