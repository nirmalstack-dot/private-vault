import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Maximize2,
  ChevronLeft,
  ChevronRight,
  Star,
  Download,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Info,
  ShieldCheck,
  FileText,
} from 'lucide-react';
import { vaultApi } from '../services/vaultApi';
import { useVault } from '../context/VaultContext';
import { formatBytes, formatDuration } from '../utils/format';

export default function MediaViewerModal({ items = [], activeIndex = -1, onClose, onChangeIndex, onRefresh }) {
  const { openRestoreCenter, notify } = useVault();
  const [zoom, setZoom] = useState(1);
  const [showInfo, setShowInfo] = useState(false);
  const [docPreview, setDocPreview] = useState(null);
  const [docLoading, setDocLoading] = useState(false);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);

  // Video custom controls
  const videoRef = useRef(null);
  const containerRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const file = activeIndex >= 0 && activeIndex < items.length ? items[activeIndex] : null;

  useEffect(() => {
    setZoom(1);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(file?.duration || 0);
    setDocPreview(null);
    setActiveSheetIdx(0);

    if (file && file.file_type === 'document') {
      setDocLoading(true);
      vaultApi
        .previewDocument(file.id)
        .then((res) => setDocPreview(res))
        .catch((err) => notify('error', 'Document Preview Error', err.message))
        .finally(() => setDocLoading(false));
    }
  }, [file?.id]);

  useEffect(() => {
    if (!file) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && activeIndex > 0) onChangeIndex(activeIndex - 1);
      if (e.key === 'ArrowRight' && activeIndex < items.length - 1) onChangeIndex(activeIndex + 1);
      if (file.file_type === 'image') {
        if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))));
        if (e.key === '-') setZoom((z) => Math.max(0.25, Number((z - 0.25).toFixed(2))));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [file, activeIndex, items.length, onClose, onChangeIndex]);

  if (!file) return null;

  const handleToggleFav = async () => {
    try {
      await vaultApi.toggleFavorite(file.id);
      if (onRefresh) onRefresh();
    } catch (err) {
      notify('error', 'Error', err.message);
    }
  };

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    } else {
      await containerRef.current.requestFullscreen().catch(() => {});
    }
  };

  const handleVideoLoadedMeta = () => {
    const vid = videoRef.current;
    if (!vid) return;
    setDuration(vid.duration || 0);
    // Capture real thumbnail & duration if missing
    if (!file.thumbnail_path || !file.duration) {
      const targetSeek = Math.min(1.5, (vid.duration || 0) * 0.15);
      const captureFrame = () => {
        try {
          const canvas = document.createElement('canvas');
          const maxW = 420;
          const ratio = vid.videoWidth ? Math.min(1, maxW / vid.videoWidth) : 1;
          canvas.width = Math.max(160, Math.round((vid.videoWidth || 420) * ratio));
          canvas.height = Math.max(90, Math.round((vid.videoHeight || 240) * ratio));
          const ctx = canvas.getContext('2d');
          ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
          vaultApi
            .saveVideoMeta({
              id: file.id,
              duration: vid.duration || 0,
              width: vid.videoWidth || 0,
              height: vid.videoHeight || 0,
              thumbnailDataUrl: dataUrl,
            })
            .then(() => onRefresh && onRefresh())
            .catch(() => {});
        } catch {
          // ignore canvas capture failures
        }
      };

      if (vid.readyState >= 2 && targetSeek <= 0.1) {
        captureFrame();
      } else {
        const onSeeked = () => {
          vid.removeEventListener('seeked', onSeeked);
          captureFrame();
          vid.currentTime = 0;
        };
        vid.addEventListener('seeked', onSeeked);
        vid.currentTime = targetSeek;
      }
    }
  };

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().catch(() => {});
      setPlaying(true);
    } else {
      vid.pause();
      setPlaying(false);
    }
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-[70] bg-[#06070D]/95 backdrop-blur-xl flex flex-col select-none"
    >
      {/* Top Bar */}
      <div className="h-14 px-5 border-b border-white/8 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/12 border border-emerald-500/30 text-[11px] font-medium text-emerald-300 shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            GCM Verified
          </span>
          <h3 className="text-sm font-semibold text-white truncate">{file.original_name}</h3>
          <span className="text-xs text-slate-400 shrink-0">{formatBytes(file.file_size)}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {file.file_type === 'image' && (
            <>
              <button
                onClick={() => setZoom((z) => Math.max(0.25, Number((z - 0.25).toFixed(2))))}
                className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/10"
                title="Zoom Out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-xs text-slate-300 w-12 text-center font-mono">{Math.round(zoom * 100)}%</span>
              <button
                onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
                className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/10"
                title="Zoom In"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                onClick={() => setZoom(1)}
                className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/10"
                title="Reset Zoom"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </>
          )}

          <button
            onClick={handleToggleFav}
            className={`p-2 rounded-xl transition ${
              file.is_favorite ? 'text-amber-400 bg-amber-500/15' : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
            title="Toggle Favorite"
          >
            <Star className="w-4 h-4" fill={file.is_favorite ? 'currentColor' : 'none'} />
          </button>

          <button
            onClick={() => setShowInfo((s) => !s)}
            className={`p-2 rounded-xl transition ${
              showInfo ? 'text-cyan-300 bg-cyan-500/15' : 'text-slate-300 hover:text-white hover:bg-white/10'
            }`}
            title="File Details"
          >
            <Info className="w-4 h-4" />
          </button>

          <button
            onClick={() => openRestoreCenter([file.id])}
            className="px-3 py-1.5 rounded-xl bg-white/8 hover:bg-white/15 text-xs font-medium text-slate-100 flex items-center gap-1.5"
            title="Export / Unhide"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            Export
          </button>

          <button
            onClick={toggleFullscreen}
            className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/10"
            title="Fullscreen"
          >
            <Maximize2 className="w-4 h-4" />
          </button>

          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-rose-500/30"
            title="Close Viewer (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Viewer Stage */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {activeIndex > 0 && (
          <button
            onClick={() => onChangeIndex(activeIndex - 1)}
            className="absolute left-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/60 border border-white/15 flex items-center justify-center text-white hover:bg-violet-600/70 transition"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}
        {activeIndex < items.length - 1 && (
          <button
            onClick={() => onChangeIndex(activeIndex + 1)}
            className="absolute right-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/60 border border-white/15 flex items-center justify-center text-white hover:bg-violet-600/70 transition"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}

        <div className="flex-1 flex items-center justify-center p-6 overflow-auto min-w-0">
          {file.file_type === 'image' && (
            <img
              src={`pv-media://file/${file.id}`}
              alt={file.original_name}
              style={{ transform: `scale(${zoom})` }}
              className="max-h-full max-w-full object-contain rounded-xl transition-transform duration-150 shadow-2xl"
            />
          )}

          {file.file_type === 'video' && (
            <div className="w-full max-w-5xl flex flex-col gap-3">
              <div className="relative rounded-2xl overflow-hidden bg-black border border-white/10 shadow-2xl">
                <video
                  ref={videoRef}
                  src={`pv-media://file/${file.id}`}
                  className="w-full max-h-[70vh] object-contain mx-auto"
                  muted={muted}
                  onLoadedMetadata={handleVideoLoadedMeta}
                  onTimeUpdate={() => setCurrentTime(videoRef.current?.currentTime || 0)}
                  onEnded={() => setPlaying(false)}
                  onClick={togglePlay}
                />
              </div>
              {/* Custom Cinema Controls */}
              <div className="obsidian-card rounded-2xl px-4 py-3 flex items-center gap-4">
                <button
                  onClick={togglePlay}
                  className="w-9 h-9 rounded-xl btn-vault-primary flex items-center justify-center text-white shrink-0"
                >
                  {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                </button>
                <span className="text-xs font-mono text-slate-300 w-14">{formatDuration(currentTime)}</span>
                <input
                  type="range"
                  min={0}
                  max={duration || 1}
                  step={0.1}
                  value={currentTime}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (videoRef.current) videoRef.current.currentTime = val;
                    setCurrentTime(val);
                  }}
                  className="flex-1 accent-violet-500 cursor-pointer"
                />
                <span className="text-xs font-mono text-slate-400 w-14 text-right">{formatDuration(duration)}</span>
                <button
                  onClick={() => setMuted((m) => !m)}
                  className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/10"
                >
                  {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          {file.file_type === 'document' && (
            <div className="w-full max-w-5xl h-full obsidian-card rounded-2xl overflow-hidden flex flex-col">
              {docLoading ? (
                <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
                  Decrypting document preview in memory...
                </div>
              ) : docPreview?.kind === 'pdf' ? (
                <iframe src={docPreview.url} title={file.original_name} className="w-full h-full border-0 bg-white" />
              ) : docPreview?.kind === 'text' ? (
                <pre className="p-6 text-xs sm:text-sm font-mono text-slate-200 overflow-auto whitespace-pre-wrap leading-relaxed flex-1">
                  {docPreview.text}
                </pre>
              ) : docPreview?.kind === 'docx' ? (
                <div className="p-8 overflow-auto flex-1 space-y-3 text-sm text-slate-200 leading-relaxed">
                  {docPreview.paragraphs.length === 0 ? (
                    <p className="text-slate-400">Document contains no extractable text paragraphs.</p>
                  ) : (
                    docPreview.paragraphs.map((p, idx) => <p key={idx}>{p}</p>)
                  )}
                </div>
              ) : docPreview?.kind === 'xlsx' ? (
                <div className="flex-1 flex flex-col min-h-0">
                  <div className="px-4 py-2 border-b border-white/10 flex gap-2">
                    {docPreview.sheets.map((s, idx) => (
                      <button
                        key={s.name}
                        onClick={() => setActiveSheetIdx(idx)}
                        className={`px-3 py-1 rounded-lg text-xs font-medium ${
                          activeSheetIdx === idx ? 'bg-violet-500/25 text-violet-200' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {s.name}
                      </button>
                    ))}
                  </div>
                  <div className="flex-1 overflow-auto p-4">
                    <table className="w-full text-xs border-collapse">
                      <tbody>
                        {(docPreview.sheets[activeSheetIdx]?.rows || []).map((row, rIdx) => (
                          <tr key={rIdx} className={rIdx === 0 ? 'bg-violet-500/15 font-semibold text-white' : 'border-t border-white/5'}>
                            {row.map((cell, cIdx) => (
                              <td key={cIdx} className="px-3 py-2 border border-white/8 text-slate-200">
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center gap-3 text-slate-400 p-8">
                  <FileText className="w-12 h-12 text-violet-400" />
                  <p className="text-sm text-white font-semibold">Encrypted Document Ready</p>
                  <p className="text-xs">Use Export to decrypt and open this file safely on your system.</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Metadata Sidebar */}
        {showInfo && (
          <aside className="w-80 border-l border-white/8 bg-[#10131D]/95 p-5 overflow-y-auto space-y-4 shrink-0">
            <h4 className="font-display font-bold text-sm text-white">Encryption & File Details</h4>
            <div className="space-y-3 text-xs">
              <div>
                <p className="text-slate-500">Original Name</p>
                <p className="text-slate-200 font-medium break-all mt-0.5">{file.original_name}</p>
              </div>
              <div>
                <p className="text-slate-500">Original Location</p>
                <p className="text-slate-300 break-all mt-0.5">{file.original_path}</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <p className="text-slate-500">Plain Size</p>
                  <p className="text-slate-200 mt-0.5">{formatBytes(file.file_size)}</p>
                </div>
                <div>
                  <p className="text-slate-500">Encrypted Size</p>
                  <p className="text-slate-200 mt-0.5">{formatBytes(file.encrypted_size)}</p>
                </div>
              </div>
              <div>
                <p className="text-slate-500">Cipher & Status</p>
                <p className="text-cyan-300 font-mono mt-0.5">
                  {file.encryption_algorithm?.toUpperCase()} • {file.status}
                </p>
              </div>
              <div>
                <p className="text-slate-500">SHA-256 Checksum</p>
                <p className="text-slate-400 font-mono text-[10px] break-all mt-0.5">{file.sha256_checksum}</p>
              </div>
              <div>
                <p className="text-slate-500">Base Nonce (IV)</p>
                <p className="text-slate-400 font-mono text-[10px] break-all mt-0.5">{file.encryption_iv}</p>
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
