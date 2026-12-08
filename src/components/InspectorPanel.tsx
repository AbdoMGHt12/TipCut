import React, { useRef } from 'react';
import {
  Crosshair,
  Diamond,
  Film,
  Music,
  Plus,
  RotateCw,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { BlurEngine } from '../engines/BlurEngine';
import { CanvasRenderer } from '../engines/CanvasRenderer';
import { formatTimecode } from '../engines/TimelineEngine';
import {
  AudioClip,
  BlurMode,
  BlurRegion,
  BlurShape,
  EffectPreset,
  EffectSegment,
  MediaAsset,
  ProjectState,
  SelectionTarget,
  StickerType,
  TextOverlay,
  ToolTab,
  VideoClip,
} from '../types/editor';

interface InspectorPanelProps {
  activeTab: ToolTab;
  project: ProjectState;
  videoAssets: MediaAsset[];
  audioAssets: MediaAsset[];
  selection: SelectionTarget;
  currentTime: number;
  drawBlurMode: boolean;
  cropMode: boolean;
  autoKeyframe: boolean;
  isGeneratingSample: boolean;
  onToggleDrawBlur: () => void;
  onToggleCropMode: () => void;
  onToggleAutoKeyframe: () => void;
  onImportFiles: (files: FileList) => void;
  onLoadSampleFootage: () => void;
  onAddAssetToTimeline: (asset: MediaAsset) => void;
  onDeleteAsset: (asset: MediaAsset) => void;
  onSelect: (target: SelectionTarget) => void;
  onSeek: (time: number) => void;
  onUpdateClip: (clipId: string, patch: Partial<VideoClip>) => void;
  onAddBlurMask: () => void;
  onUpdateBlur: (blurId: string, patch: Partial<BlurRegion>) => void;
  onUpdateBlurAtCurrentTime: (
    blurId: string,
    patch: {
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      rotation?: number;
      opacity?: number;
      intensity?: number;
    }
  ) => void;
  onAddBlurKeyframeAtPlayhead: (blurId: string) => void;
  onUpdateBlurKeyframeEasing: (
    blurId: string,
    kfId: string,
    easing: 'linear' | 'easeInOut'
  ) => void;
  onDeleteBlurKeyframe: (blurId: string, kfId: string) => void;
  onDeleteBlur: (blurId: string) => void;
  onAddTextOverlay: () => void;
  onAddStickerOverlay: (sticker: StickerType) => void;
  onUpdateText: (textId: string, patch: Partial<TextOverlay>) => void;
  onUpdateTextAtCurrentTime: (
    textId: string,
    patch: { x?: number; y?: number; scale?: number; rotation?: number; opacity?: number }
  ) => void;
  onAddTextKeyframeAtPlayhead: (textId: string) => void;
  onDeleteTextKeyframe: (textId: string, kfId: string) => void;
  onDeleteText: (textId: string) => void;
  onAddEffectPreset: (preset: EffectPreset) => void;
  onUpdateEffect: (fxId: string, patch: Partial<EffectSegment>) => void;
  onDeleteEffect: (fxId: string) => void;
  onUpdateAudio: (audioId: string, patch: Partial<AudioClip>) => void;
  onDeleteAudio: (audioId: string) => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  activeTab,
  project,
  videoAssets,
  audioAssets,
  selection,
  currentTime,
  drawBlurMode,
  cropMode,
  autoKeyframe,
  isGeneratingSample,
  onToggleDrawBlur,
  onToggleCropMode,
  onToggleAutoKeyframe,
  onImportFiles,
  onLoadSampleFootage,
  onAddAssetToTimeline,
  onDeleteAsset,
  onSelect,
  onSeek,
  onUpdateClip,
  onAddBlurMask,
  onUpdateBlur,
  onUpdateBlurAtCurrentTime,
  onAddBlurKeyframeAtPlayhead,
  onUpdateBlurKeyframeEasing,
  onDeleteBlurKeyframe,
  onDeleteBlur,
  onAddTextOverlay,
  onAddStickerOverlay,
  onUpdateText,
  onUpdateTextAtCurrentTime,
  onAddTextKeyframeAtPlayhead,
  onDeleteTextKeyframe,
  onDeleteText,
  onAddEffectPreset,
  onUpdateEffect,
  onDeleteEffect,
  onUpdateAudio,
  onDeleteAudio,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);

  const selectedClip =
    (selection?.kind === 'clip'
      ? project.clips.find((c) => c.id === selection.id)
      : null) ||
    project.clips.find(
      (c) => currentTime >= c.trackStart - 0.01 && currentTime <= c.trackStart + c.duration + 0.01
    ) ||
    project.clips[0] ||
    null;

  const selectedBlur =
    (selection?.kind === 'blur'
      ? project.blurs.find((b) => b.id === selection.id)
      : null) ||
    project.blurs[0] ||
    null;

  const activeBlurValues = selectedBlur
    ? BlurEngine.interpolateAt(selectedBlur, currentTime) || {
        x: selectedBlur.keyframes[0]?.x ?? 0.5,
        y: selectedBlur.keyframes[0]?.y ?? 0.5,
        width: selectedBlur.keyframes[0]?.width ?? 0.25,
        height: selectedBlur.keyframes[0]?.height ?? 0.2,
        rotation: selectedBlur.keyframes[0]?.rotation ?? 0,
        opacity: selectedBlur.opacity,
        intensity: selectedBlur.intensity,
      }
    : null;

  const selectedText =
    (selection?.kind === 'text'
      ? project.texts.find((t) => t.id === selection.id)
      : null) ||
    project.texts[0] ||
    null;

  const activeTextValues = selectedText
    ? CanvasRenderer.interpolateTextAt(selectedText, currentTime) ||
      selectedText.keyframes[0] || {
        id: 'k',
        offset: 0,
        x: 0.5,
        y: 0.5,
        scale: 1,
        rotation: 0,
        opacity: 1,
      }
    : null;

  const selectedAudio =
    (selection?.kind === 'audio'
      ? project.audios.find((a) => a.id === selection.id)
      : null) ||
    project.audios[0] ||
    null;

  const selectedEffect =
    (selection?.kind === 'effect'
      ? project.effects.find((e) => e.id === selection.id)
      : null) ||
    project.effects[0] ||
    null;

  return (
    <div className="h-full flex flex-col bg-[#12141A] text-[#ECEEF2] overflow-hidden">
      <input
        ref={fileRef}
        type="file"
        accept={activeTab === 'audio' ? 'audio/*' : 'video/*,audio/*'}
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <div className="flex-1 overflow-y-auto studio-scroll p-3.5 space-y-5">
        {/* ==================== MEDIA TAB ==================== */}
        {activeTab === 'media' && (
          <>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold tracking-tight text-[#ECEEF2]">
                  Project Media Bin
                </h3>
                <span className="text-[11px] font-mono-tabular text-[#8891A5]">
                  {videoAssets.length + audioAssets.length} files
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="w-full py-2.5 px-3 bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0C0E] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer min-h-[40px]"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import Video or Audio
                </button>
                <button
                  type="button"
                  disabled={isGeneratingSample}
                  onClick={onLoadSampleFootage}
                  className="w-full py-2 px-3 border border-white/12 bg-[#191C24] hover:border-[#14B8A6]/60 text-xs font-medium text-[#ECEEF2] flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 min-h-[38px]"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#14B8A6]" />
                  {isGeneratingSample ? 'Generating Sample Clip...' : 'Generate Moving Logo Sample'}
                </button>
              </div>
            </div>

            <div className="border-t border-white/8 pt-4 space-y-2">
              <h4 className="text-xs font-medium text-[#9BA3B4]">Video Clips</h4>
              {videoAssets.length === 0 ? (
                <p className="text-xs text-[#6B7280] py-3">
                  No video clips imported yet.
                </p>
              ) : (
                <div className="divide-y divide-white/8 border-y border-white/8">
                  {videoAssets.map((asset) => (
                    <div key={asset.id} className="py-2.5 flex items-center gap-2.5">
                      <div className="w-14 h-9 bg-black border border-white/10 shrink-0 overflow-hidden flex items-center justify-center">
                        {asset.thumbnails && asset.thumbnails[0] ? (
                          <img
                            src={asset.thumbnails[0]}
                            alt={asset.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Film className="w-4 h-4 text-[#6B7280]" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-[#ECEEF2] truncate">
                          {asset.name}
                        </p>
                        <p className="text-[11px] font-mono-tabular text-[#8891A5]">
                          {asset.duration.toFixed(1)}s · {asset.width}×{asset.height}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAddAssetToTimeline(asset)}
                        title="Append clip to timeline"
                        className="p-2 text-[#F59E0B] hover:bg-[#F59E0B]/15 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteAsset(asset)}
                        title="Remove asset"
                        className="p-2 text-[#8891A5] hover:text-[#F43F5E] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* ==================== ADJUST / TRANSFORM TAB ==================== */}
        {activeTab === 'adjust' && (
          <>
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[#ECEEF2]">
                Clip Transform &amp; Color
              </h3>
              {selectedClip && (
                <span className="text-[11px] text-[#9BA3B4] truncate max-w-[130px]">
                  {selectedClip.name}
                </span>
              )}
            </div>

            {!selectedClip ? (
              <p className="text-xs text-[#6B7280]">
                Select or import a video clip to adjust speed, crop, rotation, and color.
              </p>
            ) : (
              <div className="space-y-4">
                {/* Speed */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#9BA3B4]">Playback Speed</span>
                    <span className="font-mono-tabular text-[#F59E0B]">
                      {selectedClip.speed.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={4}
                    step={0.05}
                    value={selectedClip.speed}
                    onChange={(e) => {
                      const nextSpeed = Number(e.target.value);
                      const srcSpan = selectedClip.sourceEnd - selectedClip.sourceStart;
                      onUpdateClip(selectedClip.id, {
                        speed: nextSpeed,
                        duration: Math.max(0.25, srcSpan / nextSpeed),
                      });
                    }}
                    className="studio-slider w-full"
                  />
                  <div className="grid grid-cols-4 gap-1 pt-0.5">
                    {[0.5, 1, 1.5, 2].map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => {
                          const srcSpan = selectedClip.sourceEnd - selectedClip.sourceStart;
                          onUpdateClip(selectedClip.id, {
                            speed: sp,
                            duration: Math.max(0.25, srcSpan / sp),
                          });
                        }}
                        className={`py-1 text-[11px] font-mono-tabular border cursor-pointer ${
                          Math.abs(selectedClip.speed - sp) < 0.02
                            ? 'border-[#F59E0B] bg-[#F59E0B]/15 text-[#FBBF24]'
                            : 'border-white/10 text-[#9BA3B4] hover:text-white'
                        }`}
                      >
                        {sp}×
                      </button>
                    ))}
                  </div>
                </div>

                {/* Rotation & Crop */}
                <div className="border-t border-white/8 pt-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#9BA3B4]">Rotation</span>
                    <span className="font-mono-tabular text-[#ECEEF2]">
                      {selectedClip.rotation}°
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClip(selectedClip.id, {
                          rotation: (selectedClip.rotation + 90) % 360,
                        })
                      }
                      className="flex-1 py-1.5 px-2.5 text-xs border border-white/12 bg-[#191C24] hover:border-white/25 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      Rotate 90°
                    </button>
                    <button
                      type="button"
                      onClick={onToggleCropMode}
                      className={`flex-1 py-1.5 px-2.5 text-xs border cursor-pointer ${
                        cropMode
                          ? 'border-[#F59E0B] bg-[#F59E0B]/20 text-[#FBBF24]'
                          : 'border-white/12 bg-[#191C24] hover:border-white/25 text-[#ECEEF2]'
                      }`}
                    >
                      {cropMode ? 'Done Crop' : 'Crop Frame'}
                    </button>
                  </div>
                  {(selectedClip.crop.x !== 0 ||
                    selectedClip.crop.y !== 0 ||
                    selectedClip.crop.w !== 1 ||
                    selectedClip.crop.h !== 1) && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClip(selectedClip.id, { crop: { x: 0, y: 0, w: 1, h: 1 } })
                      }
                      className="text-[11px] text-[#9BA3B4] hover:text-[#ECEEF2] underline cursor-pointer"
                    >
                      Reset Crop to Full Frame
                    </button>
                  )}
                </div>

                {/* Color Grading */}
                <div className="border-t border-white/8 pt-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#ECEEF2]">Color Adjustments</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClip(selectedClip.id, {
                          color: { brightness: 0, contrast: 0, saturation: 0, exposure: 0 },
                        })
                      }
                      className="text-[11px] text-[#8891A5] hover:text-[#ECEEF2] cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>

                  {(
                    [
                      ['brightness', 'Brightness'],
                      ['contrast', 'Contrast'],
                      ['saturation', 'Saturation'],
                      ['exposure', 'Exposure'],
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key} className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#9BA3B4]">{label}</span>
                        <span className="font-mono-tabular text-[#ECEEF2]">
                          {selectedClip.color[key] > 0
                            ? `+${selectedClip.color[key]}`
                            : selectedClip.color[key]}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-100}
                        max={100}
                        value={selectedClip.color[key]}
                        onChange={(e) =>
                          onUpdateClip(selectedClip.id, {
                            color: {
                              ...selectedClip.color,
                              [key]: Number(e.target.value),
                            },
                          })
                        }
                        className="studio-slider w-full"
                      />
                    </div>
                  ))}
                </div>

                {/* Clip Audio */}
                <div className="border-t border-white/8 pt-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#9BA3B4]">Clip Audio</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClip(selectedClip.id, { muted: !selectedClip.muted })
                      }
                      className="inline-flex items-center gap-1 text-[11px] text-[#ECEEF2] hover:text-[#F59E0B] cursor-pointer"
                    >
                      {selectedClip.muted ? (
                        <>
                          <VolumeX className="w-3.5 h-3.5 text-[#F43F5E]" /> Muted
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3.5 h-3.5" /> {Math.round(selectedClip.volume * 100)}%
                        </>
                      )}
                    </button>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1.5}
                    step={0.05}
                    value={selectedClip.muted ? 0 : selectedClip.volume}
                    onChange={(e) =>
                      onUpdateClip(selectedClip.id, {
                        volume: Number(e.target.value),
                        muted: Number(e.target.value) === 0,
                      })
                    }
                    className="studio-slider w-full"
                  />
                </div>
              </div>
            )}

            {/* Effects Track Presets */}
            <div className="border-t border-white/8 pt-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-medium text-[#ECEEF2] flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-[#EA580C]" />
                  Color Look Segments (FX Track)
                </h4>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['cinematic', 'noir', 'warm', 'cool', 'vivid'] as const).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onAddEffectPreset(preset)}
                    className="py-1.5 px-2 text-[11px] capitalize border border-white/10 bg-[#191C24] hover:border-[#EA580C] text-[#ECEEF2] cursor-pointer"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
              {selectedEffect && (
                <div className="pt-2 space-y-2 border-t border-white/6">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#FED7AA]">{selectedEffect.name}</span>
                    <button
                      type="button"
                      onClick={() => onDeleteEffect(selectedEffect.id)}
                      className="text-[#F43F5E] hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                  <div className="flex justify-between text-[11px] text-[#9BA3B4]">
                    <span>Intensity</span>
                    <span className="font-mono-tabular">
                      {Math.round(selectedEffect.intensity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={selectedEffect.intensity}
                    onChange={(e) =>
                      onUpdateEffect(selectedEffect.id, { intensity: Number(e.target.value) })
                    }
                    className="studio-slider w-full"
                  />
                </div>
              )}
            </div>
          </>
        )}

        {/* ==================== LOCAL BLUR TAB (ESSENTIAL) ==================== */}
        {activeTab === 'blur' && (
          <>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#ECEEF2]">
                  Local Blur &amp; Tracking
                </h3>
                <span className="text-[11px] font-mono-tabular text-[#14B8A6]">
                  {project.blurs.length} masks
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onToggleDrawBlur}
                  className={`py-2 px-2.5 text-xs font-semibold border flex items-center justify-center gap-1.5 transition-colors cursor-pointer min-h-[38px] ${
                    drawBlurMode
                      ? 'bg-[#14B8A6] text-[#07090B] border-[#14B8A6]'
                      : 'bg-[#14B8A6]/15 text-[#14B8A6] border-[#14B8A6]/50 hover:bg-[#14B8A6]/25'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  {drawBlurMode ? 'Drawing...' : 'Draw on Video'}
                </button>
                <button
                  type="button"
                  onClick={onAddBlurMask}
                  className="py-2 px-2.5 text-xs font-medium border border-white/14 bg-[#191C24] hover:border-white/30 text-[#ECEEF2] flex items-center justify-center gap-1.5 cursor-pointer min-h-[38px]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Mask
                </button>
              </div>
            </div>

            {/* List of blur segments */}
            {project.blurs.length > 0 && (
              <div className="border-y border-white/8 divide-y divide-white/8">
                {project.blurs.map((b) => {
                  const isSel = selectedBlur?.id === b.id;
                  return (
                    <div
                      key={b.id}
                      onClick={() => {
                        onSelect({ kind: 'blur', id: b.id });
                        if (currentTime < b.startTime || currentTime > b.endTime) {
                          onSeek(b.startTime);
                        }
                      }}
                      className={`py-2 px-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        isSel ? 'bg-[#14B8A6]/12' : 'hover:bg-white/4'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#ECEEF2] truncate">{b.name}</p>
                        <p className="text-[10px] font-mono-tabular text-[#8891A5]">
                          {b.startTime.toFixed(2)}s – {b.endTime.toFixed(2)}s · {b.keyframes.length} KF
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteBlur(b.id);
                        }}
                        className="p-1.5 text-[#8891A5] hover:text-[#F43F5E] cursor-pointer"
                        title="Delete blur mask"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {!selectedBlur || !activeBlurValues ? (
              <p className="text-xs text-[#6B7280] leading-relaxed">
                Click &ldquo;Draw on Video&rdquo; and drag over any logo, face, or license plate on the monitor. Move the playhead and reposition the box to record smooth motion keyframes.
              </p>
            ) : (
              <div className="space-y-4">
                {/* Mode: Gaussian vs Pixelate */}
                <div className="space-y-1.5">
                  <label className="text-[11px] text-[#9BA3B4]">Effect Mode</label>
                  <div className="grid grid-cols-2 gap-1 p-0.5 bg-[#0B0C0E] border border-white/10">
                    {(['gaussian', 'pixelate'] as BlurMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onUpdateBlur(selectedBlur.id, { mode: m })}
                        className={`py-1.5 text-xs font-medium capitalize cursor-pointer ${
                          selectedBlur.mode === m
                            ? 'bg-[#14B8A6] text-[#07090B]'
                            : 'text-[#9BA3B4] hover:text-white'
                        }`}
                      >
                        {m === 'gaussian' ? 'Gaussian Blur' : 'Pixelate'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Mask Shape */}
                <div className="space-y-1.5">
                  <label className="text-[11px] text-[#9BA3B4]">Mask Shape</label>
                  <div className="grid grid-cols-5 gap-1">
                    {(
                      [
                        ['rect', 'Rect'],
                        ['circle', 'Circle'],
                        ['ellipse', 'Oval'],
                        ['diamond', 'Diam'],
                        ['custom', 'Poly'],
                      ] as Array<[BlurShape, string]>
                    ).map(([sh, label]) => (
                      <button
                        key={sh}
                        type="button"
                        onClick={() => onUpdateBlur(selectedBlur.id, { shape: sh })}
                        className={`py-1.5 text-[11px] border cursor-pointer ${
                          selectedBlur.shape === sh
                            ? 'border-[#14B8A6] bg-[#14B8A6]/15 text-[#99F6E4]'
                            : 'border-white/10 text-[#9BA3B4] hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {selectedBlur.shape === 'custom' && (
                    <p className="text-[11px] text-[#14B8A6]">
                      Drag the amber vertex handles directly on the monitor to reshape the polygon mask.
                    </p>
                  )}
                </div>

                {/* Parameters */}
                <div className="space-y-2.5 border-t border-white/8 pt-3">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[#9BA3B4]">
                        {selectedBlur.mode === 'pixelate' ? 'Block Size' : 'Blur Intensity'}
                      </span>
                      <span className="font-mono-tabular">{Math.round(activeBlurValues.intensity)}</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={60}
                      value={activeBlurValues.intensity}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        onUpdateBlur(selectedBlur.id, { intensity: val });
                        onUpdateBlurAtCurrentTime(selectedBlur.id, { intensity: val });
                      }}
                      className="studio-slider w-full"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[#9BA3B4]">Edge Feathering</span>
                      <span className="font-mono-tabular">{selectedBlur.feather}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={40}
                      value={selectedBlur.feather}
                      onChange={(e) =>
                        onUpdateBlur(selectedBlur.id, { feather: Number(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                  </div>

                  {selectedBlur.shape === 'rect' && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#9BA3B4]">Corner Radius</span>
                        <span className="font-mono-tabular">{selectedBlur.radius}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={selectedBlur.radius}
                        onChange={(e) =>
                          onUpdateBlur(selectedBlur.id, { radius: Number(e.target.value) })
                        }
                        className="studio-slider w-full"
                      />
                    </div>
                  )}

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[#9BA3B4]">Opacity</span>
                      <span className="font-mono-tabular">
                        {Math.round(activeBlurValues.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={activeBlurValues.opacity}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        onUpdateBlur(selectedBlur.id, { opacity: val });
                        onUpdateBlurAtCurrentTime(selectedBlur.id, { opacity: val });
                      }}
                      className="studio-slider w-full"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[#9BA3B4]">Rotation</span>
                      <span className="font-mono-tabular">
                        {Math.round(activeBlurValues.rotation)}°
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      value={activeBlurValues.rotation}
                      onChange={(e) =>
                        onUpdateBlurAtCurrentTime(selectedBlur.id, {
                          rotation: Number(e.target.value),
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                </div>

                {/* Timeline Start/End */}
                <div className="border-t border-white/8 pt-3 space-y-2">
                  <span className="text-xs font-medium text-[#ECEEF2]">Timeline Duration</span>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-[#8891A5]">Start (s)</label>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        max={Math.max(0, selectedBlur.endTime - 0.2)}
                        value={Number(selectedBlur.startTime.toFixed(2))}
                        onChange={(e) =>
                          onUpdateBlur(selectedBlur.id, {
                            startTime: Math.max(
                              0,
                              Math.min(selectedBlur.endTime - 0.2, Number(e.target.value))
                            ),
                          })
                        }
                        className="w-full mt-0.5 px-2 py-1 text-xs font-mono-tabular bg-[#0B0C0E] border border-white/12 text-[#ECEEF2]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-[#8891A5]">End (s)</label>
                      <input
                        type="number"
                        step="0.1"
                        min={selectedBlur.startTime + 0.2}
                        value={Number(selectedBlur.endTime.toFixed(2))}
                        onChange={(e) =>
                          onUpdateBlur(selectedBlur.id, {
                            endTime: Math.max(selectedBlur.startTime + 0.2, Number(e.target.value)),
                          })
                        }
                        className="w-full mt-0.5 px-2 py-1 text-xs font-mono-tabular bg-[#0B0C0E] border border-white/12 text-[#ECEEF2]"
                      />
                    </div>
                  </div>
                </div>

                {/* Keyframes Section */}
                <div className="border-t border-white/8 pt-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#ECEEF2] flex items-center gap-1.5">
                      <Diamond className="w-3.5 h-3.5 text-[#F59E0B]" />
                      Motion Keyframes
                    </span>
                    <label className="flex items-center gap-1.5 text-[11px] text-[#9BA3B4] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoKeyframe}
                        onChange={onToggleAutoKeyframe}
                        className="accent-[#14B8A6]"
                      />
                      Auto
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={() => onAddBlurKeyframeAtPlayhead(selectedBlur.id)}
                    className="w-full py-1.5 px-3 text-xs font-medium border border-[#F59E0B]/45 bg-[#F59E0B]/10 hover:bg-[#F59E0B]/20 text-[#FBBF24] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Diamond className="w-3 h-3" />
                    Add / Update Keyframe @ {formatTimecode(currentTime)}
                  </button>

                  <div className="space-y-1 max-h-40 overflow-y-auto studio-scroll">
                    {[...selectedBlur.keyframes]
                      .sort((a, b) => a.offset - b.offset)
                      .map((kf) => {
                        const globalKfTime = selectedBlur.startTime + kf.offset;
                        const isAtPlayhead = Math.abs(globalKfTime - currentTime) < 0.06;
                        return (
                          <div
                            key={kf.id}
                            className={`px-2 py-1.5 flex items-center justify-between gap-2 border text-[11px] ${
                              isAtPlayhead
                                ? 'border-[#F59E0B]/60 bg-[#F59E0B]/10'
                                : 'border-white/8 bg-[#0E1014]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onSelect({ kind: 'blur', id: selectedBlur.id, keyframeId: kf.id });
                                onSeek(globalKfTime);
                              }}
                              className="font-mono-tabular text-[#ECEEF2] hover:text-[#F59E0B] cursor-pointer"
                            >
                              {formatTimecode(globalKfTime)}
                            </button>
                            <select
                              value={kf.easing}
                              onChange={(e) =>
                                onUpdateBlurKeyframeEasing(
                                  selectedBlur.id,
                                  kf.id,
                                  e.target.value as 'linear' | 'easeInOut'
                                )
                              }
                              className="bg-[#181B22] border border-white/10 text-[10px] text-[#C4CAD6] px-1 py-0.5"
                            >
                              <option value="easeInOut">Ease</option>
                              <option value="linear">Linear</option>
                            </select>
                            {selectedBlur.keyframes.length > 1 && (
                              <button
                                type="button"
                                onClick={() => onDeleteBlurKeyframe(selectedBlur.id, kf.id)}
                                className="text-[#8891A5] hover:text-[#F43F5E] cursor-pointer"
                                title="Delete keyframe"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* ==================== TEXT & STICKERS TAB ==================== */}
        {activeTab === 'text' && (
          <>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#ECEEF2]">
                  Text &amp; Stickers
                </h3>
                <span className="text-[11px] font-mono-tabular text-[#8891A5]">
                  {project.texts.length} layers
                </span>
              </div>

              <button
                type="button"
                onClick={onAddTextOverlay}
                className="w-full py-2 px-3 bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0C0E] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer min-h-[38px]"
              >
                <Type className="w-3.5 h-3.5" />
                Add Text Overlay
              </button>

              <div className="grid grid-cols-5 gap-1">
                {(
                  [
                    ['arrow', 'Arrow'],
                    ['box', 'Box'],
                    ['circle', 'Ring'],
                    ['star', 'Star'],
                    ['badge', 'Badge'],
                  ] as Array<[StickerType, string]>
                ).map(([type, label]) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => onAddStickerOverlay(type)}
                    className="py-1.5 text-[10px] border border-white/12 bg-[#191C24] hover:border-[#F59E0B] text-[#ECEEF2] cursor-pointer"
                  >
                    + {label}
                  </button>
                ))}
              </div>
            </div>

            {selectedText && activeTextValues && (
              <div className="border-t border-white/8 pt-3.5 space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#FBBF24]">
                    {selectedText.kind === 'sticker' ? 'Sticker Layer' : 'Text Layer'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteText(selectedText.id)}
                    className="text-[11px] text-[#F43F5E] hover:underline cursor-pointer"
                  >
                    Delete Layer
                  </button>
                </div>

                {(selectedText.kind === 'text' || selectedText.stickerType === 'badge') && (
                  <div>
                    <label className="text-[11px] text-[#9BA3B4]">Content</label>
                    <textarea
                      rows={2}
                      value={selectedText.text}
                      onChange={(e) => onUpdateText(selectedText.id, { text: e.target.value })}
                      className="w-full mt-1 p-2 text-xs bg-[#0B0C0E] border border-white/12 text-[#ECEEF2] resize-none"
                    />
                  </div>
                )}

                {selectedText.kind === 'text' && (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] text-[#9BA3B4]">Font</label>
                        <select
                          value={selectedText.fontFamily}
                          onChange={(e) =>
                            onUpdateText(selectedText.id, { fontFamily: e.target.value })
                          }
                          className="w-full mt-1 px-2 py-1.5 text-xs bg-[#0B0C0E] border border-white/12 text-[#ECEEF2]"
                        >
                          <option value="Plus Jakarta Sans">Jakarta Sans</option>
                          <option value="Outfit">Outfit Display</option>
                          <option value="JetBrains Mono">JetBrains Mono</option>
                          <option value="Georgia">Georgia Serif</option>
                          <option value="Impact">Impact Bold</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] text-[#9BA3B4]">Align</label>
                        <div className="grid grid-cols-3 gap-1 mt-1">
                          {(['left', 'center', 'right'] as const).map((al) => (
                            <button
                              key={al}
                              type="button"
                              onClick={() => onUpdateText(selectedText.id, { align: al })}
                              className={`py-1.5 text-[10px] capitalize border cursor-pointer ${
                                selectedText.align === al
                                  ? 'border-[#F59E0B] bg-[#F59E0B]/15 text-[#FBBF24]'
                                  : 'border-white/12 text-[#9BA3B4]'
                              }`}
                            >
                              {al[0].toUpperCase()}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#9BA3B4]">Font Size</span>
                        <span className="font-mono-tabular">{selectedText.fontSize}px</span>
                      </div>
                      <input
                        type="range"
                        min={16}
                        max={140}
                        value={selectedText.fontSize}
                        onChange={(e) =>
                          onUpdateText(selectedText.id, { fontSize: Number(e.target.value) })
                        }
                        className="studio-slider w-full"
                      />
                    </div>
                  </>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-[#9BA3B4]">Fill Color</label>
                    <input
                      type="color"
                      value={selectedText.color}
                      onChange={(e) => onUpdateText(selectedText.id, { color: e.target.value })}
                      className="w-full h-8 mt-1 bg-[#0B0C0E] border border-white/12 cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-[#9BA3B4]">Outline Color</label>
                    <input
                      type="color"
                      value={selectedText.outlineColor}
                      onChange={(e) =>
                        onUpdateText(selectedText.id, { outlineColor: e.target.value })
                      }
                      className="w-full h-8 mt-1 bg-[#0B0C0E] border border-white/12 cursor-pointer"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#9BA3B4]">Outline Width</span>
                    <span className="font-mono-tabular">{selectedText.outlineWidth}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={14}
                    value={selectedText.outlineWidth}
                    onChange={(e) =>
                      onUpdateText(selectedText.id, { outlineWidth: Number(e.target.value) })
                    }
                    className="studio-slider w-full"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#9BA3B4]">Drop Shadow Blur</span>
                    <span className="font-mono-tabular">{selectedText.shadowBlur}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={30}
                    value={selectedText.shadowBlur}
                    onChange={(e) =>
                      onUpdateText(selectedText.id, { shadowBlur: Number(e.target.value) })
                    }
                    className="studio-slider w-full"
                  />
                </div>

                {/* Text Keyframes */}
                <div className="border-t border-white/8 pt-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#ECEEF2]">
                      Animation Keyframes
                    </span>
                    <span className="text-[11px] font-mono-tabular text-[#8891A5]">
                      {selectedText.keyframes.length} KF
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onAddTextKeyframeAtPlayhead(selectedText.id)}
                    className="w-full py-1.5 px-3 text-xs font-medium border border-[#F59E0B]/45 bg-[#F59E0B]/10 hover:bg-[#F59E0B]/20 text-[#FBBF24] cursor-pointer"
                  >
                    + Add Keyframe @ {formatTimecode(currentTime)}
                  </button>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[#9BA3B4]">Opacity</span>
                      <span className="font-mono-tabular">
                        {Math.round(activeTextValues.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={activeTextValues.opacity}
                      onChange={(e) =>
                        onUpdateTextAtCurrentTime(selectedText.id, {
                          opacity: Number(e.target.value),
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                  <div className="space-y-1 max-h-28 overflow-y-auto studio-scroll">
                    {selectedText.keyframes.map((kf) => (
                      <div
                        key={kf.id}
                        className="px-2 py-1 flex items-center justify-between border border-white/8 bg-[#0E1014] text-[11px]"
                      >
                        <button
                          type="button"
                          onClick={() => onSeek(selectedText.startTime + kf.offset)}
                          className="font-mono-tabular hover:text-[#F59E0B] cursor-pointer"
                        >
                          {formatTimecode(selectedText.startTime + kf.offset)}
                        </button>
                        {selectedText.keyframes.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onDeleteTextKeyframe(selectedText.id, kf.id)}
                            className="text-[#8891A5] hover:text-[#F43F5E] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* ==================== AUDIO TAB ==================== */}
        {activeTab === 'audio' && (
          <>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#ECEEF2]">
                  Audio &amp; Waveforms
                </h3>
                <span className="text-[11px] font-mono-tabular text-[#10B981]">
                  {project.audios.length} tracks
                </span>
              </div>

              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="w-full py-2 px-3 bg-[#10B981] hover:bg-[#34D399] text-[#070B09] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer min-h-[38px]"
              >
                <Music className="w-3.5 h-3.5" />
                Import Audio Track
              </button>
            </div>

            {audioAssets.length > 0 && (
              <div className="border-y border-white/8 divide-y divide-white/8">
                {audioAssets.map((asset) => (
                  <div key={asset.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#ECEEF2] truncate">{asset.name}</p>
                      <p className="text-[10px] font-mono-tabular text-[#8891A5]">
                        {asset.duration.toFixed(1)}s
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onAddAssetToTimeline(asset)}
                        className="px-2 py-1 text-[11px] border border-[#10B981]/40 text-[#34D399] hover:bg-[#10B981]/15 cursor-pointer"
                      >
                        + Timeline
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteAsset(asset)}
                        className="p-1.5 text-[#8891A5] hover:text-[#F43F5E] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {selectedAudio ? (
              <div className="space-y-3.5 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#34D399] truncate">
                    {selectedAudio.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteAudio(selectedAudio.id)}
                    className="text-[11px] text-[#F43F5E] hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#9BA3B4]">Volume</span>
                    <span className="font-mono-tabular">
                      {selectedAudio.muted ? 'Muted' : `${Math.round(selectedAudio.volume * 100)}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1.5}
                    step={0.05}
                    value={selectedAudio.muted ? 0 : selectedAudio.volume}
                    onChange={(e) =>
                      onUpdateAudio(selectedAudio.id, {
                        volume: Number(e.target.value),
                        muted: Number(e.target.value) === 0,
                      })
                    }
                    className="studio-slider w-full"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[#9BA3B4]">Fade In</span>
                      <span className="font-mono-tabular">{selectedAudio.fadeIn.toFixed(1)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.min(5, selectedAudio.duration * 0.5)}
                      step={0.1}
                      value={selectedAudio.fadeIn}
                      onChange={(e) =>
                        onUpdateAudio(selectedAudio.id, { fadeIn: Number(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[#9BA3B4]">Fade Out</span>
                      <span className="font-mono-tabular">{selectedAudio.fadeOut.toFixed(1)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.min(5, selectedAudio.duration * 0.5)}
                      step={0.1}
                      value={selectedAudio.fadeOut}
                      onChange={(e) =>
                        onUpdateAudio(selectedAudio.id, { fadeOut: Number(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-[#9BA3B4]">Audio Lane</label>
                  <div className="grid grid-cols-2 gap-1">
                    {[0, 1].map((lane) => (
                      <button
                        key={lane}
                        type="button"
                        onClick={() => onUpdateAudio(selectedAudio.id, { trackIndex: lane })}
                        className={`py-1.5 text-xs border cursor-pointer ${
                          selectedAudio.trackIndex === lane
                            ? 'border-[#10B981] bg-[#10B981]/15 text-[#A7F3D0]'
                            : 'border-white/10 text-[#9BA3B4]'
                        }`}
                      >
                        Track A{lane + 1}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#6B7280]">
                Import MP3, WAV, or AAC audio files to layer music and voiceovers with fade envelopes.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
};
