import React, { useState, useEffect, useRef } from 'react';
import { BellRing, Phone, PhoneOff, Clock, CheckCircle2, CalendarClock, AlertTriangle } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { formatPhone, formatTime12h, formatDuration } from '../utils/format';
import { CallbackDateTimePicker } from './CallbackDateTimePicker';
import { WhatsAppIcon } from './WhatsAppIcon';

export interface DueFollowUpItem {
  id: number;
  lead_id: number;
  customer_name: string;
  mobile_number: string;
  followup_date: string;
  followup_time: string;
  followup_type: string;
  remarks?: string | null;
}

interface Props {
  items: DueFollowUpItem[];
  onResolved: () => void;
}

const QUICK_OUTCOMES = [
  'Not Picked',
  'Interested',
  'Not Interested',
  'Follow-up Required',
  'Busy / Switched Off',
  'Not Reachable',
  'Call Cut',
  'Regular Client',
];

function playReminderChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.45);
    setTimeout(() => ctx.close().catch(() => {}), 600);
  } catch {
    // ignore autoplay restriction errors
  }
}

export const FollowUpReminderModal: React.FC<Props> = ({ items, onResolved }) => {
  const { user } = useAuth();
  const current = items[0] || null;

  const [remark, setRemark] = useState('');
  const [showReschedule, setShowReschedule] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleTime, setRescheduleTime] = useState('');
  const [slotConflict, setSlotConflict] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Embedded call support so advisor can call directly without skipping the overlay
  const [deviceOnline, setDeviceOnline] = useState(false);
  const [callRequestId, setCallRequestId] = useState<number | null>(null);
  const [callStatus, setCallStatus] = useState('');
  const [connectedAt, setConnectedAt] = useState<string | null>(null);
  const [endedAt, setEndedAt] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [callLoading, setCallLoading] = useState(false);
  const [callOutcome, setCallOutcome] = useState('');
  const [waNote, setWaNote] = useState('');
  const connectedAtRef = useRef<string | null>(null);
  connectedAtRef.current = connectedAt;
  const chimedIdRef = useRef<number | null>(null);

  // Lock page scrolling & block Escape key while mandatory reminder is visible
  useEffect(() => {
    if (!current) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const blockEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', blockEscape, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', blockEscape, true);
    };
  }, [current?.id]);

  // Reset form state when moving to the next due follow-up
  useEffect(() => {
    if (!current) return;
    setRemark('');
    setShowReschedule(false);
    setRescheduleDate('');
    setRescheduleTime('');
    setSlotConflict(null);
    setError('');
    setCallRequestId(null);
    setCallStatus('');
    setConnectedAt(null);
    setEndedAt(null);
    setElapsedSeconds(0);
    setCallOutcome('');
    setWaNote('');
    if (chimedIdRef.current !== current.id) {
      chimedIdRef.current = current.id;
      playReminderChime();
    }
  }, [current?.id]);

  // Check advisor Android online status
  useEffect(() => {
    if (!current || !user) return;
    let mounted = true;
    const check = async () => {
      try {
        const res = await api.get('/api/devices');
        const online = Array.isArray(res.data)
          ? res.data.some((d: any) => d.user_id === user.id && d.is_active && d.is_online)
          : false;
        if (mounted) setDeviceOnline(online);
      } catch {
        if (mounted) setDeviceOnline(false);
      }
    };
    check();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') check();
    }, 10000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [current?.id, user?.id]);

  // Poll active call initiated inside the reminder modal
  useEffect(() => {
    if (!callRequestId || endedAt || callStatus === 'Device Offline') return;
    const interval = setInterval(async () => {
      try {
        const res = await api.get(`/api/calls/${callRequestId}`);
        const c = res.data;
        setCallStatus(c.status);
        if (c.connected_at && !connectedAtRef.current) {
          setConnectedAt(c.connected_at);
        }
        if (c.status === 'Ended' || c.ended_at) {
          setEndedAt(c.ended_at || new Date().toISOString());
          if (typeof c.duration_seconds === 'number' && c.duration_seconds > 0) {
            setElapsedSeconds(c.duration_seconds);
          }
        }
      } catch {
        // ignore transient poll error
      }
    }, 1200);
    return () => clearInterval(interval);
  }, [callRequestId, endedAt, callStatus]);

  // Live timer when connected
  useEffect(() => {
    if (!connectedAt || endedAt) return;
    const tick = () => {
      const startMs = new Date(connectedAt).getTime();
      if (!isNaN(startMs)) {
        setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [connectedAt, endedAt]);

  if (!current) return null;

  const isCallActive = Boolean(callRequestId && !endedAt && callStatus !== 'Device Offline' && callStatus !== 'Ended');

  const handleCallNow = async () => {
    if (!deviceOnline) {
      setError('Your Android phone is offline. Call from your phone directly or reconnect the app, then enter your remark below.');
      return;
    }
    setError('');
    setCallLoading(true);
    setConnectedAt(null);
    setEndedAt(null);
    setElapsedSeconds(0);
    try {
      const res = await api.post('/api/calls/request', {
        lead_id: current.lead_id,
        phone_number: current.mobile_number,
      });
      setCallRequestId(res.data.id);
      setCallStatus(res.data.status || 'Requested');
      if (res.data.status === 'Device Offline') {
        setError('Phone went offline. Please reconnect the app or call manually.');
      } else {
        localStorage.setItem('mo_crm_active_call_id', String(res.data.id));
      }
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to initiate call.');
    } finally {
      setCallLoading(false);
    }
  };

  const handleEndCall = async () => {
    if (!callRequestId) return;
    setCallLoading(true);
    try {
      const res = await api.post(`/api/calls/${callRequestId}/end`);
      setCallStatus('Ended');
      setEndedAt(res.data.ended_at || new Date().toISOString());
      setElapsedSeconds(res.data.duration_seconds ?? elapsedSeconds);
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to end call.');
    } finally {
      setCallLoading(false);
    }
  };

  const handleWhatsApp = async () => {
    const displayName =
      current.customer_name && !current.customer_name.startsWith('Unknown (')
        ? current.customer_name
        : "Sir/Ma'am";
    const msg =
      remark.trim() || `Hello ${displayName}, following up on our scheduled call from Motilal Oswal.`;
    try {
      const res = await api.post('/api/calls/whatsapp', {
        lead_id: current.lead_id,
        phone_number: current.mobile_number,
        message: msg,
      });
      if (res.data?.status === 'sent_to_phone') {
        setWaNote('WhatsApp opened on your paired phone.');
        return;
      }
    } catch {
      // fall through
    }
    const digits = String(current.mobile_number || '').replace(/\D/g, '');
    if (digits.length >= 10) {
      const withCountry = digits.length === 10 ? `91${digits}` : digits;
      window.open(`https://wa.me/${withCountry}?text=${encodeURIComponent(msg)}`, '_blank', 'noreferrer');
    }
  };

  const setQuickReschedule = (preset: '1h' | 'tomorrow' | '2days') => {
    const d = new Date();
    if (preset === '1h') {
      d.setHours(d.getHours() + 1);
      // Round up to nearest 5 min
      const m = Math.ceil(d.getMinutes() / 5) * 5;
      if (m === 60) {
        d.setHours(d.getHours() + 1, 0, 0, 0);
      } else {
        d.setMinutes(m, 0, 0);
      }
    } else if (preset === 'tomorrow') {
      d.setDate(d.getDate() + 1);
      d.setHours(11, 0, 0, 0);
    } else {
      d.setDate(d.getDate() + 2);
      d.setHours(11, 0, 0, 0);
    }
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    setRescheduleDate(`${yyyy}-${mm}-${dd}`);
    setRescheduleTime(`${hh}:${min}`);
    setError('');
  };

  const submitResolution = async (withReschedule: boolean) => {
    const cleanRemark = remark.trim();
    if (cleanRemark.length < 3) {
      setError('Please enter your follow-up remark (at least 3 characters) before continuing.');
      return;
    }
    if (isCallActive) {
      setError('Please end the active call before saving and closing this reminder.');
      return;
    }
    if (callRequestId && !callOutcome) {
      setError('Please select a call outcome for the call you placed from this reminder.');
      return;
    }
    if (withReschedule) {
      if (!rescheduleDate || !rescheduleTime) {
        setError('Please select a new date and time to reschedule this follow-up.');
        return;
      }
      if (slotConflict) {
        setError(slotConflict);
        return;
      }
    }

    setError('');
    setSaving(true);
    try {
      await api.post(`/api/followups/${current.id}/complete-with-remark`, {
        remark: cleanRemark,
        ...(withReschedule
          ? {
              reschedule_date: rescheduleDate,
              reschedule_time: rescheduleTime,
              followup_type: current.followup_type || 'Phone Call',
            }
          : {}),
      });

      if (callRequestId && callOutcome) {
        try {
          await api.post(`/api/calls/${callRequestId}/outcome`, {
            outcome: callOutcome,
            remarks: cleanRemark,
            next_followup_date: withReschedule ? rescheduleDate : null,
          });
          localStorage.removeItem('mo_crm_active_call_id');
        } catch {
          // Follow-up remark is already saved; don't trap the user
        }
      }

      window.dispatchEvent(new CustomEvent('mo-crm:leads-updated'));
      onResolved();
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Could not save remark. Please check and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[9999] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="mandatory-followup-title"
    >
      <div className="w-full max-w-2xl bg-white rounded-3xl shadow-2xl border-2 border-amber-400 overflow-hidden my-auto">
        {/* Urgent Header (No Close / Skip button) */}
        <div className="bg-gradient-to-r from-rose-700 via-amber-600 to-indigo-950 text-white px-6 py-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/30 flex items-center justify-center shrink-0">
              <BellRing className="w-6 h-6 text-amber-200 animate-pulse" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] uppercase tracking-widest font-bold text-amber-200">
                Action Required • Cannot Skip
              </div>
              <h2 id="mandatory-followup-title" className="text-lg sm:text-xl font-bold truncate">
                Follow-up Call Due Now
              </h2>
            </div>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white text-rose-700 text-xs font-extrabold shadow">
              <Clock className="w-3.5 h-3.5" />
              {formatTime12h(current.followup_time)} IST
            </span>
            {items.length > 1 && (
              <span className="text-[11px] font-semibold text-amber-100">
                Reminder 1 of {items.length} due
              </span>
            )}
          </div>
        </div>

        <div className="p-5 sm:p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Client Info Card */}
          <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-500 uppercase tracking-wide">Client</div>
              <div className="text-lg font-bold text-slate-900 truncate">{current.customer_name}</div>
              <div className="text-sm font-mono font-semibold text-indigo-800 mt-0.5">
                {formatPhone(current.mobile_number)}
              </div>
              {current.remarks && (
                <div className="mt-2 inline-block px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">
                  Reason: {current.remarks}
                </div>
              )}
            </div>

            <div className="flex flex-col items-stretch sm:items-end gap-2 shrink-0">
              <div className="flex items-center gap-2">
                {isCallActive ? (
                  <button
                    type="button"
                    onClick={handleEndCall}
                    disabled={callLoading}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-md transition"
                  >
                    <PhoneOff className="w-4 h-4" />
                    End Call {connectedAt ? `(${formatDuration(elapsedSeconds)})` : ''}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleCallNow}
                    disabled={callLoading || !deviceOnline}
                    title={deviceOnline ? 'Dial client via your paired Android phone' : 'Android phone offline'}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-300 disabled:text-slate-600 text-white text-xs font-bold shadow-md transition"
                  >
                    <Phone className="w-4 h-4" />
                    Call Now
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleWhatsApp}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe57] text-white text-xs font-bold shadow-md transition"
                >
                  <WhatsAppIcon className="w-4 h-4" />
                  WhatsApp
                </button>
              </div>
              <div className="text-[11px] font-semibold flex items-center gap-1.5 justify-end">
                <span className={`w-2 h-2 rounded-full ${deviceOnline ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                <span className={deviceOnline ? 'text-emerald-700' : 'text-rose-600'}>
                  {isCallActive
                    ? connectedAt
                      ? `Connected • ${formatDuration(elapsedSeconds)}`
                      : 'Dialling / Ringing...'
                    : callRequestId && endedAt
                    ? `Call Ended • ${formatDuration(elapsedSeconds)}`
                    : deviceOnline
                    ? 'Android phone online'
                    : 'Android phone offline'}
                </span>
              </div>
              {waNote && <div className="text-[10px] text-emerald-700 font-medium">{waNote}</div>}
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Call outcome required only when a call was initiated from inside this reminder */}
          {callRequestId && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                Call Outcome <span className="text-rose-600">*</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {QUICK_OUTCOMES.map((o) => (
                  <button
                    key={o}
                    type="button"
                    onClick={() => {
                      setCallOutcome(o);
                      setError('');
                    }}
                    className={`px-2.5 py-2 rounded-xl text-[11px] font-semibold border transition text-center ${
                      callOutcome === o
                        ? 'bg-indigo-950 text-white border-indigo-950 shadow-sm'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-indigo-50'
                    }`}
                  >
                    {o}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Mandatory Remark Field */}
          <div className="space-y-1.5">
            <label htmlFor="mandatory-followup-remark" className="block text-xs font-bold text-slate-800 uppercase tracking-wide">
              Mandatory Follow-up Remark <span className="text-rose-600">*</span>
            </label>
            <textarea
              id="mandatory-followup-remark"
              name="mandatory_followup_remark"
              rows={3}
              value={remark}
              onChange={(e) => {
                setRemark(e.target.value);
                if (error) setError('');
              }}
              placeholder="Write what happened on this follow-up call (e.g., client asked to call tomorrow at 11 AM, not picked, interested in Demat)..."
              className="w-full px-3.5 py-2.5 text-sm border-2 border-slate-300 focus:border-indigo-600 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
              autoFocus
            />
            <div className="text-[11px] text-slate-500">
              You must enter a remark for this follow-up before returning to the CRM.
            </div>
          </div>

          {/* Optional Reschedule Panel */}
          {showReschedule && (
            <div className="rounded-2xl border border-purple-300 bg-purple-50/50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-900">
                  <CalendarClock className="w-4 h-4 text-purple-700" />
                  Pick Next Free Callback Slot
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setQuickReschedule('1h')}
                    className="text-[10px] px-2.5 py-1 rounded-full bg-purple-600 text-white hover:bg-purple-500 font-semibold"
                  >
                    +1 Hr
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickReschedule('tomorrow')}
                    className="text-[10px] px-2.5 py-1 rounded-full bg-purple-600 text-white hover:bg-purple-500 font-semibold"
                  >
                    Tomorrow 11 AM
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickReschedule('2days')}
                    className="text-[10px] px-2.5 py-1 rounded-full bg-purple-600 text-white hover:bg-purple-500 font-semibold"
                  >
                    +2 Days
                  </button>
                </div>
              </div>
              <CallbackDateTimePicker
                date={rescheduleDate}
                time={rescheduleTime}
                excludeFollowUpId={current.id}
                leadId={current.lead_id}
                onChange={(d, t) => {
                  setRescheduleDate(d);
                  setRescheduleTime(t);
                  if (error) setError('');
                }}
                onConflictChange={setSlotConflict}
              />
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            {!showReschedule ? (
              <>
                <button
                  type="button"
                  onClick={() => submitResolution(false)}
                  disabled={saving || remark.trim().length < 3 || isCallActive}
                  className="flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-indigo-950 hover:bg-indigo-900 disabled:bg-slate-300 disabled:text-slate-500 text-white text-sm font-bold shadow-lg transition"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {saving ? 'Saving...' : 'Save Remark & Complete'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowReschedule(true);
                    if (!rescheduleDate) setQuickReschedule('1h');
                  }}
                  disabled={saving}
                  className="sm:w-auto inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-sm font-bold shadow-md transition"
                >
                  <CalendarClock className="w-4 h-4" />
                  Add Remark &amp; Reschedule
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => submitResolution(true)}
                  disabled={saving || remark.trim().length < 3 || !rescheduleDate || !rescheduleTime || Boolean(slotConflict) || isCallActive}
                  className="flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:bg-slate-300 disabled:text-slate-500 text-white text-sm font-bold shadow-lg transition"
                >
                  <CalendarClock className="w-4 h-4" />
                  {saving ? 'Saving...' : 'Save Remark & Reschedule'}
                </button>
                <button
                  type="button"
                  onClick={() => submitResolution(false)}
                  disabled={saving || remark.trim().length < 3 || isCallActive}
                  className="sm:w-auto inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-indigo-950 hover:bg-indigo-900 disabled:bg-slate-300 disabled:text-slate-500 text-white text-xs font-bold transition"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Just Complete
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
