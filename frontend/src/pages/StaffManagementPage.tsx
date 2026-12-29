import React, { useEffect, useState } from 'react';
import { UserPlus, Smartphone, ShieldOff, KeyRound, X } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { User } from '../types';

export const StaffManagementPage: React.FC = () => {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [devices, setDevices] = useState<any[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetError, setResetError] = useState('');
  const [revokeTarget, setRevokeTarget] = useState<any | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [form, setForm] = useState({ username: '', full_name: '', password: '', phone: '', role: 'STAFF' });

  const load = async () => {
    setError('');
    try {
      const [uRes, dRes] = await Promise.all([api.get('/api/users'), api.get('/api/devices')]);
      setUsers(Array.isArray(uRes.data) ? uRes.data : (uRes.data?.users || []));
      setDevices(Array.isArray(dRes.data) ? dRes.data : (dRes.data?.devices || []));
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to load advisors and paired devices.');
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!showAdd && !resetTarget && !revokeTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowAdd(false);
        setResetTarget(null);
        setRevokeTarget(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showAdd, resetTarget, revokeTarget]);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3500);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/api/users', form);
    setShowAdd(false);
    setForm({ username: '', full_name: '', password: '', phone: '', role: 'STAFF' });
    flashNotice('Advisor account created.');
    load();
  };

  const toggleActive = async (u: User) => {
    if (u.id === currentUser?.id) return;
    await api.patch(`/api/users/${u.id}`, { is_active: !u.is_active });
    flashNotice(`${u.full_name} ${u.is_active ? 'disabled' : 'enabled'}.`);
    load();
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (newPassword.length < 6) {
      setResetError('Password must be at least 6 characters.');
      return;
    }
    await api.post(`/api/users/${resetTarget.id}/reset-password`, { new_password: newPassword });
    flashNotice(`Password reset for ${resetTarget.full_name}.`);
    setResetTarget(null);
    setNewPassword('');
    setResetError('');
  };

  const confirmRevokeDevice = async () => {
    if (!revokeTarget) return;
    await api.post(`/api/devices/${revokeTarget.id}/revoke`);
    flashNotice(`Revoked device ${revokeTarget.device_name}.`);
    setRevokeTarget(null);
    load();
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={load} className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-rose-700 hover:bg-rose-100 text-[11px] font-bold">
            Retry
          </button>
        </div>
      )}
      {notice && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {/* Advisor Accounts */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-800">Advisor Accounts</h3>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold rounded-lg"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Add Advisor
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Full Name</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Username</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Role</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Status</th>
                <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => {
                const isSelf = u.id === currentUser?.id;
                return (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                      {u.full_name}
                      {isSelf && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold">
                          You
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">@{u.username}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {u.role === 'STAFF' ? 'ADVISOR' : u.role}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                        u.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                      }`}>
                        {u.is_active ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setResetTarget(u);
                          setNewPassword('');
                          setResetError('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold"
                      >
                        <KeyRound className="w-3 h-3" />
                        Reset Password
                      </button>
                      {!isSelf ? (
                        <button
                          type="button"
                          onClick={() => toggleActive(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold"
                        >
                          {u.is_active ? 'Disable' : 'Enable'}
                        </button>
                      ) : (
                        <span className="inline-flex items-center px-2 py-1 text-[11px] text-slate-400 font-medium">
                          Protected
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Paired Android Devices */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-indigo-800" />
          <h3 className="text-sm font-semibold text-slate-800">Paired Android Devices</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Advisor</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Device Name</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Model</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Connection</th>
                <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {devices.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-semibold whitespace-nowrap">{d.full_name} (@{d.username})</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">{d.device_name}</td>
                  <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{d.device_model || '-'}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                      d.is_online ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                    }`}>
                      {d.is_active ? (d.is_online ? 'Online' : 'Offline') : 'Revoked'}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    {d.is_active && (
                      <button
                        type="button"
                        onClick={() => setRevokeTarget(d)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold"
                      >
                        <ShieldOff className="w-3 h-3" />
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {devices.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    No Android devices paired yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Advisor Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white rounded-2xl w-full max-w-md p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Create Advisor Account</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label htmlFor="adv-fullname" className="block text-xs font-semibold text-slate-600 mb-1">Full Name *</label>
              <input
                id="adv-fullname"
                name="full_name"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="adv-username" className="block text-xs font-semibold text-slate-600 mb-1">Username *</label>
              <input
                id="adv-username"
                name="username"
                required
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="adv-password" className="block text-xs font-semibold text-slate-600 mb-1">Password * (min 6 chars)</label>
              <input
                id="adv-password"
                name="password"
                type="password"
                required
                minLength={6}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs font-semibold bg-indigo-950 hover:bg-indigo-900 text-white rounded-lg">
                Create Account
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={handleResetSubmit} className="bg-white rounded-2xl w-full max-w-sm p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Reset Password</h3>
              <button type="button" onClick={() => setResetTarget(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Set a new password for <strong>{resetTarget.full_name}</strong> (@{resetTarget.username}).
            </p>
            {resetError && (
              <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{resetError}</div>
            )}
            <input
              id="reset-pw-input"
              name="new_password"
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 6 characters)"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setResetTarget(null)} className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">
                Cancel
              </button>
              <button type="submit" className="px-3.5 py-1.5 text-xs font-semibold bg-indigo-950 hover:bg-indigo-900 text-white rounded-lg">
                Update Password
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Revoke Device Confirm Modal */}
      {revokeTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm p-5 space-y-3 shadow-2xl">
            <h3 className="text-sm font-bold text-slate-900">Revoke Android Device?</h3>
            <p className="text-xs text-slate-600">
              Disconnect <strong>{revokeTarget.device_name}</strong> ({revokeTarget.full_name}) from MO CRM? The advisor will need to sign in again on the phone app.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setRevokeTarget(null)} className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">
                Cancel
              </button>
              <button type="button" onClick={confirmRevokeDevice} className="px-3.5 py-1.5 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded-lg">
                Revoke Device
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
