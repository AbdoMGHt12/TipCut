import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Film,
  Pause,
  Play,
  Plus,
  Scissors,
  Sparkles,
  Upload,
} from 'lucide-react';
import { BlurEngine, VideoFrameRect } from '../engines/BlurEngine';
import { CanvasRenderer } from '../engines/CanvasRenderer';
import { formatTimecode, getCanvasDimensions } from '../engines/TimelineEngine';
import { VideoEngine } from '../engines/VideoEngine';
import {
  BlurRegion,
  ProjectState,
  SelectionTarget,
  TextOverlay,
  VideoClip,
} from '../types/editor';

interface StudioMonitorProps {
  project: ProjectState;
  videoEngine: VideoEngine;
  renderer: CanvasRenderer;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  selection: SelectionTarget;
  drawBlurMode: boolean;
  cropMode: boolean;
  autoKeyframe: boolean;
  renderTick: number;
  onTogglePlay: () => void;
  onStepFrame: (delta: number) => void;
  onSplitAtPlayhead: () => void;
  onSelect: (target: SelectionTarget) => void;
  onUpdateBlurAtCurrentTime: (
    blurId: string,
    patch: { x?: number; y?: number; width?: number; height?: number; rotation?: number }
  ) => void;
  onCreateBlurFromDrag: (rect: { x: number; y: number; width: number; height: number }) => void;
  onUpdateBlurCustomPoint: (blurId: string, pointIndex: number, pt: { x: number; y: number }) => void;
  onUpdateTextAtCurrentTime: (
    textId: string,
    patch: { x?: number; y?: number; scale?: number; rotation?: number }
  ) => void;
  onUpdateClipCrop: (clipId: string, crop: VideoClip['crop']) => void;
  onImportFiles: (files: FileList) => void;
  onLoadSampleFootage: () => void;
  isGeneratingSample: boolean;
  onBeginInteraction: () => void;
  onEndInteraction: () => void;
}

type DragAction =
  | { kind: 'draw-blur'; startX: number; startY: number; curX: number; curY: number }
  | {
      kind: 'move-blur';
      blurId: string;
      startClientX: number;
      startClientY: number;
      initX: number;
      initY: number;
    }
  | {
      kind: 'resize-blur';
      blurId: string;
      handle: string;
      startClientX: number;
      startClientY: number;
      initX: number;
      initY: number;
      initW: number;
      initH: number;
    }
  | {
      kind: 'rotate-blur';
      blurId: string;
      centerX: number;
      centerY: number;
    }
  | {
      kind: 'move-custom-point';
      blurId: string;
      pointIndex: number;
      cx: number;
      cy: number;
      w: number;
      h: number;
      rotRad: number;
    }
  | {
      kind: 'move-text';
      textId: string;
      startClientX: number;
      startClientY: number;
      initX: number;
      initY: number;
    }
  | {
      kind: 'scale-text';
      textId: string;
      centerX: number;
      centerY: number;
      initDist: number;
      initScale: number;
    }
  | {
      kind: 'rotate-text';
      textId: string;
      centerX: number;
      centerY: number;
    }
  | {
      kind: 'crop-move' | 'crop-resize';
      clipId: string;
      handle?: string;
      startClientX: number;
      startClientY: number;
      initCrop: VideoClip['crop'];
    };

