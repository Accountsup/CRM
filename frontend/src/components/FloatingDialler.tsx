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
    if (!leadId || !phone.trim()) {
      setStatusText('Select a lead first to place a call');
      return;
    }
    setLoading(true);
    setStatusText('Sending to Android...');
    try {
      const res = await api.post('/api/calls/request', {
        lead_id: leadId,
        phone_number: phone.trim(),
      });
      setCallRequestId(res.data.id);
      setStatusText(res.data.status + (res.data.message ? ` — ${res.data.message}` : ''));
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
      await api.post(`/api/calls/${callRequestId}/outcome`, {
        outcome,
        remarks: remarks.trim() || null,
        next_followup_date: nextFollowup || null,
      });
      setStatusText('Outcome saved');
      setRemarks('');
      setNextFollowup('');
      setCallRequestId(null);
      onClearTarget();
    } catch (err: any) {
      setStatusText(err.response?.data?.detail || 'Failed to save outcome');
    } finally {
      setLoading(false);
    }
  };

  const keypad = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

  if (minimized) {
    return (
      <button
        onClick={() => setMinimized(false)}
        className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full bg-navy-900 px-5 py-3 text-white shadow-xl hover:bg-navy-800 border border-navy-600"
      >
        <Phone className="w-4 h-4 text-emerald-400" />
        <span className="text-sm font-semibold">Dialler</span>
        <ChevronUp className="w-4 h-4" />
      </button>
    );
  }

  return (
    <div className="fixed bottom-5 right-5 z-50 w-80 rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
      {/* Header */}
      <div className="bg-navy-900 text-white px-4 py-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Phone className={`w-4 h-4 ${deviceOnline ? 'text-emerald-400' : 'text-rose-400'}`} />
          <span className="text-sm font-semibold">AMAN Dialler</span>
          <span
            className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
              deviceOnline ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
            }`}
          >
            {deviceOnline ? 'Phone Online' : 'No Phone'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setShowHistory(!showHistory)}
            title="Recent Calls"
            className="p-1 rounded hover:bg-navy-700"
          >
            <History className="w-4 h-4" />
          </button>
          <button
            onClick={() => setMinimized(true)}
            title="Minimize"
            className="p-1 rounded hover:bg-navy-700"
          >
            <ChevronDown className="w-4 h-4" />
          </button>
        </div>
      </div>

      {showHistory ? (
        <div className="p-3 max-h-96 overflow-y-auto space-y-2">
          <div className="text-xs font-semibold text-slate-500 uppercase">Recent Calls</div>
          {recentCalls.length === 0 ? (
            <div className="text-xs text-slate-400 py-4 text-center">No recent calls</div>
          ) : (
            recentCalls.map((c) => (
              <div key={c.id} className="p-2 rounded border border-slate-100 bg-slate-50 text-xs">
                <div className="font-semibold text-slate-800">{c.customer_name}</div>
                <div className="text-slate-500">{c.phone_number} • {c.status}</div>
                {c.outcome && <div className="text-emerald-700 font-medium mt-0.5">{c.outcome}</div>}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="p-3 space-y-3">
          {/* Selected Lead */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
            <div className="text-xs text-slate-500">Customer</div>
            <div className="text-sm font-semibold text-slate-900 truncate">
              {customerName || 'No lead selected'}
            </div>
            <div className="flex items-center gap-1 mt-1">
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Enter mobile number"
                className="w-full text-sm font-mono bg-white border border-slate-200 rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-navy-700"
              />
              {phone && (
                <button
                  onClick={() => setPhone(phone.slice(0, -1))}
                  className="p-1.5 text-slate-500 hover:text-slate-800"
                >
                  <Delete className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="mt-1.5 text-[11px] font-medium text-navy-700">{statusText}</div>
          </div>

          {/* Numeric Keypad */}
          <div className="grid grid-cols-3 gap-1.5">
            {keypad.map((k) => (
              <button
                key={k}
                onClick={() => setPhone((p) => p + k)}
                className="py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-sm font-semibold text-slate-800 transition"
              >
                {k}
              </button>
            ))}
          </div>

          {/* Call / Clear Controls */}
          <div className="flex gap-2">
            <button
              onClick={handleCall}
              disabled={loading || !leadId || !deviceOnline}
              className="flex-1 flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold py-2 rounded-lg transition"
            >
              <Phone className="w-4 h-4" />
              {deviceOnline ? 'Dial on Phone' : 'No Android Connected'}
            </button>
            <button
              onClick={() => {
                setPhone('');
                setCustomerName('');
                setLeadId(null);
                setCallRequestId(null);
                setStatusText('Ready');
                onClearTarget();
              }}
              className="px-3 py-2 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
              title="Clear"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
          </div>

          {/* Manual Outcome Logging */}
          {callRequestId && (
            <div className="border-t border-slate-200 pt-2.5 space-y-2">
              <div className="text-xs font-semibold text-slate-700">Log Call Outcome</div>
              <select
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
                className="w-full text-xs border border-slate-200 rounded px-2 py-1.5"
              >
                {OUTCOMES.map((o) => (
                  <option key={o} value={o}>{o}</option>
                ))}
              </select>
              <textarea
                rows={2}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Call remarks..."
                className="w-full text-xs border border-slate-200 rounded px-2 py-1.5"
              />
              <input
                type="date"
                value={nextFollowup}
                onChange={(e) => setNextFollowup(e.target.value)}
                className="w-full text-xs border border-slate-200 rounded px-2 py-1.5"
              />
              <button
                onClick={handleSaveOutcome}
                disabled={loading}
                className="w-full flex items-center justify-center gap-1.5 bg-navy-900 hover:bg-navy-800 text-white text-xs font-semibold py-2 rounded-lg"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Save Call Outcome
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
