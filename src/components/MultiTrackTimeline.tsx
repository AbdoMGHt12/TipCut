import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  EyeOff,
  Film,
  Magnet,
  Music,
  Scissors,
  Sliders,
  Trash2,
  Type,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AudioEngine } from '../engines/AudioEngine';
import { formatSecondsShort, TimelineEngine } from '../engines/TimelineEngine';
import { VideoEngine } from '../engines/VideoEngine';
import {
  AudioClip,
  BlurRegion,
  EffectSegment,
  ProjectState,
  SelectionTarget,
  TextOverlay,
  VideoClip,
} from '../types/editor';

interface MultiTrackTimelineProps {
  project: ProjectState;
  videoEngine: VideoEngine;
  audioEngine: AudioEngine;
  currentTime: number;
  totalDuration: number;
  zoomPxPerSec: number;
  snapEnabled: boolean;
  selection: SelectionTarget;
  onSeek: (time: number) => void;
  onZoomChange: (pxPerSec: number) => void;
  onToggleSnap: () => void;
  onSelect: (target: SelectionTarget) => void;
  onSplitSelected: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onAddBlurAtPlayhead: () => void;
  onAddTextAtPlayhead: () => void;
  onUpdateClip: (clipId: string, patch: Partial<VideoClip>, skipHistory?: boolean) => void;
  onUpdateBlur: (blurId: string, patch: Partial<BlurRegion>, skipHistory?: boolean) => void;
  onUpdateText: (textId: string, patch: Partial<TextOverlay>, skipHistory?: boolean) => void;
  onUpdateEffect: (fxId: string, patch: Partial<EffectSegment>, skipHistory?: boolean) => void;
  onUpdateAudio: (audioId: string, patch: Partial<AudioClip>, skipHistory?: boolean) => void;
  onBeginDrag: () => void;
  onEndDrag: () => void;
}

type TimelineDrag =
  | { kind: 'scrub' }
  | {
      kind: 'move' | 'trim-left' | 'trim-right';
      track: 'clip' | 'blur' | 'text' | 'effect' | 'audio';
      id: string;
      startClientX: number;
      initStart: number;
      initEnd: number;
      initSourceStart?: number;
      speed?: number;
      maxAssetDuration?: number;
    };

