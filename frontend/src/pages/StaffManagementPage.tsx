import React, { useEffect, useState } from 'react';
import { UserPlus, Smartphone, ShieldOff, KeyRound } from 'lucide-react';
import { api } from '../services/api';
import { User } from '../types';

export const StaffManagementPage: React.FC = () => {
  const [users, setUsers] = useState<User[]>([]);
  const [devices, setDevices] = useState<any[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ username: '', full_name: '', password: '', phone: '', role: 'STAFF' });

  const load = async () => {
    const [uRes, dRes] = await Promise.all([api.get('/api/users'), api.get('/api/devices')]);
    setUsers(uRes.data);
    setDevices(dRes.data);
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/api/users', form);
    setShowAdd(false);
    setForm({ username: '', full_name: '', password: '', phone: '', role: 'STAFF' });
    load();
  };

  const toggleActive = async (u: User) => {
    await api.patch(`/api/users/${u.id}`, { is_active: !u.is_active });
    load();
  };

  const resetPassword = async (u: User) => {
    const np = prompt(`Enter new password for ${u.username} (min 6 chars):`);
    if (!np || np.length < 6) return;
    await api.post(`/api/users/${u.id}/reset-password`, { new_password: np });
    alert('Password reset successfully.');
  };

  const revokeDevice = async (deviceId: number) => {
    if (!confirm('Revoke this Android device?')) return;
    await api.post(`/api/devices/${deviceId}/revoke`);
    load();
  };

  return (
    <div className="space-y-6">
      {/* Staff Accounts */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-800">Advisor Accounts</h3>
          <button
            onClick={() => setShowAdd(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-navy-900 text-white text-xs font-semibold rounded-lg"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Add Advisor
          </button>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Full Name</th>
              <th className="px-4 py-2.5 font-semibold">Username</th>
              <th className="px-4 py-2.5 font-semibold">Role</th>
              <th className="px-4 py-2.5 font-semibold">Status</th>
              <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-2.5 font-semibold text-slate-900">{u.full_name}</td>
                <td className="px-4 py-2.5 text-slate-500">@{u.username}</td>
                <td className="px-4 py-2.5">{u.role === 'STAFF' ? 'ADVISOR' : u.role}</td>
                <td className="px-4 py-2.5">
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                    u.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                  }`}>
                    {u.is_active ? 'Active' : 'Disabled'}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-right space-x-2">
                  <button
                    onClick={() => resetPassword(u)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold"
                  >
                    <KeyRound className="w-3 h-3" />
                    Reset PW
                  </button>
                  <button
                    onClick={() => toggleActive(u)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold"
                  >
                    {u.is_active ? 'Disable' : 'Enable'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Paired Android Devices */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-navy-700" />
          <h3 className="text-sm font-semibold text-slate-800">Paired Android Devices</h3>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Advisor</th>
              <th className="px-4 py-2.5 font-semibold">Device Name</th>
              <th className="px-4 py-2.5 font-semibold">Model</th>
              <th className="px-4 py-2.5 font-semibold">Connection</th>
              <th className="px-4 py-2.5 font-semibold text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {devices.map((d) => (
              <tr key={d.id}>
                <td className="px-4 py-2.5 font-semibold">{d.full_name} (@{d.username})</td>
                <td className="px-4 py-2.5">{d.device_name}</td>
                <td className="px-4 py-2.5 text-slate-500">{d.device_model || '-'}</td>
                <td className="px-4 py-2.5">
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                    d.is_online ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                  }`}>
                    {d.is_active ? (d.is_online ? 'Online' : 'Offline') : 'Revoked'}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-right">
                  {d.is_active && (
                    <button
                      onClick={() => revokeDevice(d.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-50 text-rose-700 text-[11px] font-semibold"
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

      {/* Add Staff Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white rounded-xl w-full max-w-md p-5 space-y-3 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900">Create Advisor Account</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name *</label>
              <input
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Username *</label>
              <input
                required
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Password * (min 6 chars)</label>
              <input
                type="password"
                required
                minLength={6}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-1.5 text-xs font-semibold text-slate-600">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs font-semibold bg-navy-900 text-white rounded-lg">
                Create Account
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
