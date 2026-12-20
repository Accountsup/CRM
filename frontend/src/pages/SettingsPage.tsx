import React, { useEffect, useState } from 'react';
import { Database, Download, ShieldCheck } from 'lucide-react';
import { api, getApiBaseUrl } from '../services/api';

const ADVISOR_UI_LABELS: { key: string; label: string; desc: string }[] = [
  { key: 'show_leads', label: 'Show My Leads Menu', desc: 'Allow advisors to see assigned leads.' },
  { key: 'show_contacts', label: 'Show Contact List Menu', desc: 'Allow advisors to see synced phone contacts.' },
  { key: 'show_dialed', label: 'Show Dialed Numbers Menu', desc: 'Allow advisors to see call history.' },
  { key: 'show_followups', label: 'Show Followups Menu', desc: 'Allow advisors to see scheduled callbacks.' },
  { key: 'show_account_opened', label: 'Show Account Opened Menu', desc: 'Allow advisors to see opened accounts.' },
  { key: 'show_filters', label: 'Show Search & Filter Bar', desc: 'Allow advisors to search and filter tables.' },
  { key: 'mask_numbers', label: 'Mask Mobile Numbers', desc: 'Hide full numbers as XXXXXX1234 for advisors (Call button still works).' },
  { key: 'allow_add_lead', label: 'Allow Adding New Leads', desc: 'Show Add Lead button to advisors.' },
  { key: 'allow_whatsapp', label: 'Show WhatsApp Buttons', desc: 'Allow advisors to use WhatsApp quick send.' },
  { key: 'allow_direct_dial', label: 'Allow Direct Dialling', desc: 'Allow dialling unknown numbers from keypad.' },
  { key: 'allow_export', label: 'Allow CSV Export', desc: 'Allow advisors to export leads to CSV.' },
  { key: 'allow_delete', label: 'Allow Deleting Leads', desc: 'Allow advisors to delete lead records.' },
];

export const SettingsPage: React.FC = () => {
  const [backups, setBackups] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [advisorUi, setAdvisorUi] = useState<Record<string, boolean>>({});
  const [savingUi, setSavingUi] = useState(false);

  const load = async () => {
    const [bRes, lRes, uRes] = await Promise.all([
      api.get('/api/settings/backups'),
      api.get('/api/settings/audit-logs?limit=50'),
      api.get('/api/settings/advisor-ui'),
    ]);
    setBackups(bRes.data);
    setLogs(lRes.data);
    setAdvisorUi(uRes.data || {});
  };

  const toggleUiPerm = async (key: string) => {
    const updated = { ...advisorUi, [key]: !advisorUi[key] };
    setAdvisorUi(updated);
    setSavingUi(true);
    try {
      await api.post('/api/settings/advisor-ui', updated);
    } finally {
      setSavingUi(false);
    }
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
      {/* Admin God Mode: Advisor Interface & Permissions */}
      <div className="bg-white rounded-xl border border-indigo-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-indigo-950 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-400" />
            <div>
              <h3 className="text-sm font-bold">Advisor Interface & Permissions (Admin Control)</h3>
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
