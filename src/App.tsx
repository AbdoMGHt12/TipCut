import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  EyeOff,
  Film,
  FolderOpen,
  Music,
  Redo2,
  RotateCcw,
  Sliders,
  Type,
  Undo2,
} from 'lucide-react';
import { ExportModal } from './components/ExportModal';
import { InspectorPanel } from './components/InspectorPanel';
import { MultiTrackTimeline } from './components/MultiTrackTimeline';
import { StudioMonitor } from './components/StudioMonitor';
import { AudioEngine } from './engines/AudioEngine';
import { BlurEngine } from './engines/BlurEngine';
import { CanvasRenderer } from './engines/CanvasRenderer';
import { ExportEngine } from './engines/ExportEngine';
import { ProjectManager } from './engines/ProjectManager';
import { generateId, HistoryManager, TimelineEngine } from './engines/TimelineEngine';
import { VideoEngine } from './engines/VideoEngine';
import {
  AspectRatio,
  AudioClip,
  BlurKeyframe,
  BlurRegion,
  EffectPreset,
  EffectSegment,
  ExportProgress,
  ExportSettings,
  MediaAsset,
  ProjectState,
  SelectionTarget,
  StickerType,
  TextOverlay,
  ToolTab,
  VideoClip,
} from './types/editor';

