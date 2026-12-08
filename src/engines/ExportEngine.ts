import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { ExportProgress, ExportSettings, ProjectState } from '../types/editor';
import { AudioEngine } from './AudioEngine';
import { CanvasRenderer } from './CanvasRenderer';
import { getCanvasDimensions, TimelineEngine } from './TimelineEngine';
import { VideoEngine } from './VideoEngine';

export interface ExportResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  extension: string;
}

export class ExportEngine {
  private cancelled = false;

  cancel(): void {
    this.cancelled = true;
  }

  static isWebCodecsSupported(): boolean {
    return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
  }

  private getTargetHeight(res: ExportSettings['resolution']): number {
    switch (res) {
      case '480p':
        return 480;
      case '1080p':
        return 1080;
      case '720p':
      default:
        return 720;
    }
  }

  private getBitrate(res: ExportSettings['resolution'], quality: ExportSettings['quality']): number {
    const base = res === '1080p' ? 8_000_000 : res === '720p' ? 4_500_000 : 2_000_000;
    if (quality === 'master') return Math.round(base * 1.75);
    if (quality === 'high') return Math.round(base * 1.25);
    return base;
  }

  private async seekVideoFrame(
    video: HTMLVideoElement,
    sourceTime: number
  ): Promise<void> {
    const clamped = Math.max(0, Math.min(Math.max(0, (video.duration || 0) - 0.02), sourceTime));
    if (Math.abs(video.currentTime - clamped) < 0.008 && video.readyState >= 2) {
      return;
    }
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        video.removeEventListener('seeked', done);
        resolve();
      };
      video.addEventListener('seeked', done, { once: true });
      video.currentTime = clamped;
      setTimeout(done, 350);
    });
  }

  async exportProject(
    project: ProjectState,
    videoEngine: VideoEngine,
    audioEngine: AudioEngine,
    settings: ExportSettings,
    onProgress: (p: ExportProgress) => void
  ): Promise<ExportResult> {
    this.cancelled = false;
    const totalDuration = Math.max(0.5, TimelineEngine.getContentEnd(project));
    const targetHeight = this.getTargetHeight(settings.resolution);
    const { width, height } = getCanvasDimensions(project.aspectRatio, targetHeight);
    const fps = settings.fps;
    const totalFrames = Math.max(1, Math.ceil(totalDuration * fps));

    const renderer = new CanvasRenderer();
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = width;
    exportCanvas.height = height;
    const ctx = exportCanvas.getContext('2d')!;

    videoEngine.pauseAll();
    audioEngine.stopAll();

    if (ExportEngine.isWebCodecsSupported()) {
      const avcConfig = await this.findSupportedAvcConfig(
        width,
        height,
        fps,
        this.getBitrate(settings.resolution, settings.quality)
      );

      if (avcConfig) {
        return this.exportWithWebCodecsMP4(
          project,
          videoEngine,
          audioEngine,
          renderer,
          exportCanvas,
          ctx,
          width,
          height,
          fps,
          totalDuration,
          totalFrames,
          avcConfig,
          onProgress
        );
      }
    }

    return this.exportWithMediaRecorder(
      project,
      videoEngine,
      renderer,
      exportCanvas,
      ctx,
      width,
      height,
      fps,
      totalDuration,
      totalFrames,
      settings,
      onProgress
    );
  }

  private async findSupportedAvcConfig(
    width: number,
    height: number,
    framerate: number,
    bitrate: number
  ): Promise<VideoEncoderConfig | null> {
    const codecs = ['avc1.640028', 'avc1.4d002a', 'avc1.42001f', 'avc1.42E01E'];
    for (const codec of codecs) {
      const config: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate,
        hardwareAcceleration: 'prefer-hardware',
      };
      try {
        const support = await VideoEncoder.isConfigSupported(config);
        if (support.supported) {
          return support.config || config;
        }
      } catch {
        // try next codec profile
      }
    }
    return null;
  }

  private async exportWithWebCodecsMP4(
    project: ProjectState,
    videoEngine: VideoEngine,
    audioEngine: AudioEngine,
    renderer: CanvasRenderer,
    exportCanvas: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    fps: number,
    totalDuration: number,
    totalFrames: number,
    videoConfig: VideoEncoderConfig,
    onProgress: (p: ExportProgress) => void
  ): Promise<ExportResult> {
    onProgress({
      status: 'preparing',
      progress: 0,
      currentFrame: 0,
      totalFrames,
      formatLabel: 'MP4 (H.264 / WebCodecs)',
    });

    // Mix audio tracks offline if present
    let mixedAudio: AudioBuffer | null = null;
    let audioCodec: 'aac' | 'opus' | null = null;
    try {
      mixedAudio = await audioEngine.renderOfflineMix(project, totalDuration, 48000);
      if (mixedAudio && typeof AudioEncoder !== 'undefined') {
        const aacSupport = await AudioEncoder.isConfigSupported({
          codec: 'mp4a.40.2',
          numberOfChannels: 2,
          sampleRate: 48000,
          bitrate: 128000,
        });
        if (aacSupport.supported) {
          audioCodec = 'aac';
        } else {
          const opusSupport = await AudioEncoder.isConfigSupported({
            codec: 'opus',
            numberOfChannels: 2,
            sampleRate: 48000,
            bitrate: 128000,
          });
          if (opusSupport.supported) audioCodec = 'opus';
        }
      }
    } catch {
      mixedAudio = null;
    }

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: {
        codec: 'avc',
        width,
        height,
        frameRate: fps,
      },
      audio:
        mixedAudio && audioCodec
          ? {
              codec: audioCodec,
              numberOfChannels: 2,
              sampleRate: 48000,
            }
          : undefined,
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    let encoderError: Error | null = null;
    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });
    videoEncoder.configure(videoConfig);

    // Encode audio chunks if audio track exists
    if (mixedAudio && audioCodec) {
      const audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (err) => {
          console.warn('AudioEncoder warning:', err);
        },
      });
      audioEncoder.configure({
        codec: audioCodec === 'aac' ? 'mp4a.40.2' : 'opus',
        numberOfChannels: 2,
        sampleRate: 48000,
        bitrate: 128000,
      });

      const left = mixedAudio.getChannelData(0);
      const right = mixedAudio.numberOfChannels > 1 ? mixedAudio.getChannelData(1) : left;
      const chunkFrames = 1024;
      for (let offset = 0; offset < mixedAudio.length; offset += chunkFrames) {
        const count = Math.min(chunkFrames, mixedAudio.length - offset);
        const planar = new Float32Array(count * 2);
        planar.set(left.subarray(offset, offset + count), 0);
        planar.set(right.subarray(offset, offset + count), count);
        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: 48000,
          numberOfFrames: count,
          numberOfChannels: 2,
          timestamp: Math.round((offset / 48000) * 1_000_000),
          data: planar,
        });
        audioEncoder.encode(audioData);
        audioData.close();
      }
      await audioEncoder.flush();
      audioEncoder.close();
    }

    const frameDurationUs = Math.round(1_000_000 / fps);

    for (let i = 0; i < totalFrames; i++) {
      if (this.cancelled) {
        videoEncoder.close();
        throw new Error('Export cancelled by user');
      }
      if (encoderError) {
        throw encoderError;
      }

      const globalTime = i / fps;
      const activeClip = TimelineEngine.getActiveClipAt(project.clips, globalTime);
      if (activeClip) {
        const videoEl = videoEngine.getVideoElement(activeClip.id, activeClip.assetId);
        if (videoEl) {
          const sourceTime =
            activeClip.sourceStart + (globalTime - activeClip.trackStart) * activeClip.speed;
          await this.seekVideoFrame(videoEl, sourceTime);
        }
      }

      renderer.renderFrame(ctx, width, height, project, videoEngine, globalTime);

      const timestamp = i * frameDurationUs;
      const frame = new VideoFrame(exportCanvas, {
        timestamp,
        duration: frameDurationUs,
      });

      // Backpressure guard
      while (videoEncoder.encodeQueueSize > 8) {
        await new Promise((r) => setTimeout(r, 10));
      }

      videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();

      if (i % 3 === 0 || i === totalFrames - 1) {
        onProgress({
          status: 'rendering',
          progress: (i + 1) / totalFrames,
          currentFrame: i + 1,
          totalFrames,
          formatLabel: 'MP4 (H.264 / WebCodecs)',
        });
        // Yield to UI event loop
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    onProgress({
      status: 'muxing',
      progress: 0.98,
      currentFrame: totalFrames,
      totalFrames,
      formatLabel: 'MP4 (Finalizing)',
    });

    await videoEncoder.flush();
    videoEncoder.close();
    muxer.finalize();

    const safeName = (project.name || 'kinocut-export').replace(/[^a-z0-9_-]+/gi, '_');
    const blob = new Blob([target.buffer], { type: 'video/mp4' });

    onProgress({
      status: 'complete',
      progress: 1,
      currentFrame: totalFrames,
      totalFrames,
      formatLabel: 'MP4 Ready',
    });

    return {
      blob,
      filename: `${safeName}.mp4`,
      mimeType: 'video/mp4',
      extension: 'mp4',
    };
  }

  private async exportWithMediaRecorder(
    project: ProjectState,
    videoEngine: VideoEngine,
    renderer: CanvasRenderer,
    exportCanvas: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    fps: number,
    totalDuration: number,
    totalFrames: number,
    settings: ExportSettings,
    onProgress: (p: ExportProgress) => void
  ): Promise<ExportResult> {
    const candidates = [
      'video/mp4;codecs=avc1',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const mimeType = candidates.find((c) => MediaRecorder.isTypeSupported(c)) || 'video/webm';
    const isMp4 = mimeType.includes('mp4');
    const formatLabel = isMp4 ? 'MP4 (MediaRecorder)' : 'WebM (MediaRecorder Fallback)';

    onProgress({
      status: 'rendering',
      progress: 0,
      currentFrame: 0,
      totalFrames,
      formatLabel,
    });

    const stream = exportCanvas.captureStream(fps);
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: this.getBitrate(settings.resolution, settings.quality),
    });

    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    const stopped = new Promise<Blob>((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    });

    recorder.start(150);
    const frameMs = 1000 / fps;

    for (let i = 0; i < totalFrames; i++) {
      if (this.cancelled) {
        recorder.stop();
        throw new Error('Export cancelled by user');
      }
      const globalTime = i / fps;
      const activeClip = TimelineEngine.getActiveClipAt(project.clips, globalTime);
      if (activeClip) {
        const videoEl = videoEngine.getVideoElement(activeClip.id, activeClip.assetId);
        if (videoEl) {
          const sourceTime =
            activeClip.sourceStart + (globalTime - activeClip.trackStart) * activeClip.speed;
          await this.seekVideoFrame(videoEl, sourceTime);
        }
      }
      renderer.renderFrame(ctx, width, height, project, videoEngine, globalTime);
      onProgress({
        status: 'rendering',
        progress: (i + 1) / totalFrames,
        currentFrame: i + 1,
        totalFrames,
        formatLabel,
      });
      await new Promise((r) => setTimeout(r, frameMs));
    }

    recorder.stop();
    const blob = await stopped;
    const ext = isMp4 ? 'mp4' : 'webm';
    const safeName = (project.name || 'kinocut-export').replace(/[^a-z0-9_-]+/gi, '_');

    onProgress({
      status: 'complete',
      progress: 1,
      currentFrame: totalFrames,
      totalFrames,
      formatLabel,
    });

    return {
      blob,
      filename: `${safeName}.${ext}`,
      mimeType,
      extension: ext,
    };
  }
}
