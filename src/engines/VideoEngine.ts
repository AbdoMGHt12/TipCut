import { MediaAsset } from '../types/editor';
import { generateId } from './TimelineEngine';

interface VideoPoolEntry {
  assetId: string;
  url: string;
  video: HTMLVideoElement;
  lastUsed: number;
}

export class VideoEngine {
  private assets = new Map<string, MediaAsset>();
  private urls = new Map<string, string>();
  private videoPool = new Map<string, VideoPoolEntry>();
  private maxPoolSize = 6;

  registerBlob(
    blob: Blob,
    name: string,
    existingId?: string
  ): Promise<{ asset: MediaAsset; blob: Blob }> {
    return new Promise((resolve, reject) => {
      const id = existingId || generateId('vid');
      const url = URL.createObjectURL(blob);
      const tempVideo = document.createElement('video');
      tempVideo.preload = 'metadata';
      tempVideo.muted = true;
      tempVideo.playsInline = true;

      const cleanup = () => {
        tempVideo.removeAttribute('src');
        tempVideo.load();
      };

      tempVideo.onloadedmetadata = async () => {
        const duration = Number.isFinite(tempVideo.duration) && tempVideo.duration > 0
          ? tempVideo.duration
          : 5;
        const width = tempVideo.videoWidth || 1280;
        const height = tempVideo.videoHeight || 720;

        let thumbnails: string[] = [];
        try {
          thumbnails = await this.extractThumbnails(url, duration, width, height, 8);
        } catch {
          thumbnails = [];
        }

        cleanup();

        const asset: MediaAsset = {
          id,
          name,
          type: 'video',
          duration,
          width,
          height,
          size: blob.size,
          mimeType: blob.type || 'video/mp4',
          thumbnails,
          createdAt: Date.now(),
        };

        this.assets.set(id, asset);
        this.urls.set(id, url);
        resolve({ asset, blob });
      };

      tempVideo.onerror = () => {
        cleanup();
        URL.revokeObjectURL(url);
        reject(new Error(`Unable to decode video "${name}". Ensure the codec is supported by your browser.`));
      };

      tempVideo.src = url;
    });
  }

  restoreAsset(asset: MediaAsset, blob: Blob): void {
    const existingUrl = this.urls.get(asset.id);
    if (existingUrl) {
      URL.revokeObjectURL(existingUrl);
    }
    const url = URL.createObjectURL(blob);
    this.assets.set(asset.id, asset);
    this.urls.set(asset.id, url);
  }

  private async extractThumbnails(
    url: string,
    duration: number,
    videoWidth: number,
    videoHeight: number,
    count: number
  ): Promise<string[]> {
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    await new Promise<void>((res, rej) => {
      video.onloadeddata = () => res();
      video.onerror = () => rej(new Error('Thumbnail load failed'));
    });

    const thumbH = 54;
    const thumbW = Math.max(36, Math.round((videoWidth / Math.max(1, videoHeight)) * thumbH));
    const canvas = document.createElement('canvas');
    canvas.width = thumbW;
    canvas.height = thumbH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];

    const frames: string[] = [];
    const safeCount = Math.min(count, Math.max(2, Math.ceil(duration)));

