import React, { useState, useEffect, useCallback } from 'react';
import { Phone, PhoneOff, ChevronDown, ChevronUp, Delete, CheckCircle2, History, Clock } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { DiallerTarget, CallHistoryItem } from '../types';

interface Props {
  target: DiallerTarget | null;
  onClearTarget: () => void;
}

const DISPOSITIONS = [
  'Interested',
  'Not Interested',
  'Call Back',
  'No Response',
  'Busy',
  'Switched Off',
  'Wrong Number',
  'Meeting Scheduled',
  'Converted',
  'Other',
];

function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = String(Math.floor(s / 3600)).padStart(2, '0');
  const mins = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const secs = String(s % 60).padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

export const FloatingDialler: React.FC<Props> = ({ target, onClearTarget }) => {
  const { user } = useAuth();
  const [minimized, setMinimized] = useState(false);
  const [phone, setPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [leadId, setLeadId] = useState<number | null>(null);
  const [callRequestId, setCallRequestId] = useState<number | null>(null);
  const [callStatus, setCallStatus] = useState<string>('Ready');
  const [connectedAt, setConnectedAt] = useState<string | null>(null);
  const [endedAt, setEndedAt] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [callDateTime, setCallDateTime] = useState<string>('');
  const [statusText, setStatusText] = useState<string>('Ready');
  const [deviceOnline, setDeviceOnline] = useState<boolean>(false);

  // Disposition state
  const [outcome, setOutcome] = useState<string>('');
  const [remarks, setRemarks] = useState('');
  const [nextFollowupDate, setNextFollowupDate] = useState('');
  const [nextFollowupTime, setNextFollowupTime] = useState('');
  const [showDisposition, setShowDisposition] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveCity, setSaveCity] = useState('');
  const [dispositionError, setDispositionError] = useState('');

  const [showHistory, setShowHistory] = useState(false);
  const [recentCalls, setRecentCalls] = useState<CallHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);

  const isCallActive = Boolean(callRequestId && !endedAt && callStatus !== 'Device Offline' && callStatus !== 'Ended');

  const checkDeviceStatus = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.get('/api/devices');
      const online = Array.isArray(res.data)
        ? res.data.some((d: any) => d.user_id === user.id && d.is_active && d.is_online)
        : false;
      setDeviceOnline(online);
    } catch {
      setDeviceOnline(false);
    }
  }, [user]);

  useEffect(() => {
    checkDeviceStatus();
    const timer = setInterval(checkDeviceStatus, 10000);
    return () => clearInterval(timer);
  }, [checkDeviceStatus]);

  // Restore any pending disposition or active call across browser refresh
  useEffect(() => {
    if (!user) return;
    const savedActiveId = localStorage.getItem('mo_crm_active_call_id');
    if (savedActiveId) {
      api.get(`/api/calls/${savedActiveId}`).then((res) => {
        const c = res.data;
        if (!c.has_disposition) {
          setCallRequestId(c.id);
          setLeadId(c.lead_id);
          setCustomerName(c.customer_name || '');
          setPhone(c.phone_number || '');
          setCallStatus(c.status);
          setConnectedAt(c.connected_at || null);
          setEndedAt(c.ended_at || null);
          setElapsedSeconds(c.duration_seconds || 0);
          setCallDateTime(c.requested_at || '');
          if (c.status === 'Ended') {
            setShowDisposition(true);
          }
        } else {
          localStorage.removeItem('mo_crm_active_call_id');
        }
      }).catch(() => {
        localStorage.removeItem('mo_crm_active_call_id');
      });
    } else {
      api.get('/api/calls/pending-disposition').then((res) => {
        const p = res.data?.pending;
        if (p) {
          setCallRequestId(p.id);
          setLeadId(p.lead_id);
          setCustomerName(p.customer_name || '');
          setPhone(p.phone_number || '');
          setCallStatus('Ended');
          setEndedAt(p.ended_at || new Date().toISOString());
          setElapsedSeconds(p.duration_seconds || 0);
          setCallDateTime(p.requested_at || '');
          setShowDisposition(true);
        }
      }).catch(() => {});
    }
  }, [user]);

  useEffect(() => {
    if (target) {
      setPhone(target.phoneNumber);
      setCustomerName(target.customerName);
      setLeadId(target.leadId);
      setMinimized(false);
      checkDeviceStatus();
      setStatusText(deviceOnline ? 'Ready to dial' : 'No Android phone connected');
      setCallRequestId(null);
      setConnectedAt(null);
      setEndedAt(null);
      setElapsedSeconds(0);
      setCallStatus('Ready');
    }
  }, [target, checkDeviceStatus, deviceOnline]);

  // Auto-lookup saved contact details when typing a number manually
  useEffect(() => {
    if (target || isCallActive) return;
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 7) {
      if (!callRequestId) {
        setCustomerName('');
        setLeadId(null);
      }
      return;
    }
    const lastDigits = digits.length >= 10 ? digits.slice(-10) : digits;
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/api/leads', { params: { search: lastDigits } });
        const match = Array.isArray(res.data)
          ? res.data.find((l: any) => l.mobile_number.replace(/\D/g, '').endsWith(lastDigits))
          : null;
        if (match && !match.customer_name.startsWith('Unknown (')) {
          setLeadId(match.id);
          setCustomerName(match.customer_name);
        } else if (match) {
          setLeadId(match.id);
          setCustomerName('');
        } else {
          setLeadId(null);
          setCustomerName('');
        }
      } catch {
        // ignore lookup errors
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [phone, target, callRequestId, isCallActive]);

  // Poll backend call state every 1s while call is active (detects CALL_CONNECTED and remote CALL_ENDED)
  useEffect(() => {
    if (!callRequestId || endedAt || callStatus === 'Device Offline') return;
    const interval = setInterval(async () => {
      try {
        const res = await api.get(`/api/calls/${callRequestId}`);
        const c = res.data;
        setCallStatus(c.status);
        if (c.connected_at && !connectedAt) {
          setConnectedAt(c.connected_at);
          setStatusText('CALL CONNECTED');
        }
        if (c.status === 'Ended' || c.ended_at) {
          setEndedAt(c.ended_at || new Date().toISOString());
          setElapsedSeconds(c.duration_seconds || elapsedSeconds);
          setStatusText('Call Ended');
          setShowDisposition(true);
        }
      } catch {
        // ignore transient poll error
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [callRequestId, endedAt, callStatus, connectedAt, elapsedSeconds]);

  // Live HH:MM:SS timer strictly from connectedAt
  useEffect(() => {
    if (!connectedAt || endedAt) return;
    const updateTick = () => {
      const startMs = new Date(connectedAt).getTime();
      if (!isNaN(startMs)) {
        setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
      }
    };
    updateTick();
    const timer = setInterval(updateTick, 1000);
    return () => clearInterval(timer);
  }, [connectedAt, endedAt]);

  const loadHistory = async () => {
    try {
      const res = await api.get('/api/calls/history?limit=8');
      setRecentCalls(res.data);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (showHistory) loadHistory();
  }, [showHistory]);

  const handleCall = async () => {
    if (!deviceOnline) {
      setStatusText('No Android phone connected for your account');
      return;
    }
    const cleanedPhone = phone.trim();
    if (cleanedPhone.length < 7) {
      setStatusText('Enter a valid mobile number (min 7 digits)');
      return;
    }
    setLoading(true);
    setStatusText('Dialling via Android...');
    setConnectedAt(null);
    setEndedAt(null);
    setElapsedSeconds(0);
    setOutcome('');
    setDispositionError('');
    try {
      const res = await api.post('/api/calls/request', {
        lead_id: leadId || null,
        phone_number: cleanedPhone,
      });
      setCallRequestId(res.data.id);
      localStorage.setItem('mo_crm_active_call_id', String(res.data.id));
      if (res.data.lead_id) setLeadId(res.data.lead_id);
      if (res.data.customer_name) setCustomerName(res.data.customer_name);
      const isUnknown = !res.data.customer_name || res.data.customer_name.startsWith('Unknown (');
      setSaveName(isUnknown ? '' : res.data.customer_name);
      setSaveCity('');
      setCallStatus(res.data.status);
      setCallDateTime(new Date().toISOString());
      setStatusText(res.data.status === 'Device Offline' ? 'Device Offline' : 'Ringing / Dialling...');
    } catch (err: any) {
      setStatusText(err.response?.data?.detail || 'Call request failed');
    } finally {
      setLoading(false);
    }
  };

  const handleEndCall = async () => {
    if (!callRequestId) return;
    setLoading(true);
    try {
      const res = await api.post(`/api/calls/${callRequestId}/end`);
      setCallStatus('Ended');
      setEndedAt(res.data.ended_at || new Date().toISOString());
      setElapsedSeconds(res.data.duration_seconds ?? elapsedSeconds);
      setStatusText('Call Ended');
      setShowDisposition(true);
    } catch (err: any) {
      setStatusText(err.response?.data?.detail || 'Failed to end call');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveOutcome = async (callNext = false) => {
    if (!callRequestId) return;
    if (!outcome) {
      setDispositionError('Please select a call disposition before saving.');
      return;
    }
    const prevLeadId = leadId;
    setDispositionError('');
    setLoading(true);
    try {
      if (leadId && saveName.trim() && (customerName.startsWith('Unknown (') || !customerName)) {
        await api.patch(`/api/leads/${leadId}`, {
          customer_name: saveName.trim(),
          ...(saveCity.trim() ? { city: saveCity.trim() } : {}),
        });
        const bridge = (window as any).AndroidBridge;
        if (bridge && typeof bridge.saveContact === 'function') {
          bridge.saveContact(saveName.trim(), phone.trim());
        }
      }
      await api.post(`/api/calls/${callRequestId}/outcome`, {
        outcome,
        remarks: remarks.trim() || null,
        next_followup_date: nextFollowupDate || null,
      });
      if (leadId && nextFollowupDate) {
        await api.post('/api/followups', {
          lead_id: leadId,
          followup_date: nextFollowupDate,
          followup_time: nextFollowupTime || null,
          followup_type: 'Phone Call',
          remarks: remarks.trim() || outcome,
        });
      }
      localStorage.removeItem('mo_crm_active_call_id');
      setStatusText('Disposition saved');
      setRemarks('');
      setNextFollowupDate('');
      setNextFollowupTime('');
      setSaveName('');
      setSaveCity('');
      setOutcome('');
      setCallRequestId(null);
      setConnectedAt(null);
      setEndedAt(null);
      setElapsedSeconds(0);
      setCallStatus('Ready');
      setShowDisposition(false);
      onClearTarget();

      if (callNext) {
        const leadsRes = await api.get('/api/leads');
        const nextLead = Array.isArray(leadsRes.data)
          ? leadsRes.data.find((l: any) => l.id !== prevLeadId && (l.lead_status === 'New' || l.lead_status === 'Not Contacted' || l.lead_status === 'Follow-up Required'))
            || leadsRes.data.find((l: any) => l.id !== prevLeadId)
          : null;
        if (nextLead) {
          setLeadId(nextLead.id);
          setCustomerName(nextLead.customer_name);
          setPhone(nextLead.mobile_number);
          setStatusText(`Loaded next lead: ${nextLead.customer_name}`);
          if (deviceOnline) {
            const callRes = await api.post('/api/calls/request', {
              lead_id: nextLead.id,
              phone_number: nextLead.mobile_number,
            });
            setCallRequestId(callRes.data.id);
            localStorage.setItem('mo_crm_active_call_id', String(callRes.data.id));
            setCallStatus(callRes.data.status);
            setCallDateTime(new Date().toISOString());
            setStatusText(callRes.data.status === 'Device Offline' ? 'Device Offline' : 'Ringing / Dialling...');
          }
        } else {
          setStatusText('No more leads in queue');
        }
      }
    } catch (err: any) {
      setDispositionError(err.response?.data?.detail || 'Failed to save disposition');
    } finally {
      setLoading(false);
    }
  };

  const keypad = [
    { digit: '1', sub: '' },
    { digit: '2', sub: 'ABC' },
    { digit: '3', sub: 'DEF' },
    { digit: '4', sub: 'GHI' },
    { digit: '5', sub: 'JKL' },
    { digit: '6', sub: 'MNO' },
    { digit: '7', sub: 'PQRS' },
    { digit: '8', sub: 'TUV' },
    { digit: '9', sub: 'WXYZ' },
    { digit: '*', sub: '' },
    { digit: '0', sub: '+' },
    { digit: '#', sub: '' },
  ];

  if (minimized) {
    return (
      <button
        onClick={() => setMinimized(false)}
        className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-zinc-800 px-5 py-3 text-white shadow-xl hover:bg-zinc-700 border border-zinc-600"
      >
        <Phone className={`w-4 h-4 ${deviceOnline ? 'text-emerald-400' : 'text-rose-400'}`} />
        <span className="text-sm font-semibold">
          {connectedAt && !endedAt ? `Live ${formatDuration(elapsedSeconds)}` : 'Dialler'}
        </span>
        <ChevronUp className="w-4 h-4" />
      </button>
    );
  }

  return (
    <>
      <div className="fixed bottom-5 right-5 z-40 w-72 rounded-2xl bg-zinc-800/95 text-white shadow-2xl border border-zinc-500/40 overflow-hidden">
        {/* Header */}
        <div className="bg-zinc-900/90 text-white px-3.5 py-2.5 flex items-center justify-between border-b border-zinc-700">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${deviceOnline ? 'bg-emerald-400' : 'bg-rose-400'}`} />
            <span className="text-xs font-semibold truncate">{user?.full_name || 'MO CRM'}</span>
            <span
              className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium shrink-0 ${
                deviceOnline ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
              }`}
            >
              {deviceOnline ? 'Online' : 'Offline'}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => setShowHistory(!showHistory)}
              title="Recent Calls"
              className="p-1 rounded hover:bg-zinc-700 text-zinc-300"
            >
              <History className="w-4 h-4" />
            </button>
            <button
              onClick={() => setMinimized(true)}
              title="Minimize"
              className="p-1 rounded hover:bg-zinc-700 text-zinc-300"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>
        </div>

        {showHistory ? (
          <div className="p-3 max-h-96 overflow-y-auto space-y-2 bg-zinc-800">
            <div className="text-xs font-semibold text-zinc-400 uppercase">Recent Calls</div>
            {recentCalls.length === 0 ? (
              <div className="text-xs text-zinc-400 py-4 text-center">No recent calls</div>
            ) : (
              recentCalls.map((c) => (
                <div key={c.id} className="p-2 rounded border border-zinc-700 bg-zinc-700/60 text-xs">
                  <div className="font-semibold text-white">{c.customer_name}</div>
                  <div className="text-zinc-300">{c.phone_number} • {c.status}</div>
                  {c.outcome && <div className="text-emerald-300 font-medium mt-0.5">{c.outcome}</div>}
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="p-3.5 space-y-3">
            {/* Active Call Banner & Live Timer */}
            {isCallActive ? (
              <div className="rounded-xl bg-zinc-900 border border-zinc-600 p-3 space-y-1.5 text-center">
                <div className={`text-[11px] font-bold tracking-wider uppercase ${
                  connectedAt ? 'text-emerald-400' : 'text-amber-400 animate-pulse'
                }`}>
                  {connectedAt ? 'CALL CONNECTED' : 'DIALLING / RINGING...'}
                </div>
                {customerName && !customerName.startsWith('Unknown (') && (
                  <div className="text-sm font-bold text-white truncate">{customerName}</div>
                )}
                <div className="text-xs font-mono text-zinc-300">Number: {phone}</div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-800 text-emerald-300 font-mono text-base font-bold mt-1">
                  <Clock className="w-3.5 h-3.5" />
                  {formatDuration(elapsedSeconds)}
                </div>
              </div>
            ) : (
              <div className="border-b border-zinc-600 pb-2">
                {customerName && !customerName.startsWith('Unknown (') && (
                  <div className="text-[11px] text-emerald-300 font-semibold truncate mb-0.5">{customerName}</div>
                )}
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Contact number"
                    className="w-full text-base font-mono bg-transparent text-white placeholder-zinc-400 focus:outline-none"
                  />
                  {phone && (
                    <button
                      onClick={() => setPhone(phone.slice(0, -1))}
                      className="p-1 text-zinc-300 hover:text-white"
                      title="Backspace"
                    >
                      <Delete className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <div className="mt-1 text-[10px] text-zinc-300">{statusText}</div>
              </div>
            )}

            {/* Numeric Keypad */}
            {!isCallActive && (
              <div className="grid grid-cols-3 gap-y-2 gap-x-2 text-center py-1">
                {keypad.map((k) => (
                  <button
                    key={k.digit}
                    onClick={() => setPhone((p) => p + k.digit)}
                    className="py-1.5 rounded-lg hover:bg-zinc-700 active:bg-zinc-600 transition flex flex-col items-center justify-center"
                  >
                    <span className="text-lg font-medium leading-tight text-white">{k.digit}</span>
                    <span className="text-[9px] tracking-widest text-zinc-400 h-3">{k.sub}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Call / End Call Controls */}
            <div className="flex items-center justify-center gap-3 pt-1">
              {isCallActive ? (
                <button
                  onClick={handleEndCall}
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 py-3 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-sm font-bold shadow-lg transition"
                >
                  <PhoneOff className="w-5 h-5" />
                  END CALL
                </button>
              ) : (
                <>
                  <button
                    onClick={() => {
                      setPhone('');
                      setCustomerName('');
                      setLeadId(null);
                      setCallRequestId(null);
                      setStatusText(deviceOnline ? 'Ready' : 'No Android phone connected');
                      onClearTarget();
                    }}
                    className="p-2.5 rounded-full bg-zinc-700 text-zinc-200 hover:bg-rose-600 hover:text-white transition"
                    title="Clear"
                  >
                    <PhoneOff className="w-4 h-4" />
                  </button>
                  <button
                    onClick={handleCall}
                    disabled={loading || phone.trim().length < 7 || !deviceOnline}
                    title={deviceOnline ? 'Dial on Phone' : 'No Android Connected'}
                    className="w-12 h-12 rounded-full flex items-center justify-center bg-emerald-500 hover:bg-emerald-400 disabled:bg-emerald-900/60 disabled:opacity-50 text-white shadow-lg transition"
                  >
                    <Phone className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>

            {/* Compact Outcome Bar when minimized */}
            {callRequestId && endedAt && !showDisposition && (
              <button
                onClick={() => setShowDisposition(true)}
                className="w-full flex items-center justify-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold py-2 rounded-lg"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Submit Call Disposition
              </button>
            )}
          </div>
        )}
      </div>

      {/* Automatic Call Disposition Modal */}
      {callRequestId && showDisposition && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90vh] flex flex-col bg-white text-slate-900 rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-indigo-950 text-white px-5 py-3.5 flex items-center justify-between shrink-0">
              <div>
                <div className="text-sm font-bold">Call Disposition</div>
                <div className="text-[11px] text-indigo-200">
                  {customerName && !customerName.startsWith('Unknown (') ? customerName : 'Unknown Number'} • {phone}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs font-mono font-bold text-emerald-300">{formatDuration(elapsedSeconds)}</div>
                {callDateTime && (
                  <div className="text-[10px] text-indigo-200">{new Date(callDateTime).toLocaleTimeString()}</div>
                )}
              </div>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {dispositionError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
                  {dispositionError}
                </div>
              )}

              {/* Save Unknown Contact Option */}
              {(!customerName || customerName.startsWith('Unknown (')) && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2">
                  <div className="text-xs font-bold text-amber-900">
                    Save Unknown Number as Contact (Optional)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={saveName}
                      onChange={(e) => setSaveName(e.target.value)}
                      placeholder="Contact Name"
                      className="text-xs border border-amber-300 rounded-lg px-2.5 py-1.5 bg-white"
                    />
                    <input
                      type="text"
                      value={saveCity}
                      onChange={(e) => setSaveCity(e.target.value)}
                      placeholder="City / Company"
                      className="text-xs border border-amber-300 rounded-lg px-2.5 py-1.5 bg-white"
                    />
                  </div>
                </div>
              )}

              {/* Mandatory Disposition Selection */}
              <div>
                <div className="text-xs font-semibold text-slate-700 mb-2">
                  Call Disposition <span className="text-rose-600">*</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {DISPOSITIONS.map((o) => (
                    <button
                      key={o}
                      type="button"
                      onClick={() => {
                        setOutcome(o);
                        setDispositionError('');
                      }}
                      className={`px-2.5 py-2 rounded-lg text-xs font-semibold border transition text-left ${
                        outcome === o
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {o}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Call Remarks</label>
                <textarea
                  rows={2}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Write call remarks..."
                  className="w-full text-xs border border-slate-200 rounded-lg px-3 py-2"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Follow-up Date</label>
                  <input
                    type="date"
                    value={nextFollowupDate}
                    onChange={(e) => setNextFollowupDate(e.target.value)}
                    className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Follow-up Time</label>
                  <input
                    type="time"
                    value={nextFollowupTime}
                    onChange={(e) => setNextFollowupTime(e.target.value)}
                    className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-2"
                  />
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowDisposition(false)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Minimize
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveOutcome(false)}
                  disabled={loading}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold rounded-lg disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {saveName.trim() ? 'Save Contact & Disposition' : 'Save Disposition'}
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveOutcome(true)}
                  disabled={loading}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg disabled:opacity-50"
                >
                  <Phone className="w-3.5 h-3.5" />
                  Save & Call Next
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
