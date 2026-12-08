import {
  EffectSegment,
  ProjectState,
  TextKeyframe,
  TextOverlay,
  VideoClip,
} from '../types/editor';
import { BlurEngine, VideoFrameRect } from './BlurEngine';
import { TimelineEngine } from './TimelineEngine';
import { VideoEngine } from './VideoEngine';

export interface RenderOutputInfo {
  canvasWidth: number;
  canvasHeight: number;
  videoRect: VideoFrameRect;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class CanvasRenderer {
  private blurEngine = new BlurEngine();
  private lastVideoRect: VideoFrameRect = { x: 0, y: 0, width: 1280, height: 720 };

  getLastVideoRect(): VideoFrameRect {
    return this.lastVideoRect;
  }

  static interpolateTextAt(overlay: TextOverlay, globalTime: number): TextKeyframe | null {
    if (globalTime < overlay.startTime - 0.0005 || globalTime > overlay.endTime + 0.0005) {
      return null;
    }
    const sorted = [...overlay.keyframes].sort((a, b) => a.offset - b.offset);
    if (sorted.length === 0) {
      return {
        id: 'default',
        offset: 0,
        x: 0.5,
        y: 0.5,
        scale: 1,
        rotation: 0,
        opacity: 1,
      };
    }
    const offset = Math.max(0, globalTime - overlay.startTime);
    if (offset <= sorted[0].offset || sorted.length === 1) return sorted[0];
    const last = sorted[sorted.length - 1];
    if (offset >= last.offset) return last;

    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i];
      const b = sorted[i + 1];
      if (offset >= a.offset && offset <= b.offset) {
        const span = Math.max(0.0001, b.offset - a.offset);
        const t = Math.min(1, Math.max(0, (offset - a.offset) / span));
        return {
          id: a.id,
          offset,
          x: lerp(a.x, b.x, t),
          y: lerp(a.y, b.y, t),
          scale: lerp(a.scale, b.scale, t),
          rotation: lerp(a.rotation, b.rotation, t),
          opacity: lerp(a.opacity, b.opacity, t),
        };
      }
    }
    return last;
  }

  /**
   * Computes CSS filter string for color adjustments + active effect segment.
   */
  private buildFilterString(clip: VideoClip | null, effects: EffectSegment[], globalTime: number): string {
    const parts: string[] = [];

    if (clip) {
      const { brightness, contrast, saturation, exposure } = clip.color;
      // Exposure combines gentle brightness + contrast boost
      const totalBrightness = 1 + brightness / 100 + (exposure / 100) * 0.45;
      const totalContrast = 1 + contrast / 100 + Math.max(0, exposure / 100) * 0.15;
      const totalSat = 1 + saturation / 100;

      if (Math.abs(totalBrightness - 1) > 0.01) {
        parts.push(`brightness(${Math.max(0.1, totalBrightness).toFixed(3)})`);
      }
      if (Math.abs(totalContrast - 1) > 0.01) {
        parts.push(`contrast(${Math.max(0.1, totalContrast).toFixed(3)})`);
      }
      if (Math.abs(totalSat - 1) > 0.01) {
        parts.push(`saturate(${Math.max(0, totalSat).toFixed(3)})`);
      }
    }

    for (const fx of effects) {
      if (globalTime >= fx.startTime && globalTime <= fx.endTime && fx.preset !== 'none') {
        const k = Math.max(0, Math.min(1, fx.intensity));
        switch (fx.preset) {
          case 'noir':
            parts.push(`grayscale(${(1 * k).toFixed(2)})`);
            parts.push(`contrast(${(1 + 0.28 * k).toFixed(2)})`);
            break;
          case 'cinematic':
            parts.push(`contrast(${(1 + 0.18 * k).toFixed(2)})`);
            parts.push(`saturate(${(1 - 0.14 * k).toFixed(2)})`);
            parts.push(`sepia(${(0.12 * k).toFixed(2)})`);
            break;
          case 'warm':
            parts.push(`sepia(${(0.28 * k).toFixed(2)})`);
            parts.push(`saturate(${(1 + 0.22 * k).toFixed(2)})`);
            break;
          case 'cool':
            parts.push(`hue-rotate(${(-14 * k).toFixed(1)}deg)`);
            parts.push(`saturate(${(1 + 0.08 * k).toFixed(2)})`);
            break;
          case 'vivid':
            parts.push(`saturate(${(1 + 0.48 * k).toFixed(2)})`);
            parts.push(`contrast(${(1 + 0.14 * k).toFixed(2)})`);
            break;
        }
      }
    }

    return parts.length > 0 ? parts.join(' ') : 'none';
  }

  /**
   * Computes where the active video frame lands inside the composition canvas
   * so Local Blur masks stay locked across any aspect ratio or preview size.
   */
  computeVideoRect(
    canvasWidth: number,
    canvasHeight: number,
    clip: VideoClip | null,
    videoEl: HTMLVideoElement | null
  ): VideoFrameRect {
    if (!clip || !videoEl || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
      return { x: 0, y: 0, width: canvasWidth, height: canvasHeight };
    }

    const srcW = videoEl.videoWidth * Math.max(0.05, clip.crop.w);
    const srcH = videoEl.videoHeight * Math.max(0.05, clip.crop.h);
    const rotNorm = ((clip.rotation % 360) + 360) % 360;
    const isQuarterTurn = rotNorm === 90 || rotNorm === 270;
    const effW = isQuarterTurn ? srcH : srcW;
    const effH = isQuarterTurn ? srcW : srcH;

    const scale = Math.min(canvasWidth / effW, canvasHeight / effH);
    const dw = effW * scale;
    const dh = effH * scale;
    return {
      x: (canvasWidth - dw) / 2,
      y: (canvasHeight - dh) / 2,
      width: dw,
      height: dh,
    };
  }

  renderFrame(
    ctx: CanvasRenderingContext2D,
    canvasWidth: number,
    canvasHeight: number,
    project: ProjectState,
    videoEngine: VideoEngine,
    globalTime: number
  ): RenderOutputInfo {
    ctx.save();
    ctx.fillStyle = '#050608';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    const activeClip = TimelineEngine.getActiveClipAt(project.clips, globalTime);
    let videoRect: VideoFrameRect = { x: 0, y: 0, width: canvasWidth, height: canvasHeight };

    if (activeClip) {
      const videoEl = videoEngine.getVideoElement(activeClip.id, activeClip.assetId);
      if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
        videoRect = this.computeVideoRect(canvasWidth, canvasHeight, activeClip, videoEl);

        const sx = activeClip.crop.x * videoEl.videoWidth;
        const sy = activeClip.crop.y * videoEl.videoHeight;
        const sw = Math.max(2, activeClip.crop.w * videoEl.videoWidth);
        const sh = Math.max(2, activeClip.crop.h * videoEl.videoHeight);

        const rotRad = (activeClip.rotation * Math.PI) / 180;
        const rotNorm = ((activeClip.rotation % 360) + 360) % 360;
        const isQuarterTurn = rotNorm === 90 || rotNorm === 270;
        const drawW = isQuarterTurn ? videoRect.height : videoRect.width;
        const drawH = isQuarterTurn ? videoRect.width : videoRect.height;

        ctx.save();
        ctx.filter = this.buildFilterString(activeClip, project.effects, globalTime);
        ctx.translate(videoRect.x + videoRect.width / 2, videoRect.y + videoRect.height / 2);
        ctx.rotate(rotRad);
        ctx.drawImage(videoEl, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.filter = 'none';
        ctx.restore();
      }
    }

    this.lastVideoRect = videoRect;

    // Apply all Local Blur masks over the rendered frame
    this.blurEngine.applyBlurs(
      ctx,
      canvasWidth,
      canvasHeight,
      videoRect,
      project.blurs,
      globalTime
    );

    // Draw Text & Sticker overlays
    for (const overlay of project.texts) {
      const state = CanvasRenderer.interpolateTextAt(overlay, globalTime);
      if (!state || state.opacity <= 0.01) continue;
      this.drawOverlay(ctx, canvasWidth, canvasHeight, overlay, state);
    }

    ctx.restore();
    return { canvasWidth, canvasHeight, videoRect };
  }

  private drawOverlay(
    ctx: CanvasRenderingContext2D,
    canvasWidth: number,
    canvasHeight: number,
    overlay: TextOverlay,
    state: TextKeyframe
  ): void {
    const px = state.x * canvasWidth;
    const py = state.y * canvasHeight;
    const scaleFactor = canvasHeight / 720;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, state.opacity));
    ctx.translate(px, py);
    ctx.rotate((state.rotation * Math.PI) / 180);
    ctx.scale(state.scale, state.scale);

    if (overlay.kind === 'sticker') {
      const baseSize = 72 * scaleFactor;
      ctx.fillStyle = overlay.color;
      ctx.strokeStyle = overlay.outlineColor;
      ctx.lineWidth = Math.max(1, overlay.outlineWidth * scaleFactor);
      if (overlay.shadowBlur > 0) {
        ctx.shadowColor = overlay.shadowColor;
        ctx.shadowBlur = overlay.shadowBlur * scaleFactor;
      }

      switch (overlay.stickerType) {
        case 'arrow': {
          ctx.beginPath();
          ctx.moveTo(-baseSize * 0.7, -baseSize * 0.18);
          ctx.lineTo(baseSize * 0.15, -baseSize * 0.18);
          ctx.lineTo(baseSize * 0.15, -baseSize * 0.45);
          ctx.lineTo(baseSize * 0.75, 0);
          ctx.lineTo(baseSize * 0.15, baseSize * 0.45);
          ctx.lineTo(baseSize * 0.15, baseSize * 0.18);
          ctx.lineTo(-baseSize * 0.7, baseSize * 0.18);
          ctx.closePath();
          ctx.fill();
          if (overlay.outlineWidth > 0) ctx.stroke();
          break;
        }
        case 'box': {
          ctx.beginPath();
          ctx.roundRect(-baseSize * 0.75, -baseSize * 0.48, baseSize * 1.5, baseSize * 0.96, 10 * scaleFactor);
          ctx.lineWidth = Math.max(4 * scaleFactor, overlay.outlineWidth * scaleFactor);
          ctx.strokeStyle = overlay.color;
          ctx.stroke();
          break;
        }
        case 'circle': {
          ctx.beginPath();
          ctx.arc(0, 0, baseSize * 0.56, 0, Math.PI * 2);
          ctx.lineWidth = Math.max(4 * scaleFactor, overlay.outlineWidth * scaleFactor);
          ctx.strokeStyle = overlay.color;
          ctx.stroke();
          break;
        }
        case 'star': {
          ctx.beginPath();
          const spikes = 5;
          const outerR = baseSize * 0.6;
          const innerR = baseSize * 0.27;
          for (let i = 0; i < spikes * 2; i++) {
            const r = i % 2 === 0 ? outerR : innerR;
            const angle = (i * Math.PI) / spikes - Math.PI / 2;
            const sx = Math.cos(angle) * r;
            const sy = Math.sin(angle) * r;
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.closePath();
          ctx.fill();
          if (overlay.outlineWidth > 0) ctx.stroke();
          break;
        }
        case 'badge':
        case 'highlight':
        default: {
          ctx.beginPath();
          ctx.roundRect(-baseSize * 0.9, -baseSize * 0.34, baseSize * 1.8, baseSize * 0.68, 8 * scaleFactor);
          ctx.fill();
          if (overlay.text) {
            ctx.shadowBlur = 0;
            ctx.fillStyle = overlay.outlineColor === '#000000' ? '#0B0C0E' : overlay.outlineColor;
            ctx.font = `700 ${Math.round(22 * scaleFactor)}px "${overlay.fontFamily}", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(overlay.text, 0, 1);
          }
          break;
        }
      }
      ctx.restore();
      return;
    }

    // Text rendering with multiline support, background plate, outline, shadow
    const fontPx = Math.max(12, Math.round(overlay.fontSize * scaleFactor));
    ctx.font = `700 ${fontPx}px "${overlay.fontFamily}", "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = overlay.align;
    ctx.textBaseline = 'middle';

    const lines = (overlay.text || 'Text').split('\n');
    const lineHeight = fontPx * 1.24;
    const totalH = lines.length * lineHeight;

    if (overlay.backgroundColor && overlay.backgroundColor !== 'transparent') {
      let maxW = 0;
      for (const line of lines) {
        maxW = Math.max(maxW, ctx.measureText(line).width);
      }
      const padX = fontPx * 0.45;
      const padY = fontPx * 0.25;
      const bgX =
        overlay.align === 'left'
          ? -padX
          : overlay.align === 'right'
          ? -maxW - padX
          : -maxW / 2 - padX;
      ctx.fillStyle = overlay.backgroundColor;
      ctx.beginPath();
      ctx.roundRect(bgX, -totalH / 2 - padY, maxW + padX * 2, totalH + padY * 2, 6 * scaleFactor);
      ctx.fill();
    }

    if (overlay.shadowBlur > 0) {
      ctx.shadowColor = overlay.shadowColor;
      ctx.shadowBlur = overlay.shadowBlur * scaleFactor;
      ctx.shadowOffsetY = 2 * scaleFactor;
    }

    lines.forEach((line, idx) => {
      const ly = -totalH / 2 + lineHeight * (idx + 0.5);
      if (overlay.outlineWidth > 0) {
        ctx.lineJoin = 'round';
        ctx.strokeStyle = overlay.outlineColor;
        ctx.lineWidth = overlay.outlineWidth * scaleFactor * 2;
        ctx.strokeText(line, 0, ly);
      }
      ctx.fillStyle = overlay.color;
      ctx.fillText(line, 0, ly);
    });

    ctx.restore();
  }
}
