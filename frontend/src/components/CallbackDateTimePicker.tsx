import React, { useState, useMemo, useEffect } from 'react';
import { CalendarClock, ChevronLeft, ChevronRight, Clock, Calendar, AlertTriangle } from 'lucide-react';
import { api } from '../services/api';
import { formatTime12h } from '../utils/format';

interface BookedSlot {
  id: number;
  time: string; // HH:mm
  customer_name: string;
}

interface Props {
  date: string; // YYYY-MM-DD
  time: string; // HH:mm (24h)
  onChange: (date: string, time: string) => void;
  excludeFollowUpId?: number;
  leadId?: number | null;
  checkConflicts?: boolean;
  onConflictChange?: (message: string | null) => void;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const HOURS_12 = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];

export const CALLBACK_REASONS = [
  'Share brochure',
  'Confirm meeting',
  'Will add fund',
  'Discuss Demat account opening',
  'Query regarding commodities',
  'Query regarding equities',
  'Call back later',
];

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDisplay(dateStr: string, timeStr: string): string {
  if (!dateStr) return 'Select Callback Date & Time';
  const d = new Date(`${dateStr}T12:00:00`);
  const dLabel = isNaN(d.getTime())
    ? dateStr
    : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  if (!timeStr) return `${dLabel} • Select Time`;
  const [hhRaw, mmRaw] = timeStr.split(':').map(Number);
  const ampm = hhRaw >= 12 ? 'PM' : 'AM';
  const hh12 = hhRaw % 12 === 0 ? 12 : hhRaw % 12;
  return `${dLabel} • ${String(hh12).padStart(2, '0')}:${String(mmRaw || 0).padStart(2, '0')} ${ampm}`;
}

