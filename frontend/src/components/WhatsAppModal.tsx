import React, { useState, useEffect } from 'react';
import { Send, X } from 'lucide-react';
import { WhatsAppIcon } from './WhatsAppIcon';
import { useAuth } from '../contexts/AuthContext';
import { sendWhatsAppSmart } from './ContactDetailDrawer';

export interface WhatsAppTarget {
  phoneNumber: string;
  customerName?: string;
  leadId?: number | null;
}

interface Props {
  target: WhatsAppTarget | null;
  onClose: () => void;
}

export const WhatsAppModal: React.FC<Props> = ({ target, onClose }) => {
  const { user } = useAuth();
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const advisorName = user?.full_name?.split(' ')[0] || user?.full_name || 'Advisor';
  const rawName = target?.customerName || '';
  const isUnknown = !rawName || rawName.startsWith('Unknown (') || rawName === 'Unknown';
  const clientGreeting = isUnknown ? "Sir/Ma'am" : rawName;

  const templates = [
    `Hello Sir/Ma'am, I am ${advisorName} from Motilal Oswal. This is a greeting message. Please save my number so that we can contact you further.`,
    `Hello ${clientGreeting}, I am ${advisorName} from Motilal Oswal. Sharing Demat & Trading account opening details with you.`,
    `Hello ${clientGreeting}, I am ${advisorName} from Motilal Oswal. Following up on our call regarding investment opportunities.`,
    `Hello ${clientGreeting}, I am ${advisorName} from Motilal Oswal. Please let me know a convenient time to connect.`,
  ];

  useEffect(() => {
    if (target) {
      setMessage(templates[0]);
      setStatusMsg('');
    }
  }, [target]);

  if (!target) return null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    setSending(true);
    setStatusMsg('');
    try {
      const via = await sendWhatsAppSmart(target.phoneNumber, message.trim(), target.leadId);
      setStatusMsg(
        via === 'phone'
          ? 'WhatsApp opened on your Android phone with this message!'
          : 'Phone offline — opened WhatsApp in browser.'
      );
      setTimeout(() => onClose(), 1200);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-[#075E54] text-white px-5 py-3.5 flex items-center justify-between">
          <div>
            <div className="text-sm font-bold flex items-center gap-2">
              <WhatsAppIcon className="w-5 h-5 text-[#25D366]" />
              Send WhatsApp Message
            </div>
            <div className="text-[11px] text-emerald-100 font-mono">
              {isUnknown ? 'Unknown' : rawName} • {target.phoneNumber}
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-white/15">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSend} className="p-5 space-y-3.5">
          <div>
            <div className="text-[11px] font-bold text-slate-500 uppercase mb-1.5">
              Choose a Ready-Made Greeting
            </div>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {templates.map((tpl, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setMessage(tpl)}
                  className={`w-full text-left text-xs px-3 py-2 rounded-xl border transition ${
                    message === tpl
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-950 font-medium'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-emerald-50/50'
                  }`}
                >
                  {tpl}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
              Your Message (Editable)
            </label>
            <textarea
              rows={3}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Type your personalized WhatsApp message..."
              className="w-full text-xs border border-slate-300 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-300"
            />
          </div>

          {statusMsg && (
            <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
              {statusMsg}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={sending || !message.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {sending ? 'Sending...' : 'Send on WhatsApp'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
