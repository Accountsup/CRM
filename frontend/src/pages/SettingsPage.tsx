import React, { useEffect, useState } from 'react';
import { Database, Download, ShieldCheck } from 'lucide-react';
import { api } from '../services/api';
import { useAdvisorUi } from '../contexts/AdvisorUiContext';
import { formatDateTime } from '../utils/format';

const ADVISOR_UI_LABELS: { key: string; label: string; desc: string }[] = [
  { key: 'show_leads', label: 'Show My Leads Menu', desc: 'Allow advisors to see assigned leads.' },
  { key: 'show_contacts', label: 'Show Contact List Menu', desc: 'Allow advisors to see synced phone contacts.' },
  { key: 'show_dialed', label: 'Show Dialed Numbers Menu', desc: 'Allow advisors to see call history.' },
  { key: 'show_followups', label: 'Show Follow-ups Menu', desc: 'Allow advisors to see scheduled callbacks.' },
  { key: 'show_account_opened', label: 'Show Account Opened Menu', desc: 'Allow advisors to see opened accounts.' },
  { key: 'show_filters', label: 'Show Search & Filter Bar', desc: 'Allow advisors to search and filter tables.' },
  { key: 'mask_numbers', label: 'Mask Mobile Numbers', desc: 'Hide full numbers as XXXXXX1234 for advisors (Call button still works).' },
  { key: 'allow_add_lead', label: 'Allow Adding New Leads', desc: 'Show Add Lead button to advisors.' },
  { key: 'allow_whatsapp', label: 'Show WhatsApp Buttons', desc: 'Allow advisors to use WhatsApp quick send.' },
  { key: 'allow_direct_dial', label: 'Allow Direct Dialing', desc: 'Allow dialing unknown numbers from keypad.' },
  { key: 'allow_export', label: 'Allow CSV Export', desc: 'Allow advisors to export leads to CSV.' },
  { key: 'allow_delete', label: 'Allow Deleting Leads', desc: 'Allow advisors to delete lead records.' },
];

export const SettingsPage: React.FC = () => {
  const { refreshUiConfig } = useAdvisorUi();
  const [backups, setBackups] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [advisorUi, setAdvisorUi] = useState<Record<string, boolean>>({});
  const [savingUi, setSavingUi] = useState(false);
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [backupNotice, setBackupNotice] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    setError('');
    try {
      const [bRes, lRes, uRes] = await Promise.all([
        api.get('/api/settings/backups'),
        api.get('/api/settings/audit-logs?limit=50'),
        api.get('/api/settings/advisor-ui'),
      ]);
      setBackups(Array.isArray(bRes.data) ? bRes.data : []);
      setLogs(Array.isArray(lRes.data) ? lRes.data : (lRes.data?.logs || []));
      setAdvisorUi(uRes.data && typeof uRes.data === 'object' ? uRes.data : {});
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to load settings or audit logs.');
    }
  };

  const toggleUiPerm = async (key: string) => {
    const updated = { ...advisorUi, [key]: !advisorUi[key] };
    setAdvisorUi(updated);
    setSavingUi(true);
    try {
      await api.post('/api/settings/advisor-ui', updated);
      await refreshUiConfig();
    } finally {
      setSavingUi(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const downloadLiveBackup = async () => {
    setDownloadingBackup(true);
    setBackupNotice('');
    try {
      const res = await api.get('/api/settings/backup/download', { responseType: 'blob' });
      const blob = new Blob([res.data], { type: 'application/json' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mo_crm_backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      window.URL.revokeObjectURL(url);
      setBackupNotice('Live JSON backup downloaded safely to your computer.');
      load();
    } catch {
      setBackupNotice('Failed to download backup. Please try again.');
    } finally {
      setDownloadingBackup(false);
    }
  };

  const downloadSavedBackup = async (filename: string) => {
    const res = await api.get(`/api/settings/backups/${encodeURIComponent(filename)}`, { responseType: 'blob' });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    window.URL.revokeObjectURL(url);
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
      {/* Admin God Mode: Advisor Interface & Permissions */}
      <div className="bg-white rounded-xl border border-indigo-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-indigo-950 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-400" />
            <div>
              <h3 className="text-sm font-bold">Advisor Interface &amp; Permissions (Admin Control)</h3>
              <p className="text-[11px] text-indigo-200">Toggle what Advisors can see and do across MO CRM in real time.</p>
            </div>
          </div>
          {savingUi && <span className="text-[11px] text-emerald-300 font-semibold">Saving...</span>}
        </div>
        <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {ADVISOR_UI_LABELS.map((item) => {
            const on = Boolean(advisorUi[item.key]);
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => toggleUiPerm(item.key)}
                className={`text-left p-3 rounded-xl border transition flex items-start justify-between gap-2 ${
                  on ? 'bg-emerald-50/60 border-emerald-200' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div>
                  <div className="text-xs font-bold text-slate-900">{item.label}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{item.desc}</div>
                </div>
                <span
                  className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    on ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-700'
                  }`}
                >
                  {on ? 'ON' : 'OFF'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Database Backup (Streams Directly to Browser) */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-800">Database Backups</h3>
            <p className="text-xs text-slate-500">
              Downloads a complete live JSON snapshot of your PostgreSQL CRM data directly to your computer.
            </p>
          </div>
          <button
            type="button"
            disabled={downloadingBackup}
            onClick={downloadLiveBackup}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold rounded-lg disabled:opacity-50"
          >
            <Database className="w-3.5 h-3.5" />
            {downloadingBackup ? 'Preparing...' : 'Download Live Backup (JSON)'}
          </button>
        </div>
        {backupNotice && (
          <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
            {backupNotice}
          </div>
        )}
      </div>

      {backups.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 text-sm font-semibold text-slate-800">
            Server Snapshots
          </div>
          <div className="divide-y divide-slate-100">
            {backups.map((b) => (
              <div key={b.filename} className="px-4 py-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold text-slate-800">{b.filename}</div>
                  <div className="text-slate-400">
                    {(b.size_bytes / 1024).toFixed(1)} KB • {formatDateTime(b.created_at)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => downloadSavedBackup(b.filename)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 text-sm font-semibold text-slate-800">
          Recent Audit Logs
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2 font-semibold whitespace-nowrap">Action</th>
                <th className="px-4 py-2 font-semibold whitespace-nowrap">Entity</th>
                <th className="px-4 py-2 font-semibold whitespace-nowrap">Details</th>
                <th className="px-4 py-2 font-semibold whitespace-nowrap">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2 font-semibold text-indigo-900 whitespace-nowrap">{l.action}</td>
                  <td className="px-4 py-2 whitespace-nowrap">{l.entity_type} {l.entity_id ? `#${l.entity_id}` : ''}</td>
                  <td className="px-4 py-2 text-slate-600">{l.details || '-'}</td>
                  <td className="px-4 py-2 text-slate-500 whitespace-nowrap">{formatDateTime(l.created_at)}</td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                    No audit activity recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
