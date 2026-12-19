import React, { useState, useEffect, useCallback } from 'react';
import { Phone, PhoneOff, ChevronDown, ChevronUp, Delete, CheckCircle2, History } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { DiallerTarget, CallHistoryItem } from '../types';

interface Props {
  target: DiallerTarget | null;
  onClearTarget: () => void;
}

const OUTCOMES = [
  'Connected',
  'No Answer',
  'Busy',
  'Switched Off',
  'Invalid Number',
  'Interested',
  'Not Interested',
  'Follow-up Required',
];

export const FloatingDialler: React.FC<Props> = ({ target, onClearTarget }) => {
  const { user } = useAuth();
  const [minimized, setMinimized] = useState(false);
  const [phone, setPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [leadId, setLeadId] = useState<number | null>(null);
  const [callRequestId, setCallRequestId] = useState<number | null>(null);
  const [statusText, setStatusText] = useState<string>('Ready');
  const [deviceOnline, setDeviceOnline] = useState<boolean>(false);
  const [outcome, setOutcome] = useState('Connected');
  const [remarks, setRemarks] = useState('');
  const [nextFollowup, setNextFollowup] = useState('');
  const [showDisposition, setShowDisposition] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveCity, setSaveCity] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [recentCalls, setRecentCalls] = useState<CallHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);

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

  useEffect(() => {
    if (target) {
      setPhone(target.phoneNumber);
      setCustomerName(target.customerName);
      setLeadId(target.leadId);
      setMinimized(false);
      checkDeviceStatus();
      setStatusText(deviceOnline ? 'Ready to dial' : 'No Android phone connected');
      setCallRequestId(null);
    }
  }, [target, checkDeviceStatus, deviceOnline]);

  // Auto-lookup saved contact details when typing a number manually
  useEffect(() => {
    if (target) return;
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
        if (match) {
          setLeadId(match.id);
          setCustomerName(match.customer_name);
        } else {
          setLeadId(null);
          setCustomerName('');
        }
      } catch {
        // ignore lookup errors
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [phone, target, callRequestId]);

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
    setStatusText('Sending to Android...');
    try {
      const res = await api.post('/api/calls/request', {
        lead_id: leadId || null,
        phone_number: cleanedPhone,
      });
      setCallRequestId(res.data.id);
      if (res.data.lead_id) setLeadId(res.data.lead_id);
      if (res.data.customer_name) setCustomerName(res.data.customer_name);
      const isUnknown = !res.data.customer_name || res.data.customer_name.startsWith('Unknown (');
      setSaveName(isUnknown ? '' : res.data.customer_name);
      setSaveCity('');
      setStatusText(res.data.status + (res.data.message ? ` — ${res.data.message}` : ''));
      if (res.data.status !== 'Device Offline') {
        setShowDisposition(true);
      }
    } catch (err: any) {
      setStatusText(err.response?.data?.detail || 'Call request failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveOutcome = async () => {
    if (!callRequestId) return;
    setLoading(true);
    try {
      if (leadId && saveName.trim() && (customerName.startsWith('Unknown (') || !customerName)) {
        await api.patch(`/api/leads/${leadId}`, {
          customer_name: saveName.trim(),
          ...(saveCity.trim() ? { city: saveCity.trim() } : {}),
        });
      }
      await api.post(`/api/calls/${callRequestId}/outcome`, {
        outcome,
        remarks: remarks.trim() || null,
        next_followup_date: nextFollowup || null,
      });
      setStatusText('Disposition saved');
      setRemarks('');
      setNextFollowup('');
      setSaveName('');
      setSaveCity('');
      setCallRequestId(null);
      setShowDisposition(false);
      onClearTarget();
    } catch (err: any) {
      setStatusText(err.response?.data?.detail || 'Failed to save outcome');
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
        className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full bg-zinc-800 px-5 py-3 text-white shadow-xl hover:bg-zinc-700 border border-zinc-600"
      >
        <Phone className={`w-4 h-4 ${deviceOnline ? 'text-emerald-400' : 'text-rose-400'}`} />
        <span className="text-sm font-semibold">Dialler</span>
        <ChevronUp className="w-4 h-4" />
      </button>
    );
  }

  return (
    <>
    <div className="fixed bottom-5 right-5 z-40 w-72 rounded-2xl bg-zinc-800/95 text-white shadow-2xl border border-zinc-500/40 overflow-hidden">
      {/* Header */}
      <div className="bg-zinc-800/90 text-white px-3.5 py-2.5 flex items-center justify-between border-b border-zinc-600/50">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${deviceOnline ? 'bg-emerald-400' : 'bg-rose-400'}`} />
          <span className="text-xs font-semibold truncate">{user?.full_name || 'Motilal Oswal'}</span>
          <span
            className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium shrink-0 ${
              deviceOnline ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
            }`}
          >
            {deviceOnline ? 'Online' : 'No Phone'}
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
        <div className="p-3 max-h-96 overflow-y-auto space-y-2 bg-zinc-800/80">
          <div className="text-xs font-semibold text-zinc-400 uppercase">Recent Calls</div>
          {recentCalls.length === 0 ? (
            <div className="text-xs text-zinc-400 py-4 text-center">No recent calls</div>
          ) : (
            recentCalls.map((c) => (
              <div key={c.id} className="p-2 rounded border border-zinc-600 bg-zinc-700/70 text-xs">
                <div className="font-semibold text-white">{c.customer_name}</div>
                <div className="text-zinc-300">{c.phone_number} • {c.status}</div>
                {c.outcome && <div className="text-emerald-300 font-medium mt-0.5">{c.outcome}</div>}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="p-3.5 space-y-3">
          {/* Contact Number Input */}
          <div className="border-b border-zinc-500/60 pb-2">
            {customerName && (
              <div className="text-[11px] text-emerald-300 font-medium truncate mb-0.5">{customerName}</div>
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

          {/* Numeric Keypad */}
          <div className="grid grid-cols-3 gap-y-2.5 gap-x-2 text-center py-1">
            {keypad.map((k) => (
              <button
                key={k.digit}
                onClick={() => setPhone((p) => p + k.digit)}
                className="py-1.5 rounded-lg hover:bg-zinc-600/70 active:bg-zinc-500/70 transition flex flex-col items-center justify-center"
              >
                <span className="text-lg font-medium leading-tight text-white">{k.digit}</span>
                <span className="text-[9px] tracking-widest text-zinc-300 h-3">{k.sub}</span>
              </button>
            ))}
          </div>

          {/* Call / Clear Controls */}
          <div className="flex items-center justify-center gap-4 pt-1">
            <button
              onClick={() => {
                setPhone('');
                setCustomerName('');
                setLeadId(null);
                setCallRequestId(null);
                setStatusText(deviceOnline ? 'Ready' : 'No Android phone connected');
                onClearTarget();
              }}
              className="p-2.5 rounded-full bg-zinc-600/80 text-zinc-200 hover:bg-rose-600 hover:text-white transition"
              title="Clear"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
            <button
              onClick={handleCall}
              disabled={loading || phone.trim().length < 7 || !deviceOnline}
              title={deviceOnline ? 'Dial on Phone' : 'No Android Connected'}
              className="w-12 h-12 rounded-full flex items-center justify-center bg-emerald-500 hover:bg-emerald-400 disabled:bg-emerald-800/60 disabled:opacity-50 text-white shadow-lg transition"
            >
              <Phone className="w-5 h-5" />
            </button>
          </div>

          {/* Compact Outcome Bar when minimized */}
          {callRequestId && !showDisposition && (
            <button
              onClick={() => setShowDisposition(true)}
              className="w-full flex items-center justify-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold py-2 rounded-lg"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Open Call Disposition
            </button>
          )}
        </div>
      )}
    </div>

    {/* Exotel-Style Post-Call Disposition Popup (Full-Screen Portal-Safe) */}
    {callRequestId && showDisposition && (
      <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
        <div className="w-full max-w-md max-h-[90vh] flex flex-col bg-white text-slate-900 rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
          <div className="bg-indigo-950 text-white px-5 py-3.5 flex items-center justify-between shrink-0">
            <div>
              <div className="text-sm font-bold">Call Disposition</div>
              <div className="text-[11px] text-indigo-200">
                {customerName || phone} • {phone}
              </div>
            </div>
            <button
              onClick={() => setShowDisposition(false)}
              className="text-xs px-2 py-1 rounded bg-white/10 hover:bg-white/20"
            >
              Minimize
            </button>
          </div>

          <div className="p-5 space-y-4 overflow-y-auto flex-1">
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
                    placeholder="Customer Full Name"
                    className="text-xs border border-amber-300 rounded-lg px-2.5 py-1.5 bg-white"
                  />
                  <input
                    type="text"
                    value={saveCity}
                    onChange={(e) => setSaveCity(e.target.value)}
                    placeholder="City (optional)"
                    className="text-xs border border-amber-300 rounded-lg px-2.5 py-1.5 bg-white"
                  />
                </div>
              </div>
            )}

            {/* Quick Disposition Buttons */}
            <div>
              <div className="text-xs font-semibold text-slate-700 mb-2">Select Call Disposition</div>
              <div className="grid grid-cols-2 gap-1.5">
                {OUTCOMES.map((o) => (
                  <button
                    key={o}
                    type="button"
                    onClick={() => setOutcome(o)}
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
              <label className="block text-xs font-semibold text-slate-700 mb-1">Remarks</label>
              <textarea
                rows={2}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Write call notes..."
                className="w-full text-xs border border-slate-200 rounded-lg px-3 py-2"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Next Follow-up Date (Optional)</label>
              <input
                type="date"
                value={nextFollowup}
                onChange={(e) => setNextFollowup(e.target.value)}
                className="w-full text-xs border border-slate-200 rounded-lg px-3 py-2"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowDisposition(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Later
              </button>
              <button
                type="button"
                onClick={handleSaveOutcome}
                disabled={loading}
                className="flex items-center gap-1.5 px-4 py-2 bg-indigo-950 hover:bg-indigo-900 text-white text-xs font-semibold rounded-lg"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {saveName.trim() ? 'Save Contact & Disposition' : 'Save Disposition'}
              </button>
            </div>
          </div>
        </div>
      </div>
    )}
    </>
  );
};
