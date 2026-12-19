import React, { useEffect, useState } from 'react';
import { Database, Download } from 'lucide-react';
import { api, getApiBaseUrl } from '../services/api';

export const SettingsPage: React.FC = () => {
  const [backups, setBackups] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);

  const load = async () => {
    const [bRes, lRes] = await Promise.all([
      api.get('/api/settings/backups'),
      api.get('/api/settings/audit-logs?limit=50'),
    ]);
    setBackups(bRes.data);
    setLogs(lRes.data);
  };

  useEffect(() => {
    load();
  }, []);

  const createBackup = async () => {
    await api.post('/api/settings/backup');
    load();
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-800">Database Backups</h3>
          <p className="text-xs text-slate-500">Export and download a full snapshot of MO CRM data.</p>
        </div>
        <button
          onClick={createBackup}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-navy-900 text-white text-xs font-semibold rounded-lg"
        >
          <Database className="w-3.5 h-3.5" />
          Create Backup Now
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 text-sm font-semibold text-slate-800">
          Available Backups
        </div>
        <div className="divide-y divide-slate-100">
          {backups.map((b) => (
            <div key={b.filename} className="px-4 py-2.5 flex items-center justify-between text-xs">
              <div>
                <div className="font-semibold text-slate-800">{b.filename}</div>
                <div className="text-slate-400">{(b.size_bytes / 1024).toFixed(1)} KB • {new Date(b.created_at).toLocaleString()}</div>
              </div>
              <a
                href={`${getApiBaseUrl()}/api/settings/backups/${b.filename}`}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </a>
            </div>
          ))}
          {backups.length === 0 && (
            <div className="px-4 py-6 text-center text-xs text-slate-400">No backups created yet.</div>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 text-sm font-semibold text-slate-800">
          Recent Audit Logs
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="px-4 py-2 font-semibold">Action</th>
              <th className="px-4 py-2 font-semibold">Entity</th>
              <th className="px-4 py-2 font-semibold">Details</th>
              <th className="px-4 py-2 font-semibold">Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {logs.map((l) => (
              <tr key={l.id}>
                <td className="px-4 py-2 font-semibold text-navy-800">{l.action}</td>
                <td className="px-4 py-2">{l.entity_type} #{l.entity_id || '-'}</td>
                <td className="px-4 py-2 text-slate-600">{l.details || '-'}</td>
                <td className="px-4 py-2 text-slate-400">{new Date(l.created_at).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
