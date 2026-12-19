import React, { createContext, useContext, useState, useEffect } from 'react';
import { User } from '../types';
import { api } from '../services/api';

interface AuthContextType {
  user: User | null;
  token: string | null;
  login: (token: string, user: User) => void;
  logout: () => void;
  isImpersonating: boolean;
  switchToStaff: (staffId: number) => Promise<void>;
  returnToAdmin: () => void;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    const saved = localStorage.getItem('aman_crm_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [token, setToken] = useState<string | null>(() => {
    const hash = window.location.hash;
    if (hash.startsWith('#sso=')) {
      const ssoToken = decodeURIComponent(hash.slice(5));
      if (ssoToken) {
        localStorage.setItem('aman_crm_token', ssoToken);
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        return ssoToken;
      }
    }
    return localStorage.getItem('aman_crm_token');
  });
  const [loading, setLoading] = useState(true);
  const [isImpersonating, setIsImpersonating] = useState<boolean>(
    () => Boolean(localStorage.getItem('mo_crm_admin_backup_token'))
  );

  useEffect(() => {
    if (token) {
      api.get('/api/auth/me')
        .then((res) => {
          setUser(res.data);
          localStorage.setItem('aman_crm_user', JSON.stringify(res.data));
        })
        .catch(() => {
          setToken(null);
          setUser(null);
          localStorage.removeItem('aman_crm_token');
          localStorage.removeItem('aman_crm_user');
        })
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, [token]);

  const login = (newToken: string, newUser: User) => {
    localStorage.setItem('aman_crm_token', newToken);
    localStorage.setItem('aman_crm_user', JSON.stringify(newUser));
    setToken(newToken);
    setUser(newUser);
  };

  const logout = () => {
    localStorage.removeItem('aman_crm_token');
    localStorage.removeItem('aman_crm_user');
    localStorage.removeItem('mo_crm_admin_backup_token');
    localStorage.removeItem('mo_crm_admin_backup_user');
    setIsImpersonating(false);
    setToken(null);
    setUser(null);
  };

  const switchToStaff = async (staffId: number) => {
    if (!token || !user) return;
    if (!localStorage.getItem('mo_crm_admin_backup_token')) {
      localStorage.setItem('mo_crm_admin_backup_token', token);
      localStorage.setItem('mo_crm_admin_backup_user', JSON.stringify(user));
    }
    const res = await api.post(`/api/auth/impersonate/${staffId}`);
    localStorage.setItem('aman_crm_token', res.data.access_token);
    localStorage.setItem('aman_crm_user', JSON.stringify(res.data.user));
    setIsImpersonating(true);
    setToken(res.data.access_token);
    setUser(res.data.user);
  };

  const returnToAdmin = () => {
    const adminToken = localStorage.getItem('mo_crm_admin_backup_token');
    const adminUser = localStorage.getItem('mo_crm_admin_backup_user');
    localStorage.removeItem('mo_crm_admin_backup_token');
    localStorage.removeItem('mo_crm_admin_backup_user');
    setIsImpersonating(false);
    if (adminToken && adminUser) {
      localStorage.setItem('aman_crm_token', adminToken);
      localStorage.setItem('aman_crm_user', adminUser);
      setToken(adminToken);
      setUser(JSON.parse(adminUser));
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, login, logout, isImpersonating, switchToStaff, returnToAdmin, loading }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};
