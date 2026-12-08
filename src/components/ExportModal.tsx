import React from 'react';
import { Download, Film, X } from 'lucide-react';
import { ExportEngine } from '../engines/ExportEngine';
import { getCanvasDimensions } from '../engines/TimelineEngine';
import { AspectRatio, ExportProgress, ExportSettings } from '../types/editor';

interface ExportModalProps {
  isOpen: boolean;
  aspectRatio: AspectRatio;
  duration: number;
  settings: ExportSettings;
  progress: ExportProgress;
  downloadUrl: string | null;
  downloadFilename: string;
  onClose: () => void;
  onChangeSettings: (patch: Partial<ExportSettings>) => void;
  onStartExport: () => void;
  onCancelExport: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  aspectRatio,
  duration,
  settings,
  progress,
  downloadUrl,
  downloadFilename,
  onClose,
  onChangeSettings,
  onStartExport,
  onCancelExport,
}) => {
  if (!isOpen) return null;

  const targetH =
    settings.resolution === '1080p' ? 1080 : settings.resolution === '720p' ? 720 : 480;
  const dims = getCanvasDimensions(aspectRatio, targetH);
  const isBusy =
    progress.status === 'preparing' ||
    progress.status === 'rendering' ||
    progress.status === 'muxing';
  const webCodecsReady = ExportEngine.isWebCodecsSupported();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md bg-[#13151B] border border-white/14 text-[#ECEEF2] shadow-2xl">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-[#F59E0B]" />
            <h2 className="font-display text-sm font-semibold">Export Composition</h2>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="p-1 text-[#8891A5] hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Settings */}
        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between text-xs border-b border-white/8 pb-3">
            <span className="text-[#9BA3B4]">Output Dimensions ({aspectRatio})</span>
            <span className="font-mono-tabular text-[#ECEEF2]">
              {dims.width} × {dims.height} · {duration.toFixed(1)}s
            </span>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-[#9BA3B4]">Resolution</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(['480p', '720p', '1080p'] as const).map((res) => (
                <button
                  key={res}
                  type="button"
                  disabled={isBusy}
                  onClick={() => onChangeSettings({ resolution: res })}
                  className={`py-2 text-xs font-mono-tabular border cursor-pointer disabled:opacity-50 ${
                    settings.resolution === res
                      ? 'border-[#F59E0B] bg-[#F59E0B]/15 text-[#FBBF24]'
                      : 'border-white/10 bg-[#0B0C0E] text-[#9BA3B4] hover:text-white'
                  }`}
                >
                  {res}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-[#9BA3B4]">Frame Rate</label>
            <div className="grid grid-cols-3 gap-1.5">
              {([24, 30, 60] as const).map((fps) => (
                <button
                  key={fps}
                  type="button"
                  disabled={isBusy}
                  onClick={() => onChangeSettings({ fps })}
                  className={`py-2 text-xs font-mono-tabular border cursor-pointer disabled:opacity-50 ${
                    settings.fps === fps
                      ? 'border-[#F59E0B] bg-[#F59E0B]/15 text-[#FBBF24]'
                      : 'border-white/10 bg-[#0B0C0E] text-[#9BA3B4] hover:text-white'
                  }`}
                >
                  {fps} fps
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-[#9BA3B4]">Encoding Quality</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(['standard', 'high', 'master'] as const).map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={isBusy}
                  onClick={() => onChangeSettings({ quality: q })}
                  className={`py-2 text-xs capitalize border cursor-pointer disabled:opacity-50 ${
                    settings.quality === q
                      ? 'border-[#F59E0B] bg-[#F59E0B]/15 text-[#FBBF24]'
                      : 'border-white/10 bg-[#0B0C0E] text-[#9BA3B4] hover:text-white'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          <div className="text-[11px] text-[#8891A5] flex items-center justify-between pt-1">
            <span>Encoder Pipeline</span>
            <span className="font-mono-tabular text-[#14B8A6]">
              {webCodecsReady ? 'WebCodecs H.264 MP4' : 'MediaRecorder Stream'}
            </span>
          </div>

          {/* Progress Bar */}
          {progress.status !== 'idle' && (
            <div className="border-t border-white/8 pt-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#ECEEF2]">{progress.formatLabel}</span>
                <span className="font-mono-tabular text-[#F59E0B]">
                  {Math.round(progress.progress * 100)}%
                </span>
              </div>
              <div className="h-2 bg-[#0B0C0E] border border-white/10 overflow-hidden">
                <div
                  className="h-full bg-[#F59E0B] transition-all duration-150"
                  style={{ width: `${Math.round(progress.progress * 100)}%` }}
                />
              </div>
              {progress.totalFrames > 0 && (
                <p className="text-[11px] font-mono-tabular text-[#8891A5]">
                  Frame {progress.currentFrame} / {progress.totalFrames}
                </p>
              )}
              {progress.status === 'error' && progress.error && (
                <p className="text-xs text-[#F43F5E]">{progress.error}</p>
              )}
            </div>
          )}

          {/* Download Ready */}
          {progress.status === 'complete' && downloadUrl && (
            <a
              href={downloadUrl}
              download={downloadFilename}
              className="w-full py-2.5 px-4 bg-[#10B981] hover:bg-[#34D399] text-[#070B09] text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Download className="w-4 h-4" />
              Download {downloadFilename}
            </a>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-white/10 flex items-center justify-end gap-2">
          {isBusy ? (
            <button
              type="button"
              onClick={onCancelExport}
              className="px-4 py-2 text-xs font-medium border border-[#F43F5E]/50 text-[#F43F5E] hover:bg-[#F43F5E]/15 cursor-pointer"
            >
              Cancel Render
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium border border-white/12 text-[#C4CAD6] hover:text-white cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={onStartExport}
                className="px-4 py-2 text-xs font-semibold bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0C0E] cursor-pointer"
              >
                Render Video
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
