import {
  AspectRatio,
  AudioClip,
  BlurRegion,
  EffectSegment,
  ProjectState,
  TextOverlay,
  VideoClip,
} from '../types/editor';

export function generateId(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36).slice(-4)}`;
}

export function formatTimecode(seconds: number, fps = 30): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const frames = Math.floor((safe - Math.floor(safe)) * fps);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(frames).padStart(2, '0')}`;
}

export function formatSecondsShort(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = (safe % 60).toFixed(1).padStart(4, '0');
  return `${mins}:${secs}`;
}

export function getCanvasDimensions(
  aspectRatio: AspectRatio,
  targetHeight = 720
): { width: number; height: number } {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  switch (aspectRatio) {
    case '16:9':
      return { width: even((targetHeight * 16) / 9), height: even(targetHeight) };
    case '9:16':
      return { width: even(targetHeight), height: even((targetHeight * 16) / 9) };
    case '1:1':
      return { width: even(targetHeight), height: even(targetHeight) };
    case '4:5':
      return { width: even(targetHeight), height: even((targetHeight * 5) / 4) };
  }
}

export class TimelineEngine {
  static createEmptyProject(name = 'Untitled Sequence'): ProjectState {
    return {
      id: generateId('proj'),
      name,
      aspectRatio: '16:9',
      clips: [],
      blurs: [],
      texts: [],
      effects: [],
      audios: [],
      updatedAt: Date.now(),
    };
  }

  static getTotalDuration(project: ProjectState): number {
    let maxEnd = 0;
    for (const c of project.clips) {
      maxEnd = Math.max(maxEnd, c.trackStart + c.duration);
    }
    for (const b of project.blurs) {
      maxEnd = Math.max(maxEnd, b.endTime);
    }
    for (const t of project.texts) {
      maxEnd = Math.max(maxEnd, t.endTime);
    }
    for (const e of project.effects) {
      maxEnd = Math.max(maxEnd, e.endTime);
    }
    for (const a of project.audios) {
      maxEnd = Math.max(maxEnd, a.trackStart + a.duration);
    }
    return Math.max(5, Math.ceil(maxEnd * 10) / 10);
  }

  static getContentEnd(project: ProjectState): number {
    let maxEnd = 0;
    for (const c of project.clips) maxEnd = Math.max(maxEnd, c.trackStart + c.duration);
    for (const b of project.blurs) maxEnd = Math.max(maxEnd, b.endTime);
    for (const t of project.texts) maxEnd = Math.max(maxEnd, t.endTime);
    for (const e of project.effects) maxEnd = Math.max(maxEnd, e.endTime);
    for (const a of project.audios) maxEnd = Math.max(maxEnd, a.trackStart + a.duration);
    return maxEnd;
  }

  static getActiveClipAt(clips: VideoClip[], time: number): VideoClip | null {
    // Prefer clip whose [trackStart, trackStart + duration) contains time
    for (const clip of clips) {
      if (time >= clip.trackStart - 0.0005 && time < clip.trackStart + clip.duration - 0.0005) {
        return clip;
      }
    }
    return null;
  }

  static getSnapPoints(
    project: ProjectState,
    playheadTime: number,
    excludeId?: string
  ): number[] {
    const points = new Set<number>([0, playheadTime]);
    for (const c of project.clips) {
      if (c.id === excludeId) continue;
      points.add(c.trackStart);
      points.add(c.trackStart + c.duration);
    }
    for (const b of project.blurs) {
      if (b.id === excludeId) continue;
      points.add(b.startTime);
      points.add(b.endTime);
    }
    for (const t of project.texts) {
      if (t.id === excludeId) continue;
      points.add(t.startTime);
      points.add(t.endTime);
    }
    for (const e of project.effects) {
      if (e.id === excludeId) continue;
      points.add(e.startTime);
      points.add(e.endTime);
    }
    for (const a of project.audios) {
      if (a.id === excludeId) continue;
      points.add(a.trackStart);
      points.add(a.trackStart + a.duration);
    }
    return Array.from(points);
  }

  static snapTime(
    candidate: number,
    snapPoints: number[],
    thresholdSeconds: number,
    enabled: boolean
  ): { time: number; snapped: boolean } {
    const clamped = Math.max(0, candidate);
    if (!enabled) return { time: clamped, snapped: false };
    let best = clamped;
    let minDiff = thresholdSeconds;
    let snapped = false;
    for (const pt of snapPoints) {
      const diff = Math.abs(clamped - pt);
      if (diff <= minDiff) {
        minDiff = diff;
        best = pt;
        snapped = true;
      }
    }
    return { time: Math.max(0, best), snapped };
  }

  static splitClipAt(clips: VideoClip[], clipId: string, splitTime: number): VideoClip[] {
    const idx = clips.findIndex((c) => c.id === clipId);
    if (idx === -1) return clips;
    const clip = clips[idx];
    const rel = splitTime - clip.trackStart;
    if (rel <= 0.15 || rel >= clip.duration - 0.15) return clips;

    const sourceSplit = clip.sourceStart + rel * clip.speed;
    const first: VideoClip = {
      ...clip,
      duration: rel,
      sourceEnd: sourceSplit,
    };
    const second: VideoClip = {
      ...clip,
      id: generateId('clip'),
      trackStart: splitTime,
      duration: clip.duration - rel,
      sourceStart: sourceSplit,
    };

    const next = [...clips];
    next.splice(idx, 1, first, second);
    return next;
  }

