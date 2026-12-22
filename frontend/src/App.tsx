import React, { useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { LoginPage } from './pages/LoginPage';
import { DashboardLayout } from './layouts/DashboardLayout';
import { AdminDashboard } from './pages/AdminDashboard';
import { StaffDashboard } from './pages/StaffDashboard';
import { LeadsPage } from './pages/LeadsPage';
import { FollowUpsPage } from './pages/FollowUpsPage';
import { CallHistoryPage } from './pages/CallHistoryPage';
import { StaffManagementPage } from './pages/StaffManagementPage';
import { SettingsPage } from './pages/SettingsPage';
import { AccountOpenedPage } from './pages/AccountOpenedPage';
import { TalkTimePage } from './pages/TalkTimePage';
import { TeamChatPage } from './pages/TeamChatPage';
import { ContactDetailDrawer } from './components/ContactDetailDrawer';
import { DiallerTarget } from './types';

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
    <DashboardLayout
      activePage={activePage}
      onNavigate={setActivePage}
      diallerTarget={diallerTarget}
      onClearDiallerTarget={() => setDiallerTarget(null)}
      onOpenContact={setActiveContactId}
    >
      {renderPage()}
      <ContactDetailDrawer
        leadId={activeContactId}
        onClose={() => setActiveContactId(null)}
        onCallLead={setDiallerTarget}
      />
    </DashboardLayout>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <MainApp />
    </AuthProvider>
  );
}
