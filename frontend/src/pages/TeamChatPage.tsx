import React, { useEffect, useState, useRef, useMemo } from 'react';
import {
  Send, Paperclip, X, FileText, Download, Trash2, Users, Smile, CheckCheck, Copy, Check
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { fetchAuthBlobUrl, downloadAuthFile } from '../utils/authMedia';

interface ChatMsg {
  id: number;
  sender_id: number | null;
  sender_name: string;
  sender_role: string;
  message: string;
  file_name: string | null;
  file_stored_name: string | null;
  file_mime: string | null;
  file_size: number | null;
  created_at: string;
}

const QUICK_EMOJIS = ['👍', '✅', '🙏', '🔥', '📞', '📊', '💼', '🎉', '❤️', '😊', '👌', '⭐'];

function formatClock(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  }).toLowerCase();
}

function getDateGroupLabel(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const fmt = (x: Date) => x.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const now = new Date();
  const yest = new Date(now.getTime() - 86400000);
  const key = fmt(d);
  if (key === fmt(now)) return 'TODAY';
  if (key === fmt(yest)) return 'YESTERDAY';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

function formatSize(bytes?: number | null): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function renderWithLinks(text: string): React.ReactNode {
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRegex);
  return parts.map((part, i) =>
    /^https?:\/\//.test(part) ? (
      <a
        key={i}
        href={part}
        target="_blank"
        rel="noreferrer"
        className="underline font-medium break-all text-[#027eb5] hover:text-[#015e87]"
      >
        {part}
      </a>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

const ChatAttachment: React.FC<{
  msg: ChatMsg;
  onPreviewImg: (url: string) => void;
}> = ({ msg, onPreviewImg }) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const mime = (msg.file_mime || '').toLowerCase();
  const fName = (msg.file_name || '').toLowerCase();
  const isImage = mime.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(fName);
  const isVideo = mime.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(fName);
  const isAudio = mime.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac)$/i.test(fName);

  useEffect(() => {
    if (!msg.file_stored_name || (!isImage && !isVideo && !isAudio)) return;
    let active = true;
    fetchAuthBlobUrl(`/api/chat/files/${encodeURIComponent(msg.file_stored_name)}`)
      .then((u) => {
        if (active) setBlobUrl(u);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [msg.file_stored_name, isImage, isVideo, isAudio]);

  if (!msg.file_stored_name) return null;

  const handleDownload = async () => {
    if (!msg.file_stored_name) return;
    setDownloading(true);
    try {
      await downloadAuthFile(
        `/api/chat/files/${encodeURIComponent(msg.file_stored_name)}?download=1`,
        msg.file_name || msg.file_stored_name
      );
    } finally {
      setDownloading(false);
    }
  };

  if (isImage) {
    return blobUrl ? (
      <img
        src={blobUrl}
        alt={msg.file_name || 'Image'}
        onClick={() => onPreviewImg(blobUrl)}
        className="max-h-64 w-auto rounded-lg cursor-pointer object-cover border border-black/5"
      />
    ) : (
      <div className="h-32 w-48 rounded-lg bg-black/5 animate-pulse flex items-center justify-center text-[11px] text-slate-500">
        Loading image...
      </div>
    );
  }
  if (isVideo) {
    return blobUrl ? (
      <video controls preload="metadata" src={blobUrl} className="max-h-64 rounded-lg bg-black w-full" />
    ) : (
      <div className="h-28 w-52 rounded-lg bg-black/10 flex items-center justify-center text-[11px] text-slate-600">
        Loading video...
      </div>
    );
  }
  if (isAudio) {
    return blobUrl ? (
      <audio controls preload="metadata" src={blobUrl} className="w-60 max-w-full h-9" />
    ) : (
      <div className="h-9 w-56 rounded-lg bg-black/5 flex items-center justify-center text-[11px] text-slate-500">
        Loading audio...
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={handleDownload}
      disabled={downloading}
      className="w-full flex items-center gap-2.5 p-2.5 rounded-lg bg-black/5 hover:bg-black/10 transition text-left"
    >
      <FileText className="w-7 h-7 text-rose-600 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold truncate text-slate-800">{msg.file_name}</div>
        <div className="text-[10px] text-slate-500">
          {downloading ? 'Downloading...' : formatSize(msg.file_size)}
        </div>
      </div>
      <Download className="w-4 h-4 text-slate-600 shrink-0" />
    </button>
  );
};

export const TeamChatPage: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [text, setText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [previewImg, setPreviewImg] = useState<string | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastCountRef = useRef<number>(0);

  const loadMessages = async (scrollIfNew = false) => {
    try {
      const res = await api.get('/api/chat/messages?limit=200');
      const rows: ChatMsg[] = Array.isArray(res.data) ? res.data : [];
      setMessages(rows);
      if (scrollIfNew && rows.length > lastCountRef.current) {
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      }
      lastCountRef.current = rows.length;
    } catch {
      // ignore poll failure
    }
  };

  useEffect(() => {
    loadMessages(true);
    const onVis = () => {
      if (document.visibilityState === 'visible') loadMessages(false);
    };
    document.addEventListener('visibilitychange', onVis);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') loadMessages(true);
    }, 4000);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  useEffect(() => {
    if (!previewImg && !showEmoji) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewImg(null);
        setShowEmoji(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewImg, showEmoji]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !selectedFile) return;
    setSending(true);
    setError('');
    setShowEmoji(false);
    try {
      const fd = new FormData();
      fd.append('message', text.trim());
      if (selectedFile) fd.append('file', selectedFile);
      await api.post('/api/chat/messages', fd);
      setText('');
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await loadMessages(true);
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await api.delete(`/api/chat/messages/${id}`);
      await loadMessages(false);
    } catch {
      // ignore
    }
  };

  const handleCopy = (msg: ChatMsg) => {
    if (!msg.message) return;
    navigator.clipboard?.writeText(msg.message).catch(() => {});
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const grouped = useMemo(() => {
    const out: { label: string; items: ChatMsg[] }[] = [];
    for (const m of messages) {
      const lbl = getDateGroupLabel(m.created_at);
      if (!out.length || out[out.length - 1].label !== lbl) {
        out.push({ label: lbl, items: [m] });
      } else {
        out[out.length - 1].items.push(m);
      }
    }
    return out;
  }, [messages]);

  return (
    <div className="flex flex-col h-[calc(100vh-130px)] min-h-[500px] bg-white rounded-2xl border border-slate-200 shadow-md overflow-hidden">
      {/* WhatsApp-Style Header */}
      <div className="bg-[#008069] text-white px-4 sm:px-5 py-3 flex items-center justify-between shrink-0 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold leading-tight truncate">MO CRM Team Group</div>
            <div className="text-[11px] text-emerald-100 truncate">
              Admin &amp; Advisors • Files saved permanently in cloud
            </div>
          </div>
        </div>
        <span className="hidden sm:inline-flex text-[11px] px-2.5 py-1 rounded-full bg-black/15 text-emerald-50 font-semibold shrink-0">
          {messages.length} msgs
        </span>
      </div>

      {/* WhatsApp-Style Subtle Wallpaper Chat Canvas */}
      <div
        className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-3"
        style={{
          backgroundColor: '#efeae2',
          backgroundImage:
            'radial-gradient(rgba(11, 20, 26, 0.04) 1px, transparent 0), radial-gradient(rgba(11, 20, 26, 0.03) 1px, transparent 0)',
          backgroundSize: '28px 28px',
          backgroundPosition: '0 0, 14px 14px',
        }}
      >
        {messages.length === 0 && (
          <div className="text-center py-12">
            <div className="inline-block bg-[#ffeecd] text-[#54656f] text-xs font-medium px-4 py-2 rounded-lg shadow-sm border border-[#f5dfa9]">
              Messages &amp; attachments shared here are visible to Admin and all Advisors.
            </div>
          </div>
        )}

        {grouped.map((group) => (
          <div key={group.label} className="space-y-1.5">
            {/* Date Divider Pill */}
            <div className="flex justify-center my-2">
              <span className="bg-white/95 text-[#54656f] text-[10px] font-bold tracking-wide px-3 py-1 rounded-lg shadow-sm">
                {group.label}
              </span>
            </div>

            {group.items.map((m, idx) => {
              const isMine = user?.id === m.sender_id;
              const prevSame = idx > 0 && group.items[idx - 1].sender_id === m.sender_id;

              return (
                <div
                  key={m.id}
                  className={`flex ${isMine ? 'justify-end' : 'justify-start'} ${prevSame ? 'mt-0.5' : 'mt-2'}`}
                >
                  <div
                    className={`group relative max-w-[85%] sm:max-w-[66%] px-3 py-1.5 shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] ${
                      isMine
                        ? `bg-[#d9fdd3] text-[#111b21] ${prevSame ? 'rounded-lg' : 'rounded-lg rounded-tr-none'}`
                        : `bg-white text-[#111b21] ${prevSame ? 'rounded-lg' : 'rounded-lg rounded-tl-none'}`
                    }`}
                  >
                    {/* WhatsApp-style corner tail on first message of a run */}
                    {!prevSame && isMine && (
                      <span
                        aria-hidden="true"
                        className="absolute -right-2 top-0 w-0 h-0 border-t-[8px] border-t-[#d9fdd3] border-r-[8px] border-r-transparent"
                      />
                    )}
                    {!prevSame && !isMine && (
                      <span
                        aria-hidden="true"
                        className="absolute -left-2 top-0 w-0 h-0 border-t-[8px] border-t-white border-l-[8px] border-l-transparent"
                      />
                    )}

                    {!isMine && !prevSame && (
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="text-[11px] font-bold text-[#008069]">{m.sender_name}</span>
                        {m.sender_role === 'ADMIN' && (
                          <span className="text-[9px] px-1.5 rounded bg-indigo-100 text-indigo-800 font-bold">
                            ADMIN
                          </span>
                        )}
                      </div>
                    )}

                    {m.file_stored_name && (
                      <div className="mb-1">
                        <ChatAttachment msg={m} onPreviewImg={setPreviewImg} />
                      </div>
                    )}

                    {m.message && (
                      <div className="text-[13.5px] whitespace-pre-wrap break-words leading-[19px] pr-14">
                        {renderWithLinks(m.message)}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-1.5 mt-0.5">
                      {m.message && (
                        <button
                          type="button"
                          onClick={() => handleCopy(m)}
                          className="opacity-0 group-hover:opacity-100 text-[#667781] hover:text-[#111b21] transition"
                          title="Copy text"
                          aria-label="Copy message"
                        >
                          {copiedId === m.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                        </button>
                      )}
                      {(isMine || isAdmin) && (
                        <button
                          type="button"
                          onClick={() => handleDelete(m.id)}
                          className="opacity-0 group-hover:opacity-100 text-rose-600 hover:text-rose-800 transition"
                          title="Delete message"
                          aria-label="Delete message"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                      <span className="text-[10px] text-[#667781] leading-none">{formatClock(m.created_at)}</span>
                      {isMine && <CheckCheck className="w-3.5 h-3.5 text-[#53bdeb] shrink-0" />}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {/* Selected File Preview Strip */}
      {selectedFile && (
        <div className="px-4 py-2 bg-[#f0f2f5] border-t border-slate-200 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Paperclip className="w-3.5 h-3.5 text-[#008069] shrink-0" />
            <span className="font-semibold text-slate-900 truncate">{selectedFile.name}</span>
            <span className="text-slate-500 shrink-0">({formatSize(selectedFile.size)})</span>
          </div>
          <button
            type="button"
            aria-label="Remove attachment"
            onClick={() => {
              setSelectedFile(null);
              if (fileInputRef.current) fileInputRef.current.value = '';
            }}
            className="p-1 text-slate-600 hover:bg-slate-200 rounded-full"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="px-4 py-1.5 bg-rose-50 border-t border-rose-200 text-xs text-rose-700 font-semibold">
          {error}
        </div>
      )}

      {/* Quick Emoji Tray */}
      {showEmoji && (
        <div className="px-4 py-2 bg-white border-t border-slate-200 flex flex-wrap gap-2">
          {QUICK_EMOJIS.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => setText((t) => t + em)}
              className="text-xl hover:scale-125 transition p-1 rounded"
              aria-label={`Insert ${em}`}
            >
              {em}
            </button>
          ))}
        </div>
      )}

      {/* WhatsApp-Style Composer Bar */}
      <form onSubmit={handleSend} className="px-3 py-2.5 bg-[#f0f2f5] border-t border-slate-200 flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setShowEmoji((v) => !v)}
          className="p-2 rounded-full hover:bg-slate-200/80 text-[#54656f] transition shrink-0"
          title="Quick emojis"
          aria-label="Toggle emoji picker"
        >
          <Smile className="w-5 h-5" />
        </button>
        <input
          ref={fileInputRef}
          id="chat-file-input"
          name="chat_file"
          aria-label="Attach file"
          type="file"
          onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="p-2 rounded-full hover:bg-slate-200/80 text-[#54656f] transition shrink-0"
          title="Attach image, video, audio, PDF or document (max 25 MB)"
          aria-label="Attach file"
        >
          <Paperclip className="w-5 h-5" />
        </button>
        <input
          id="chat-message-input"
          name="chat_message"
          aria-label="Type a message"
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type a message"
          className="flex-1 px-4 py-2.5 rounded-lg bg-white text-[#111b21] placeholder-[#667781] text-sm focus:outline-none shadow-sm"
        />
        <button
          type="submit"
          disabled={sending || (!text.trim() && !selectedFile)}
          className="w-10 h-10 rounded-full bg-[#00a884] hover:bg-[#008f6f] disabled:opacity-40 text-white flex items-center justify-center transition shadow-sm shrink-0"
          title="Send"
          aria-label="Send message"
        >
          <Send className="w-4 h-4 ml-0.5" />
        </button>
      </form>

      {/* Lightbox for Images */}
      {previewImg && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setPreviewImg(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewImg(null)}
            aria-label="Close image preview"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewImg}
            alt="Preview"
            className="max-w-full max-h-[90vh] rounded-xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