export const StudioMonitor: React.FC<StudioMonitorProps> = ({
  project,
  videoEngine,
  renderer,
  currentTime,
  duration,
  isPlaying,
  selection,
  drawBlurMode,
  cropMode,
  autoKeyframe,
  renderTick,
  onTogglePlay,
  onStepFrame,
  onSplitAtPlayhead,
  onSelect,
  onUpdateBlurAtCurrentTime,
  onCreateBlurFromDrag,
  onUpdateBlurCustomPoint,
  onUpdateTextAtCurrentTime,
  onUpdateClipCrop,
  onImportFiles,
  onLoadSampleFootage,
  isGeneratingSample,
  onBeginInteraction,
  onEndInteraction,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [displaySize, setDisplaySize] = useState({ width: 640, height: 360 });
  const [videoRect, setVideoRect] = useState<VideoFrameRect>({
    x: 0,
    y: 0,
    width: 1280,
    height: 720,
  });
  const [dragAction, setDragAction] = useState<DragAction | null>(null);

  const { width: compW, height: compH } = getCanvasDimensions(project.aspectRatio, 720);

  // Measure available darkroom stage area so preview canvas fits cleanly in any viewport
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const padX = 24;
      const padY = 20;
      const availW = Math.max(160, rect.width - padX);
      const availH = Math.max(140, rect.height - padY);
      const ratio = compW / compH;
      let w = availW;
      let h = w / ratio;
      if (h > availH) {
        h = availH;
        w = h * ratio;
      }
      setDisplaySize({ width: Math.round(w), height: Math.round(h) });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [compW, compH]);

  // Render current composition frame to preview canvas whenever state, time, or aspect ratio changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== compW || canvas.height !== compH) {
      canvas.width = compW;
      canvas.height = compH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const info = renderer.renderFrame(ctx, compW, compH, project, videoEngine, currentTime);
    setVideoRect(info.videoRect);
  }, [project, currentTime, compW, compH, renderer, videoEngine, renderTick]);

  // Convert normalized video-frame coordinates to CSS pixel coordinates over the preview box
  const scaleX = displaySize.width / compW;
  const scaleY = displaySize.height / compH;
  const cssVideoRect = {
    x: videoRect.x * scaleX,
    y: videoRect.y * scaleY,
    width: videoRect.width * scaleX,
    height: videoRect.height * scaleY,
  };

  const selectedBlur: BlurRegion | null =
    selection?.kind === 'blur'
      ? project.blurs.find((b) => b.id === selection.id) || null
      : null;

  const activeBlurState =
    selectedBlur ? BlurEngine.interpolateAt(selectedBlur, currentTime) : null;

  const selectedText: TextOverlay | null =
    selection?.kind === 'text'
      ? project.texts.find((t) => t.id === selection.id) || null
      : null;

  const activeTextState =
    selectedText ? CanvasRenderer.interpolateTextAt(selectedText, currentTime) : null;

  const activeClip =
    project.clips.find(
      (c) => currentTime >= c.trackStart - 0.001 && currentTime <= c.trackStart + c.duration + 0.001
    ) || null;

  const getRelativePointer = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { px: 0, py: 0, nx: 0.5, ny: 0.5 };
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const nx = (px - cssVideoRect.x) / Math.max(1, cssVideoRect.width);
    const ny = (py - cssVideoRect.y) / Math.max(1, cssVideoRect.height);
    return { px, py, nx, ny };
  };

  useEffect(() => {
    if (!dragAction) return;

    const handleMove = (e: PointerEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();

      if (dragAction.kind === 'draw-blur') {
        const { nx, ny } = getRelativePointer(e.clientX, e.clientY);
        setDragAction((prev) =>
          prev && prev.kind === 'draw-blur'
            ? { ...prev, curX: Math.max(0, Math.min(1, nx)), curY: Math.max(0, Math.min(1, ny)) }
            : prev
        );
      } else if (dragAction.kind === 'move-blur') {
        const dx = (e.clientX - dragAction.startClientX) / Math.max(1, cssVideoRect.width);
        const dy = (e.clientY - dragAction.startClientY) / Math.max(1, cssVideoRect.height);
        onUpdateBlurAtCurrentTime(dragAction.blurId, {
          x: Math.max(0, Math.min(1, dragAction.initX + dx)),
          y: Math.max(0, Math.min(1, dragAction.initY + dy)),
        });
      } else if (dragAction.kind === 'resize-blur') {
        const dx = (e.clientX - dragAction.startClientX) / Math.max(1, cssVideoRect.width);
        const dy = (e.clientY - dragAction.startClientY) / Math.max(1, cssVideoRect.height);
        let { initX, initY, initW, initH, handle } = dragAction;

        let left = initX - initW / 2;
        let right = initX + initW / 2;
        let top = initY - initH / 2;
        let bottom = initY + initH / 2;

        if (handle.includes('w')) left = Math.min(right - 0.04, left + dx);
        if (handle.includes('e')) right = Math.max(left + 0.04, right + dx);
        if (handle.includes('n')) top = Math.min(bottom - 0.04, top + dy);
        if (handle.includes('s')) bottom = Math.max(top + 0.04, bottom + dy);

        onUpdateBlurAtCurrentTime(dragAction.blurId, {
          x: (left + right) / 2,
          y: (top + bottom) / 2,
          width: Math.max(0.04, right - left),
          height: Math.max(0.04, bottom - top),
        });
      } else if (dragAction.kind === 'rotate-blur') {
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const angle = (Math.atan2(py - dragAction.centerY, px - dragAction.centerX) * 180) / Math.PI + 90;
        onUpdateBlurAtCurrentTime(dragAction.blurId, { rotation: Math.round(angle) });
      } else if (dragAction.kind === 'move-custom-point') {
        const px = e.clientX - rect.left - dragAction.cx;
        const py = e.clientY - rect.top - dragAction.cy;
        const cos = Math.cos(-dragAction.rotRad);
        const sin = Math.sin(-dragAction.rotRad);
        const lx = px * cos - py * sin;
        const ly = px * sin + py * cos;
        onUpdateBlurCustomPoint(dragAction.blurId, dragAction.pointIndex, {
          x: Math.max(-0.75, Math.min(0.75, lx / Math.max(1, dragAction.w))),
          y: Math.max(-0.75, Math.min(0.75, ly / Math.max(1, dragAction.h))),
        });
      } else if (dragAction.kind === 'move-text') {
        const dx = (e.clientX - dragAction.startClientX) / Math.max(1, rect.width);
        const dy = (e.clientY - dragAction.startClientY) / Math.max(1, rect.height);
        onUpdateTextAtCurrentTime(dragAction.textId, {
          x: Math.max(0.02, Math.min(0.98, dragAction.initX + dx)),
          y: Math.max(0.02, Math.min(0.98, dragAction.initY + dy)),
        });
      } else if (dragAction.kind === 'scale-text') {
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const dist = Math.max(10, Math.hypot(px - dragAction.centerX, py - dragAction.centerY));
        const nextScale = Math.max(0.3, Math.min(4, dragAction.initScale * (dist / dragAction.initDist)));
        onUpdateTextAtCurrentTime(dragAction.textId, { scale: Number(nextScale.toFixed(2)) });
      } else if (dragAction.kind === 'rotate-text') {
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const angle = (Math.atan2(py - dragAction.centerY, px - dragAction.centerX) * 180) / Math.PI + 90;
        onUpdateTextAtCurrentTime(dragAction.textId, { rotation: Math.round(angle) });
      } else if (dragAction.kind === 'crop-move' || dragAction.kind === 'crop-resize') {
        const dx = (e.clientX - dragAction.startClientX) / Math.max(1, cssVideoRect.width);
        const dy = (e.clientY - dragAction.startClientY) / Math.max(1, cssVideoRect.height);
        const c = dragAction.initCrop;
        if (dragAction.kind === 'crop-move') {
          const nx = Math.max(0, Math.min(1 - c.w, c.x + dx));
          const ny = Math.max(0, Math.min(1 - c.h, c.y + dy));
          onUpdateClipCrop(dragAction.clipId, { ...c, x: nx, y: ny });
        } else {
          let left = c.x;
          let right = c.x + c.w;
          let top = c.y;
          let bottom = c.y + c.h;
          const h = dragAction.handle || 'se';
          if (h.includes('w')) left = Math.max(0, Math.min(right - 0.15, left + dx));
          if (h.includes('e')) right = Math.min(1, Math.max(left + 0.15, right + dx));
          if (h.includes('n')) top = Math.max(0, Math.min(bottom - 0.15, top + dy));
          if (h.includes('s')) bottom = Math.min(1, Math.max(top + 0.15, bottom + dy));
          onUpdateClipCrop(dragAction.clipId, {
            x: left,
            y: top,
            w: right - left,
            h: bottom - top,
          });
        }
      }
    };

    const handleUp = () => {
      if (dragAction.kind === 'draw-blur') {
        const x1 = Math.min(dragAction.startX, dragAction.curX);
        const x2 = Math.max(dragAction.startX, dragAction.curX);
        const y1 = Math.min(dragAction.startY, dragAction.curY);
        const y2 = Math.max(dragAction.startY, dragAction.curY);
        const w = x2 - x1;
        const h = y2 - y1;
        if (w > 0.03 && h > 0.03) {
          onCreateBlurFromDrag({
            x: (x1 + x2) / 2,
            y: (y1 + y2) / 2,
            width: w,
            height: h,
          });
        }
      }
      setDragAction(null);
      onEndInteraction();
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [
    dragAction,
    cssVideoRect.width,
    cssVideoRect.height,
    onUpdateBlurAtCurrentTime,
    onCreateBlurFromDrag,
    onUpdateBlurCustomPoint,
    onUpdateTextAtCurrentTime,
    onUpdateClipCrop,
    onEndInteraction,
  ]);

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawBlurMode) return;
    e.preventDefault();
    const { nx, ny } = getRelativePointer(e.clientX, e.clientY);
    const clampedX = Math.max(0, Math.min(1, nx));
    const clampedY = Math.max(0, Math.min(1, ny));
    onBeginInteraction();
    setDragAction({
      kind: 'draw-blur',
      startX: clampedX,
      startY: clampedY,
      curX: clampedX,
      curY: clampedY,
    });
  };

  const hasMedia = project.clips.length > 0 || project.texts.length > 0;

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#07080A]">
      {/* Open Darkroom Stage */}
      <div
        ref={stageRef}
        className="flex-1 relative flex items-center justify-center studio-stage-grid overflow-hidden select-none p-2 sm:p-4"
      >
        {/* Empty State Onboarding when no clips are on timeline */}
        {!hasMedia ? (
          <div className="flex flex-col items-center justify-center text-center max-w-md px-6 py-8 border border-white/10 bg-[#111318]/90 backdrop-blur-sm">
            <div className="w-12 h-12 flex items-center justify-center border border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B] mb-4">
              <Film className="w-6 h-6" />
            </div>
            <h2 className="font-display text-lg font-semibold text-[#ECEEF2] tracking-tight">
              Load footage into the monitor
            </h2>
            <p className="text-xs text-[#9BA3B4] mt-1.5 leading-relaxed">
              Import video clips from your device or generate a sample clip with a moving logo to test keyframed Local Blur tracking.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 mt-5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#F59E0B] text-[#0B0C0E] hover:bg-[#FBBF24] transition-colors whitespace-nowrap cursor-pointer min-h-[40px]"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Video
              </button>
              <button
                type="button"
                disabled={isGeneratingSample}
                onClick={onLoadSampleFootage}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium border border-white/15 bg-[#1A1D24] text-[#ECEEF2] hover:border-[#14B8A6]/60 hover:text-[#14B8A6] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 min-h-[40px]"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {isGeneratingSample ? 'Rendering Sample...' : 'Load Moving Logo Sample'}
              </button>
            </div>
          </div>
        ) : (
          <div
            className="relative shadow-2xl ring-1 ring-white/12 bg-black overflow-visible"
            style={{
              width: displaySize.width,
              height: displaySize.height,
              cursor: drawBlurMode ? 'crosshair' : 'default',
            }}
            onPointerDown={handleStagePointerDown}
          >
            <canvas
              ref={canvasRef}
              className="block w-full h-full touch-none"
              style={{ width: displaySize.width, height: displaySize.height }}
            />

            {/* Draw Blur Mode Hint */}
            {drawBlurMode && (
              <div className="absolute top-2 left-1/2 -translate-x-1/2 px-2.5 py-1 bg-[#0B0C0E]/90 border border-[#14B8A6]/60 text-[11px] font-medium text-[#14B8A6] pointer-events-none whitespace-nowrap flex items-center gap-1.5">
                <Crosshair className="w-3 h-3" />
                Drag across frame to place Local Blur mask
              </div>
            )}

            {/* Rubber-band preview while drawing a new blur region */}
            {dragAction?.kind === 'draw-blur' && (
              <div
                className="absolute border-2 border-[#14B8A6] bg-[#14B8A6]/15 pointer-events-none"
                style={{
                  left: cssVideoRect.x + Math.min(dragAction.startX, dragAction.curX) * cssVideoRect.width,
                  top: cssVideoRect.y + Math.min(dragAction.startY, dragAction.curY) * cssVideoRect.height,
                  width: Math.abs(dragAction.curX - dragAction.startX) * cssVideoRect.width,
                  height: Math.abs(dragAction.curY - dragAction.startY) * cssVideoRect.height,
                }}
              />
            )}

            {/* Non-selected active blur outlines (clickable to select) */}
            {!drawBlurMode &&
              !cropMode &&
              project.blurs.map((blur) => {
                if (selectedBlur && blur.id === selectedBlur.id) return null;
                const st = BlurEngine.interpolateAt(blur, currentTime);
                if (!st) return null;
                const cx = cssVideoRect.x + st.x * cssVideoRect.width;
                const cy = cssVideoRect.y + st.y * cssVideoRect.height;
                const bw = st.width * cssVideoRect.width;
                const bh = st.height * cssVideoRect.height;
                return (
                  <div
                    key={blur.id}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelect({ kind: 'blur', id: blur.id });
                    }}
                    className="absolute border border-dashed border-[#14B8A6]/50 hover:border-[#14B8A6] cursor-pointer"
                    style={{
                      left: cx - bw / 2,
                      top: cy - bh / 2,
                      width: bw,
                      height: bh,
                      transform: `rotate(${st.rotation}deg)`,
                      borderRadius: blur.shape === 'circle' || blur.shape === 'ellipse' ? '9999px' : undefined,
                    }}
                  />
                );
              })}

            {/* Selected Blur Region Interactive Gizmo */}
            {!drawBlurMode && !cropMode && selectedBlur && activeBlurState && (
              (() => {
                const cx = cssVideoRect.x + activeBlurState.x * cssVideoRect.width;
                const cy = cssVideoRect.y + activeBlurState.y * cssVideoRect.height;
                const bw = Math.max(20, activeBlurState.width * cssVideoRect.width);
                const bh = Math.max(20, activeBlurState.height * cssVideoRect.height);
                const rotRad = (activeBlurState.rotation * Math.PI) / 180;

                const handles = [
                  { id: 'nw', x: 0, y: 0, cursor: 'nwse-resize' },
                  { id: 'n', x: 0.5, y: 0, cursor: 'ns-resize' },
                  { id: 'ne', x: 1, y: 0, cursor: 'nesw-resize' },
                  { id: 'e', x: 1, y: 0.5, cursor: 'ew-resize' },
                  { id: 'se', x: 1, y: 1, cursor: 'nwse-resize' },
                  { id: 's', x: 0.5, y: 1, cursor: 'ns-resize' },
                  { id: 'sw', x: 0, y: 1, cursor: 'nesw-resize' },
                  { id: 'w', x: 0, y: 0.5, cursor: 'ew-resize' },
                ];

                return (
                  <div
                    className="absolute border-[1.5px] border-[#14B8A6] touch-none"
                    style={{
                      left: cx - bw / 2,
                      top: cy - bh / 2,
                      width: bw,
                      height: bh,
                      transform: `rotate(${activeBlurState.rotation}deg)`,
                    }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onBeginInteraction();
                      setDragAction({
                        kind: 'move-blur',
                        blurId: selectedBlur.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        initX: activeBlurState.x,
                        initY: activeBlurState.y,
                      });
                    }}
                  >
                    {/* Center crosshair */}
                    <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 border border-[#14B8A6] bg-[#0B0C0E]/60 pointer-events-none" />

                    {/* Top rotation handle */}
                    <div
                      className="absolute left-1/2 -top-7 -translate-x-1/2 flex flex-col items-center cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onBeginInteraction();
                        setDragAction({
                          kind: 'rotate-blur',
                          blurId: selectedBlur.id,
                          centerX: cx,
                          centerY: cy,
                        });
                      }}
                    >
                      <div className="w-3.5 h-3.5 rounded-full bg-[#14B8A6] border-2 border-[#0B0C0E]" />
                      <div className="w-[1.5px] h-3.5 bg-[#14B8A6]" />
                    </div>

                    {/* 8 resize handles */}
                    {handles.map((h) => (
                      <div
                        key={h.id}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onBeginInteraction();
                          setDragAction({
                            kind: 'resize-blur',
                            blurId: selectedBlur.id,
                            handle: h.id,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            initX: activeBlurState.x,
                            initY: activeBlurState.y,
                            initW: activeBlurState.width,
                            initH: activeBlurState.height,
                          });
                        }}
                        className="absolute w-3.5 h-3.5 bg-[#ECEEF2] border-[1.5px] border-[#14B8A6] -translate-x-1/2 -translate-y-1/2 touch-none"
                        style={{
                          left: `${h.x * 100}%`,
                          top: `${h.y * 100}%`,
                          cursor: h.cursor,
                        }}
                      />
                    ))}

                    {/* Custom Polygon Vertices */}
                    {selectedBlur.shape === 'custom' &&
                      (selectedBlur.customPoints || []).map((pt, idx) => (
                        <div
                          key={idx}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            onBeginInteraction();
                            setDragAction({
                              kind: 'move-custom-point',
                              blurId: selectedBlur.id,
                              pointIndex: idx,
                              cx,
                              cy,
                              w: bw,
                              h: bh,
                              rotRad,
                            });
                          }}
                          className="absolute w-3 h-3 rounded-full bg-[#F59E0B] border border-[#0B0C0E] -translate-x-1/2 -translate-y-1/2 cursor-move"
                          style={{
                            left: `${(pt.x + 0.5) * 100}%`,
                            top: `${(pt.y + 0.5) * 100}%`,
                          }}
                          title={`Drag polygon vertex ${idx + 1}`}
                        />
                      ))}

                    {/* Keyframe indicator label */}
                    <div className="absolute -bottom-6 left-0 px-1.5 py-0.5 bg-[#0B0C0E]/90 border border-[#14B8A6]/40 text-[10px] font-mono-tabular text-[#14B8A6] whitespace-nowrap pointer-events-none">
                      {selectedBlur.name} · {autoKeyframe ? 'Auto-KF' : 'Manual'}
                    </div>
                  </div>
                );
              })()
            )}

            {/* Selected Text/Sticker Interactive Gizmo */}
            {!drawBlurMode && !cropMode && selectedText && activeTextState && (
              (() => {
                const cx = activeTextState.x * displaySize.width;
                const cy = activeTextState.y * displaySize.height;
                const boxW = 140 * activeTextState.scale;
                const boxH = 54 * activeTextState.scale;
                return (
                  <div
                    className="absolute border-[1.5px] border-[#F59E0B] cursor-move touch-none"
                    style={{
                      left: cx - boxW / 2,
                      top: cy - boxH / 2,
                      width: boxW,
                      height: boxH,
                      transform: `rotate(${activeTextState.rotation}deg)`,
                    }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onBeginInteraction();
                      setDragAction({
                        kind: 'move-text',
                        textId: selectedText.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        initX: activeTextState.x,
                        initY: activeTextState.y,
                      });
                    }}
                  >
                    <div
                      className="absolute left-1/2 -top-6 -translate-x-1/2 flex flex-col items-center cursor-grab"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onBeginInteraction();
                        setDragAction({
                          kind: 'rotate-text',
                          textId: selectedText.id,
                          centerX: cx,
                          centerY: cy,
                        });
                      }}
                    >
                      <div className="w-3 h-3 rounded-full bg-[#F59E0B] border border-[#0B0C0E]" />
                      <div className="w-[1.5px] h-3 bg-[#F59E0B]" />
                    </div>
                    <div
                      className="absolute -right-2 -bottom-2 w-4 h-4 bg-[#F59E0B] border border-[#0B0C0E] cursor-nwse-resize"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const canvas = canvasRef.current;
                        if (!canvas) return;
                        const rect = canvas.getBoundingClientRect();
                        const px = e.clientX - rect.left;
                        const py = e.clientY - rect.top;
                        onBeginInteraction();
                        setDragAction({
                          kind: 'scale-text',
                          textId: selectedText.id,
                          centerX: cx,
                          centerY: cy,
                          initDist: Math.max(10, Math.hypot(px - cx, py - cy)),
                          initScale: activeTextState.scale,
                        });
                      }}
                    />
                  </div>
                );
              })()
            )}

            {/* Interactive Crop Frame Overlay */}
            {cropMode && activeClip && (
              <div
                className="absolute border-2 border-[#F59E0B] bg-[#F59E0B]/5 cursor-move touch-none"
                style={{
                  left: cssVideoRect.x + activeClip.crop.x * cssVideoRect.width,
                  top: cssVideoRect.y + activeClip.crop.y * cssVideoRect.height,
                  width: activeClip.crop.w * cssVideoRect.width,
                  height: activeClip.crop.h * cssVideoRect.height,
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onBeginInteraction();
                  setDragAction({
                    kind: 'crop-move',
                    clipId: activeClip.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    initCrop: { ...activeClip.crop },
                  });
                }}
              >
                {/* Rule of thirds guides */}
                <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 pointer-events-none">
                  {Array.from({ length: 9 }).map((_, idx) => (
                    <div key={idx} className="border border-white/15" />
                  ))}
                </div>
                {['nw', 'ne', 'se', 'sw'].map((corner) => (
                  <div
                    key={corner}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onBeginInteraction();
                      setDragAction({
                        kind: 'crop-resize',
                        clipId: activeClip.id,
                        handle: corner,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        initCrop: { ...activeClip.crop },
                      });
                    }}
                    className="absolute w-3.5 h-3.5 bg-[#F59E0B] border border-[#0B0C0E] -translate-x-1/2 -translate-y-1/2"
                    style={{
                      left: corner.includes('e') ? '100%' : '0%',
                      top: corner.includes('s') ? '100%' : '0%',
                      cursor: corner === 'nw' || corner === 'se' ? 'nwse-resize' : 'nesw-resize',
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Precision Transport & Timecode Deck */}
      <div className="h-12 shrink-0 border-t border-white/8 bg-[#111318] px-3 sm:px-4 flex items-center justify-between gap-2">
        {/* Left: Timecode Readout */}
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono-tabular text-xs sm:text-sm font-medium text-[#ECEEF2] tracking-tight">
            {formatTimecode(currentTime)}
          </span>
          <span className="text-[#565E70] text-xs">/</span>
          <span className="font-mono-tabular text-xs text-[#8891A5] hidden xs:inline">
            {formatTimecode(duration)}
          </span>
        </div>

        {/* Center: Frame-accurate Playback Controls */}
        <div className="flex items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={() => onStepFrame(-1)}
            title="Previous Frame"
            className="min-w-[38px] min-h-[38px] flex items-center justify-center text-[#9BA3B4] hover:text-[#ECEEF2] hover:bg-white/6 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            className="min-w-[44px] min-h-[36px] px-3 flex items-center justify-center bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0C0E] transition-colors cursor-pointer"
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={() => onStepFrame(1)}
            title="Next Frame"
            className="min-w-[38px] min-h-[38px] flex items-center justify-center text-[#9BA3B4] hover:text-[#ECEEF2] hover:bg-white/6 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Right: Quick Cut & Draw Blur Shortcut */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onSplitAtPlayhead}
            title="Split active item at playhead"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#C4CAD6] hover:text-[#ECEEF2] hover:bg-white/6 border border-white/10 transition-colors whitespace-nowrap cursor-pointer min-h-[36px]"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Split</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Quick import video or audio"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#C4CAD6] hover:text-[#ECEEF2] hover:bg-white/6 border border-white/10 transition-colors whitespace-nowrap cursor-pointer min-h-[36px]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Media</span>
          </button>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,audio/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />
    </div>
  );
};
