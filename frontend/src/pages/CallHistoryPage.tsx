import React, { useEffect, useState, useMemo } from 'react';
import { Phone, UserPlus, X, Download, Search, ChevronLeft, ChevronRight, ArrowUpRight, ArrowDownLeft, PhoneMissed, Play } from 'lucide-react';
import { WhatsAppIcon } from '../components/WhatsAppIcon';
import { RecordingPlayerModal } from '../components/RecordingPlayerModal';
import { api, getApiBaseUrl } from '../services/api';
import { CallHistoryItem, DiallerTarget } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { WhatsAppModal, WhatsAppTarget } from '../components/WhatsAppModal';
import { formatPhone, formatDateTime, formatDuration, getDispositionBadgeClass } from '../utils/format';

interface Props {
  onCallLead?: (target: DiallerTarget) => void;
  onOpenContact?: (leadId: number) => void;
}

export const CallHistoryPage: React.FC<Props> = ({ onCallLead, onOpenContact }) => {
  const { token, user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [calls, setCalls] = useState<CallHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [dispositionFilter, setDispositionFilter] = useState('All');
  const [recordingFilter, setRecordingFilter] = useState('All');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [saveTarget, setSaveTarget] = useState<CallHistoryItem | null>(null);
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactCompany, setContactCompany] = useState('');
  const [saveNotice, setSaveNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [waModalTarget, setWaModalTarget] = useState<WhatsAppTarget | null>(null);
  const [playerTarget, setPlayerTarget] = useState<{ url: string; downloadUrl: string; title: string; subtitle: string } | null>(null);

  const load = async () => {
    try {
      const res = await api.get('/api/calls/history?limit=300');
      setCalls(res.data || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const timer = setInterval(load, 30000);
    const onUpdated = () => load();
    window.addEventListener('mo-crm:leads-updated', onUpdated);
    return () => {
      clearInterval(timer);
      window.removeEventListener('mo-crm:leads-updated', onUpdated);
    };
  }, []);

  const uniqueDispositions = useMemo(() => {
    const s = new Set<string>();
    calls.forEach((c) => {
      if (c.outcome) s.add(c.outcome);
    });
    return Array.from(s).sort();
  }, [calls]);

  const filteredCalls = useMemo(() => {
    const q = search.trim().toLowerCase();
    return calls.filter((c) => {
      if (dispositionFilter !== 'All' && (c.outcome || 'None') !== dispositionFilter) return false;
      if (recordingFilter !== 'All' && (c.recording_status || 'Not Available') !== recordingFilter) return false;
      if (q) {
        const hay = `${c.customer_name || ''} ${c.phone_number || ''} ${c.outcome || ''} ${c.remarks || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [calls, search, dispositionFilter, recordingFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, dispositionFilter, recordingFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredCalls.length / pageSize));
  const paginatedCalls = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredCalls.slice(start, start + pageSize);
  }, [filteredCalls, page, pageSize]);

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
      {/* Filter Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              id="calls-search"
              name="calls_search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, number, remarks..."
              className="w-full pl-8 pr-7 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <select
            id="calls-disposition-filter"
            name="disposition_filter"
            value={dispositionFilter}
            onChange={(e) => setDispositionFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white text-slate-700"
          >
            <option value="All">All Dispositions</option>
            {uniqueDispositions.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
          <select
            id="calls-recording-filter"
            name="recording_filter"
            value={recordingFilter}
            onChange={(e) => setRecordingFilter(e.target.value)}
            className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white text-slate-700"
          >
            <option value="All">All Recordings</option>
            <option value="Uploaded">Uploaded</option>
            <option value="Processing">Processing</option>
            <option value="Failed">Failed</option>
            <option value="Not Available">Not Available</option>
          </select>
          <span className="text-[11px] text-slate-500 font-medium whitespace-nowrap">
            Showing {filteredCalls.length} of {calls.length}
          </span>
        </div>

        <button
          type="button"
          onClick={load}
          className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
        >
          Refresh
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Contact / Number</th>
                {isAdmin && <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Advisor</th>}
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Status</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Duration</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Disposition</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Remarks</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Recording</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Date &amp; Time</th>
                <th className="px-4 py-2.5 font-semibold text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    Loading dialed numbers...
                  </td>
                </tr>
              )}
              {!loading && paginatedCalls.map((c) => {
                const isUnknown = !c.customer_name || c.customer_name.startsWith('Unknown (');
                return (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td
                      onClick={() => c.lead_id && onOpenContact?.(c.lead_id)}
                      className={`px-4 py-2.5 whitespace-nowrap ${c.lead_id ? 'cursor-pointer group' : ''}`}
                      title="Click to view full details, schedule callback & send WhatsApp"
                    >
                      <div className="font-semibold text-indigo-950 group-hover:text-indigo-600 group-hover:underline">
                        {isUnknown ? (
                          <span className="text-amber-700">Unknown Number</span>
                        ) : (
                          c.customer_name
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-slate-600 group-hover:text-indigo-700">
                        {formatPhone(c.phone_number)}
                      </div>
                    </td>
                    {isAdmin && (
                      <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                        {(c as any).staff_name || '-'}
                      </td>
                    )}
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {(() => {
                        const st = (c.status || '').toLowerCase();
                        if (st.includes('missed')) {
                          return (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold whitespace-nowrap">
                              <PhoneMissed className="w-3 h-3" />
                              Missed
                            </span>
                          );
                        }
                        if (st.includes('incoming')) {
                          return (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold whitespace-nowrap">
                              <ArrowDownLeft className="w-3 h-3" />
                              Received
                            </span>
                          );
                        }
                        return (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200 text-[11px] font-semibold whitespace-nowrap">
                            <ArrowUpRight className="w-3 h-3" />
                            Dialed
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                      {formatDuration(c.duration_seconds)}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {c.outcome ? (
                        <span className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-semibold whitespace-nowrap ${getDispositionBadgeClass(c.outcome)}`}>
                          {c.outcome}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 max-w-[180px] truncate">{c.remarks || '-'}</td>
                    <td className="px-4 py-2.5 space-y-1 whitespace-nowrap">
                      <span
                        title={c.recording_error || undefined}
                        className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap ${recBadge(c.recording_status)}`}
                      >
                        {c.recording_status || 'Not Available'}
                      </span>
                      {c.has_recording && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const base = `${getApiBaseUrl()}/api/calls/${c.id}/recording?token=${encodeURIComponent(token || '')}`;
                              setPlayerTarget({
                                url: base,
                                downloadUrl: `${base}&download=1`,
                                title: !c.customer_name || c.customer_name.startsWith('Unknown (') ? 'Unknown Number' : c.customer_name,
                                subtitle: c.phone_number,
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-950 hover:bg-indigo-900 text-white text-[11px] font-semibold shadow-sm"
                            title="Play recording with sound waveform"
                          >
                            <Play className="w-3 h-3" />
                            Play
                          </button>
                          <a
                            href={`${getApiBaseUrl()}/api/calls/${c.id}/recording?token=${encodeURIComponent(token || '')}&download=1`}
                            className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600"
                            title="Download recording"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">
                      {formatDateTime(c.requested_at)}
                    </td>
                    <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                      {onCallLead && (
                        <button
                          type="button"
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
                      <button
                        type="button"
                        onClick={() =>
                          setWaModalTarget({
                            phoneNumber: c.phone_number,
                            customerName: c.customer_name,
                            leadId: c.lead_id,
                          })
                        }
                        className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#25D366] hover:bg-[#1ebe57] text-white shadow-sm transition"
                        title="Send WhatsApp (Phone first, browser fallback)"
                      >
                        <WhatsAppIcon className="w-4 h-4" />
                      </button>
                      {isUnknown && (
                        <button
                          type="button"
                          onClick={() => openSaveModal(c)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold"
                        >
                          <UserPlus className="w-3 h-3" />
                          Save Contact
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!loading && paginatedCalls.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    No dialed numbers match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {filteredCalls.length > 0 && (
          <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <span>Rows per page:</span>
              <select
                id="calls-page-size"
                name="calls_page_size"
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="border border-slate-300 rounded-lg px-2 py-1 bg-white text-xs"
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <span>Page {page} of {totalPages}</span>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40"
                aria-label="Next page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Save Unknown Number Modal */}
      {saveTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-indigo-950 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="text-sm font-bold">Save Contact</div>
              <button type="button" onClick={() => setSaveTarget(null)} className="p-1 rounded hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveContact} className="p-5 space-y-3">
              <div>
                <label htmlFor="save-phone" className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
                <input
                  id="save-phone"
                  name="phone_number"
                  type="text"
                  readOnly
                  value={formatPhone(saveTarget.phone_number)}
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-100 border border-slate-200 rounded-lg text-slate-700"
                />
              </div>
              <div>
                <label htmlFor="save-name" className="block text-xs font-semibold text-slate-700 mb-1">
                  Contact Name <span className="text-rose-600">*</span>
                </label>
                <input
                  id="save-name"
                  name="contact_name"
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
                  <label htmlFor="save-email" className="block text-xs font-semibold text-slate-700 mb-1">Email (Optional)</label>
                  <input
                    id="save-email"
                    name="contact_email"
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="name@email.com"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="save-company" className="block text-xs font-semibold text-slate-700 mb-1">Company / City</label>
                  <input
                    id="save-company"
                    name="contact_company"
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
      <WhatsAppModal target={waModalTarget} onClose={() => setWaModalTarget(null)} />
      <RecordingPlayerModal
        url={playerTarget?.url || null}
        downloadUrl={playerTarget?.downloadUrl || null}
        title={playerTarget?.title}
        subtitle={playerTarget?.subtitle}
        onClose={() => setPlayerTarget(null)}
      />
    </div>
  );
};
