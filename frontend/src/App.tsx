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
import { DiallerTarget } from './types';

const MainApp: React.FC = () => {
  const { user, loading } = useAuth();
  const [activePage, setActivePage] = useState('dashboard');
  const [diallerTarget, setDiallerTarget] = useState<DiallerTarget | null>(null);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-navy-900 text-white text-sm">
        Loading AMAN CRM...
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
        return <LeadsPage filterMode="all" onCallLead={setDiallerTarget} />;
      case 'unassigned':
        return <LeadsPage filterMode="unassigned" onCallLead={setDiallerTarget} />;
      case 'hot':
        return <LeadsPage filterMode="hot" onCallLead={setDiallerTarget} />;
      case 'followups':
        return <FollowUpsPage onCallLead={setDiallerTarget} />;
      case 'calls':
        return <CallHistoryPage />;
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
    >
      {renderPage()}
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