export const MultiTrackTimeline: React.FC<MultiTrackTimelineProps> = ({
  project,
  videoEngine,
  audioEngine,
  currentTime,
  totalDuration,
  zoomPxPerSec,
  snapEnabled,
  selection,
  onSeek,
  onZoomChange,
  onToggleSnap,
  onSelect,
  onSplitSelected,
  onDuplicateSelected,
  onDeleteSelected,
  onAddBlurAtPlayhead,
  onAddTextAtPlayhead,
  onUpdateClip,
  onUpdateBlur,
  onUpdateText,
  onUpdateEffect,
  onUpdateAudio,
  onBeginDrag,
  onEndDrag,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<TimelineDrag | null>(null);
  const [snapGuideTime, setSnapGuideTime] = useState<number | null>(null);

  const trackWidth = Math.max(800, Math.ceil((totalDuration + 4) * zoomPxPerSec));
  const snapThresholdSec = 10 / zoomPxPerSec;

  const tickInterval = useMemo(() => {
    if (zoomPxPerSec >= 110) return 0.5;
    if (zoomPxPerSec >= 55) return 1;
    if (zoomPxPerSec >= 28) return 2;
    return 5;
  }, [zoomPxPerSec]);

  const ticks = useMemo(() => {
    const arr: number[] = [];
    const maxT = totalDuration + 3;
    for (let t = 0; t <= maxT; t += tickInterval) {
      arr.push(Number(t.toFixed(2)));
    }
    return arr;
  }, [totalDuration, tickInterval]);

  const clientXToTime = (clientX: number): number => {
    const el = scrollContainerRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft;
    return Math.max(0, x / zoomPxPerSec);
  };

  useEffect(() => {
    if (!drag) return;

    const handleMove = (e: PointerEvent) => {
      if (drag.kind === 'scrub') {
        const raw = clientXToTime(e.clientX);
        const snapPts = TimelineEngine.getSnapPoints(project, currentTime);
        const res = TimelineEngine.snapTime(raw, snapPts, snapThresholdSec * 0.7, snapEnabled);
        setSnapGuideTime(res.snapped ? res.time : null);
        onSeek(res.time);
        return;
      }

      const deltaSec = (e.clientX - drag.startClientX) / zoomPxPerSec;
      const snapPts = TimelineEngine.getSnapPoints(project, currentTime, drag.id);
      const minLen = 0.25;

      if (drag.kind === 'move') {
        const dur = drag.initEnd - drag.initStart;
        const candidateStart = Math.max(0, drag.initStart + deltaSec);
        const snapStart = TimelineEngine.snapTime(
          candidateStart,
          snapPts,
          snapThresholdSec,
          snapEnabled
        );
        const snapEnd = TimelineEngine.snapTime(
          candidateStart + dur,
          snapPts,
          snapThresholdSec,
          snapEnabled
        );

        let nextStart = candidateStart;
        let guide: number | null = null;
        if (snapStart.snapped && (!snapEnd.snapped || Math.abs(snapStart.time - candidateStart) <= Math.abs(snapEnd.time - (candidateStart + dur)))) {
          nextStart = snapStart.time;
          guide = snapStart.time;
        } else if (snapEnd.snapped) {
          nextStart = Math.max(0, snapEnd.time - dur);
          guide = snapEnd.time;
        }
        setSnapGuideTime(guide);

        if (drag.track === 'clip') {
          onUpdateClip(drag.id, { trackStart: nextStart }, true);
        } else if (drag.track === 'blur') {
          onUpdateBlur(drag.id, { startTime: nextStart, endTime: nextStart + dur }, true);
        } else if (drag.track === 'text') {
          onUpdateText(drag.id, { startTime: nextStart, endTime: nextStart + dur }, true);
        } else if (drag.track === 'effect') {
          onUpdateEffect(drag.id, { startTime: nextStart, endTime: nextStart + dur }, true);
        } else if (drag.track === 'audio') {
          onUpdateAudio(drag.id, { trackStart: nextStart }, true);
        }
      } else if (drag.kind === 'trim-left') {
        const rawStart = Math.max(0, Math.min(drag.initEnd - minLen, drag.initStart + deltaSec));
        const snapped = TimelineEngine.snapTime(rawStart, snapPts, snapThresholdSec, snapEnabled);
        let nextStart = Math.min(drag.initEnd - minLen, snapped.time);

        if (drag.track === 'clip' && drag.initSourceStart !== undefined) {
          const speed = drag.speed || 1;
          // Prevent trimming sourceStart below 0
          const minAllowedStart = drag.initStart - drag.initSourceStart / speed;
          nextStart = Math.max(minAllowedStart, nextStart);
          const diff = nextStart - drag.initStart;
          const nextSourceStart = Math.max(0, drag.initSourceStart + diff * speed);
          onUpdateClip(
            drag.id,
            {
              trackStart: nextStart,
              duration: drag.initEnd - nextStart,
              sourceStart: nextSourceStart,
            },
            true
          );
        } else if (drag.track === 'audio' && drag.initSourceStart !== undefined) {
          const minAllowedStart = drag.initStart - drag.initSourceStart;
          nextStart = Math.max(minAllowedStart, nextStart);
          const diff = nextStart - drag.initStart;
          onUpdateAudio(
            drag.id,
            {
              trackStart: nextStart,
              duration: drag.initEnd - nextStart,
              sourceStart: Math.max(0, drag.initSourceStart + diff),
            },
            true
          );
        } else if (drag.track === 'blur') {
          onUpdateBlur(drag.id, { startTime: nextStart }, true);
        } else if (drag.track === 'text') {
          onUpdateText(drag.id, { startTime: nextStart }, true);
        } else if (drag.track === 'effect') {
          onUpdateEffect(drag.id, { startTime: nextStart }, true);
        }
        setSnapGuideTime(snapped.snapped ? nextStart : null);
      } else if (drag.kind === 'trim-right') {
        const rawEnd = Math.max(drag.initStart + minLen, drag.initEnd + deltaSec);
        const snapped = TimelineEngine.snapTime(rawEnd, snapPts, snapThresholdSec, snapEnabled);
        let nextEnd = Math.max(drag.initStart + minLen, snapped.time);

        if (drag.track === 'clip' && drag.maxAssetDuration !== undefined && drag.initSourceStart !== undefined) {
          const speed = drag.speed || 1;
          const maxClipDur = Math.max(minLen, (drag.maxAssetDuration - drag.initSourceStart) / speed);
          nextEnd = Math.min(drag.initStart + maxClipDur, nextEnd);
          const nextDur = nextEnd - drag.initStart;
          onUpdateClip(
            drag.id,
            {
              duration: nextDur,
              sourceEnd: drag.initSourceStart + nextDur * speed,
            },
            true
          );
        } else if (drag.track === 'audio' && drag.maxAssetDuration !== undefined && drag.initSourceStart !== undefined) {
          const maxDur = Math.max(minLen, drag.maxAssetDuration - drag.initSourceStart);
          nextEnd = Math.min(drag.initStart + maxDur, nextEnd);
          onUpdateAudio(drag.id, { duration: nextEnd - drag.initStart }, true);
        } else if (drag.track === 'blur') {
          onUpdateBlur(drag.id, { endTime: nextEnd }, true);
        } else if (drag.track === 'text') {
          onUpdateText(drag.id, { endTime: nextEnd }, true);
        } else if (drag.track === 'effect') {
          onUpdateEffect(drag.id, { endTime: nextEnd }, true);
        }
        setSnapGuideTime(snapped.snapped ? nextEnd : null);
      }
    };

    const handleUp = () => {
      setDrag(null);
      setSnapGuideTime(null);
      onEndDrag();
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [
    drag,
    project,
    currentTime,
    zoomPxPerSec,
    snapEnabled,
    snapThresholdSec,
    onSeek,
    onUpdateClip,
    onUpdateBlur,
    onUpdateText,
    onUpdateEffect,
    onUpdateAudio,
    onEndDrag,
  ]);

  const beginTrackDrag = (
    e: React.PointerEvent,
    action: Omit<Extract<TimelineDrag, { id: string }>, 'startClientX'>
  ) => {
    e.stopPropagation();
    onBeginDrag();
    setDrag({ ...action, startClientX: e.clientX } as TimelineDrag);
  };

  return (
    <section className="h-[225px] sm:h-[250px] shrink-0 border-t border-white/10 bg-[#0E1014] flex flex-col select-none">
      {/* Timeline Action Bar */}
      <div className="h-10 shrink-0 border-b border-white/8 bg-[#13151B] px-2.5 sm:px-3 flex items-center justify-between gap-2 overflow-x-auto studio-scroll">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onAddBlurAtPlayhead}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#14B8A6] border border-[#14B8A6]/35 bg-[#14B8A6]/10 hover:bg-[#14B8A6]/20 transition-colors whitespace-nowrap cursor-pointer min-h-[30px]"
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>+ Blur</span>
          </button>
          <button
            type="button"
            onClick={onAddTextAtPlayhead}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#F59E0B] border border-[#F59E0B]/35 bg-[#F59E0B]/10 hover:bg-[#F59E0B]/20 transition-colors whitespace-nowrap cursor-pointer min-h-[30px]"
          >
            <Type className="w-3.5 h-3.5" />
            <span>+ Text</span>
          </button>

          <div className="w-px h-4 bg-white/10 mx-1" />

          <button
            type="button"
            disabled={!selection}
            onClick={onSplitSelected}
            title="Split selected element at playhead"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#C4CAD6] hover:text-[#ECEEF2] hover:bg-white/6 disabled:opacity-35 transition-colors whitespace-nowrap cursor-pointer min-h-[30px]"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Split</span>
          </button>
          <button
            type="button"
            disabled={!selection}
            onClick={onDuplicateSelected}
            title="Duplicate selected element"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#C4CAD6] hover:text-[#ECEEF2] hover:bg-white/6 disabled:opacity-35 transition-colors whitespace-nowrap cursor-pointer min-h-[30px]"
          >
            <Copy className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Duplicate</span>
          </button>
          <button
            type="button"
            disabled={!selection}
            onClick={onDeleteSelected}
            title="Delete selected element"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#F43F5E] hover:bg-[#F43F5E]/15 disabled:opacity-35 transition-colors whitespace-nowrap cursor-pointer min-h-[30px]"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Delete</span>
          </button>
        </div>

        {/* Right: Snap & Zoom */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleSnap}
            title="Toggle Timeline Snapping"
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border transition-colors whitespace-nowrap cursor-pointer min-h-[30px] ${
              snapEnabled
                ? 'border-[#F59E0B]/50 bg-[#F59E0B]/15 text-[#FBBF24]'
                : 'border-white/10 text-[#8891A5] hover:text-[#ECEEF2]'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Snap</span>
          </button>

          <div className="flex items-center gap-1.5 border-l border-white/10 pl-2">
            <button
              type="button"
              onClick={() => onZoomChange(Math.max(20, zoomPxPerSec - 15))}
              className="p-1 text-[#8891A5] hover:text-[#ECEEF2] cursor-pointer"
              title="Zoom Out Timeline"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={20}
              max={180}
              value={zoomPxPerSec}
              onChange={(e) => onZoomChange(Number(e.target.value))}
              className="studio-slider w-16 sm:w-24"
              aria-label="Timeline Zoom"
            />
            <button
              type="button"
              onClick={() => onZoomChange(Math.min(180, zoomPxPerSec + 15))}
              className="p-1 text-[#8891A5] hover:text-[#ECEEF2] cursor-pointer"
              title="Zoom In Timeline"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Track Headers + Scrollable Multi-Track Canvas */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Pinned Left Track Column */}
        <div className="w-16 sm:w-24 shrink-0 border-r border-white/8 bg-[#111318] flex flex-col">
          <div className="h-6 border-b border-white/8 flex items-center px-2 text-[10px] font-mono-tabular text-[#6B7280]">
            TC
          </div>
          <div className="flex-1 flex flex-col divide-y divide-white/6 overflow-hidden">
            <div className="h-12 flex items-center gap-1.5 px-2 text-[11px] font-medium text-[#C4CAD6]">
              <Film className="w-3.5 h-3.5 text-[#60A5FA] shrink-0" />
              <span className="truncate">Video</span>
            </div>
            <div className="h-9 flex items-center gap-1.5 px-2 text-[11px] font-medium text-[#14B8A6]">
              <EyeOff className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Blur</span>
            </div>
            <div className="h-8 flex items-center gap-1.5 px-2 text-[11px] font-medium text-[#F59E0B]">
              <Type className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Text</span>
            </div>
            <div className="h-7 flex items-center gap-1.5 px-2 text-[11px] font-medium text-[#EA580C]">
              <Sliders className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">FX</span>
            </div>
            <div className="h-10 flex items-center gap-1.5 px-2 text-[11px] font-medium text-[#10B981]">
              <Music className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Audio</span>
            </div>
          </div>
        </div>

        {/* Horizontally Scrollable Tracks Area */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-x-auto overflow-y-hidden studio-scroll relative bg-[#0B0C0E]"
        >
          <div className="relative h-full flex flex-col" style={{ width: trackWidth }}>
            {/* Time Ruler */}
            <div
              className="h-6 shrink-0 border-b border-white/8 bg-[#12141A] relative cursor-ew-resize touch-none"
              onPointerDown={(e) => {
                onBeginDrag();
                const t = clientXToTime(e.clientX);
                onSeek(t);
                setDrag({ kind: 'scrub' });
              }}
            >
              {ticks.map((t) => (
                <div
                  key={t}
                  className="absolute top-0 bottom-0 border-l border-white/15 pointer-events-none"
                  style={{ left: t * zoomPxPerSec }}
                >
                  <span className="ml-1 text-[9px] font-mono-tabular text-[#8891A5]">
                    {formatSecondsShort(t)}
                  </span>
                </div>
              ))}
            </div>

            {/* Track Lanes */}
            <div className="flex-1 flex flex-col divide-y divide-white/6 relative">
              {/* V1: Video Clips */}
              <div className="h-12 relative bg-[#0D0F13]">
                {project.clips.map((clip) => {
                  const asset = videoEngine.getAsset(clip.assetId);
                  const isSel = selection?.kind === 'clip' && selection.id === clip.id;
                  const left = clip.trackStart * zoomPxPerSec;
                  const width = Math.max(24, clip.duration * zoomPxPerSec);
                  return (
                    <div
                      key={clip.id}
                      onPointerDown={(e) => {
                        onSelect({ kind: 'clip', id: clip.id });
                        beginTrackDrag(e, {
                          kind: 'move',
                          track: 'clip',
                          id: clip.id,
                          initStart: clip.trackStart,
                          initEnd: clip.trackStart + clip.duration,
                        });
                      }}
                      className={`absolute top-1 bottom-1 overflow-hidden cursor-grab active:cursor-grabbing flex items-stretch border ${
                        isSel
                          ? 'border-[#F59E0B] ring-1 ring-[#F59E0B]/60 z-10'
                          : 'border-white/20 hover:border-white/40'
                      } bg-[#1C2331]`}
                      style={{ left, width }}
                    >
                      {/* Thumbnail filmstrip */}
                      <div className="absolute inset-0 flex overflow-hidden opacity-70 pointer-events-none">
                        {asset?.thumbnails && asset.thumbnails.length > 0 ? (
                          asset.thumbnails.map((src, i) => (
                            <img
                              key={i}
                              src={src}
                              alt=""
                              className="h-full flex-1 object-cover min-w-[28px]"
                              draggable={false}
                            />
                          ))
                        ) : (
                          <div className="w-full h-full bg-[#1E2534]" />
                        )}
                      </div>

                      {/* Scrim + label */}
                      <div className="relative z-10 px-2 py-0.5 flex items-center justify-between w-full bg-gradient-to-r from-black/70 via-black/30 to-black/70 pointer-events-none">
                        <span className="text-[10px] font-medium text-white truncate">
                          {clip.name}
                        </span>
                        {clip.speed !== 1 && (
                          <span className="text-[9px] font-mono-tabular text-[#FBBF24] ml-1 shrink-0">
                            {clip.speed.toFixed(2)}x
                          </span>
                        )}
                      </div>

                      {/* Trim handles */}
                      <div
                        onPointerDown={(e) => {
                          onSelect({ kind: 'clip', id: clip.id });
                          beginTrackDrag(e, {
                            kind: 'trim-left',
                            track: 'clip',
                            id: clip.id,
                            initStart: clip.trackStart,
                            initEnd: clip.trackStart + clip.duration,
                            initSourceStart: clip.sourceStart,
                            speed: clip.speed,
                            maxAssetDuration: asset?.duration || clip.sourceEnd,
                          });
                        }}
                        className="absolute left-0 top-0 bottom-0 w-2.5 bg-white/15 hover:bg-[#F59E0B] cursor-ew-resize z-20"
                      />
                      <div
                        onPointerDown={(e) => {
                          onSelect({ kind: 'clip', id: clip.id });
                          beginTrackDrag(e, {
                            kind: 'trim-right',
                            track: 'clip',
                            id: clip.id,
                            initStart: clip.trackStart,
                            initEnd: clip.trackStart + clip.duration,
                            initSourceStart: clip.sourceStart,
                            speed: clip.speed,
                            maxAssetDuration: asset?.duration || clip.sourceEnd,
                          });
                        }}
                        className="absolute right-0 top-0 bottom-0 w-2.5 bg-white/15 hover:bg-[#F59E0B] cursor-ew-resize z-20"
                      />
                    </div>
                  );
                })}
              </div>

              {/* B1: Local Blur Regions + Keyframe Diamonds */}
              <div className="h-9 relative bg-[#0B0E11]">
                {project.blurs.map((blur) => {
                  const isSel = selection?.kind === 'blur' && selection.id === blur.id;
                  const left = blur.startTime * zoomPxPerSec;
                  const width = Math.max(20, (blur.endTime - blur.startTime) * zoomPxPerSec);
                  return (
                    <div
                      key={blur.id}
                      onPointerDown={(e) => {
                        onSelect({ kind: 'blur', id: blur.id });
                        beginTrackDrag(e, {
                          kind: 'move',
                          track: 'blur',
                          id: blur.id,
                          initStart: blur.startTime,
                          initEnd: blur.endTime,
                        });
                      }}
                      className={`absolute top-1 bottom-1 border cursor-grab active:cursor-grabbing ${
                        isSel
                          ? 'bg-[#14B8A6]/30 border-[#14B8A6] z-10'
                          : 'bg-[#14B8A6]/15 border-[#14B8A6]/45 hover:border-[#14B8A6]'
                      }`}
                      style={{ left, width }}
                    >
                      <div className="px-2 h-full flex items-center text-[10px] font-medium text-[#99F6E4] truncate pointer-events-none">
                        {blur.name} ({blur.mode === 'pixelate' ? 'PX' : 'BL'})
                      </div>

                      {/* Keyframe diamonds along the blur bar */}
                      {blur.keyframes.map((kf) => {
                        const kfLeft = kf.offset * zoomPxPerSec;
                        const isKfSel =
                          selection?.kind === 'blur' &&
                          selection.id === blur.id &&
                          selection.keyframeId === kf.id;
                        return (
                          <button
                            key={kf.id}
                            type="button"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              onSelect({ kind: 'blur', id: blur.id, keyframeId: kf.id });
                              onSeek(blur.startTime + kf.offset);
                            }}
                            title={`Keyframe @ ${(blur.startTime + kf.offset).toFixed(2)}s`}
                            className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rotate-45 border transition-transform cursor-pointer z-30 ${
                              isKfSel
                                ? 'bg-[#F59E0B] border-[#0B0C0E] scale-125'
                                : 'bg-[#ECEEF2] border-[#0B0C0E] hover:scale-125'
                            }`}
                            style={{ left: Math.max(4, Math.min(width - 4, kfLeft)) }}
                          />
                        );
                      })}

                      {/* Trim left/right */}
                      <div
                        onPointerDown={(e) => {
                          onSelect({ kind: 'blur', id: blur.id });
                          beginTrackDrag(e, {
                            kind: 'trim-left',
                            track: 'blur',
                            id: blur.id,
                            initStart: blur.startTime,
                            initEnd: blur.endTime,
                          });
                        }}
                        className="absolute left-0 top-0 bottom-0 w-2 bg-[#14B8A6]/50 hover:bg-[#14B8A6] cursor-ew-resize z-20"
                      />
                      <div
                        onPointerDown={(e) => {
                          onSelect({ kind: 'blur', id: blur.id });
                          beginTrackDrag(e, {
                            kind: 'trim-right',
                            track: 'blur',
                            id: blur.id,
                            initStart: blur.startTime,
                            initEnd: blur.endTime,
                          });
                        }}
                        className="absolute right-0 top-0 bottom-0 w-2 bg-[#14B8A6]/50 hover:bg-[#14B8A6] cursor-ew-resize z-20"
                      />
                    </div>
                  );
                })}
              </div>

              {/* T1: Text & Stickers */}
              <div className="h-8 relative bg-[#0D0F13]">
                {project.texts.map((txt) => {
                  const isSel = selection?.kind === 'text' && selection.id === txt.id;
                  const left = txt.startTime * zoomPxPerSec;
                  const width = Math.max(20, (txt.endTime - txt.startTime) * zoomPxPerSec);
                  return (
                    <div
                      key={txt.id}
                      onPointerDown={(e) => {
                        onSelect({ kind: 'text', id: txt.id });
                        beginTrackDrag(e, {
                          kind: 'move',
                          track: 'text',
                          id: txt.id,
                          initStart: txt.startTime,
                          initEnd: txt.endTime,
                        });
                      }}
                      className={`absolute top-1 bottom-1 border cursor-grab active:cursor-grabbing ${
                        isSel
                          ? 'bg-[#F59E0B]/30 border-[#F59E0B] z-10'
                          : 'bg-[#F59E0B]/15 border-[#F59E0B]/40 hover:border-[#F59E0B]'
                      }`}
                      style={{ left, width }}
                    >
                      <div className="px-2 h-full flex items-center text-[10px] font-medium text-[#FDE68A] truncate pointer-events-none">
                        {txt.kind === 'sticker' ? `[Sticker] ${txt.stickerType}` : txt.text}
                      </div>

                      {txt.keyframes.map((kf) => (
                        <button
                          key={kf.id}
                          type="button"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            onSelect({ kind: 'text', id: txt.id, keyframeId: kf.id });
                            onSeek(txt.startTime + kf.offset);
                          }}
                          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-2 rotate-45 bg-[#ECEEF2] border border-[#0B0C0E] cursor-pointer z-30"
                          style={{ left: Math.max(4, Math.min(width - 4, kf.offset * zoomPxPerSec)) }}
                        />
                      ))}

                      <div
                        onPointerDown={(e) => {
                          onSelect({ kind: 'text', id: txt.id });
                          beginTrackDrag(e, {
                            kind: 'trim-left',
                            track: 'text',
                            id: txt.id,
                            initStart: txt.startTime,
                            initEnd: txt.endTime,
                          });
                        }}
                        className="absolute left-0 top-0 bottom-0 w-2 bg-[#F59E0B]/50 hover:bg-[#F59E0B] cursor-ew-resize z-20"
                      />
                      <div
                        onPointerDown={(e) => {
                          onSelect({ kind: 'text', id: txt.id });
                          beginTrackDrag(e, {
                            kind: 'trim-right',
                            track: 'text',
                            id: txt.id,
                            initStart: txt.startTime,
                            initEnd: txt.endTime,
                          });
                        }}
                        className="absolute right-0 top-0 bottom-0 w-2 bg-[#F59E0B]/50 hover:bg-[#F59E0B] cursor-ew-resize z-20"
                      />
                    </div>
                  );
                })}
              </div>

              {/* F1: Effects */}
              <div className="h-7 relative bg-[#0B0C0F]">
                {project.effects.map((fx) => {
                  const isSel = selection?.kind === 'effect' && selection.id === fx.id;
                  const left = fx.startTime * zoomPxPerSec;
                  const width = Math.max(20, (fx.endTime - fx.startTime) * zoomPxPerSec);
                  return (
                    <div
                      key={fx.id}
                      onPointerDown={(e) => {
                        onSelect({ kind: 'effect', id: fx.id });
                        beginTrackDrag(e, {
                          kind: 'move',
                          track: 'effect',
                          id: fx.id,
                          initStart: fx.startTime,
                          initEnd: fx.endTime,
                        });
                      }}
                      className={`absolute top-0.5 bottom-0.5 border cursor-grab active:cursor-grabbing ${
                        isSel
                          ? 'bg-[#EA580C]/35 border-[#EA580C] z-10'
                          : 'bg-[#EA580C]/18 border-[#EA580C]/45 hover:border-[#EA580C]'
                      }`}
                      style={{ left, width }}
                    >
                      <div className="px-2 h-full flex items-center text-[10px] font-medium text-[#FED7AA] truncate pointer-events-none">
                        {fx.name}
                      </div>
                      <div
                        onPointerDown={(e) => {
                          onSelect({ kind: 'effect', id: fx.id });
                          beginTrackDrag(e, {
                            kind: 'trim-left',
                            track: 'effect',
                            id: fx.id,
                            initStart: fx.startTime,
                            initEnd: fx.endTime,
                          });
                        }}
                        className="absolute left-0 top-0 bottom-0 w-2 bg-[#EA580C]/50 hover:bg-[#EA580C] cursor-ew-resize z-20"
                      />
                      <div
                        onPointerDown={(e) => {
                          onSelect({ kind: 'effect', id: fx.id });
                          beginTrackDrag(e, {
                            kind: 'trim-right',
                            track: 'effect',
                            id: fx.id,
                            initStart: fx.startTime,
                            initEnd: fx.endTime,
                          });
                        }}
                        className="absolute right-0 top-0 bottom-0 w-2 bg-[#EA580C]/50 hover:bg-[#EA580C] cursor-ew-resize z-20"
                      />
                    </div>
                  );
                })}
              </div>

              {/* A1 / A2: Audio Tracks with real PCM waveform SVG */}
              <div className="h-10 relative bg-[#0D100F]">
                {project.audios.map((aud) => {
                  const asset = audioEngine.getAsset(aud.assetId);
                  const peaks = asset?.waveformPeaks || [];
                  const isSel = selection?.kind === 'audio' && selection.id === aud.id;
                  const left = aud.trackStart * zoomPxPerSec;
                  const width = Math.max(24, aud.duration * zoomPxPerSec);
                  const rowOffset = aud.trackIndex === 1 ? 18 : 2;
                  const rowHeight = project.audios.some((a) => a.trackIndex === 1) ? 16 : 32;

                  return (
                    <div
                      key={aud.id}
                      onPointerDown={(e) => {
                        onSelect({ kind: 'audio', id: aud.id });
                        beginTrackDrag(e, {
                          kind: 'move',
                          track: 'audio',
                          id: aud.id,
                          initStart: aud.trackStart,
                          initEnd: aud.trackStart + aud.duration,
                        });
                      }}
                      className={`absolute border overflow-hidden cursor-grab active:cursor-grabbing ${
                        isSel
                          ? 'bg-[#10B981]/28 border-[#10B981] z-10'
                          : 'bg-[#10B981]/14 border-[#10B981]/45 hover:border-[#10B981]'
                      }`}
                      style={{ left, width, top: rowOffset, height: rowHeight }}
                    >
                      {/* Waveform SVG */}
                      {peaks.length > 0 && (
                        <svg
                          viewBox={`0 0 ${peaks.length} 24`}
                          preserveAspectRatio="none"
                          className="absolute inset-0 w-full h-full opacity-75 pointer-events-none"
                        >
                          {peaks.map((p, idx) => {
                            const h = Math.max(2, p * 20);
                            return (
                              <rect
                                key={idx}
                                x={idx}
                                y={(24 - h) / 2}
                                width={0.7}
                                height={h}
                                fill={aud.muted ? '#6B7280' : '#34D399'}
                              />
                            );
                          })}
                        </svg>
                      )}

                      {/* Fade In / Fade Out visual ramps */}
                      {aud.fadeIn > 0 && (
                        <div
                          className="absolute left-0 top-0 bottom-0 bg-[#0B0C0E]/55 pointer-events-none"
                          style={{
                            width: Math.min(width * 0.45, aud.fadeIn * zoomPxPerSec),
                            clipPath: 'polygon(0 0, 100% 0, 0 100%)',
                          }}
                        />
                      )}
                      {aud.fadeOut > 0 && (
                        <div
                          className="absolute right-0 top-0 bottom-0 bg-[#0B0C0E]/55 pointer-events-none"
                          style={{
                            width: Math.min(width * 0.45, aud.fadeOut * zoomPxPerSec),
                            clipPath: 'polygon(0 0, 100% 0, 100% 100%)',
                          }}
                        />
                      )}

                      <div className="relative z-10 px-2 h-full flex items-center text-[10px] font-medium text-[#A7F3D0] truncate pointer-events-none">
                        {aud.name}
                      </div>

                      <div
                        onPointerDown={(e) => {
                          onSelect({ kind: 'audio', id: aud.id });
                          beginTrackDrag(e, {
                            kind: 'trim-left',
                            track: 'audio',
                            id: aud.id,
                            initStart: aud.trackStart,
                            initEnd: aud.trackStart + aud.duration,
                            initSourceStart: aud.sourceStart,
                            maxAssetDuration: asset?.duration || aud.sourceStart + aud.duration,
                          });
                        }}
                        className="absolute left-0 top-0 bottom-0 w-2 bg-[#10B981]/50 hover:bg-[#10B981] cursor-ew-resize z-20"
                      />
                      <div
                        onPointerDown={(e) => {
                          onSelect({ kind: 'audio', id: aud.id });
                          beginTrackDrag(e, {
                            kind: 'trim-right',
                            track: 'audio',
                            id: aud.id,
                            initStart: aud.trackStart,
                            initEnd: aud.trackStart + aud.duration,
                            initSourceStart: aud.sourceStart,
                            maxAssetDuration: asset?.duration || aud.sourceStart + aud.duration,
                          });
                        }}
                        className="absolute right-0 top-0 bottom-0 w-2 bg-[#10B981]/50 hover:bg-[#10B981] cursor-ew-resize z-20"
                      />
                    </div>
                  );
                })}
              </div>

              {/* Snap Guide Line */}
              {snapGuideTime !== null && (
                <div
                  className="absolute top-0 bottom-0 w-px bg-[#14B8A6] pointer-events-none z-30"
                  style={{ left: snapGuideTime * zoomPxPerSec }}
                />
              )}
            </div>

            {/* Global Playhead Needle */}
            <div
              className="absolute top-0 bottom-0 w-[1.5px] bg-[#F59E0B] pointer-events-none z-40"
              style={{ left: currentTime * zoomPxPerSec }}
            >
              <div className="w-2.5 h-3 -ml-[4.5px] bg-[#F59E0B] [clip-path:polygon(0_0,100%_0,50%_100%)]" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
