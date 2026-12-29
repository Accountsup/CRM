import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, RotateCcw, RotateCw, Download, X, Volume2 } from 'lucide-react';
import { formatDuration, formatPhone } from '../utils/format';

interface Props {
  url: string | null;
  downloadUrl?: string | null;
  onDownload?: () => void;
  title?: string;
  subtitle?: string;
  onClose: () => void;
}

const SPEEDS = [1, 1.25, 1.5, 2];
const BAR_COUNT = 72;

export const RecordingPlayerModal: React.FC<Props> = ({
  url,
  downloadUrl,
  onDownload,
  title,
  subtitle,
  onClose,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [peaks, setPeaks] = useState<number[]>(() => Array(BAR_COUNT).fill(0.18));
  const [loadingWave, setLoadingWave] = useState(false);

  useEffect(() => {
    if (!url) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [url, onClose]);

  // Decode audio into real normalized waveform peaks
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setLoadingWave(true);

    (async () => {
      try {
        const resp = await fetch(url);
        const buf = await resp.arrayBuffer();
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const decoded = await ctx.decodeAudioData(buf);
        const channel = decoded.getChannelData(0);
        const blockSize = Math.max(1, Math.floor(channel.length / BAR_COUNT));
        const nextPeaks: number[] = [];
        let maxPeak = 0.01;
        for (let i = 0; i < BAR_COUNT; i++) {
          const start = i * blockSize;
          let sum = 0;
          for (let j = 0; j < blockSize && start + j < channel.length; j++) {
            const v = Math.abs(channel[start + j]);
            if (v > sum) sum = v;
          }
          if (sum > maxPeak) maxPeak = sum;
          nextPeaks.push(sum);
        }
        if (!cancelled) {
          setPeaks(nextPeaks.map((p) => Math.max(0.08, p / maxPeak)));
          if (decoded.duration > 0) setDuration(decoded.duration);
        }
        await ctx.close();
      } catch {
        // Fallback gentle wave pattern if browser refuses decoding
        if (!cancelled) {
          setPeaks(Array.from({ length: BAR_COUNT }, (_, i) => 0.25 + 0.55 * Math.abs(Math.sin(i * 0.42))));
        }
      } finally {
        if (!cancelled) setLoadingWave(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [url]);

  if (!url) return null;

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
    } else {
      try {
        await el.play();
      } catch {
        // ignore autoplay errors
      }
    }
  };

  const seekBy = (deltaSec: number) => {
    const el = audioRef.current;
    if (!el) return;
    const max = duration || el.duration || 0;
    el.currentTime = Math.min(Math.max(0, el.currentTime + deltaSec), max || el.currentTime + Math.max(0, deltaSec));
  };

  const seekToBar = (index: number) => {
    const el = audioRef.current;
    const max = duration || el?.duration || 0;
    if (!el || max <= 0) return;
    el.currentTime = (index / BAR_COUNT) * max;
  };

  const cycleSpeed = (nextSpeed: number) => {
    setSpeed(nextSpeed);
    if (audioRef.current) audioRef.current.playbackRate = nextSpeed;
  };

  const progressRatio = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-indigo-950 text-white px-5 py-3.5 flex items-center justify-between">
          <div className="min-w-0 pr-3">
            <div className="text-[11px] uppercase tracking-wider text-indigo-300 font-semibold flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
              Call Recording Player
            </div>
            <div className="text-sm font-bold truncate">{title || 'Call Recording'}</div>
            {subtitle && <div className="text-[11px] font-mono text-indigo-200">{formatPhone(subtitle)}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/15 shrink-0"
            aria-label="Close player"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <audio
            ref={audioRef}
            src={url}
            preload="metadata"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => {
              if (e.currentTarget.duration && Number.isFinite(e.currentTarget.duration)) {
                setDuration(e.currentTarget.duration);
              }
            }}
          />

          {/* Interactive Sound Waveform */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div className="h-24 flex items-center justify-between gap-[3px]" aria-label="Audio waveform">
              {peaks.map((amp, i) => {
                const ratio = i / BAR_COUNT;
                const played = ratio <= progressRatio;
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => seekToBar(i)}
                    title={`Jump to ${formatDuration(ratio * duration)}`}
                    className={`flex-1 rounded-full transition-colors cursor-pointer ${
                      played ? 'bg-indigo-600' : 'bg-slate-300 hover:bg-indigo-300'
                    }`}
                    style={{ height: `${Math.round(amp * 100)}%` }}
                  />
                );
              })}
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 mt-2">
              <span className="font-semibold text-indigo-900">{formatDuration(currentTime)}</span>
              <span>{loadingWave ? 'Analyzing sound wave...' : 'Click wave to jump'}</span>
              <span>{formatDuration(duration)}</span>
            </div>
          </div>

          {/* Transport Controls */}
          <div className="flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => seekBy(-10)}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              title="Rewind 10 seconds"
            >
              <RotateCcw className="w-4 h-4" />
              -10s
            </button>
            <button
              type="button"
              onClick={togglePlay}
              className="w-12 h-12 rounded-full bg-indigo-950 hover:bg-indigo-900 text-white flex items-center justify-center shadow-lg transition"
              title={playing ? 'Pause' : 'Play'}
            >
              {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={() => seekBy(10)}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              title="Forward 10 seconds"
            >
              +10s
              <RotateCw className="w-4 h-4" />
            </button>
          </div>

          {/* Speed Selector + Download */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="inline-flex items-center gap-1 bg-slate-100 rounded-xl p-1">
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => cycleSpeed(s)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                    speed === s ? 'bg-indigo-950 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>
            {onDownload ? (
              <button
                type="button"
                onClick={onDownload}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </button>
            ) : downloadUrl ? (
              <a
                href={downloadUrl}
                download
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </a>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
