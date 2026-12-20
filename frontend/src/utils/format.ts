export function formatPhone(raw?: string | null): string {
  if (!raw) return '-';
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length === 10) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    const d = digits.slice(1);
    return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    const d = digits.slice(2);
    return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
  }
  return String(raw).trim();
}

export function formatDate(value?: string | Date | null): string {
  if (!value) return '-';
  const d = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00`)
    : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(value?: string | Date | null): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const datePart = d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).toUpperCase();
  return `${datePart}, ${timePart}`;
}

export function formatTime12h(timeStr?: string | null): string {
  if (!timeStr) return '';
  const parts = String(timeStr).split(':');
  const hhRaw = parseInt(parts[0], 10);
  const mmRaw = parseInt(parts[1] || '0', 10);
  if (Number.isNaN(hhRaw)) return String(timeStr);
  const ampm = hhRaw >= 12 ? 'PM' : 'AM';
  const hh12 = hhRaw % 12 === 0 ? 12 : hhRaw % 12;
  return `${String(hh12).padStart(2, '0')}:${String(Number.isNaN(mmRaw) ? 0 : mmRaw).padStart(2, '0')} ${ampm}`;
}

export function formatDuration(totalSeconds?: number | null): string {
  const s = Math.max(0, Math.floor(totalSeconds || 0));
  const hrs = String(Math.floor(s / 3600)).padStart(2, '0');
  const mins = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const secs = String(s % 60).padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

export function getDispositionBadgeClass(outcome?: string | null): string {
  const o = (outcome || '').toLowerCase();
  if (o.includes('no answer') || o.includes('no response') || o.includes('missed') || o.includes('not reachable')) {
    return 'bg-red-50 text-red-700 border-red-200';
  }
  if (o.includes('connected')) {
    return 'bg-blue-50 text-blue-700 border-blue-200';
  }
  if (o.includes('interested') && !o.includes('not interested')) {
    return 'bg-orange-50 text-orange-700 border-orange-200';
  }
  if (o.includes('not interested') || o.includes('wrong number')) {
    return 'bg-slate-100 text-slate-700 border-slate-300';
  }
  if (o.includes('call back') || o.includes('callback') || o.includes('follow')) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (o.includes('meeting')) {
    return 'bg-violet-50 text-violet-700 border-violet-200';
  }
  if (o.includes('converted') || o.includes('opened') || o.includes('success')) {
    return 'bg-green-50 text-green-700 border-green-200';
  }
  if (o.includes('busy')) {
    return 'bg-amber-50 text-amber-700 border-amber-200';
  }
  if (o.includes('switched off')) {
    return 'bg-slate-200 text-slate-800 border-slate-300';
  }
  return 'bg-indigo-50 text-indigo-700 border-indigo-200';
}
