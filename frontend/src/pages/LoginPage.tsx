import React, { useState, useEffect } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const [needsSetup, setNeedsSetup] = useState(false);
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.get('/api/auth/setup-status')
      .then((res) => setNeedsSetup(res.data.needs_setup))
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (needsSetup) {
        const res = await api.post('/api/auth/setup-admin', {
          username,
          full_name: fullName,
          password,
        });
        login(res.data.access_token, res.data.user);
      } else {
        const res = await api.post('/api/auth/login', { username, password });
        login(res.data.access_token, res.data.user);
      }
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Invalid username or password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-navy-900 flex items-center justify-center p-4 relative">
      <a
        href="./mo-crm.apk"
        download="MO-CRM.apk"
        title="Download MO CRM Mobile Application (APK)"
        className="absolute top-4 right-4 flex items-center gap-2 px-3.5 py-2 rounded-full bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-600 hover:to-blue-700 text-xs font-semibold text-white shadow-lg transition whitespace-nowrap"
      >
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1.9 14.2H7.6c-.4 0-.7-.3-.7-.7s.3-.7.7-.7h1.3l3.1-5.4-1-1.7c-.2-.3-.1-.8.3-1 .3-.2.8-.1 1 .3l.7 1.2.7-1.2c.2-.3.6-.5 1-.3.3.2.5.6.3 1l-3.7 6.4h2.6c.4 0 .7.3.7.7s-.3.7-.7.7zm2.5 0c-.4 0-.7-.3-.7-.7s.3-.7.7-.7h.2c.4 0 .7.3.7.7s-.3.7-.7.7h-.2zm-.9-2.8-1.4-2.4c-.2-.3-.1-.8.3-1 .3-.2.8-.1 1 .3l1.4 2.4c.2.3.1.8-.3 1-.1.1-.2.1-.3.1-.3 0-.6-.1-.7-.4z" />
        </svg>
        <span>Download Mobile Application</span>
      </a>
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-200">
        <div className="bg-white px-6 pt-7 pb-5 text-center border-b border-slate-100">
          <img
            src="./motilal-oswal-logo.png?v=2"
            alt="Motilal Oswal"
            className="h-20 mx-auto mb-2 object-contain"
          />
          <h1 className="text-lg font-bold tracking-wide text-indigo-950">MO CRM</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {needsSetup ? 'Initial Admin Account Setup' : 'Motilal Oswal Financial Services'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {error}
            </div>
          )}

          {needsSetup && (
            <div>
              <label htmlFor="login-fullname" className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
              <input
                id="login-fullname"
                name="full_name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Aman Sharma"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-navy-700"
              />
            </div>
          )}

          <div>
            <label htmlFor="login-username" className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
            <input
              id="login-username"
              name="username"
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter username"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-navy-700"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
            <div className="relative">
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full px-3 py-2 pr-10 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-navy-700"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold transition disabled:opacity-50"
          >
            {loading ? 'Signing in...' : needsSetup ? 'Create Admin & Continue' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
};
