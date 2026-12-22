import React, { useEffect, useState, useRef } from 'react';
import {
  Send, Paperclip, X, FileText, Download, Trash2, Users
} from 'lucide-react';
import { api, getApiBaseUrl } from '../services/api';
import { useAuth } from '../contexts/AuthContext';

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

function formatMsgTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).toUpperCase();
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
        className="underline font-medium break-all text-sky-700 hover:text-sky-900"
      >
        {part}
      </a>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

export const TeamChatPage: React.FC = () => {
  const { user, token } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [text, setText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [previewImg, setPreviewImg] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastCountRef = useRef<number>(0);

  const loadMessages = async (scrollIfNew = false) => {
    try {
      const res = await api.get('/api/chat/messages?limit=200');
      const rows: ChatMsg[] = res.data || [];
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
    const timer = setInterval(() => loadMessages(true), 4000);
    return () => clearInterval(timer);
  }, []);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !selectedFile) return;
    setSending(true);
    setError('');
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

  const fileUrl = (storedName: string, download = false) =>
    `${getApiBaseUrl()}/api/chat/files/${encodeURIComponent(storedName)}?token=${encodeURIComponent(token || '')}${download ? '&download=1' : ''}`;

  return (
    <div className="flex flex-col h-[calc(100vh-130px)] min-h-[500px] bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      {/* WhatsApp-Style Group Header (No call/video buttons) */}
      <div className="bg-[#075E54] text-white px-5 py-3.5 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center">
            <Users className="w-5 h-5 text-emerald-200" />
          </div>
          <div>
            <div className="text-sm font-bold leading-tight">MO CRM Team Chat</div>
            <div className="text-[11px] text-emerald-100">
              Admin &amp; All Advisors • Share messages, links, images, PDFs, audio &amp; video
            </div>
          </div>
        </div>
        <span className="hidden sm:inline-flex text-[11px] px-2.5 py-1 rounded-full bg-white/15 text-emerald-50 font-semibold">
          {messages.length} messages
        </span>
      </div>

      {/* Chat Messages Area */}
      <div
        className="flex-1 overflow-y-auto p-4 space-y-3"
        style={{ backgroundColor: '#EFEAE2' }}
      >
        {messages.length === 0 && (
          <div className="text-center py-12">
            <div className="inline-block bg-white/90 text-slate-600 text-xs font-medium px-4 py-2 rounded-xl shadow-sm">
              Welcome to MO CRM Team Chat. Share advisory PDFs, links, images, audio, video, or updates here!
            </div>
          </div>
        )}

        {messages.map((m) => {
          const isMine = user?.id === m.sender_id;
          const mime = (m.file_mime || '').toLowerCase();
          const fName = (m.file_name || '').toLowerCase();
          const isImage = mime.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(fName);
          const isVideo = mime.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(fName);
          const isAudio = mime.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac)$/i.test(fName);

          return (
            <div
              key={m.id}
              className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`group relative max-w-[82%] sm:max-w-[68%] rounded-2xl px-3.5 py-2.5 shadow-sm ${
                  isMine ? 'bg-[#DCF8C6] text-slate-900 rounded-tr-sm' : 'bg-white text-slate-900 rounded-tl-sm'
                }`}
              >
                {!isMine && (
                  <div className="flex items-center gap-1.5 mb-1">
                    <span className="text-[11px] font-bold text-[#075E54]">{m.sender_name}</span>
                    {m.sender_role === 'ADMIN' && (
                      <span className="text-[9px] px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-800 font-bold">
                        ADMIN
                      </span>
                    )}
                  </div>
                )}

                {m.file_stored_name && (
                  <div className="mb-1.5">
                    {isImage && (
                      <img
                        src={fileUrl(m.file_stored_name)}
                        alt={m.file_name || 'Image'}
                        onClick={() => setPreviewImg(fileUrl(m.file_stored_name!))}
                        className="max-h-64 rounded-xl cursor-pointer object-cover border border-black/5"
                      />
                    )}
                    {isVideo && (
                      <video
                        controls
                        preload="metadata"
                        src={fileUrl(m.file_stored_name)}
                        className="max-h-64 rounded-xl bg-black w-full"
                      />
                    )}
                    {isAudio && (
                      <audio
                        controls
                        preload="metadata"
                        src={fileUrl(m.file_stored_name)}
                        className="w-60 max-w-full h-9"
                      />
                    )}
                    {!isImage && !isVideo && !isAudio && (
                      <a
                        href={fileUrl(m.file_stored_name, true)}
                        className="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/5 hover:bg-black/10 transition"
                      >
                        <FileText className="w-6 h-6 text-rose-600 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold truncate">{m.file_name}</div>
                          <div className="text-[10px] text-slate-500">{formatSize(m.file_size)}</div>
                        </div>
                        <Download className="w-4 h-4 text-slate-600 shrink-0" />
                      </a>
                    )}
                  </div>
                )}

                {m.message && (
                  <div className="text-[13px] whitespace-pre-wrap break-words leading-snug">
                    {renderWithLinks(m.message)}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 mt-1">
                  <span className="text-[10px] text-slate-500">{formatMsgTime(m.created_at)}</span>
                  {(isMine || isAdmin) && (
                    <button
                      type="button"
                      onClick={() => handleDelete(m.id)}
                      className="opacity-0 group-hover:opacity-100 text-rose-600 hover:text-rose-800 transition"
                      title="Delete message"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* Selected File Preview Strip */}
      {selectedFile && (
        <div className="px-4 py-2 bg-emerald-50 border-t border-emerald-200 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Paperclip className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span className="font-semibold text-emerald-950 truncate">{selectedFile.name}</span>
            <span className="text-emerald-700 shrink-0">({formatSize(selectedFile.size)})</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectedFile(null);
              if (fileInputRef.current) fileInputRef.current.value = '';
            }}
            className="p-1 text-emerald-700 hover:bg-emerald-100 rounded"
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

      {/* Composer Bar */}
      <form onSubmit={handleSend} className="p-3 bg-[#F0F2F5] border-t border-slate-200 flex items-center gap-2 shrink-0">
        <input
          ref={fileInputRef}
          id="chat-file-input"
          name="chat_file"
          type="file"
          onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="p-2.5 rounded-full bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 transition shrink-0"
          title="Attach image, video, audio, PDF or document (max 25 MB)"
        >
          <Paperclip className="w-4 h-4" />
        </button>
        <input
          id="chat-message-input"
          name="chat_message"
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type a message or paste a link..."
          className="flex-1 px-4 py-2.5 rounded-full bg-white border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400"
        />
        <button
          type="submit"
          disabled={sending || (!text.trim() && !selectedFile)}
          className="p-2.5 rounded-full bg-[#075E54] hover:bg-[#064e46] disabled:opacity-40 text-white transition shadow-sm shrink-0"
          title="Send"
        >
          <Send className="w-4 h-4" />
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