export const CallbackDateTimePicker: React.FC<Props> = ({
  date,
  time,
  onChange,
  excludeFollowUpId,
  leadId,
  checkConflicts = true,
  onConflictChange,
}) => {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'date' | 'time'>('date');
  const [bookedSlots, setBookedSlots] = useState<BookedSlot[]>([]);

  const initialDate = date ? new Date(`${date}T12:00:00`) : new Date();
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());

  // Parse current 24h time into 12h clock state
  const parsedTime = useMemo(() => {
    const [h24, m] = (time || '11:00').split(':').map((n) => parseInt(n, 10) || 0);
    return {
      hour12: h24 % 12 === 0 ? 12 : h24 % 12,
      minute: String(Math.floor(m / 5) * 5).padStart(2, '0'),
      ampm: (h24 >= 12 ? 'PM' : 'AM') as 'AM' | 'PM',
    };
  }, [time]);

  const [hour12, setHour12] = useState(parsedTime.hour12);
  const [minute, setMinute] = useState(parsedTime.minute);
  const [ampm, setAmpm] = useState<'AM' | 'PM'>(parsedTime.ampm);

  useEffect(() => {
    setHour12(parsedTime.hour12);
    setMinute(parsedTime.minute);
    setAmpm(parsedTime.ampm);
  }, [parsedTime.hour12, parsedTime.minute, parsedTime.ampm]);

  useEffect(() => {
    if (!date) return;
    const d = new Date(`${date}T12:00:00`);
    if (!isNaN(d.getTime())) {
      setViewYear(d.getFullYear());
      setViewMonth(d.getMonth());
    }
  }, [date]);

  useEffect(() => {
    if (!checkConflicts || !date) {
      setBookedSlots([]);
      return;
    }
    let active = true;
    const loadBooked = async () => {
      try {
        const params: Record<string, string | number> = { followup_date: date };
        if (excludeFollowUpId) params.exclude_id = excludeFollowUpId;
        if (leadId) params.lead_id = leadId;
        const res = await api.get('/api/followups/booked-slots', { params });
        if (active) setBookedSlots(Array.isArray(res.data?.slots) ? res.data.slots : []);
      } catch {
        if (active) setBookedSlots([]);
      }
    };
    loadBooked();
    window.addEventListener('mo-crm:leads-updated', loadBooked);
    return () => {
      active = false;
      window.removeEventListener('mo-crm:leads-updated', loadBooked);
    };
  }, [date, excludeFollowUpId, leadId, checkConflicts]);

  const normalizedTime = time ? String(time).slice(0, 5) : '';
  const conflictSlot = useMemo(() => {
    if (!checkConflicts || !date || !normalizedTime) return null;
    return bookedSlots.find((s) => s.time === normalizedTime) || null;
  }, [checkConflicts, date, normalizedTime, bookedSlots]);

  const conflictMessage = conflictSlot
    ? `${formatTime12h(conflictSlot.time)} is already booked with ${conflictSlot.customer_name}. Please pick another time.`
    : null;

  useEffect(() => {
    onConflictChange?.(conflictMessage);
  }, [conflictMessage, onConflictChange]);

  const bookedByTime = useMemo(() => {
    const map = new Map<string, BookedSlot>();
    for (const s of bookedSlots) map.set(s.time, s);
    return map;
  }, [bookedSlots]);

  const commitTime = (h12: number, min: string, ap: 'AM' | 'PM', targetDate = date) => {
    let h24 = h12 % 12;
    if (ap === 'PM') h24 += 12;
    const tStr = `${String(h24).padStart(2, '0')}:${min}`;
    const dStr = targetDate || getLocalTodayIso();
    onChange(dStr, tStr);
  };

  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

  const calendarDays = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const totalDays = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: (number | null)[] = Array(firstDay).fill(null);
    for (let d = 1; d <= totalDays; d++) cells.push(d);
    return cells;
  }, [viewYear, viewMonth]);

  const selectDay = (day: number) => {
    const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    commitTime(hour12, minute, ampm, iso);
    setStep('time');
  };

  const shiftMonth = (dir: number) => {
    const nd = new Date(viewYear, viewMonth + dir, 1);
    setViewYear(nd.getFullYear());
    setViewMonth(nd.getMonth());
  };

  const todayIso = getLocalTodayIso();
  const currentH24 = (() => {
    let h = hour12 % 12;
    if (ampm === 'PM') h += 12;
    return h;
  })();

  return (
    <div className="space-y-2">
      {/* Single Merged Clickable Trigger */}
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setStep('date');
        }}
        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white border text-left shadow-sm transition ${
          conflictMessage
            ? 'border-rose-500 ring-2 ring-rose-100'
            : 'border-purple-300 hover:border-purple-500'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <CalendarClock className={`w-4 h-4 shrink-0 ${conflictMessage ? 'text-rose-600' : 'text-purple-600'}`} />
          <span className={`text-sm font-mono font-semibold truncate ${date ? 'text-slate-900' : 'text-slate-400'}`}>
            {formatDisplay(date, time)}
          </span>
        </div>
        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 shrink-0">
          {open ? 'Hide' : 'Pick'}
        </span>
      </button>

      {conflictMessage && (
        <div className="flex items-start gap-1.5 px-2.5 py-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] font-semibold text-rose-700">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{conflictMessage}</span>
        </div>
      )}

      {checkConflicts && date && bookedSlots.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 px-0.5">
          <span className="text-[10px] font-bold text-slate-500 uppercase mr-0.5">Booked:</span>
          {bookedSlots.slice(0, 8).map((s) => (
            <span
              key={s.id}
              title={`Already scheduled with ${s.customer_name}`}
              className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold border ${
                s.time === normalizedTime
                  ? 'bg-rose-100 text-rose-800 border-rose-300'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {formatTime12h(s.time)}
            </span>
          ))}
          {bookedSlots.length > 8 && (
            <span className="text-[10px] font-semibold text-slate-500">+{bookedSlots.length - 8} more</span>
          )}
        </div>
      )}

      {/* Expandable Calendar -> Clock Panel */}
      {open && (
        <div className="bg-white border border-purple-200 rounded-xl shadow-lg overflow-hidden">
          {/* Step Switcher Tabs */}
          <div className="grid grid-cols-2 border-b border-purple-100 bg-purple-50/60 text-xs font-bold">
            <button
              type="button"
              onClick={() => setStep('date')}
              className={`py-2 flex items-center justify-center gap-1.5 transition ${
                step === 'date' ? 'bg-purple-600 text-white' : 'text-purple-800 hover:bg-purple-100'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              1. Pick Date
            </button>
            <button
              type="button"
              onClick={() => setStep('time')}
              className={`py-2 flex items-center justify-center gap-1.5 transition ${
                step === 'time' ? 'bg-purple-600 text-white' : 'text-purple-800 hover:bg-purple-100'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              2. Pick Time
            </button>
          </div>

          {step === 'date' ? (
            <div className="p-3 space-y-2">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="p-1 rounded-lg hover:bg-slate-100 text-slate-600"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-bold text-slate-900">{monthLabel}</span>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="p-1 rounded-lg hover:bg-slate-100 text-slate-600"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400">
                {WEEKDAYS.map((w) => (
                  <div key={w}>{w}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1 text-center">
                {calendarDays.map((day, idx) => {
                  if (!day) return <div key={`e-${idx}`} />;
                  const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                  const selected = date === iso;
                  const isToday = todayIso === iso;
                  return (
                    <button
                      key={iso}
                      type="button"
                      onClick={() => selectDay(day)}
                      className={`py-1.5 rounded-lg text-xs font-semibold transition ${
                        selected
                          ? 'bg-purple-600 text-white shadow-sm'
                          : isToday
                          ? 'bg-purple-50 text-purple-700 border border-purple-300 hover:bg-purple-100'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="p-3.5 space-y-3">
              {/* Digital Clock Readout + AM/PM Toggle */}
              <div className="flex items-center justify-between bg-slate-900 text-white rounded-xl px-4 py-2.5">
                <div className="font-mono text-2xl font-bold tracking-wider">
                  {String(hour12).padStart(2, '0')}:{minute}
                </div>
                <div className="inline-flex rounded-lg bg-slate-800 p-0.5 text-xs font-bold">
                  {(['AM', 'PM'] as const).map((ap) => (
                    <button
                      key={ap}
                      type="button"
                      onClick={() => {
                        setAmpm(ap);
                        commitTime(hour12, minute, ap);
                      }}
                      className={`px-2.5 py-1 rounded-md transition ${
                        ampm === ap ? 'bg-purple-500 text-white' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {ap}
                    </button>
                  ))}
                </div>
              </div>

              {/* Hours (12-hour clock grid) */}
              <div>
                <div className="text-[10px] font-bold text-slate-400 uppercase mb-1">Hour</div>
                <div className="grid grid-cols-6 gap-1">
                  {HOURS_12.map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => {
                        setHour12(h);
                        commitTime(h, minute, ampm);
                      }}
                      className={`py-1.5 rounded-lg text-xs font-mono font-bold transition ${
                        hour12 === h
                          ? 'bg-purple-600 text-white shadow-sm'
                          : 'bg-slate-100 text-slate-700 hover:bg-purple-100'
                      }`}
                    >
                      {String(h).padStart(2, '0')}
                    </button>
                  ))}
                </div>
              </div>

              {/* Minutes (5-min steps) */}
              <div>
                <div className="text-[10px] font-bold text-slate-400 uppercase mb-1">Minute</div>
                <div className="grid grid-cols-6 gap-1">
                  {MINUTES.map((m) => {
                    const slotKey = `${String(currentH24).padStart(2, '0')}:${m}`;
                    const booked = bookedByTime.get(slotKey);
                    return (
                      <button
                        key={m}
                        type="button"
                        disabled={Boolean(booked)}
                        title={booked ? `Already booked with ${booked.customer_name}` : `Select ${slotKey}`}
                        onClick={() => {
                          setMinute(m);
                          commitTime(hour12, m, ampm);
                        }}
                        className={`py-1.5 rounded-lg text-xs font-mono font-bold transition ${
                          booked
                            ? 'bg-rose-100 text-rose-400 line-through cursor-not-allowed border border-rose-200'
                            : minute === m
                            ? 'bg-indigo-600 text-white shadow-sm'
                            : 'bg-slate-100 text-slate-700 hover:bg-indigo-100'
                        }`}
                      >
                        :{m}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setOpen(false)}
                className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
              >
                Done
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