  static splitAudioAt(audios: AudioClip[], audioId: string, splitTime: number): AudioClip[] {
    const idx = audios.findIndex((a) => a.id === audioId);
    if (idx === -1) return audios;
    const clip = audios[idx];
    const rel = splitTime - clip.trackStart;
    if (rel <= 0.15 || rel >= clip.duration - 0.15) return audios;

    const first: AudioClip = {
      ...clip,
      duration: rel,
      fadeOut: Math.min(clip.fadeOut, rel * 0.5),
    };
    const second: AudioClip = {
      ...clip,
      id: generateId('aud'),
      trackStart: splitTime,
      duration: clip.duration - rel,
      sourceStart: clip.sourceStart + rel,
      fadeIn: 0,
    };
    const next = [...audios];
    next.splice(idx, 1, first, second);
    return next;
  }

  static splitBlurAt(blurs: BlurRegion[], blurId: string, splitTime: number): BlurRegion[] {
    const idx = blurs.findIndex((b) => b.id === blurId);
    if (idx === -1) return blurs;
    const b = blurs[idx];
    if (splitTime <= b.startTime + 0.15 || splitTime >= b.endTime - 0.15) return blurs;
    const rel = splitTime - b.startTime;

    const firstKfs = b.keyframes.filter((k) => k.offset <= rel);
    const secondKfs = b.keyframes
      .filter((k) => k.offset >= rel)
      .map((k) => ({ ...k, id: generateId('kf'), offset: Math.max(0, k.offset - rel) }));

    const first: BlurRegion = {
      ...b,
      endTime: splitTime,
      keyframes: firstKfs.length ? firstKfs : [b.keyframes[0]],
    };
    const second: BlurRegion = {
      ...b,
      id: generateId('blur'),
      name: `${b.name} (2)`,
      startTime: splitTime,
      keyframes: secondKfs.length
        ? secondKfs
        : [{ ...b.keyframes[b.keyframes.length - 1], id: generateId('kf'), offset: 0 }],
    };

    const next = [...blurs];
    next.splice(idx, 1, first, second);
    return next;
  }

  static splitTextAt(texts: TextOverlay[], textId: string, splitTime: number): TextOverlay[] {
    const idx = texts.findIndex((t) => t.id === textId);
    if (idx === -1) return texts;
    const t = texts[idx];
    if (splitTime <= t.startTime + 0.15 || splitTime >= t.endTime - 0.15) return texts;
    const rel = splitTime - t.startTime;

    const first: TextOverlay = {
      ...t,
      endTime: splitTime,
      keyframes: t.keyframes.filter((k) => k.offset <= rel),
    };
    const second: TextOverlay = {
      ...t,
      id: generateId('txt'),
      startTime: splitTime,
      keyframes: t.keyframes
        .filter((k) => k.offset >= rel)
        .map((k) => ({ ...k, id: generateId('tkf'), offset: Math.max(0, k.offset - rel) })),
    };
    if (first.keyframes.length === 0 && t.keyframes.length > 0) {
      first.keyframes = [{ ...t.keyframes[0], id: generateId('tkf'), offset: 0 }];
    }
    if (second.keyframes.length === 0 && t.keyframes.length > 0) {
      second.keyframes = [{ ...t.keyframes[t.keyframes.length - 1], id: generateId('tkf'), offset: 0 }];
    }
    const next = [...texts];
    next.splice(idx, 1, first, second);
    return next;
  }

  static splitEffectAt(effects: EffectSegment[], effectId: string, splitTime: number): EffectSegment[] {
    const idx = effects.findIndex((e) => e.id === effectId);
    if (idx === -1) return effects;
    const e = effects[idx];
    if (splitTime <= e.startTime + 0.15 || splitTime >= e.endTime - 0.15) return effects;

    const first: EffectSegment = { ...e, endTime: splitTime };
    const second: EffectSegment = { ...e, id: generateId('fx'), startTime: splitTime };
    const next = [...effects];
    next.splice(idx, 1, first, second);
    return next;
  }
}

export class HistoryManager {
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private maxEntries = 60;

  push(snapshot: ProjectState): void {
    const serialized = JSON.stringify(snapshot);
    if (this.undoStack.length > 0 && this.undoStack[this.undoStack.length - 1] === serialized) {
      return;
    }
    this.undoStack.push(serialized);
    if (this.undoStack.length > this.maxEntries) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  canUndo(): boolean {
    return this.undoStack.length > 1;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): ProjectState | null {
    if (this.undoStack.length <= 1) return null;
    const current = this.undoStack.pop()!;
    this.redoStack.push(current);
    const prev = this.undoStack[this.undoStack.length - 1];
    return JSON.parse(prev) as ProjectState;
  }

  redo(): ProjectState | null {
    if (this.redoStack.length === 0) return null;
    const next = this.redoStack.pop()!;
    this.undoStack.push(next);
    return JSON.parse(next) as ProjectState;
  }

  reset(initial: ProjectState): void {
    this.undoStack = [JSON.stringify(initial)];
    this.redoStack = [];
  }
}