export default function App() {
  // Singleton studio engines
  const videoEngineRef = useRef<VideoEngine | null>(null);
  const audioEngineRef = useRef<AudioEngine | null>(null);
  const rendererRef = useRef<CanvasRenderer | null>(null);
  const exportEngineRef = useRef<ExportEngine | null>(null);
  const projectManagerRef = useRef<ProjectManager | null>(null);
  const historyRef = useRef<HistoryManager | null>(null);

  if (!videoEngineRef.current) videoEngineRef.current = new VideoEngine();
  if (!audioEngineRef.current) audioEngineRef.current = new AudioEngine();
  if (!rendererRef.current) rendererRef.current = new CanvasRenderer();
  if (!exportEngineRef.current) exportEngineRef.current = new ExportEngine();
  if (!projectManagerRef.current) projectManagerRef.current = new ProjectManager();
  if (!historyRef.current) historyRef.current = new HistoryManager();

  const videoEngine = videoEngineRef.current;
  const audioEngine = audioEngineRef.current;
  const renderer = rendererRef.current;
  const exportEngine = exportEngineRef.current;
  const projectManager = projectManagerRef.current;
  const history = historyRef.current;

  const [project, setProject] = useState<ProjectState>(() => {
    const initial = TimelineEngine.createEmptyProject('KinoCut Sequence');
    history.reset(initial);
    return initial;
  });
  const [videoAssets, setVideoAssets] = useState<MediaAsset[]>([]);
  const [audioAssets, setAudioAssets] = useState<MediaAsset[]>([]);

  const [activeTab, setActiveTab] = useState<ToolTab>('blur');
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [selection, setSelection] = useState<SelectionTarget>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [zoomPxPerSec, setZoomPxPerSec] = useState(64);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [drawBlurMode, setDrawBlurMode] = useState(false);
  const [cropMode, setCropMode] = useState(false);
  const [autoKeyframe, setAutoKeyframe] = useState(true);
  const [renderTick, setRenderTick] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isGeneratingSample, setIsGeneratingSample] = useState(false);

  // Export Modal State
  const [exportOpen, setExportOpen] = useState(false);
  const [exportSettings, setExportSettings] = useState<ExportSettings>({
    resolution: '720p',
    fps: 30,
    quality: 'high',
  });
  const [exportProgress, setExportProgress] = useState<ExportProgress>({
    status: 'idle',
    progress: 0,
    currentFrame: 0,
    totalFrames: 0,
    formatLabel: '',
  });
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloadFilename, setDownloadFilename] = useState('kinocut_export.mp4');

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const projectRef = useRef(project);
  projectRef.current = project;

  const totalDuration = useMemo(() => TimelineEngine.getTotalDuration(project), [project]);
  const contentEnd = useMemo(() => TimelineEngine.getContentEnd(project), [project]);

  // Restore latest project from IndexedDB on mount
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const { project: saved, assets } = await projectManager.loadLatestProject();
        if (!mounted || !saved) return;

        const restoredVideos: MediaAsset[] = [];
        const restoredAudios: MediaAsset[] = [];
        for (const record of assets) {
          if (record.asset.type === 'video') {
            videoEngine.restoreAsset(record.asset, record.blob);
            restoredVideos.push(record.asset);
          } else {
            await audioEngine.restoreAsset(record.asset, record.blob);
            restoredAudios.push(record.asset);
          }
        }

        if (!mounted) return;
        setVideoAssets(restoredVideos);
        setAudioAssets(restoredAudios);
        setProject(saved);
        history.reset(saved);
        setRenderTick((t) => t + 1);
      } catch {
        // Fresh workspace if IndexedDB unavailable
      }
    })();

    return () => {
      mounted = false;
      videoEngine.dispose();
      audioEngine.dispose();
    };
  }, [projectManager, videoEngine, audioEngine, history]);

  // Debounced auto-save to IndexedDB
  useEffect(() => {
    const timer = setTimeout(() => {
      void projectManager.saveProject(project).catch(() => {});
    }, 550);
    return () => clearTimeout(timer);
  }, [project, projectManager]);

  // Ephemeral status banner timeout
  useEffect(() => {
    if (!statusMessage) return;
    const t = setTimeout(() => setStatusMessage(null), 2600);
    return () => clearTimeout(t);
  }, [statusMessage]);

  useEffect(() => {
    if (!errorMessage) return;
    const t = setTimeout(() => setErrorMessage(null), 4500);
    return () => clearTimeout(t);
  }, [errorMessage]);

  const commitProject = useCallback(
    (updater: (prev: ProjectState) => ProjectState, skipHistory = false) => {
      setProject((prev) => {
        const next = { ...updater(prev), updatedAt: Date.now() };
        if (!skipHistory) {
          history.push(next);
        }
        return next;
      });
    },
    [history]
  );

  const handleBeginInteraction = useCallback(() => {
    // Snapshot current state before drag starts
    history.push(projectRef.current);
  }, [history]);

  const handleEndInteraction = useCallback(() => {
    history.push(projectRef.current);
  }, [history]);

  const handleUndo = useCallback(() => {
    const prev = history.undo();
    if (prev) {
      setProject(prev);
      setRenderTick((t) => t + 1);
      setStatusMessage('Undid last action');
    }
  }, [history]);

  const handleRedo = useCallback(() => {
    const next = history.redo();
    if (next) {
      setProject(next);
      setRenderTick((t) => t + 1);
      setStatusMessage('Redid action');
    }
  }, [history]);

  // Sync video element to a specific timeline timestamp when paused/scrubbing
  const syncVideosAtTime = useCallback(
    (time: number, playActive: boolean) => {
      const p = projectRef.current;
      const activeClip = TimelineEngine.getActiveClipAt(p.clips, time);

      for (const clip of p.clips) {
        const el = videoEngine.getVideoElement(clip.id, clip.assetId);
        if (!el) continue;

        if (activeClip && clip.id === activeClip.id) {
          const targetSourceTime = Math.max(
            0,
            Math.min(
              (el.duration || clip.sourceEnd) - 0.02,
              clip.sourceStart + (time - clip.trackStart) * clip.speed
            )
          );
          el.playbackRate = clip.speed;
          el.volume = Math.max(0, Math.min(1, clip.volume));
          el.muted = clip.muted;

          if (playActive) {
            if (Math.abs(el.currentTime - targetSourceTime) > 0.22) {
              el.currentTime = targetSourceTime;
            }
            if (el.paused) {
              void el.play().catch(() => {});
            }
          } else {
            if (!el.paused) el.pause();
            if (Math.abs(el.currentTime - targetSourceTime) > 0.01) {
              const onSeeked = () => {
                setRenderTick((t) => t + 1);
              };
              el.addEventListener('seeked', onSeeked, { once: true });
              el.currentTime = targetSourceTime;
            }
          }
        } else {
          if (!el.paused) el.pause();
        }
      }
    },
    [videoEngine]
  );

  // Playback rAF loop (only active when playing)
  useEffect(() => {
    if (!isPlaying) {
      videoEngine.pauseAll();
      audioEngine.stopAll();
      return;
    }

    const endLimit = Math.max(0.5, contentEnd);
    let startWall = performance.now();
    let startTimeline = currentTimeRef.current >= endLimit - 0.05 ? 0 : currentTimeRef.current;
    if (startTimeline === 0 && currentTimeRef.current >= endLimit - 0.05) {
      setCurrentTime(0);
    }

    syncVideosAtTime(startTimeline, true);
    void audioEngine.startPlayback(projectRef.current.audios, startTimeline);

    let rafId = 0;
    const step = (now: number) => {
      if (!isPlayingRef.current) return;
      const elapsed = (now - startWall) / 1000;
      const nextTime = startTimeline + elapsed;

      if (nextTime >= endLimit) {
        setCurrentTime(endLimit);
        setIsPlaying(false);
        videoEngine.pauseAll();
        audioEngine.stopAll();
        syncVideosAtTime(endLimit, false);
        return;
      }

      setCurrentTime(nextTime);
      syncVideosAtTime(nextTime, true);
      setRenderTick((t) => t + 1);
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      videoEngine.pauseAll();
      audioEngine.stopAll();
    };
  }, [isPlaying, contentEnd, videoEngine, audioEngine, syncVideosAtTime]);

  const handleSeek = useCallback(
    (time: number) => {
      const clamped = Math.max(0, Math.min(Math.max(5, totalDuration), time));
      if (isPlayingRef.current) {
        setIsPlaying(false);
      }
      setCurrentTime(clamped);
      syncVideosAtTime(clamped, false);
      setRenderTick((t) => t + 1);
    },
    [totalDuration, syncVideosAtTime]
  );

  const handleTogglePlay = useCallback(() => {
    if (contentEnd <= 0.05) return;
    setIsPlaying((p) => !p);
  }, [contentEnd]);

  const handleStepFrame = useCallback(
    (delta: number) => {
      const stepSec = 1 / 30;
      handleSeek(currentTimeRef.current + delta * stepSec);
    },
    [handleSeek]
  );

  // Append imported asset to timeline
  const addAssetToTimeline = useCallback(
    (asset: MediaAsset) => {
      if (asset.type === 'video') {
        commitProject((prev) => {
          const lastEnd = prev.clips.reduce(
            (max, c) => Math.max(max, c.trackStart + c.duration),
            0
          );
          const newClip: VideoClip = {
            id: generateId('clip'),
            assetId: asset.id,
            name: asset.name,
            trackStart: lastEnd,
            duration: asset.duration,
            sourceStart: 0,
            sourceEnd: asset.duration,
            speed: 1,
            volume: 1,
            muted: false,
            rotation: 0,
            crop: { x: 0, y: 0, w: 1, h: 1 },
            color: { brightness: 0, contrast: 0, saturation: 0, exposure: 0 },
          };
          setSelection({ kind: 'clip', id: newClip.id });
          return { ...prev, clips: [...prev.clips, newClip] };
        });
        setTimeout(() => syncVideosAtTime(currentTimeRef.current, false), 60);
      } else {
        commitProject((prev) => {
          const lane = prev.audios.some((a) => a.trackIndex === 0) ? 1 : 0;
          const newAudio: AudioClip = {
            id: generateId('aud'),
            assetId: asset.id,
            name: asset.name,
            trackIndex: lane,
            trackStart: currentTimeRef.current,
            duration: asset.duration,
            sourceStart: 0,
            volume: 1,
            fadeIn: 0.4,
            fadeOut: 0.6,
            muted: false,
          };
          setSelection({ kind: 'audio', id: newAudio.id });
          return { ...prev, audios: [...prev.audios, newAudio] };
        });
      }
      setRenderTick((t) => t + 1);
    },
    [commitProject, syncVideosAtTime]
  );

  const handleImportFiles = useCallback(
    async (files: FileList) => {
      for (const file of Array.from(files)) {
        try {
          if (file.type.startsWith('audio/')) {
            const { asset, blob } = await audioEngine.registerBlob(file, file.name);
            setAudioAssets((prev) => [...prev, asset]);
            await projectManager.saveAssetBlob(projectRef.current.id, asset, blob);
            addAssetToTimeline(asset);
            setStatusMessage(`Imported audio: ${file.name}`);
          } else if (file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv)$/i.test(file.name)) {
            const { asset, blob } = await videoEngine.registerBlob(file, file.name);
            setVideoAssets((prev) => [...prev, asset]);
            await projectManager.saveAssetBlob(projectRef.current.id, asset, blob);
            addAssetToTimeline(asset);
            setStatusMessage(`Imported video: ${file.name}`);
          } else {
            setErrorMessage(`Unsupported file type: ${file.name}`);
          }
        } catch (err) {
          setErrorMessage(err instanceof Error ? err.message : 'Failed to import media');
        }
      }
    },
    [audioEngine, videoEngine, projectManager, addAssetToTimeline]
  );

  const handleLoadSampleFootage = useCallback(async () => {
    setIsGeneratingSample(true);
    try {
      const sampleFile = await videoEngine.createSampleVideoFile();
      const { asset, blob } = await videoEngine.registerBlob(sampleFile, sampleFile.name);
      setVideoAssets((prev) => [...prev, asset]);
      await projectManager.saveAssetBlob(projectRef.current.id, asset, blob);
      addAssetToTimeline(asset);
      setActiveTab('blur');
      setStatusMessage('Sample clip loaded — draw a Local Blur over the moving logo');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not generate sample video');
    } finally {
      setIsGeneratingSample(false);
    }
  }, [videoEngine, projectManager, addAssetToTimeline]);

  const handleDeleteAsset = useCallback(
    (asset: MediaAsset) => {
      if (asset.type === 'video') {
        videoEngine.removeAsset(asset.id);
        setVideoAssets((prev) => prev.filter((a) => a.id !== asset.id));
        commitProject((prev) => ({
          ...prev,
          clips: prev.clips.filter((c) => c.assetId !== asset.id),
        }));
      } else {
        audioEngine.removeAsset(asset.id);
        setAudioAssets((prev) => prev.filter((a) => a.id !== asset.id));
        commitProject((prev) => ({
          ...prev,
          audios: prev.audios.filter((a) => a.assetId !== asset.id),
        }));
      }
      void projectManager.deleteAssetBlob(asset.id);
    },
    [videoEngine, audioEngine, projectManager, commitProject]
  );

  // ==================== LOCAL BLUR & KEYFRAMES ====================
  const createBlurRegion = useCallback(
    (rect?: { x: number; y: number; width: number; height: number }) => {
      const maxEnd = Math.max(4, contentEnd || 10);
      const start = Math.min(currentTimeRef.current, Math.max(0, maxEnd - 1));
      const end = Math.min(maxEnd, start + 4);
      const blur = BlurEngine.createDefaultBlur(start, end, projectRef.current.blurs.length + 1);
      if (rect) {
        blur.keyframes[0] = {
          ...blur.keyframes[0],
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        };
      }
      commitProject((prev) => ({ ...prev, blurs: [...prev.blurs, blur] }));
      setSelection({ kind: 'blur', id: blur.id, keyframeId: blur.keyframes[0].id });
      setActiveTab('blur');
      setDrawBlurMode(false);
      setRenderTick((t) => t + 1);
    },
    [commitProject, contentEnd]
  );

  const handleUpdateBlurAtCurrentTime = useCallback(
    (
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
    ) => {
      const t = currentTimeRef.current;
      commitProject((prev) => {
        const blurs = prev.blurs.map((b) => {
          if (b.id !== blurId) return b;
          const relOffset = Math.max(0, Math.min(b.endTime - b.startTime, t - b.startTime));
          const sorted = [...b.keyframes].sort((a, z) => a.offset - z.offset);
          const existingIdx = sorted.findIndex((k) => Math.abs(k.offset - relOffset) < 0.08);

          if (existingIdx !== -1) {
            sorted[existingIdx] = { ...sorted[existingIdx], ...patch };
          } else if (autoKeyframe) {
            const interp = BlurEngine.interpolateAt(b, t) || {
              x: sorted[0]?.x ?? 0.5,
              y: sorted[0]?.y ?? 0.5,
              width: sorted[0]?.width ?? 0.25,
              height: sorted[0]?.height ?? 0.2,
              rotation: sorted[0]?.rotation ?? 0,
              opacity: b.opacity,
              intensity: b.intensity,
            };
            const newKf: BlurKeyframe = {
              id: generateId('kf'),
              offset: Number(relOffset.toFixed(3)),
              x: patch.x ?? interp.x,
              y: patch.y ?? interp.y,
              width: patch.width ?? interp.width,
              height: patch.height ?? interp.height,
              rotation: patch.rotation ?? interp.rotation,
              opacity: patch.opacity ?? interp.opacity,
              intensity: patch.intensity ?? interp.intensity,
              easing: 'easeInOut',
            };
            sorted.push(newKf);
            sorted.sort((a, z) => a.offset - z.offset);
          } else if (sorted.length > 0) {
            // Manual keyframe mode: update nearest keyframe
            let nearest = 0;
            let bestDiff = Infinity;
            sorted.forEach((k, i) => {
              const d = Math.abs(k.offset - relOffset);
              if (d < bestDiff) {
                bestDiff = d;
                nearest = i;
              }
            });
            sorted[nearest] = { ...sorted[nearest], ...patch };
          }

          return { ...b, keyframes: sorted };
        });
        return { ...prev, blurs };
      }, true);
      setRenderTick((tick) => tick + 1);
    },
    [commitProject, autoKeyframe]
  );

  const handleAddBlurKeyframeAtPlayhead = useCallback(
    (blurId: string) => {
      const t = currentTimeRef.current;
      commitProject((prev) => {
        const blurs = prev.blurs.map((b) => {
          if (b.id !== blurId) return b;
          const rel = Math.max(0, Math.min(b.endTime - b.startTime, t - b.startTime));
          const interp = BlurEngine.interpolateAt(b, t) || {
            x: 0.5,
            y: 0.5,
            width: 0.25,
            height: 0.2,
            rotation: 0,
            opacity: b.opacity,
            intensity: b.intensity,
          };
          const existingIdx = b.keyframes.findIndex((k) => Math.abs(k.offset - rel) < 0.08);
          const nextKfs = [...b.keyframes];
          if (existingIdx !== -1) {
            nextKfs[existingIdx] = { ...nextKfs[existingIdx], ...interp };
          } else {
            const newKf: BlurKeyframe = {
              id: generateId('kf'),
              offset: Number(rel.toFixed(3)),
              ...interp,
              easing: 'easeInOut',
            };
            nextKfs.push(newKf);
            nextKfs.sort((a, z) => a.offset - z.offset);
          }
          return { ...b, keyframes: nextKfs };
        });
        return { ...prev, blurs };
      });
      setStatusMessage('Keyframe recorded');
    },
    [commitProject]
  );

  // ==================== TEXT & STICKERS ====================
  const handleAddTextOverlay = useCallback(() => {
    const start = currentTimeRef.current;
    const end = start + 4;
    const overlay: TextOverlay = {
      id: generateId('txt'),
      kind: 'text',
      text: 'Title Text',
      startTime: start,
      endTime: end,
      fontFamily: 'Outfit',
      fontSize: 52,
      color: '#FFFFFF',
      align: 'center',
      outlineColor: '#000000',
      outlineWidth: 3,
      shadowBlur: 10,
      shadowColor: 'rgba(0,0,0,0.65)',
      keyframes: [
        {
          id: generateId('tkf'),
          offset: 0,
          x: 0.5,
          y: 0.5,
          scale: 1,
          rotation: 0,
          opacity: 1,
        },
      ],
    };
    commitProject((prev) => ({ ...prev, texts: [...prev.texts, overlay] }));
    setSelection({ kind: 'text', id: overlay.id });
    setActiveTab('text');
  }, [commitProject]);

  const handleAddStickerOverlay = useCallback(
    (stickerType: StickerType) => {
      const start = currentTimeRef.current;
      const overlay: TextOverlay = {
        id: generateId('stk'),
        kind: 'sticker',
        text: stickerType === 'badge' ? 'NEW' : '',
        stickerType,
        startTime: start,
        endTime: start + 4,
        fontFamily: 'Outfit',
        fontSize: 32,
        color: '#F59E0B',
        align: 'center',
        outlineColor: '#0B0C0E',
        outlineWidth: 3,
        shadowBlur: 8,
        shadowColor: 'rgba(0,0,0,0.5)',
        keyframes: [
          {
            id: generateId('tkf'),
            offset: 0,
            x: 0.5,
            y: 0.5,
            scale: 1,
            rotation: 0,
            opacity: 1,
          },
        ],
      };
      commitProject((prev) => ({ ...prev, texts: [...prev.texts, overlay] }));
      setSelection({ kind: 'text', id: overlay.id });
      setActiveTab('text');
    },
    [commitProject]
  );

  const handleUpdateTextAtCurrentTime = useCallback(
    (
      textId: string,
      patch: { x?: number; y?: number; scale?: number; rotation?: number; opacity?: number }
    ) => {
      const t = currentTimeRef.current;
      commitProject((prev) => {
        const texts = prev.texts.map((item) => {
          if (item.id !== textId) return item;
          const rel = Math.max(0, Math.min(item.endTime - item.startTime, t - item.startTime));
          const sorted = [...item.keyframes].sort((a, b) => a.offset - b.offset);
          const idx = sorted.findIndex((k) => Math.abs(k.offset - rel) < 0.08);
          if (idx !== -1) {
            sorted[idx] = { ...sorted[idx], ...patch };
          } else if (autoKeyframe) {
            const interp = CanvasRenderer.interpolateTextAt(item, t) || sorted[0];
            sorted.push({
              id: generateId('tkf'),
              offset: Number(rel.toFixed(3)),
              x: patch.x ?? interp.x,
              y: patch.y ?? interp.y,
              scale: patch.scale ?? interp.scale,
              rotation: patch.rotation ?? interp.rotation,
              opacity: patch.opacity ?? interp.opacity,
            });
            sorted.sort((a, b) => a.offset - b.offset);
          } else if (sorted.length > 0) {
            sorted[0] = { ...sorted[0], ...patch };
          }
          return { ...item, keyframes: sorted };
        });
        return { ...prev, texts };
      }, true);
      setRenderTick((tick) => tick + 1);
    },
    [commitProject, autoKeyframe]
  );

  // ==================== TIMELINE SPLIT / DUPLICATE / DELETE ====================
  const handleSplitSelected = useCallback(() => {
    const t = currentTimeRef.current;
    if (!selection) {
      // If nothing selected, split active video clip at playhead
      const active = TimelineEngine.getActiveClipAt(projectRef.current.clips, t);
      if (!active) return;
      commitProject((prev) => ({
        ...prev,
        clips: TimelineEngine.splitClipAt(prev.clips, active.id, t),
      }));
      return;
    }

    commitProject((prev) => {
      if (selection.kind === 'clip') {
        return { ...prev, clips: TimelineEngine.splitClipAt(prev.clips, selection.id, t) };
      }
      if (selection.kind === 'blur') {
        return { ...prev, blurs: TimelineEngine.splitBlurAt(prev.blurs, selection.id, t) };
      }
      if (selection.kind === 'text') {
        return { ...prev, texts: TimelineEngine.splitTextAt(prev.texts, selection.id, t) };
      }
      if (selection.kind === 'effect') {
        return { ...prev, effects: TimelineEngine.splitEffectAt(prev.effects, selection.id, t) };
      }
      if (selection.kind === 'audio') {
        return { ...prev, audios: TimelineEngine.splitAudioAt(prev.audios, selection.id, t) };
      }
      return prev;
    });
  }, [selection, commitProject]);

  const handleDuplicateSelected = useCallback(() => {
    if (!selection) return;
    commitProject((prev) => {
      if (selection.kind === 'clip') {
        const src = prev.clips.find((c) => c.id === selection.id);
        if (!src) return prev;
        const copy: VideoClip = {
          ...src,
          id: generateId('clip'),
          trackStart: src.trackStart + src.duration,
        };
        setSelection({ kind: 'clip', id: copy.id });
        return { ...prev, clips: [...prev.clips, copy] };
      }
      if (selection.kind === 'blur') {
        const src = prev.blurs.find((b) => b.id === selection.id);
        if (!src) return prev;
        const dur = src.endTime - src.startTime;
        const copy: BlurRegion = {
          ...src,
          id: generateId('blur'),
          name: `${src.name} Copy`,
          startTime: src.endTime,
          endTime: src.endTime + dur,
          keyframes: src.keyframes.map((k) => ({ ...k, id: generateId('kf') })),
        };
        setSelection({ kind: 'blur', id: copy.id });
        return { ...prev, blurs: [...prev.blurs, copy] };
      }
      if (selection.kind === 'text') {
        const src = prev.texts.find((t) => t.id === selection.id);
        if (!src) return prev;
        const dur = src.endTime - src.startTime;
        const copy: TextOverlay = {
          ...src,
          id: generateId('txt'),
          startTime: src.endTime,
          endTime: src.endTime + dur,
          keyframes: src.keyframes.map((k) => ({ ...k, id: generateId('tkf') })),
        };
        setSelection({ kind: 'text', id: copy.id });
        return { ...prev, texts: [...prev.texts, copy] };
      }
      if (selection.kind === 'audio') {
        const src = prev.audios.find((a) => a.id === selection.id);
        if (!src) return prev;
        const copy: AudioClip = {
          ...src,
          id: generateId('aud'),
          trackStart: src.trackStart + src.duration,
        };
        setSelection({ kind: 'audio', id: copy.id });
        return { ...prev, audios: [...prev.audios, copy] };
      }
      return prev;
    });
  }, [selection, commitProject]);

  const handleDeleteSelected = useCallback(() => {
    if (!selection) return;
    commitProject((prev) => {
      if (selection.kind === 'clip') {
        return { ...prev, clips: prev.clips.filter((c) => c.id !== selection.id) };
      }
      if (selection.kind === 'blur') {
        return { ...prev, blurs: prev.blurs.filter((b) => b.id !== selection.id) };
      }
      if (selection.kind === 'text') {
        return { ...prev, texts: prev.texts.filter((t) => t.id !== selection.id) };
      }
      if (selection.kind === 'effect') {
        return { ...prev, effects: prev.effects.filter((e) => e.id !== selection.id) };
      }
      if (selection.kind === 'audio') {
        return { ...prev, audios: prev.audios.filter((a) => a.id !== selection.id) };
      }
      return prev;
    });
    setSelection(null);
  }, [selection, commitProject]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        handleStepFrame(-1);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        handleStepFrame(1);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selection) {
          e.preventDefault();
          handleDeleteSelected();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay, handleStepFrame, handleUndo, handleRedo, handleDeleteSelected, selection]);

  // ==================== EXPORT WORKFLOW ====================
  const handleStartExport = useCallback(async () => {
    if (downloadUrl) {
      URL.revokeObjectURL(downloadUrl);
      setDownloadUrl(null);
    }
    setIsPlaying(false);
    try {
      const result = await exportEngine.exportProject(
        projectRef.current,
        videoEngine,
        audioEngine,
        exportSettings,
        (prog) => setExportProgress(prog)
      );
      const url = URL.createObjectURL(result.blob);
      setDownloadUrl(url);
      setDownloadFilename(result.filename);
    } catch (err) {
      setExportProgress({
        status: 'error',
        progress: 0,
        currentFrame: 0,
        totalFrames: 0,
        formatLabel: 'Export Failed',
        error: err instanceof Error ? err.message : 'Export error',
      });
    }
  }, [downloadUrl, exportEngine, videoEngine, audioEngine, exportSettings]);

  const handleResetProject = async () => {
    setIsPlaying(false);
    videoEngine.dispose();
    audioEngine.dispose();
    await projectManager.clearProjectData(project.id);
    const fresh = TimelineEngine.createEmptyProject('KinoCut Sequence');
    history.reset(fresh);
    setProject(fresh);
    setVideoAssets([]);
    setAudioAssets([]);
    setSelection(null);
    setCurrentTime(0);
    setStatusMessage('Started fresh project');
  };

  const toolItems: Array<{ id: ToolTab; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'media', label: 'Media', icon: FolderOpen },
    { id: 'adjust', label: 'Adjust', icon: Sliders },
    { id: 'blur', label: 'Blur', icon: EyeOff },
    { id: 'text', label: 'Text', icon: Type },
    { id: 'audio', label: 'Audio', icon: Music },
  ];

  return (
    <div className="h-dvh w-screen flex flex-col bg-[#0B0C0E] text-[#ECEEF2] overflow-hidden">
      {/* Top Studio Strip (3-zone minimal functional header) */}
      <header className="h-12 shrink-0 border-b border-white/10 bg-[#111318] px-3 sm:px-4 flex items-center justify-between gap-3">
        {/* Zone 1: Brand + Project Name + Undo/Redo */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-5 h-5 bg-[#F59E0B] flex items-center justify-center text-[#0B0C0E]">
              <Film className="w-3.5 h-3.5" />
            </div>
            <span className="font-display text-sm font-bold tracking-tight whitespace-nowrap">
              KinoCut
            </span>
          </div>

          <input
            type="text"
            value={project.name}
            onChange={(e) =>
              commitProject((prev) => ({ ...prev, name: e.target.value }), true)
            }
            aria-label="Project Name"
            className="hidden sm:block w-36 md:w-44 bg-transparent border-b border-transparent hover:border-white/15 focus:border-[#F59E0B] focus:outline-none px-1 py-0.5 text-xs text-[#C4CAD6] truncate"
          />

          <div className="flex items-center gap-0.5 border-l border-white/10 pl-2">
            <button
              type="button"
              disabled={!history.canUndo()}
              onClick={handleUndo}
              title="Undo (Ctrl+Z)"
              className="p-1.5 text-[#9BA3B4] hover:text-[#ECEEF2] disabled:opacity-30 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!history.canRedo()}
              onClick={handleRedo}
              title="Redo (Ctrl+Shift+Z)"
              className="p-1.5 text-[#9BA3B4] hover:text-[#ECEEF2] disabled:opacity-30 cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Zone 2: Aspect Ratio Switcher */}
        <div className="flex items-center gap-0.5 bg-[#0B0C0E] p-0.5 border border-white/10 shrink-0">
          {(['16:9', '9:16', '1:1', '4:5'] as AspectRatio[]).map((ar) => (
            <button
              key={ar}
              type="button"
              onClick={() => commitProject((prev) => ({ ...prev, aspectRatio: ar }))}
              className={`px-2 py-1 text-[11px] font-mono-tabular transition-colors cursor-pointer whitespace-nowrap ${
                project.aspectRatio === ar
                  ? 'bg-[#222630] text-[#F59E0B] font-semibold'
                  : 'text-[#8891A5] hover:text-[#ECEEF2]'
              }`}
            >
              {ar}
            </button>
          ))}
        </div>

        {/* Zone 3: Reset & Export CTA */}
        <div className="flex items-center gap-2 shrink-0">
          {statusMessage && (
            <span className="hidden lg:inline text-[11px] text-[#14B8A6] truncate max-w-[220px]">
              {statusMessage}
            </span>
          )}
          {errorMessage && (
            <span className="hidden lg:inline text-[11px] text-[#F43F5E] truncate max-w-[220px]">
              {errorMessage}
            </span>
          )}
          <button
            type="button"
            onClick={handleResetProject}
            title="New Empty Project"
            className="p-1.5 text-[#8891A5] hover:text-[#ECEEF2] border border-white/10 hover:border-white/25 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setExportProgress({
                status: 'idle',
                progress: 0,
                currentFrame: 0,
                totalFrames: 0,
                formatLabel: '',
              });
              setExportOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0C0E] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer min-h-[34px]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export</span>
          </button>
        </div>
      </header>

      {/* Main Middle Workbench */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden relative">
        {/* Desktop Vertical Tool Rail */}
        <nav className="hidden md:flex w-16 shrink-0 border-r border-white/8 bg-[#101217] flex-col py-2 gap-1">
          {toolItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id !== 'blur') setDrawBlurMode(false);
                  if (item.id !== 'adjust') setCropMode(false);
                }}
                className={`mx-1.5 py-2.5 flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors cursor-pointer border ${
                  isActive
                    ? item.id === 'blur'
                      ? 'bg-[#14B8A6]/12 border-[#14B8A6]/50 text-[#14B8A6]'
                      : 'bg-[#F59E0B]/12 border-[#F59E0B]/50 text-[#F59E0B]'
                    : 'border-transparent text-[#8891A5] hover:text-[#ECEEF2] hover:bg-white/4'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Desktop Contextual Inspector Drawer */}
        <aside className="hidden md:block w-[300px] lg:w-[325px] shrink-0 border-r border-white/8 min-h-0">
          <InspectorPanel
            activeTab={activeTab}
            project={project}
            videoAssets={videoAssets}
            audioAssets={audioAssets}
            selection={selection}
            currentTime={currentTime}
            drawBlurMode={drawBlurMode}
            cropMode={cropMode}
            autoKeyframe={autoKeyframe}
            isGeneratingSample={isGeneratingSample}
            onToggleDrawBlur={() => setDrawBlurMode((d) => !d)}
            onToggleCropMode={() => setCropMode((c) => !c)}
            onToggleAutoKeyframe={() => setAutoKeyframe((a) => !a)}
            onImportFiles={handleImportFiles}
            onLoadSampleFootage={handleLoadSampleFootage}
            onAddAssetToTimeline={addAssetToTimeline}
            onDeleteAsset={handleDeleteAsset}
            onSelect={setSelection}
            onSeek={handleSeek}
            onUpdateClip={(clipId, patch) =>
              commitProject((prev) => ({
                ...prev,
                clips: prev.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
              }))
            }
            onAddBlurMask={() => createBlurRegion()}
            onUpdateBlur={(blurId, patch) =>
              commitProject((prev) => ({
                ...prev,
                blurs: prev.blurs.map((b) => (b.id === blurId ? { ...b, ...patch } : b)),
              }))
            }
            onUpdateBlurAtCurrentTime={handleUpdateBlurAtCurrentTime}
            onAddBlurKeyframeAtPlayhead={handleAddBlurKeyframeAtPlayhead}
            onUpdateBlurKeyframeEasing={(blurId, kfId, easing) =>
              commitProject((prev) => ({
                ...prev,
                blurs: prev.blurs.map((b) =>
                  b.id === blurId
                    ? {
                        ...b,
                        keyframes: b.keyframes.map((k) =>
                          k.id === kfId ? { ...k, easing } : k
                        ),
                      }
                    : b
                ),
              }))
            }
            onDeleteBlurKeyframe={(blurId, kfId) =>
              commitProject((prev) => ({
                ...prev,
                blurs: prev.blurs.map((b) =>
                  b.id === blurId
                    ? { ...b, keyframes: b.keyframes.filter((k) => k.id !== kfId) }
                    : b
                ),
              }))
            }
            onDeleteBlur={(blurId) => {
              commitProject((prev) => ({
                ...prev,
                blurs: prev.blurs.filter((b) => b.id !== blurId),
              }));
              setSelection(null);
            }}
            onAddTextOverlay={handleAddTextOverlay}
            onAddStickerOverlay={handleAddStickerOverlay}
            onUpdateText={(textId, patch) =>
              commitProject((prev) => ({
                ...prev,
                texts: prev.texts.map((t) => (t.id === textId ? { ...t, ...patch } : t)),
              }))
            }
            onUpdateTextAtCurrentTime={handleUpdateTextAtCurrentTime}
            onAddTextKeyframeAtPlayhead={(textId) => {
              const t = currentTimeRef.current;
              commitProject((prev) => ({
                ...prev,
                texts: prev.texts.map((item) => {
                  if (item.id !== textId) return item;
                  const rel = Math.max(0, Math.min(item.endTime - item.startTime, t - item.startTime));
                  const interp = CanvasRenderer.interpolateTextAt(item, t) || item.keyframes[0];
                  return {
                    ...item,
                    keyframes: [
                      ...item.keyframes.filter((k) => Math.abs(k.offset - rel) >= 0.08),
                      {
                        id: generateId('tkf'),
                        offset: Number(rel.toFixed(3)),
                        x: interp.x,
                        y: interp.y,
                        scale: interp.scale,
                        rotation: interp.rotation,
                        opacity: interp.opacity,
                      },
                    ].sort((a, b) => a.offset - b.offset),
                  };
                }),
              }));
            }}
            onDeleteTextKeyframe={(textId, kfId) =>
              commitProject((prev) => ({
                ...prev,
                texts: prev.texts.map((t) =>
                  t.id === textId
                    ? { ...t, keyframes: t.keyframes.filter((k) => k.id !== kfId) }
                    : t
                ),
              }))
            }
            onDeleteText={(textId) => {
              commitProject((prev) => ({
                ...prev,
                texts: prev.texts.filter((t) => t.id !== textId),
              }));
              setSelection(null);
            }}
            onAddEffectPreset={(preset: EffectPreset) => {
              const fx: EffectSegment = {
                id: generateId('fx'),
                name: preset.charAt(0).toUpperCase() + preset.slice(1),
                preset,
                startTime: currentTimeRef.current,
                endTime: currentTimeRef.current + 4,
                intensity: 0.85,
              };
              commitProject((prev) => ({ ...prev, effects: [...prev.effects, fx] }));
              setSelection({ kind: 'effect', id: fx.id });
            }}
            onUpdateEffect={(fxId, patch) =>
              commitProject((prev) => ({
                ...prev,
                effects: prev.effects.map((e) => (e.id === fxId ? { ...e, ...patch } : e)),
              }))
            }
            onDeleteEffect={(fxId) => {
              commitProject((prev) => ({
                ...prev,
                effects: prev.effects.filter((e) => e.id !== fxId),
              }));
              setSelection(null);
            }}
            onUpdateAudio={(audioId, patch) =>
              commitProject((prev) => ({
                ...prev,
                audios: prev.audios.map((a) => (a.id === audioId ? { ...a, ...patch } : a)),
              }))
            }
            onDeleteAudio={(audioId) => {
              commitProject((prev) => ({
                ...prev,
                audios: prev.audios.filter((a) => a.id !== audioId),
              }));
              setSelection(null);
            }}
          />
        </aside>

        {/* Central Video Preview & Transport */}
        <StudioMonitor
          project={project}
          videoEngine={videoEngine}
          renderer={renderer}
          currentTime={currentTime}
          duration={contentEnd || totalDuration}
          isPlaying={isPlaying}
          selection={selection}
          drawBlurMode={drawBlurMode}
          cropMode={cropMode}
          autoKeyframe={autoKeyframe}
          renderTick={renderTick}
          onTogglePlay={handleTogglePlay}
          onStepFrame={handleStepFrame}
          onSplitAtPlayhead={handleSplitSelected}
          onSelect={(target) => {
            setSelection(target);
            if (target?.kind === 'blur') setActiveTab('blur');
            else if (target?.kind === 'text') setActiveTab('text');
            else if (target?.kind === 'clip') setActiveTab('adjust');
            else if (target?.kind === 'audio') setActiveTab('audio');
          }}
          onUpdateBlurAtCurrentTime={handleUpdateBlurAtCurrentTime}
          onCreateBlurFromDrag={(rect) => createBlurRegion(rect)}
          onUpdateBlurCustomPoint={(blurId, pointIndex, pt) => {
            commitProject(
              (prev) => ({
                ...prev,
                blurs: prev.blurs.map((b) => {
                  if (b.id !== blurId) return b;
                  const pts = [...(b.customPoints || [])];
                  pts[pointIndex] = pt;
                  return { ...b, customPoints: pts };
                }),
              }),
              true
            );
            setRenderTick((t) => t + 1);
          }}
          onUpdateTextAtCurrentTime={handleUpdateTextAtCurrentTime}
          onUpdateClipCrop={(clipId, crop) => {
            commitProject(
              (prev) => ({
                ...prev,
                clips: prev.clips.map((c) => (c.id === clipId ? { ...c, crop } : c)),
              }),
              true
            );
            setRenderTick((t) => t + 1);
          }}
          onImportFiles={handleImportFiles}
          onLoadSampleFootage={handleLoadSampleFootage}
          isGeneratingSample={isGeneratingSample}
          onBeginInteraction={handleBeginInteraction}
          onEndInteraction={handleEndInteraction}
        />

        {/* Mobile Tool Strip + Collapsible Inspector Sheet */}
        <div className="md:hidden shrink-0 border-t border-white/10 bg-[#111318]">
          {mobileInspectorOpen && (
            <div className="h-64 border-b border-white/10 overflow-hidden">
              <InspectorPanel
                activeTab={activeTab}
                project={project}
                videoAssets={videoAssets}
                audioAssets={audioAssets}
                selection={selection}
                currentTime={currentTime}
                drawBlurMode={drawBlurMode}
                cropMode={cropMode}
                autoKeyframe={autoKeyframe}
                isGeneratingSample={isGeneratingSample}
                onToggleDrawBlur={() => {
                  setDrawBlurMode((d) => !d);
                  setMobileInspectorOpen(false);
                }}
                onToggleCropMode={() => {
                  setCropMode((c) => !c);
                  setMobileInspectorOpen(false);
                }}
                onToggleAutoKeyframe={() => setAutoKeyframe((a) => !a)}
                onImportFiles={handleImportFiles}
                onLoadSampleFootage={handleLoadSampleFootage}
                onAddAssetToTimeline={addAssetToTimeline}
                onDeleteAsset={handleDeleteAsset}
                onSelect={setSelection}
                onSeek={handleSeek}
                onUpdateClip={(clipId, patch) =>
                  commitProject((prev) => ({
                    ...prev,
                    clips: prev.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
                  }))
                }
                onAddBlurMask={() => createBlurRegion()}
                onUpdateBlur={(blurId, patch) =>
                  commitProject((prev) => ({
                    ...prev,
                    blurs: prev.blurs.map((b) => (b.id === blurId ? { ...b, ...patch } : b)),
                  }))
                }
                onUpdateBlurAtCurrentTime={handleUpdateBlurAtCurrentTime}
                onAddBlurKeyframeAtPlayhead={handleAddBlurKeyframeAtPlayhead}
                onUpdateBlurKeyframeEasing={(blurId, kfId, easing) =>
                  commitProject((prev) => ({
                    ...prev,
                    blurs: prev.blurs.map((b) =>
                      b.id === blurId
                        ? {
                            ...b,
                            keyframes: b.keyframes.map((k) =>
                              k.id === kfId ? { ...k, easing } : k
                            ),
                          }
                        : b
                    ),
                  }))
                }
                onDeleteBlurKeyframe={(blurId, kfId) =>
                  commitProject((prev) => ({
                    ...prev,
                    blurs: prev.blurs.map((b) =>
                      b.id === blurId
                        ? { ...b, keyframes: b.keyframes.filter((k) => k.id !== kfId) }
                        : b
                    ),
                  }))
                }
                onDeleteBlur={(blurId) => {
                  commitProject((prev) => ({
                    ...prev,
                    blurs: prev.blurs.filter((b) => b.id !== blurId),
                  }));
                  setSelection(null);
                }}
                onAddTextOverlay={handleAddTextOverlay}
                onAddStickerOverlay={handleAddStickerOverlay}
                onUpdateText={(textId, patch) =>
                  commitProject((prev) => ({
                    ...prev,
                    texts: prev.texts.map((t) => (t.id === textId ? { ...t, ...patch } : t)),
                  }))
                }
                onUpdateTextAtCurrentTime={handleUpdateTextAtCurrentTime}
                onAddTextKeyframeAtPlayhead={(textId) => {
                  const t = currentTimeRef.current;
                  commitProject((prev) => ({
                    ...prev,
                    texts: prev.texts.map((item) => {
                      if (item.id !== textId) return item;
                      const rel = Math.max(0, Math.min(item.endTime - item.startTime, t - item.startTime));
                      const interp = CanvasRenderer.interpolateTextAt(item, t) || item.keyframes[0];
                      return {
                        ...item,
                        keyframes: [
                          ...item.keyframes.filter((k) => Math.abs(k.offset - rel) >= 0.08),
                          {
                            id: generateId('tkf'),
                            offset: Number(rel.toFixed(3)),
                            x: interp.x,
                            y: interp.y,
                            scale: interp.scale,
                            rotation: interp.rotation,
                            opacity: interp.opacity,
                          },
                        ].sort((a, b) => a.offset - b.offset),
                      };
                    }),
                  }));
                }}
                onDeleteTextKeyframe={(textId, kfId) =>
                  commitProject((prev) => ({
                    ...prev,
                    texts: prev.texts.map((t) =>
                      t.id === textId
                        ? { ...t, keyframes: t.keyframes.filter((k) => k.id !== kfId) }
                        : t
                    ),
                  }))
                }
                onDeleteText={(textId) => {
                  commitProject((prev) => ({
                    ...prev,
                    texts: prev.texts.filter((t) => t.id !== textId),
                  }));
                  setSelection(null);
                }}
                onAddEffectPreset={(preset) => {
                  const fx: EffectSegment = {
                    id: generateId('fx'),
                    name: preset.charAt(0).toUpperCase() + preset.slice(1),
                    preset,
                    startTime: currentTimeRef.current,
                    endTime: currentTimeRef.current + 4,
                    intensity: 0.85,
                  };
                  commitProject((prev) => ({ ...prev, effects: [...prev.effects, fx] }));
                  setSelection({ kind: 'effect', id: fx.id });
                }}
                onUpdateEffect={(fxId, patch) =>
                  commitProject((prev) => ({
                    ...prev,
                    effects: prev.effects.map((e) => (e.id === fxId ? { ...e, ...patch } : e)),
                  }))
                }
                onDeleteEffect={(fxId) => {
                  commitProject((prev) => ({
                    ...prev,
                    effects: prev.effects.filter((e) => e.id !== fxId),
                  }));
                  setSelection(null);
                }}
                onUpdateAudio={(audioId, patch) =>
                  commitProject((prev) => ({
                    ...prev,
                    audios: prev.audios.map((a) => (a.id === audioId ? { ...a, ...patch } : a)),
                  }))
                }
                onDeleteAudio={(audioId) => {
                  commitProject((prev) => ({
                    ...prev,
                    audios: prev.audios.filter((a) => a.id !== audioId),
                  }));
                  setSelection(null);
                }}
              />
            </div>
          )}
          <div className="grid grid-cols-6 h-11 items-center">
            {toolItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id && mobileInspectorOpen;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (activeTab === item.id) {
                      setMobileInspectorOpen((o) => !o);
                    } else {
                      setActiveTab(item.id);
                      setMobileInspectorOpen(true);
                    }
                  }}
                  className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] cursor-pointer ${
                    isActive ? 'text-[#F59E0B] bg-white/5' : 'text-[#9BA3B4]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileInspectorOpen((o) => !o)}
              className="h-full flex items-center justify-center text-[#9BA3B4] border-l border-white/8 cursor-pointer"
              title="Toggle Panel"
            >
              {mobileInspectorOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Multi-Track Timeline */}
      <MultiTrackTimeline
        project={project}
        videoEngine={videoEngine}
        audioEngine={audioEngine}
        currentTime={currentTime}
        totalDuration={totalDuration}
        zoomPxPerSec={zoomPxPerSec}
        snapEnabled={snapEnabled}
        selection={selection}
        onSeek={handleSeek}
        onZoomChange={setZoomPxPerSec}
        onToggleSnap={() => setSnapEnabled((s) => !s)}
        onSelect={(target) => {
          setSelection(target);
          if (target?.kind === 'blur') setActiveTab('blur');
          else if (target?.kind === 'text') setActiveTab('text');
          else if (target?.kind === 'clip') setActiveTab('adjust');
          else if (target?.kind === 'effect') setActiveTab('adjust');
          else if (target?.kind === 'audio') setActiveTab('audio');
        }}
        onSplitSelected={handleSplitSelected}
        onDuplicateSelected={handleDuplicateSelected}
        onDeleteSelected={handleDeleteSelected}
        onAddBlurAtPlayhead={() => createBlurRegion()}
        onAddTextAtPlayhead={handleAddTextOverlay}
        onUpdateClip={(clipId, patch, skipHistory) => {
          commitProject(
            (prev) => ({
              ...prev,
              clips: prev.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
            }),
            skipHistory
          );
          setRenderTick((t) => t + 1);
        }}
        onUpdateBlur={(blurId, patch, skipHistory) => {
          commitProject(
            (prev) => ({
              ...prev,
              blurs: prev.blurs.map((b) => (b.id === blurId ? { ...b, ...patch } : b)),
            }),
            skipHistory
          );
          setRenderTick((t) => t + 1);
        }}
        onUpdateText={(textId, patch, skipHistory) => {
          commitProject(
            (prev) => ({
              ...prev,
              texts: prev.texts.map((t) => (t.id === textId ? { ...t, ...patch } : t)),
            }),
            skipHistory
          );
          setRenderTick((t) => t + 1);
        }}
        onUpdateEffect={(fxId, patch, skipHistory) => {
          commitProject(
            (prev) => ({
              ...prev,
              effects: prev.effects.map((e) => (e.id === fxId ? { ...e, ...patch } : e)),
            }),
            skipHistory
          );
          setRenderTick((t) => t + 1);
        }}
        onUpdateAudio={(audioId, patch, skipHistory) => {
          commitProject(
            (prev) => ({
              ...prev,
              audios: prev.audios.map((a) => (a.id === audioId ? { ...a, ...patch } : a)),
            }),
            skipHistory
          );
        }}
        onBeginDrag={handleBeginInteraction}
        onEndDrag={handleEndInteraction}
      />

      {/* Export Modal */}
      <ExportModal
        isOpen={exportOpen}
        aspectRatio={project.aspectRatio}
        duration={contentEnd || totalDuration}
        settings={exportSettings}
        progress={exportProgress}
        downloadUrl={downloadUrl}
        downloadFilename={downloadFilename}
        onClose={() => setExportOpen(false)}
        onChangeSettings={(patch) => setExportSettings((s) => ({ ...s, ...patch }))}
        onStartExport={handleStartExport}
        onCancelExport={() => exportEngine.cancel()}
      />
    </div>
  );
}
