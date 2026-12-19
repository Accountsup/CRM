import React, { useState, useEffect } from 'react';
import { Shield, Server } from 'lucide-react';
import { api, getApiBaseUrl } from '../services/api';
import { useAuth } from '../contexts/AuthContext';

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const [needsSetup, setNeedsSetup] = useState(false);
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [serverUrl, setServerUrl] = useState(getApiBaseUrl());
  const [showServerConfig, setShowServerConfig] = useState(false);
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
      setError(err.response?.data?.detail || 'Authentication failed. Check server connection.');
    } finally {
      setLoading(false);
    }
  };

  const saveServerUrl = () => {
    localStorage.setItem('aman_crm_api_url', serverUrl.trim());
    setShowServerConfig(false);
    window.location.reload();
  };

  return (
    <div className="min-h-screen bg-navy-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-200">
        <div className="bg-white px-6 pt-7 pb-5 text-center border-b border-slate-100">
          <img
            src="./motilal-oswal-logo.png"
            alt="Motilal Oswal"
            className="h-14 mx-auto mb-2 object-contain"
          />
          <h1 className="text-lg font-bold tracking-wide text-indigo-950">Motilal Oswal CRM</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {needsSetup ? 'Initial Admin Account Setup' : 'Financial Services & Telecalling CRM'}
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
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
              <input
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
            <label className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter username"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-navy-700"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-navy-700"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white text-sm font-semibold transition disabled:opacity-50"
          >
            {loading ? 'Please wait...' : needsSetup ? 'Create Admin & Continue' : 'Sign In'}
          </button>

          <div className="pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowServerConfig(!showServerConfig)}
              className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-navy-800"
            >
              <Server className="w-3.5 h-3.5" />
              Server: {getApiBaseUrl()}
            </button>
            {showServerConfig && (
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  placeholder="http://192.168.1.10:8000"
                />
                <button
                  type="button"
                  onClick={saveServerUrl}
                  className="px-3 py-1.5 bg-navy-800 text-white text-xs rounded font-medium"
                >
                  Save
                </button>
              </div>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
