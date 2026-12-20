import React, { useEffect, useState, useCallback } from 'react';
import { Phone, MessageCircle, X, Send, Clock, Save } from 'lucide-react';
import { api } from '../services/api';
import { DiallerTarget } from '../types';

interface Props {
  leadId: number | null;
  onClose: () => void;
  onCallLead: (target: DiallerTarget) => void;
  onUpdated?: () => void;
}

export async function sendWhatsAppSmart(
  phoneNumber: string,
  message: string,
  leadId?: number | null
): Promise<'phone' | 'browser'> {
  const digits = phoneNumber.replace(/\D/g, '');
  const formatted = digits.length === 10 ? `91${digits}` : digits;
  try {
    const res = await api.post('/api/calls/whatsapp', {
      lead_id: leadId || null,
      phone_number: phoneNumber,
      message,
    });
    if (res.data?.status === 'sent_to_phone') {
      return 'phone';
    }
  } catch {
    // Fallback to browser WhatsApp if backend/device unavailable
  }
  window.open(
    `https://wa.me/${formatted}?text=${encodeURIComponent(message)}`,
    '_blank',
    'noreferrer'
  );
  return 'browser';
}

export const ContactDetailDrawer: React.FC<Props> = ({
  leadId,
  onClose,
  onCallLead,
  onUpdated,
}) => {
  const [detailData, setDetailData] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);

  const [editName, setEditName] = useState('');
  const [editAltMobile, setEditAltMobile] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editProduct, setEditProduct] = useState('');

  const [cbDate, setCbDate] = useState('');
  const [cbTime, setCbTime] = useState('');
  const [cbReason, setCbReason] = useState('');
  const [cbSaving, setCbSaving] = useState(false);

  const [waMessage, setWaMessage] = useState('');
  const [waStatus, setWaStatus] = useState('');
  const [noteText, setNoteText] = useState('');

  const loadDetail = useCallback(async (id: number) => {
    setLoading(true);
    setWaStatus('');
    try {
      const res = await api.get(`/api/leads/${id}`);
      setDetailData(res.data);
      setEditName(res.data.lead.customer_name || '');
      setEditAltMobile(res.data.lead.alternate_mobile || '');
      setEditCity(res.data.lead.city || '');
      setEditProduct(res.data.lead.product_interest || '');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (leadId) {
      loadDetail(leadId);
    } else {
      setDetailData(null);
    }
  }, [leadId, loadDetail]);

  if (!leadId) return null;

  const setQuickCallback = (preset: '1h' | 'tomorrow' | '2days') => {
    const d = new Date();
    if (preset === '1h') d.setHours(d.getHours() + 1);
    else if (preset === 'tomorrow') {
      d.setDate(d.getDate() + 1);
      d.setHours(11, 0, 0, 0);
    } else {
      d.setDate(d.getDate() + 2);
      d.setHours(11, 0, 0, 0);
    }
    setCbDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    setCbTime(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  };

  const handleSaveDetails = async () => {
    if (!detailData?.lead?.id || !editName.trim()) return;
    await api.patch(`/api/leads/${detailData.lead.id}`, {
      customer_name: editName.trim(),
      alternate_mobile: editAltMobile.trim() || null,
      city: editCity.trim() || null,
      product_interest: editProduct.trim() || null,
    });
    await loadDetail(detailData.lead.id);
    onUpdated?.();
  };

  const handleScheduleCallback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailData?.lead || !cbDate) return;
    setCbSaving(true);
    try {
      await api.post('/api/followups', {
        lead_id: detailData.lead.id,
        followup_date: cbDate,
        followup_time: cbTime || null,
        followup_type: 'Phone Call',
        remarks: cbReason.trim() || 'Scheduled Callback',
      });
      setCbDate('');
      setCbTime('');
      setCbReason('');
      await loadDetail(detailData.lead.id);
      onUpdated?.();
    } finally {
      setCbSaving(false);
    }
  };

  const handleSendWA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailData?.lead || !waMessage.trim()) return;
    const msg = waMessage.trim();
    const via = await sendWhatsAppSmart(detailData.lead.mobile_number, msg, detailData.lead.id);
    setWaStatus(
      via === 'phone'
        ? 'Sent to your Android phone WhatsApp!'
        : 'Phone offline — opened WhatsApp in browser.'
    );
    setWaMessage('');
    await loadDetail(detailData.lead.id);
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailData?.lead || !noteText.trim()) return;
    await api.post(`/api/leads/${detailData.lead.id}/remarks`, { remark: noteText.trim() });
    setNoteText('');
    await loadDetail(detailData.lead.id);
  };

  const lead = detailData?.lead;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 flex justify-end">
      <div className="w-full max-w-lg bg-white h-full shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-900 text-white px-5 py-4 flex items-center justify-between shrink-0">
          <div className="min-w-0 pr-3">
            <div className="text-[10px] uppercase tracking-wider text-indigo-300 font-semibold">
              Contact Profile
            </div>
            <h3 className="text-base font-bold truncate">
              {lead?.customer_name || 'Loading...'}
            </h3>
            {lead && (
              <div className="text-xs text-indigo-200 font-mono">
                {lead.mobile_number} • {lead.lead_source}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {lead && (
              <button
                onClick={() =>
                  onCallLead({
                    leadId: lead.id,
                    customerName: lead.customer_name,
                    phoneNumber: lead.mobile_number,
                  })
                }
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-semibold text-white"
              >
                <Phone className="w-3.5 h-3.5" />
                Call
              </button>
            )}
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {loading || !lead ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading contact details...</div>
        ) : (
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {/* Editable Contact Details */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
              <div className="text-xs font-bold text-slate-700 uppercase">Contact Details</div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Full Name"
                  className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                />
                <input
                  type="text"
                  value={editCity}
                  onChange={(e) => setEditCity(e.target.value)}
                  placeholder="City"
                  className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={editAltMobile}
                  onChange={(e) => setEditAltMobile(e.target.value)}
                  placeholder="Alternate / 2nd Mobile Number"
                  className="flex-1 text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                />
                {editAltMobile.trim().length >= 7 && (
                  <button
                    type="button"
                    onClick={() =>
                      onCallLead({
                        leadId: lead.id,
                        customerName: lead.customer_name,
                        phoneNumber: editAltMobile.trim(),
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                  >
                    <Phone className="w-3 h-3" />
                    Call 2nd
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={editProduct}
                  onChange={(e) => setEditProduct(e.target.value)}
                  placeholder="Product Interest (e.g., Demat, PMS, MF)"
                  className="flex-1 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                />
                <button
                  onClick={handleSaveDetails}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-950 text-white text-xs font-semibold hover:bg-indigo-900"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save
                </button>
              </div>
            </div>

            {/* Digital Callback Scheduler */}
            <form onSubmit={handleScheduleCallback} className="border border-purple-200 rounded-xl overflow-hidden bg-purple-50/50 shadow-sm">
              <div className="bg-gradient-to-r from-fuchsia-600 to-purple-600 text-white px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="text-xs font-bold flex items-center gap-1.5">
                  <Clock className="w-4 h-4" />
                  Callback Date &amp; Time
                </span>
                <div className="flex gap-1">
                  {([['1h', '+1 Hr'], ['tomorrow', 'Tomorrow'], ['2days', '+2 Days']] as const).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setQuickCallback(k)}
                      className="text-[10px] px-2 py-0.5 rounded-full bg-white/20 hover:bg-white/30 font-semibold"
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="p-3.5 space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="bg-white border border-purple-200 rounded-xl px-3 py-2">
                    <label className="block text-[10px] font-bold text-purple-700 uppercase mb-0.5">Callback Date *</label>
                    <input
                      type="date"
                      required
                      value={cbDate}
                      onChange={(e) => setCbDate(e.target.value)}
                      className="w-full text-sm font-mono font-semibold text-slate-900 bg-transparent focus:outline-none"
                    />
                  </div>
                  <div className="bg-white border border-purple-200 rounded-xl px-3 py-2">
                    <label className="block text-[10px] font-bold text-purple-700 uppercase mb-0.5">Callback Time *</label>
                    <input
                      type="time"
                      required
                      value={cbTime}
                      onChange={(e) => setCbTime(e.target.value)}
                      className="w-full text-sm font-mono font-semibold text-slate-900 bg-transparent focus:outline-none"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {['Call back later', 'Discuss Demat opening', 'Share brochure', 'Confirm meeting'].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setCbReason(r)}
                      className="text-[10px] px-2.5 py-0.5 rounded-full bg-white border border-purple-200 text-purple-800 hover:bg-purple-100 font-medium"
                    >
                      {r}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={cbReason}
                  onChange={(e) => setCbReason(e.target.value)}
                  placeholder="Callback reason..."
                  className="w-full text-xs border border-purple-200 rounded-xl px-3 py-2 bg-white"
                />
                <button
                  type="submit"
                  disabled={cbSaving}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-fuchsia-600 to-purple-600 hover:from-fuchsia-500 hover:to-purple-500 text-white text-xs font-bold shadow-md disabled:opacity-50"
                >
                  {cbSaving ? 'Scheduling...' : 'Schedule Callback'}
                </button>
              </div>
            </form>

            {/* Phone-First WhatsApp Chat & Quick Send */}
            <div className="border border-emerald-200 rounded-xl overflow-hidden">
              <div className="bg-emerald-700 text-white px-3.5 py-2 flex items-center justify-between">
                <span className="text-xs font-bold flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp (Phone First → Browser Fallback)
                </span>
              </div>
              <div className="bg-emerald-50/40 p-3 max-h-40 overflow-y-auto space-y-2">
                {(detailData?.remarks || []).filter((r: any) => r.remark?.startsWith('[WA]')).length === 0 ? (
                  <div className="text-[11px] text-slate-400 text-center py-2">
                    No WhatsApp messages logged yet.
                  </div>
                ) : (
                  (detailData?.remarks || [])
                    .filter((r: any) => r.remark?.startsWith('[WA]'))
                    .map((r: any) => (
                      <div key={r.id} className="ml-auto max-w-[85%] bg-emerald-100 border border-emerald-200 rounded-xl px-3 py-2 text-xs text-slate-800">
                        <div>{r.remark.replace(/^\[WA\]\s*/, '')}</div>
                        <div className="text-[10px] text-emerald-700 mt-0.5 text-right">
                          {new Date(r.created_at).toLocaleString()}
                        </div>
                      </div>
                    ))
                )}
              </div>
              <div className="p-2.5 bg-white border-t border-emerald-100 space-y-2">
                {waStatus && (
                  <div className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1">
                    {waStatus}
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {[
                    `Hello ${lead.customer_name || ''}, greetings from Motilal Oswal!`,
                    'Sharing Demat & Trading account opening details with you.',
                    'Following up on our call regarding investment opportunities.',
                  ].map((tpl, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setWaMessage(tpl)}
                      className="text-[10px] px-2 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200"
                    >
                      {tpl.slice(0, 32)}...
                    </button>
                  ))}
                </div>
                <form onSubmit={handleSendWA} className="flex gap-1.5">
                  <input
                    type="text"
                    value={waMessage}
                    onChange={(e) => setWaMessage(e.target.value)}
                    placeholder="Type WhatsApp message..."
                    className="flex-1 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send
                  </button>
                </form>
              </div>
            </div>

            {/* Last Call History */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                Last Call History ({detailData?.calls?.length || 0})
              </div>
              <div className="divide-y divide-slate-100 max-h-44 overflow-y-auto">
                {(detailData?.calls || []).length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-400">No calls made yet.</div>
                ) : (
                  (detailData?.calls || []).map((c: any) => (
                    <div key={c.id} className="px-3.5 py-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-emerald-700">{c.outcome || c.status}</span>
                        <span className="text-[10px] text-slate-400">
                          {new Date(c.requested_at).toLocaleString()}
                        </span>
                      </div>
                      {c.remarks && <div className="text-slate-600 mt-0.5">{c.remarks}</div>}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Notes & Remarks */}
            <div className="border border-slate-200 rounded-xl p-3.5 space-y-2.5">
              <div className="text-xs font-bold text-slate-700">Notes &amp; Remarks</div>
              <form onSubmit={handleAddNote} className="flex gap-1.5">
                <input
                  type="text"
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Add internal note..."
                  className="flex-1 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold"
                >
                  Add
                </button>
              </form>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {(detailData?.remarks || [])
                  .filter((r: any) => !r.remark?.startsWith('[WA]'))
                  .map((r: any) => (
                    <div key={r.id} className="text-xs bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-100">
                      <div className="text-slate-800">{r.remark}</div>
                      <div className="text-[10px] text-slate-400">{new Date(r.created_at).toLocaleString()}</div>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
