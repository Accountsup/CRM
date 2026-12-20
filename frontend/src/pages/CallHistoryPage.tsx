import React, { useEffect, useState } from 'react';
import { Phone, UserPlus, X, Download, MessageCircle } from 'lucide-react';
import { api, getApiBaseUrl } from '../services/api';
import { CallHistoryItem, DiallerTarget } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { sendWhatsAppSmart } from '../components/ContactDetailDrawer';

interface Props {
  onCallLead?: (target: DiallerTarget) => void;
  onOpenContact?: (leadId: number) => void;
}

function formatDuration(totalSeconds?: number): string {
  const s = Math.max(0, Math.floor(totalSeconds || 0));
  const hrs = String(Math.floor(s / 3600)).padStart(2, '0');
  const mins = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const secs = String(s % 60).padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

export const CallHistoryPage: React.FC<Props> = ({ onCallLead, onOpenContact }) => {
  const { token } = useAuth();
  const [calls, setCalls] = useState<CallHistoryItem[]>([]);
  const [saveTarget, setSaveTarget] = useState<CallHistoryItem | null>(null);
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactCompany, setContactCompany] = useState('');
  const [saveNotice, setSaveNotice] = useState('');
  const [saving, setSaving] = useState(false);

  const load = () => {
    api.get('/api/calls/history?limit=100').then((res) => setCalls(res.data));
  };

  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, []);

  const openSaveModal = (c: CallHistoryItem) => {
    setSaveTarget(c);
    setContactName('');
    setContactEmail('');
    setContactCompany('');
    setSaveNotice('');
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saveTarget || !contactName.trim()) return;
    setSaving(true);
    setSaveNotice('');
    try {
      if (saveTarget.lead_id) {
        await api.patch(`/api/leads/${saveTarget.lead_id}`, {
          customer_name: contactName.trim(),
          email: contactEmail.trim() || null,
          city: contactCompany.trim() || null,
        });
      } else {
        await api.post('/api/leads', {
          customer_name: contactName.trim(),
          mobile_number: saveTarget.phone_number,
          email: contactEmail.trim() || null,
          city: contactCompany.trim() || null,
          lead_source: 'Dialed Numbers',
        });
      }
      const bridge = (window as any).AndroidBridge;
      if (bridge && typeof bridge.saveContact === 'function') {
        const nativeSaved = bridge.saveContact(contactName.trim(), saveTarget.phone_number);
        setSaveNotice(
          nativeSaved
            ? 'Saved to MO CRM and Android Phone Contacts.'
            : 'Saved to MO CRM. (Android Contacts permission not granted; phone save skipped.)'
        );
      } else {
        setSaveNotice(
          'Saved to MO CRM Contact List. Browsers cannot silently write to device contacts—use Download vCard if you want to import it to your phone.'
        );
      }
      load();
    } finally {
      setSaving(false);
    }
  };

  const downloadVCard = () => {
    if (!saveTarget || !contactName.trim()) return;
    const vcf = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN:${contactName.trim()}`,
      `TEL;TYPE=CELL:${saveTarget.phone_number}`,
      contactEmail.trim() ? `EMAIL:${contactEmail.trim()}` : '',
      contactCompany.trim() ? `ORG:${contactCompany.trim()}` : '',
      'END:VCARD',
    ]
      .filter(Boolean)
      .join('\n');
    const blob = new Blob([vcf], { type: 'text/vcard;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${contactName.trim().replace(/\s+/g, '_')}.vcf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const recBadge = (status?: string) => {
    switch (status) {
      case 'Uploaded':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'Processing':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'Failed':
        return 'bg-rose-50 text-rose-700 border-rose-200';
      default:
        return 'bg-slate-100 text-slate-500 border-slate-200';
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-800">Dialed Numbers & Call History</h3>
            <p className="text-[11px] text-slate-500">
              All outgoing, incoming, and unknown dialed numbers with live duration, disposition, and recordings.
            </p>
          </div>
          <button
            onClick={load}
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
          >
            Refresh
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Contact / Number</th>
                <th className="px-4 py-2.5 font-semibold">Call Status</th>
                <th className="px-4 py-2.5 font-semibold">Duration</th>
                <th className="px-4 py-2.5 font-semibold">Disposition</th>
                <th className="px-4 py-2.5 font-semibold">Remarks</th>
                <th className="px-4 py-2.5 font-semibold">Recording</th>
                <th className="px-4 py-2.5 font-semibold">Date & Time</th>
                <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {calls.map((c) => {
                const isUnknown = !c.customer_name || c.customer_name.startsWith('Unknown (');
                return (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td
                      onClick={() => c.lead_id && onOpenContact?.(c.lead_id)}
                      className={`px-4 py-2.5 ${c.lead_id ? 'cursor-pointer group' : ''}`}
                      title="Click to view full details, schedule callback & send WhatsApp"
                    >
                      <div className="font-semibold text-indigo-950 group-hover:text-indigo-600 underline decoration-dotted">
                        {isUnknown ? (
                          <span className="text-amber-700">Unknown Number</span>
                        ) : (
                          c.customer_name
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-indigo-700 underline decoration-dotted">{c.phone_number}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-medium">
                        {c.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-700">
                      {formatDuration(c.duration_seconds)}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-emerald-700">{c.outcome || '-'}</td>
                    <td className="px-4 py-2.5 text-slate-600 max-w-[180px] truncate">{c.remarks || '-'}</td>
                    <td className="px-4 py-2.5 space-y-1">
                      <span className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-semibold ${recBadge(c.recording_status)}`}>
                        {c.recording_status || 'Not Available'}
                      </span>
                      {c.has_recording && (
                        <div>
                          <audio
                            controls
                            className="h-7 w-44"
                            src={`${getApiBaseUrl()}/api/calls/${c.id}/recording?token=${encodeURIComponent(token || '')}`}
                          />
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">
                      {new Date(c.requested_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                      {isUnknown && (
                        <button
                          onClick={() => openSaveModal(c)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold"
                        >
                          <UserPlus className="w-3 h-3" />
                          + SAVE CONTACT
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          const name = isUnknown ? "Sir/Ma'am" : c.customer_name;
                          const via = await sendWhatsAppSmart(
                            c.phone_number,
                            `Hello ${name}, greetings from Motilal Oswal!`,
                            c.lead_id
                          );
                          if (via === 'phone') {
                            alert('WhatsApp opened on your Android phone!');
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-green-50 hover:bg-green-100 text-green-700 border border-green-200 text-[11px] font-semibold"
                        title="Send WhatsApp (Phone first, browser fallback)"
                      >
                        <MessageCircle className="w-3 h-3" />
                        WA
                      </button>
                      {onCallLead && (
                        <button
                          onClick={() =>
                            onCallLead({
                              leadId: c.lead_id,
                              customerName: c.customer_name,
                              phoneNumber: c.phone_number,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                        >
                          <Phone className="w-3 h-3" />
                          Call
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {calls.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    No dialed numbers yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Save Unknown Number Modal */}
      {saveTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-indigo-950 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="text-sm font-bold">Save Contact</div>
              <button onClick={() => setSaveTarget(null)} className="p-1 rounded hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveContact} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
                <input
                  type="text"
                  readOnly
                  value={saveTarget.phone_number}
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-100 border border-slate-200 rounded-lg text-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Contact Name <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Enter full name"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Email (Optional)</label>
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="name@email.com"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Company / City</label>
                  <input
                    type="text"
                    value={contactCompany}
                    onChange={(e) => setContactCompany(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {saveNotice && (
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 space-y-2">
                  <div>{saveNotice}</div>
                  {!(window as any).AndroidBridge && (
                    <button
                      type="button"
                      onClick={downloadVCard}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-emerald-300 text-emerald-800 font-semibold"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download vCard (.vcf)
                    </button>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSaveTarget(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold rounded-lg disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Contact'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
