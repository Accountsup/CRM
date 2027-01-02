import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Phone, PhoneOff, Delete, CheckCircle2, History, Clock, CalendarClock, X, GripHorizontal, ChevronDown } from 'lucide-react';
import { WhatsAppIcon } from './WhatsAppIcon';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { DiallerTarget, CallHistoryItem } from '../types';
import { CallbackDateTimePicker } from './CallbackDateTimePicker';
import { WhatsAppModal, WhatsAppTarget } from './WhatsAppModal';

interface Props {
  target: DiallerTarget | null;
  onClearTarget: () => void;
}

const DISPOSITIONS = [
  'Not Picked',
  'Interested',
  'Not Interested',
  'Follow-up Required',
  'Busy / Switched Off',
  'Not Reachable',
  'Call Cut',
  'Regular Client',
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
  const deviceOnlineRef = useRef<boolean>(false);
  const connectedAtRef = useRef<string | null>(null);
  connectedAtRef.current = connectedAt;

  // Draggable/movable position & minimize-to-icon (never hides/disappears)
  const [minimized, setMinimized] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const didDragRef = useRef(false);
  const latestPosRef = useRef<{ x: number; y: number } | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(() => {
    try {
      const saved = localStorage.getItem('mo_crm_dialler_pos');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  latestPosRef.current = pos;

  const clampCurrentPos = useCallback(() => {
    const cur = latestPosRef.current;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!cur || !rect) return;
    const maxX = Math.max(8, window.innerWidth - rect.width - 8);
    const maxY = Math.max(8, window.innerHeight - rect.height - 8);
    const nextX = Math.min(Math.max(8, cur.x), maxX);
    const nextY = Math.min(Math.max(8, cur.y), maxY);
    if (nextX !== cur.x || nextY !== cur.y) {
      const clamped = { x: nextX, y: nextY };
      latestPosRef.current = clamped;
      setPos(clamped);
      try {
        localStorage.setItem('mo_crm_dialler_pos', JSON.stringify(clamped));
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(clampCurrentPos);
    window.addEventListener('resize', clampCurrentPos);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', clampCurrentPos);
    };
  }, [minimized, clampCurrentPos]);

  const startDrag = (e: React.PointerEvent<HTMLElement>) => {
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    didDragRef.current = false;
    dragStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    startDrag(e);
  };

  const handleDragMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragStateRef.current || !panelRef.current) return;
    const { startX, startY, origX, origY } = dragStateRef.current;
    if (Math.hypot(e.clientX - startX, e.clientY - startY) >= 5) {
      didDragRef.current = true;
    }
    const rect = panelRef.current.getBoundingClientRect();
    const maxX = Math.max(8, window.innerWidth - rect.width - 8);
    const maxY = Math.max(8, window.innerHeight - rect.height - 8);
    const nextX = Math.min(Math.max(8, origX + (e.clientX - startX)), maxX);
    const nextY = Math.min(Math.max(8, origY + (e.clientY - startY)), maxY);
    const next = { x: nextX, y: nextY };
    latestPosRef.current = next;
    setPos(next);
  };

  const handleDragEnd = () => {
    if (dragStateRef.current) {
      dragStateRef.current = null;
      if (latestPosRef.current) {
        try {
          localStorage.setItem('mo_crm_dialler_pos', JSON.stringify(latestPosRef.current));
        } catch {
          // ignore
        }
      }
    }
  };

  const handleIconPointerUp = () => {
    const dragged = didDragRef.current;
    handleDragEnd();
    if (!dragged) {
      setMinimized(false);
    }
  };

  // Disposition state
  const [outcome, setOutcome] = useState<string>('');
  const [remarks, setRemarks] = useState('');
  const [nextFollowupDate, setNextFollowupDate] = useState('');
  const [nextFollowupTime, setNextFollowupTime] = useState('');
  const [followupConflict, setFollowupConflict] = useState<string | null>(null);
  const [showDisposition, setShowDisposition] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveCity, setSaveCity] = useState('');
  const [dispositionError, setDispositionError] = useState('');
  const [nextCallPrompt, setNextCallPrompt] = useState<{ leadId: number; name: string; phone: string } | null>(null);
  const [waTarget, setWaTarget] = useState<WhatsAppTarget | null>(null);

  const [showHistory, setShowHistory] = useState(false);
  const [recentCalls, setRecentCalls] = useState<CallHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchMatches, setSearchMatches] = useState<any[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const isCallActive = Boolean(callRequestId && !endedAt && callStatus !== 'Device Offline' && callStatus !== 'Ended');

  const checkDeviceStatus = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.get('/api/devices');
      const online = Array.isArray(res.data)
        ? res.data.some((d: any) => d.user_id === user.id && d.is_active && d.is_online)
        : false;
      deviceOnlineRef.current = online;
      setDeviceOnline(online);
    } catch {
      deviceOnlineRef.current = false;
      setDeviceOnline(false);
    }
  }, [user]);

  useEffect(() => {
    checkDeviceStatus();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') checkDeviceStatus();
    }, 10000);
    const onVis = () => {
      if (document.visibilityState === 'visible') checkDeviceStatus();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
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
      setMinimized(false);
      setPhone(target.phoneNumber);
      setCustomerName(target.customerName);
      setLeadId(target.leadId);
      checkDeviceStatus();
      setStatusText(deviceOnlineRef.current ? 'Ready to dial' : 'No Android phone connected');
      setCallRequestId(null);
      setConnectedAt(null);
      setEndedAt(null);
      setElapsedSeconds(0);
      setCallStatus('Ready');
    }
    // Intentionally exclude deviceOnline so connection flickers never wipe an active call
  }, [target, checkDeviceStatus]);

  // Auto-lookup saved contact details when typing a number manually
  // Real-time contact & lead search dropdown while typing digits in dialler (like phone dialer)
  useEffect(() => {
    if (target || isCallActive) {
      setSearchMatches([]);
      setShowSuggestions(false);
      return;
    }
    const q = phone.trim();
    const digits = q.replace(/\D/g, '');
    if (digits.length < 3 && q.length < 3) {
      setSearchMatches([]);
      setShowSuggestions(false);
      if (!callRequestId) {
        setCustomerName('');
        setLeadId(null);
      }
      return;
    }
    const term = digits.length >= 3 ? digits : q;
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/api/leads', { params: { search: term } });
        const rawRows = Array.isArray(res.data)
          ? res.data.filter((l: any) => l.customer_name && !l.customer_name.startsWith('Unknown ('))
          : [];
        const seenNums = new Set<string>();
        const rows = rawRows.filter((l: any) => {
          const d = (l.mobile_number || '').replace(/\D/g, '');
          const key = d.length >= 10 ? d.slice(-10) : d;
          if (!key || seenNums.has(key)) return false;
          seenNums.add(key);
          return true;
        });
        setSearchMatches(rows.slice(0, 6));
        setShowSuggestions(rows.length > 0);
        // Exact/full match auto-fills name right above input
        if (digits.length >= 7) {
          const lastDigits = digits.length >= 10 ? digits.slice(-10) : digits;
          const exact = rows.find((l: any) => (l.mobile_number || '').replace(/\D/g, '').endsWith(lastDigits));
          if (exact) {
            setLeadId(exact.id);
            setCustomerName(exact.customer_name);
            return;
          }
        }
        if (!callRequestId) {
          setLeadId(null);
          setCustomerName('');
        }
      } catch {
        setSearchMatches([]);
        setShowSuggestions(false);
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [phone, target, callRequestId, isCallActive]);

  // Poll backend call state every 1.2s while call is active (does NOT tear down on timer ticks!)
  useEffect(() => {
    if (!callRequestId || endedAt || callStatus === 'Device Offline') return;
    const interval = setInterval(async () => {
      try {
        const res = await api.get(`/api/calls/${callRequestId}`);
        const c = res.data;
        setCallStatus(c.status);
        if (c.connected_at && !connectedAtRef.current) {
          setConnectedAt(c.connected_at);
          setStatusText('CALL CONNECTED');
        }
        if (c.status === 'Ended' || c.ended_at) {
          setEndedAt(c.ended_at || new Date().toISOString());
          if (typeof c.duration_seconds === 'number' && c.duration_seconds > 0) {
            setElapsedSeconds(c.duration_seconds);
          }
          setStatusText('Call Ended');
          setShowDisposition(true);
        }
      } catch {
        // ignore transient poll error
      }
    }, 1200);
    return () => clearInterval(interval);
  }, [callRequestId, endedAt, callStatus]);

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

  const setQuickCallback = (preset: '1h' | 'tomorrow' | '2days') => {
    const d = new Date();
    if (preset === '1h') {
      d.setHours(d.getHours() + 1);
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
    setNextFollowupDate(`${yyyy}-${mm}-${dd}`);
    setNextFollowupTime(`${hh}:${min}`);
  };

  const handleSendDispositionWhatsApp = async () => {
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 7) return;
    const displayName =
      customerName && !customerName.startsWith('Unknown (') ? customerName : "Sir/Ma'am";
    const msg =
      remarks.trim() ||
      `Hello ${displayName}, thank you for speaking with us from Motilal Oswal!`;
    try {
      const res = await api.post('/api/calls/whatsapp', {
        lead_id: leadId || null,
        phone_number: phone.trim(),
        message: msg,
      });
      if (res.data?.status === 'sent_to_phone') {
        setStatusText('WhatsApp opened on your phone');
        return;
      }
    } catch {
      // fall through to browser WhatsApp
    }
    const withCountry = digits.length === 10 ? `91${digits}` : digits;
    window.open(`https://wa.me/${withCountry}?text=${encodeURIComponent(msg)}`, '_blank', 'noreferrer');
  };

  const handleCallNextLead = async () => {
    if (!nextCallPrompt) return;
    const next = nextCallPrompt;
    setNextCallPrompt(null);
    setLeadId(next.leadId);
    setCustomerName(next.name);
    setPhone(next.phone);
    setConnectedAt(null);
    setEndedAt(null);
    setElapsedSeconds(0);
    setOutcome('');
    setDispositionError('');
    setLoading(true);
    try {
      const callRes = await api.post('/api/calls/request', {
        lead_id: next.leadId,
        phone_number: next.phone,
      });
      setCallRequestId(callRes.data.id);
      localStorage.setItem('mo_crm_active_call_id', String(callRes.data.id));
      setCallStatus(callRes.data.status);
      setCallDateTime(new Date().toISOString());
      setStatusText(callRes.data.status === 'Device Offline' ? 'Device Offline' : 'Ringing / Dialling...');
    } catch (err: any) {
      setStatusText(err.response?.data?.detail || 'Call request failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveOutcome = async () => {
    if (!callRequestId) return;
    if (!outcome) {
      setDispositionError('Please select a call disposition before saving.');
      return;
    }
    if (outcome === 'Follow-up Required' && (!nextFollowupDate || !nextFollowupTime)) {
      setDispositionError('Follow-up Date & Time is required when Follow-up Required is selected.');
      return;
    }
    if (nextFollowupDate && followupConflict) {
      setDispositionError(followupConflict);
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
      // Schedule follow-up BEFORE saving outcome so a 409 time-slot collision never leaves a half-saved disposition
      if (leadId && nextFollowupDate) {
        await api.post('/api/followups', {
          lead_id: leadId,
          followup_date: nextFollowupDate,
          followup_time: nextFollowupTime || null,
          followup_type: 'Phone Call',
          remarks: remarks.trim() || outcome,
        });
      }
      await api.post(`/api/calls/${callRequestId}/outcome`, {
        outcome,
        remarks: remarks.trim() || null,
        next_followup_date: nextFollowupDate || null,
      });
      localStorage.removeItem('mo_crm_active_call_id');
      setStatusText('Disposition saved');
      setRemarks('');
      setNextFollowupDate('');
      setNextFollowupTime('');
      setFollowupConflict(null);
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

      // Refresh My Leads / All Leads table & sidebar counts immediately
      window.dispatchEvent(new CustomEvent('mo-crm:leads-updated'));

      // Load next unworked CRM lead (New first, then Not Contacted) — never repeat disposed leads
      try {
        const leadsRes = await api.get('/api/leads');
        const crmQueue = Array.isArray(leadsRes.data)
          ? leadsRes.data.filter(
              (l: any) =>
                l.id !== prevLeadId &&
                l.lead_source !== 'Phone Sync' &&
                l.lead_source !== 'Direct Dial'
            )
          : [];
        const nextLead =
          crmQueue.find((l: any) => l.lead_status === 'New') ||
          crmQueue.find((l: any) => l.lead_status === 'Not Connected' || l.lead_status === 'Not Contacted') ||
          null;
        if (nextLead) {
          const isUnk = !nextLead.customer_name || nextLead.customer_name.startsWith('Unknown (');
          setNextCallPrompt({
            leadId: nextLead.id,
            name: isUnk ? 'Unknown' : nextLead.customer_name,
            phone: nextLead.mobile_number,
          });
        }
      } catch {
        // ignore next lead lookup failure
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

  return (
    <>
      {minimized ? (
        <div
          ref={panelRef}
          style={pos ? { left: `${pos.x}px`, top: `${pos.y}px`, right: 'auto', bottom: 'auto' } : undefined}
          className="fixed bottom-5 right-5 z-40"
        >
          <button
            type="button"
            onPointerDown={startDrag}
            onPointerMove={handleDragMove}
            onPointerUp={handleIconPointerUp}
            onPointerCancel={handleDragEnd}
            onClick={(e) => {
              if (e.detail === 0) setMinimized(false);
            }}
            title="Open Dialler (drag to move)"
            aria-label="Open Dialler"
            className={`relative w-14 h-14 rounded-full bg-zinc-900/95 hover:bg-zinc-800 text-white shadow-2xl border-2 flex items-center justify-center cursor-pointer active:cursor-grabbing select-none touch-none transition ${
              isCallActive
                ? 'border-emerald-400 ring-4 ring-emerald-500/25'
                : callRequestId && endedAt && !showDisposition
                ? 'border-amber-400 ring-4 ring-amber-500/25'
                : 'border-zinc-500/60 hover:border-zinc-300'
            }`}
          >
            <Phone
              className={`w-6 h-6 ${
                isCallActive
                  ? 'text-emerald-400 animate-pulse'
                  : deviceOnline
                  ? 'text-emerald-400'
                  : 'text-rose-400'
              }`}
            />
            <span
              className={`absolute top-0.5 right-0.5 w-3.5 h-3.5 rounded-full border-2 border-zinc-900 ${
                deviceOnline ? 'bg-emerald-400' : 'bg-rose-400'
              }`}
            />
            {isCallActive && connectedAt && (
              <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full bg-emerald-600 text-white font-mono text-[9px] font-bold whitespace-nowrap shadow">
                {formatDuration(elapsedSeconds)}
              </span>
            )}
            {!isCallActive && callRequestId && endedAt && !showDisposition && (
              <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[9px] font-bold whitespace-nowrap shadow">
                Save
              </span>
            )}
          </button>
        </div>
      ) : (
      <div
        ref={panelRef}
        style={pos ? { left: `${pos.x}px`, top: `${pos.y}px`, right: 'auto', bottom: 'auto' } : undefined}
        className="fixed bottom-5 right-5 z-40 w-72 rounded-2xl bg-zinc-800/95 text-white shadow-2xl border border-zinc-500/40 overflow-hidden"
      >
        {/* Draggable Header (minimizes to floating dialler icon; never disappears) */}
        <div
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={handleDragEnd}
          onPointerCancel={handleDragEnd}
          title="Drag to move dialler anywhere on screen"
          className="bg-zinc-900/90 text-white px-3.5 py-2.5 flex items-center justify-between border-b border-zinc-700 cursor-grab active:cursor-grabbing select-none touch-none"
        >
          <div className="flex items-center gap-2 min-w-0">
            <GripHorizontal className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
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
              type="button"
              onClick={() => setShowHistory(!showHistory)}
              title="Recent Calls"
              aria-label="Recent Calls"
              className="p-1 rounded hover:bg-zinc-700 text-zinc-300"
            >
              <History className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setMinimized(true)}
              title="Minimize to icon"
              aria-label="Minimize dialler"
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
              <div className="relative border-b border-zinc-600 pb-2">
                {customerName && !customerName.startsWith('Unknown (') && (
                  <div className="text-[11px] text-emerald-300 font-semibold truncate mb-0.5">{customerName}</div>
                )}
                <div className="flex items-center gap-1">
                  <input
                    id="dialler-phone-input"
                    name="dialler_phone"
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    onFocus={() => searchMatches.length > 0 && setShowSuggestions(true)}
                    placeholder="Contact number"
                    className="w-full text-base font-mono bg-transparent text-white placeholder-zinc-400 focus:outline-none"
                  />
                  {phone && (
                    <button
                      type="button"
                      onClick={() => setPhone(phone.slice(0, -1))}
                      className="p-1 text-zinc-300 hover:text-white"
                      title="Backspace"
                    >
                      <Delete className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <div className="mt-1 text-[10px] text-zinc-300">{statusText}</div>

                {/* Live Contact Suggestions Dropdown */}
                {showSuggestions && searchMatches.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-zinc-900 border border-zinc-600 rounded-xl shadow-2xl overflow-hidden max-h-48 overflow-y-auto">
                    {searchMatches.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setPhone(m.mobile_number);
                          setCustomerName(m.customer_name);
                          setLeadId(m.id);
                          setShowSuggestions(false);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-zinc-700/80 border-b border-zinc-800 last:border-b-0 flex items-center justify-between gap-2 transition"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{m.customer_name}</div>
                          <div className="text-[11px] font-mono text-emerald-300">{m.mobile_number}</div>
                        </div>
                        <span className="shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-600">
                          {m.lead_source === 'Phone Sync' ? 'Contact' : m.lead_status}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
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
                  <button
                    type="button"
                    onClick={() =>
                      phone.trim().length >= 7 &&
                      setWaTarget({
                        phoneNumber: phone.trim(),
                        customerName: customerName || undefined,
                        leadId: leadId || null,
                      })
                    }
                    disabled={phone.trim().length < 7}
                    title="Send WhatsApp Message"
                    className="w-11 h-11 rounded-full flex items-center justify-center bg-[#25D366] hover:bg-[#1ebe57] disabled:opacity-40 text-white transition shadow-lg"
                  >
                    <WhatsAppIcon className="w-5 h-5" />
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
      )}

      {/* Automatic Call Disposition Modal */}
      {callRequestId && showDisposition && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[92vh] flex flex-col bg-white text-slate-900 rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            {/* Header */}
            <div className="bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-900 text-white px-5 py-4 flex items-center justify-between shrink-0">
              <div className="min-w-0 pr-3">
                <div className="text-[11px] uppercase tracking-wider text-indigo-300 font-semibold">
                  Call Disposition
                </div>
                <div className="text-base font-bold truncate">
                  {customerName && !customerName.startsWith('Unknown (') ? customerName : 'Unknown'}
                </div>
                <div className="text-xs font-mono text-indigo-200">{phone}</div>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    localStorage.removeItem('mo_crm_active_call_id');
                    setShowDisposition(false);
                    setDispositionError('');
                    setOutcome('');
                    setCallRequestId(null);
                    setConnectedAt(null);
                    setEndedAt(null);
                    setElapsedSeconds(0);
                    setCallStatus('Ready');
                    await handleCall();
                  }}
                  title="Redial this number immediately without saving a disposition"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-bold shadow-md transition"
                >
                  <Phone className="w-3.5 h-3.5" />
                  Call Back
                </button>
                <div className="text-right">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 font-mono text-sm font-bold text-emerald-300">
                    <Clock className="w-3.5 h-3.5" />
                    {formatDuration(elapsedSeconds)}
                  </div>
                  {callDateTime && (
                    <div className="text-[10px] text-indigo-200 mt-1">
                      {new Date(callDateTime).toLocaleTimeString()}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {dispositionError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-semibold">
                  {dispositionError}
                </div>
              )}

              {/* Save Unknown Contact Option */}
              {(!customerName || customerName.startsWith('Unknown (')) && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 space-y-2">
                  <div className="text-xs font-bold text-amber-900">
                    Save Unknown Number as Contact (Optional)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={saveName}
                      onChange={(e) => setSaveName(e.target.value)}
                      placeholder="Contact Name"
                      className="text-xs border border-amber-300 rounded-lg px-3 py-2 bg-white"
                    />
                    <input
                      type="text"
                      value={saveCity}
                      onChange={(e) => setSaveCity(e.target.value)}
                      placeholder="City / Company"
                      className="text-xs border border-amber-300 rounded-lg px-3 py-2 bg-white"
                    />
                  </div>
                </div>
              )}

              {/* Mandatory Disposition Selection */}
              <div>
                <div className="text-xs font-bold text-slate-700 uppercase tracking-wide mb-2">
                  Select Outcome <span className="text-rose-600">*</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {DISPOSITIONS.map((o) => (
                    <button
                      key={o}
                      type="button"
                      onClick={() => {
                        setOutcome(o);
                        setDispositionError('');
                      }}
                      className={`px-3 py-2.5 rounded-xl text-xs font-semibold border transition text-left ${
                        outcome === o
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-md ring-2 ring-emerald-200'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-indigo-50 hover:border-indigo-200'
                      }`}
                    >
                      {o}
                    </button>
                  ))}
                </div>
              </div>

              {/* Remarks + Quick WhatsApp */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                    Call Remarks
                  </label>
                  <button
                    type="button"
                    onClick={handleSendDispositionWhatsApp}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#25D366] hover:bg-[#1ebe57] text-white text-[11px] font-bold shadow-sm transition"
                  >
                    <WhatsAppIcon className="w-4 h-4" />
                    Send WhatsApp
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Write call notes or WhatsApp message..."
                  className="w-full text-xs border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>

              {/* Digital Callback Date & Time Card */}
              <div className={`rounded-xl border overflow-hidden ${outcome === 'Follow-up Required' ? 'border-purple-500 ring-2 ring-purple-200 bg-purple-50/70' : 'border-purple-200 bg-purple-50/50'}`}>
                <div className="bg-gradient-to-r from-fuchsia-600 to-purple-600 text-white px-3.5 py-2 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                    <CalendarClock className="w-4 h-4" />
                    Callback Date &amp; Time
                    {outcome === 'Follow-up Required' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-300 text-indigo-950 font-bold">
                        Required *
                      </span>
                    )}
                  </span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setQuickCallback('1h')}
                      className="text-[10px] px-2 py-0.5 rounded-full bg-white/20 hover:bg-white/30 font-semibold"
                    >
                      +1 Hr
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuickCallback('tomorrow')}
                      className="text-[10px] px-2 py-0.5 rounded-full bg-white/20 hover:bg-white/30 font-semibold"
                    >
                      Tomorrow
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuickCallback('2days')}
                      className="text-[10px] px-2 py-0.5 rounded-full bg-white/20 hover:bg-white/30 font-semibold"
                    >
                      +2 Days
                    </button>
                  </div>
                </div>
                <div className="p-3">
                  <CallbackDateTimePicker
                    date={nextFollowupDate}
                    time={nextFollowupTime}
                    leadId={leadId}
                    onChange={(d, t) => {
                      setNextFollowupDate(d);
                      setNextFollowupTime(t);
                      setDispositionError('');
                    }}
                    onConflictChange={setFollowupConflict}
                  />
                </div>
              </div>

              {/* Single Prominent Big Save Button */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleSaveOutcome}
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl bg-gradient-to-r from-indigo-950 to-indigo-800 hover:from-indigo-900 hover:to-indigo-700 text-white text-sm font-bold shadow-lg transition disabled:opacity-50"
                >
                  <CheckCircle2 className="w-5 h-5" />
                  {loading
                    ? 'Saving...'
                    : saveName.trim()
                    ? 'Save Contact & Disposition'
                    : 'Save Disposition'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Next Person Call or Dismiss Popup */}
      {nextCallPrompt && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-center">
            <div className="bg-gradient-to-r from-emerald-600 to-teal-600 text-white px-5 py-3 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider">Next Call</span>
              <button
                type="button"
                onClick={() => setNextCallPrompt(null)}
                className="p-1 rounded hover:bg-white/20"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <div className="text-lg font-bold text-slate-900">{nextCallPrompt.name}</div>
                <div className="text-sm font-mono text-slate-600 mt-0.5">{nextCallPrompt.phone}</div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setNextCallPrompt(null)}
                  className="py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-bold transition"
                >
                  Dismiss
                </button>
                <button
                  type="button"
                  onClick={handleCallNextLead}
                  disabled={!deviceOnline || loading}
                  className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-bold shadow-md transition"
                >
                  <Phone className="w-4 h-4" />
                  Call
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <WhatsAppModal target={waTarget} onClose={() => setWaTarget(null)} />
    </>
  );
};