    for (let i = 0; i < safeCount; i++) {
      const targetTime = Math.min(duration - 0.05, (i / Math.max(1, safeCount - 1)) * (duration * 0.92));
      await new Promise<void>((res) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          res();
        };
        video.addEventListener('seeked', onSeeked);
        video.currentTime = Math.max(0, targetTime);
        setTimeout(res, 450);
      });
      ctx.drawImage(video, 0, 0, thumbW, thumbH);
      frames.push(canvas.toDataURL('image/jpeg', 0.65));
    }

    video.removeAttribute('src');
    video.load();
    return frames;
  }

  getAsset(assetId: string): MediaAsset | undefined {
    return this.assets.get(assetId);
  }

  getAllAssets(): MediaAsset[] {
    return Array.from(this.assets.values());
  }

  getUrl(assetId: string): string | undefined {
    return this.urls.get(assetId);
  }

  /**
   * Retrieves a reusable HTMLVideoElement for a clip/asset, with LRU eviction
   * so large multi-clip timelines keep memory bounded.
   */
  getVideoElement(key: string, assetId: string): HTMLVideoElement | null {
    const url = this.urls.get(assetId);
    if (!url) return null;

    const existing = this.videoPool.get(key);
    if (existing && existing.assetId === assetId) {
      existing.lastUsed = performance.now();
      return existing.video;
    }

    if (this.videoPool.size >= this.maxPoolSize) {
      let oldestKey: string | null = null;
      let oldestTime = Infinity;
      for (const [k, entry] of this.videoPool.entries()) {
        if (entry.lastUsed < oldestTime) {
          oldestTime = entry.lastUsed;
          oldestKey = k;
        }
      }
      if (oldestKey) {
        this.releaseVideoElement(oldestKey);
      }
    }

    const video = document.createElement('video');
    video.preload = 'auto';
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    video.src = url;

    this.videoPool.set(key, {
      assetId,
      url,
      video,
      lastUsed: performance.now(),
    });

    return video;
  }

  releaseVideoElement(key: string): void {
    const entry = this.videoPool.get(key);
    if (entry) {
      entry.video.pause();
      entry.video.removeAttribute('src');
      entry.video.load();
      this.videoPool.delete(key);
    }
  }

  removeAsset(assetId: string): void {
    for (const [key, entry] of this.videoPool.entries()) {
      if (entry.assetId === assetId) {
        this.releaseVideoElement(key);
      }
    }
    const url = this.urls.get(assetId);
    if (url) {
      URL.revokeObjectURL(url);
      this.urls.delete(assetId);
    }
    this.assets.delete(assetId);
  }

  pauseAll(): void {
    for (const entry of this.videoPool.values()) {
      if (!entry.video.paused) {
        entry.video.pause();
      }
    }
  }

  dispose(): void {
    for (const key of Array.from(this.videoPool.keys())) {
      this.releaseVideoElement(key);
    }
    for (const url of this.urls.values()) {
      URL.revokeObjectURL(url);
    }
    this.urls.clear();
    this.assets.clear();
  }

  /**
   * Generates a real, playable synthetic video clip featuring a moving corner logo
   * and license-plate badge so users can test keyframed Local Blur immediately.
   */
  async createSampleVideoFile(): Promise<File> {
    const width = 960;
    const height = 540;
    const fps = 30;
    const durationSec = 10;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;

    const stream = canvas.captureStream(fps);
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : MediaRecorder.isTypeSupported('video/webm')
      ? 'video/webm'
      : 'video/mp4';

    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 3_000_000,
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    const drawSampleFrame = (t: number) => {
      // Studio architectural backdrop with kinetic light sweep
      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, '#131720');
      grad.addColorStop(0.5, '#1D2533');
      grad.addColorStop(1, '#0F131A');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // Architectural grid lines
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      for (let x = 0; x < width; x += 48) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let y = 0; y < height; y += 48) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // Moving horizon street scene / car silhouette
      const roadY = height * 0.72;
      ctx.fillStyle = '#0B0D12';
      ctx.fillRect(0, roadY, width, height - roadY);

      ctx.fillStyle = '#F59E0B';
      for (let i = -1; i < 10; i++) {
        const dashX = ((i * 140 - t * 220) % (width + 140) + (width + 140)) % (width + 140) - 70;
        ctx.fillRect(dashX, roadY + 60, 68, 6);
      }

      // Subject vehicle / plate moving across mid-frame
      const carX = 160 + (t / durationSec) * 440;
      const carY = roadY - 76;
      ctx.fillStyle = '#2B3445';
      ctx.beginPath();
      ctx.roundRect(carX, carY, 210, 84, 14);
      ctx.fill();
      ctx.fillStyle = '#60A5FA';
      ctx.beginPath();
      ctx.roundRect(carX + 34, carY + 14, 142, 32, 6);
      ctx.fill();
      // License plate target
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(carX + 64, carY + 54, 82, 22);
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('KC-8492', carX + 105, carY + 70);

      // Moving watermark LOGO (top-left -> sweeps right -> drops down)
      const progress = t / durationSec;
      const logoX = 110 + Math.sin(progress * Math.PI * 1.1) * 520;
      const logoY = 82 + Math.pow(progress, 1.3) * 180;
      ctx.save();
      ctx.translate(logoX, logoY);
      ctx.fillStyle = 'rgba(244, 63, 94, 0.92)';
      ctx.beginPath();
      ctx.roundRect(-78, -26, 156, 52, 8);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BRAND LOGO', 0, 1);
      ctx.restore();

      // Timecode overlay burned in corner
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.font = '600 14px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`SAMPLE FOOTAGE  ${t.toFixed(2)}s`, 28, height - 24);
    };

    const donePromise = new Promise<File>((resolve) => {
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: mimeType });
        const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
        resolve(new File([blob], `sample_moving_logo.${ext}`, { type: mimeType }));
      };
    });

    recorder.start(100);
    const totalFrames = durationSec * fps;
    const frameDurationMs = 1000 / fps;

    // Render deterministically in real-time slices so MediaRecorder captures clean timestamps
    for (let f = 0; f < totalFrames; f++) {
      drawSampleFrame(f / fps);
      await new Promise((r) => setTimeout(r, frameDurationMs));
    }

    recorder.stop();
    return donePromise;
  }
}
