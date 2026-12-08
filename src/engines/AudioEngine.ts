import { AudioClip, MediaAsset, ProjectState } from '../types/editor';
import { generateId } from './TimelineEngine';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private assets = new Map<string, MediaAsset>();
  private buffers = new Map<string, AudioBuffer>();
  private blobs = new Map<string, Blob>();
  private activeSources: Array<{ source: AudioBufferSourceNode; gain: GainNode }> = [];

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  async registerBlob(
    blob: Blob,
    name: string,
    existingId?: string
  ): Promise<{ asset: MediaAsset; blob: Blob }> {
    const id = existingId || generateId('audasset');
    const arrayBuffer = await blob.arrayBuffer();
    const ctx = this.ensureContext();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const peaks = this.computeWaveformPeaks(decoded, 140);

    const asset: MediaAsset = {
      id,
      name,
      type: 'audio',
      duration: decoded.duration,
      size: blob.size,
      mimeType: blob.type || 'audio/mpeg',
      waveformPeaks: peaks,
      createdAt: Date.now(),
    };

    this.assets.set(id, asset);
    this.buffers.set(id, decoded);
    this.blobs.set(id, blob);

    return { asset, blob };
  }

  async restoreAsset(asset: MediaAsset, blob: Blob): Promise<void> {
    this.assets.set(asset.id, asset);
    this.blobs.set(asset.id, blob);
    try {
      const ctx = this.ensureContext();
      const decoded = await ctx.decodeAudioData((await blob.arrayBuffer()).slice(0));
      this.buffers.set(asset.id, decoded);
    } catch {
      // Context might not be unlocked until user interaction
    }
  }

  async ensureBufferDecoded(assetId: string): Promise<AudioBuffer | null> {
    const existing = this.buffers.get(assetId);
    if (existing) return existing;
    const blob = this.blobs.get(assetId);
    if (!blob) return null;
    const ctx = this.ensureContext();
    const decoded = await ctx.decodeAudioData((await blob.arrayBuffer()).slice(0));
    this.buffers.set(assetId, decoded);
    return decoded;
  }

  private computeWaveformPeaks(buffer: AudioBuffer, bucketCount: number): number[] {
    const channel = buffer.getChannelData(0);
    const step = Math.max(1, Math.floor(channel.length / bucketCount));
    const peaks: number[] = [];
    let maxPeak = 0.001;

    for (let i = 0; i < bucketCount; i++) {
      const start = i * step;
      const end = Math.min(channel.length, start + step);
      let peak = 0;
      for (let j = start; j < end; j += Math.max(1, Math.floor(step / 24))) {
        const val = Math.abs(channel[j]);
        if (val > peak) peak = val;
      }
      if (peak > maxPeak) maxPeak = peak;
      peaks.push(peak);
    }

    return peaks.map((p) => Math.min(1, p / maxPeak));
  }

  getAsset(assetId: string): MediaAsset | undefined {
    return this.assets.get(assetId);
  }

  getAllAssets(): MediaAsset[] {
    return Array.from(this.assets.values());
  }

  removeAsset(assetId: string): void {
    this.assets.delete(assetId);
    this.buffers.delete(assetId);
    this.blobs.delete(assetId);
  }

  stopAll(): void {
    for (const item of this.activeSources) {
      try {
        item.source.stop();
        item.source.disconnect();
        item.gain.disconnect();
      } catch {
        // Ignore already stopped sources
      }
    }
    this.activeSources = [];
  }

  async startPlayback(audios: AudioClip[], currentTime: number): Promise<void> {
    this.stopAll();
    if (audios.length === 0) return;

    const ctx = this.ensureContext();
    const now = ctx.currentTime;

    for (const clip of audios) {
      if (clip.muted || clip.volume <= 0) continue;
      const clipEnd = clip.trackStart + clip.duration;
      if (clipEnd <= currentTime) continue;

      const buffer = await this.ensureBufferDecoded(clip.assetId);
      if (!buffer) continue;

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const gain = ctx.createGain();
      const targetGain = Math.max(0, Math.min(1.5, clip.volume));

      const delay = Math.max(0, clip.trackStart - currentTime);
      const startWhen = now + delay;
      const offsetIntoClip = Math.max(0, currentTime - clip.trackStart);
      const sourceOffset = Math.min(buffer.duration - 0.05, clip.sourceStart + offsetIntoClip);
      const remainingDuration = Math.max(0.01, clip.duration - offsetIntoClip);

      // Volume envelope: Fade In & Fade Out
      gain.gain.setValueAtTime(targetGain, startWhen);

      if (clip.fadeIn > 0 && offsetIntoClip < clip.fadeIn) {
        const fadeRemaining = clip.fadeIn - offsetIntoClip;
        const startRatio = offsetIntoClip / clip.fadeIn;
        gain.gain.setValueAtTime(targetGain * startRatio, startWhen);
        gain.gain.linearRampToValueAtTime(targetGain, startWhen + fadeRemaining);
      }

      if (clip.fadeOut > 0 && remainingDuration > 0.02) {
        const fadeStartInClip = Math.max(0, clip.duration - clip.fadeOut);
        if (offsetIntoClip >= fadeStartInClip) {
          const ratio = Math.max(0, 1 - (offsetIntoClip - fadeStartInClip) / clip.fadeOut);
          gain.gain.setValueAtTime(targetGain * ratio, startWhen);
          gain.gain.linearRampToValueAtTime(0.0001, startWhen + remainingDuration);
        } else {
          const fadeOutBeginTime = startWhen + (fadeStartInClip - offsetIntoClip);
          gain.gain.setValueAtTime(targetGain, fadeOutBeginTime);
          gain.gain.linearRampToValueAtTime(0.0001, startWhen + remainingDuration);
        }
      }

      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(startWhen, sourceOffset, remainingDuration);
      this.activeSources.push({ source, gain });
    }
  }

  /**
   * Renders all imported audio track clips into a single stereo AudioBuffer for export muxing.
   */
  async renderOfflineMix(
    project: ProjectState,
    totalDuration: number,
    sampleRate = 48000
  ): Promise<AudioBuffer | null> {
    const playableAudios = project.audios.filter((a) => !a.muted && a.volume > 0);
    if (playableAudios.length === 0 || totalDuration <= 0) return null;

    const length = Math.max(1, Math.ceil(totalDuration * sampleRate));
    const offline = new OfflineAudioContext(2, length, sampleRate);
    let scheduledAny = false;

    for (const clip of playableAudios) {
      const buffer = await this.ensureBufferDecoded(clip.assetId);
      if (!buffer) continue;

      const source = offline.createBufferSource();
      source.buffer = buffer;

      const gain = offline.createGain();
      const targetVol = Math.max(0, Math.min(1.5, clip.volume));
      const startT = Math.max(0, clip.trackStart);
      const dur = Math.max(0.01, clip.duration);

      if (clip.fadeIn > 0) {
        gain.gain.setValueAtTime(0.0001, startT);
        gain.gain.linearRampToValueAtTime(targetVol, startT + Math.min(clip.fadeIn, dur * 0.5));
      } else {
        gain.gain.setValueAtTime(targetVol, startT);
      }

      if (clip.fadeOut > 0) {
        const fadeDur = Math.min(clip.fadeOut, dur * 0.5);
        gain.gain.setValueAtTime(targetVol, startT + dur - fadeDur);
        gain.gain.linearRampToValueAtTime(0.0001, startT + dur);
      }

      source.connect(gain);
      gain.connect(offline.destination);
      source.start(startT, clip.sourceStart, dur);
      scheduledAny = true;
    }

    if (!scheduledAny) return null;
    return offline.startRendering();
  }

  dispose(): void {
    this.stopAll();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.assets.clear();
    this.buffers.clear();
    this.blobs.clear();
  }
}
