import { BlurKeyframe, BlurRegion } from '../types/editor';
import { generateId } from './TimelineEngine';

export interface InterpolatedBlurState {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  intensity: number;
}

export interface VideoFrameRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export class BlurEngine {
  private blurCanvas: HTMLCanvasElement;
  private blurCtx: CanvasRenderingContext2D;
  private maskCanvas: HTMLCanvasElement;
  private maskCtx: CanvasRenderingContext2D;
  private pixelCanvas: HTMLCanvasElement;
  private pixelCtx: CanvasRenderingContext2D;
  private smallPixelCanvas: HTMLCanvasElement;
  private smallPixelCtx: CanvasRenderingContext2D;

  constructor() {
    this.blurCanvas = document.createElement('canvas');
    this.blurCtx = this.blurCanvas.getContext('2d')!;
    this.maskCanvas = document.createElement('canvas');
    this.maskCtx = this.maskCanvas.getContext('2d')!;
    this.pixelCanvas = document.createElement('canvas');
    this.pixelCtx = this.pixelCanvas.getContext('2d')!;
    this.smallPixelCanvas = document.createElement('canvas');
    this.smallPixelCtx = this.smallPixelCanvas.getContext('2d')!;
  }

  static createDefaultBlur(startTime: number, endTime: number, index = 1): BlurRegion {
    const duration = Math.max(0.5, endTime - startTime);
    const initialKf: BlurKeyframe = {
      id: generateId('kf'),
      offset: 0,
      x: 0.25,
      y: 0.24,
      width: 0.24,
      height: 0.16,
      rotation: 0,
      opacity: 1,
      intensity: 20,
      easing: 'easeInOut',
    };
    return {
      id: generateId('blur'),
      name: `Blur Mask ${index}`,
      startTime,
      endTime: startTime + duration,
      shape: 'rect',
      mode: 'gaussian',
      radius: 14,
      feather: 8,
      intensity: 20,
      opacity: 1,
      customPoints: [
        { x: -0.45, y: -0.35 },
        { x: 0.45, y: -0.45 },
        { x: 0.5, y: 0.25 },
        { x: 0.05, y: 0.48 },
        { x: -0.48, y: 0.32 },
      ],
      keyframes: [initialKf],
    };
  }

  static interpolateAt(region: BlurRegion, globalTime: number): InterpolatedBlurState | null {
    if (globalTime < region.startTime - 0.0005 || globalTime > region.endTime + 0.0005) {
      return null;
    }
    const sorted = [...region.keyframes].sort((a, b) => a.offset - b.offset);
    if (sorted.length === 0) {
      return {
        x: 0.5,
        y: 0.5,
        width: 0.25,
        height: 0.2,
        rotation: 0,
        opacity: region.opacity,
        intensity: region.intensity,
      };
    }

    const offset = Math.max(0, globalTime - region.startTime);

    if (offset <= sorted[0].offset || sorted.length === 1) {
      const kf = sorted[0];
      return {
        x: kf.x,
        y: kf.y,
        width: kf.width,
        height: kf.height,
        rotation: kf.rotation,
        opacity: kf.opacity,
        intensity: kf.intensity,
      };
    }

    const last = sorted[sorted.length - 1];
    if (offset >= last.offset) {
      return {
        x: last.x,
        y: last.y,
        width: last.width,
        height: last.height,
        rotation: last.rotation,
        opacity: last.opacity,
        intensity: last.intensity,
      };
    }

    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i];
      const b = sorted[i + 1];
      if (offset >= a.offset && offset <= b.offset) {
        const span = Math.max(0.0001, b.offset - a.offset);
        const rawT = Math.min(1, Math.max(0, (offset - a.offset) / span));
        const t = b.easing === 'easeInOut' ? easeInOutCubic(rawT) : rawT;
        return {
          x: lerp(a.x, b.x, t),
          y: lerp(a.y, b.y, t),
          width: lerp(a.width, b.width, t),
          height: lerp(a.height, b.height, t),
          rotation: lerp(a.rotation, b.rotation, t),
          opacity: lerp(a.opacity, b.opacity, t),
          intensity: lerp(a.intensity, b.intensity, t),
        };
      }
    }

    return {
      x: last.x,
      y: last.y,
      width: last.width,
      height: last.height,
      rotation: last.rotation,
      opacity: last.opacity,
      intensity: last.intensity,
    };
  }

  /**
   * Composites all active Local Blur regions onto targetCtx using true canvas masking:
   * 1. Snapshot clean original frame in region bounds (or full frame for fast downsampled blur)
   * 2. Build blurred or pixelated buffer
   * 3. Build shape mask (rect/circle/ellipse/diamond/custom) with edge feathering
   * 4. Composite masked effect strictly inside the region over the original frame
   */
  applyBlurs(
    targetCtx: CanvasRenderingContext2D,
    canvasWidth: number,
    canvasHeight: number,
    videoRect: VideoFrameRect,
    blurs: BlurRegion[],
    globalTime: number
  ): void {
    const activeRegions: Array<{ region: BlurRegion; state: InterpolatedBlurState }> = [];

    for (const region of blurs) {
      const state = BlurEngine.interpolateAt(region, globalTime);
      if (state && state.opacity > 0.005 && state.width > 0.005 && state.height > 0.005) {
        activeRegions.push({ region, state });
      }
    }

    if (activeRegions.length === 0) return;

    // Ensure offscreen buffers match output canvas size
    if (this.blurCanvas.width !== canvasWidth || this.blurCanvas.height !== canvasHeight) {
      this.blurCanvas.width = canvasWidth;
      this.blurCanvas.height = canvasHeight;
      this.maskCanvas.width = canvasWidth;
      this.maskCanvas.height = canvasHeight;
    }

    // Snapshot original canvas before applying blurs so overlapping blur regions don't double-muddy incorrectly
    // Actually each region reads from the crisp source frame stored in pixelCanvas/source snapshot
    if (this.pixelCanvas.width !== canvasWidth || this.pixelCanvas.height !== canvasHeight) {
      this.pixelCanvas.width = canvasWidth;
      this.pixelCanvas.height = canvasHeight;
    }
    this.pixelCtx.clearRect(0, 0, canvasWidth, canvasHeight);
    this.pixelCtx.drawImage(targetCtx.canvas, 0, 0);

    for (const { region, state } of activeRegions) {
      const cx = videoRect.x + state.x * videoRect.width;
      const cy = videoRect.y + state.y * videoRect.height;
      const w = Math.max(8, state.width * videoRect.width);
      const h = Math.max(8, state.height * videoRect.height);
      const rotRad = (state.rotation * Math.PI) / 180;

      // Step 1: Prepare blurred or pixelated full-frame or localized patch in blurCanvas
      this.blurCtx.save();
      this.blurCtx.clearRect(0, 0, canvasWidth, canvasHeight);

      if (region.mode === 'pixelate') {
        // True block pixelation: downsample into a tiny offscreen canvas, then draw back with imageSmoothingEnabled=false
        const blockSize = Math.max(4, Math.round(state.intensity * 1.1));
        const smallW = Math.max(2, Math.round(canvasWidth / blockSize));
        const smallH = Math.max(2, Math.round(canvasHeight / blockSize));

        if (this.smallPixelCanvas.width !== smallW || this.smallPixelCanvas.height !== smallH) {
          this.smallPixelCanvas.width = smallW;
          this.smallPixelCanvas.height = smallH;
        }
        this.smallPixelCtx.imageSmoothingEnabled = true;
        this.smallPixelCtx.clearRect(0, 0, smallW, smallH);
        this.smallPixelCtx.drawImage(this.pixelCanvas, 0, 0, smallW, smallH);

        this.blurCtx.imageSmoothingEnabled = false;
        this.blurCtx.drawImage(
          this.smallPixelCanvas,
          0,
          0,
          smallW,
          smallH,
          0,
          0,
          canvasWidth,
          canvasHeight
        );
        this.blurCtx.imageSmoothingEnabled = true;
      } else {
        // True Gaussian blur using CanvasRenderingContext2D filter
        // Scale blur relative to canvas height so 720p preview and 1080p export match visually
        const scaleFactor = canvasHeight / 540;
        const blurPx = Math.max(1, state.intensity * scaleFactor);
        this.blurCtx.filter = `blur(${blurPx.toFixed(1)}px)`;
        // Draw slightly padded or mirrored edge to avoid dark fringe near canvas edges
        this.blurCtx.drawImage(this.pixelCanvas, 0, 0, canvasWidth, canvasHeight);
        this.blurCtx.filter = 'none';
      }
      this.blurCtx.restore();

      // Step 2: Draw the geometric shape mask with optional edge feathering onto maskCanvas
      this.maskCtx.save();
      this.maskCtx.clearRect(0, 0, canvasWidth, canvasHeight);
      if (region.feather > 0) {
        const featherScaled = region.feather * (canvasHeight / 540);
        this.maskCtx.filter = `blur(${featherScaled.toFixed(1)}px)`;
      }
      this.maskCtx.translate(cx, cy);
      this.maskCtx.rotate(rotRad);
      this.maskCtx.fillStyle = '#ffffff';
      this.drawMaskShape(this.maskCtx, region, w, h);
      this.maskCtx.fill();
      this.maskCtx.filter = 'none';
      this.maskCtx.restore();

      // Step 3: Extract blurred region using destination-in mask compositing
      this.blurCtx.save();
      this.blurCtx.globalCompositeOperation = 'destination-in';
      this.blurCtx.drawImage(this.maskCanvas, 0, 0);
      this.blurCtx.restore();

      // Step 4: Composite extracted masked blur over the original video canvas
      targetCtx.save();
      targetCtx.globalAlpha = Math.max(0, Math.min(1, state.opacity));
      targetCtx.drawImage(this.blurCanvas, 0, 0);
      targetCtx.restore();
    }
  }

  private drawMaskShape(
    ctx: CanvasRenderingContext2D,
    region: BlurRegion,
    w: number,
    h: number
  ): void {
    const hw = w / 2;
    const hh = h / 2;
    ctx.beginPath();

    switch (region.shape) {
      case 'circle': {
        const r = Math.min(hw, hh);
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        break;
      }
      case 'ellipse': {
        ctx.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2);
        break;
      }
      case 'diamond': {
        ctx.moveTo(0, -hh);
        ctx.lineTo(hw, 0);
        ctx.lineTo(0, hh);
        ctx.lineTo(-hw, 0);
        ctx.closePath();
        break;
      }
      case 'custom': {
        const pts = region.customPoints && region.customPoints.length >= 3
          ? region.customPoints
          : [
              { x: -0.45, y: -0.35 },
              { x: 0.45, y: -0.45 },
              { x: 0.5, y: 0.25 },
              { x: 0.05, y: 0.48 },
              { x: -0.48, y: 0.32 },
            ];
        ctx.moveTo(pts[0].x * w, pts[0].y * h);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i].x * w, pts[i].y * h);
        }
        ctx.closePath();
        break;
      }
      case 'rect':
      default: {
        const maxR = Math.min(hw, hh);
        const r = Math.min(maxR, (region.radius / 100) * maxR);
        ctx.roundRect(-hw, -hh, w, h, r);
        break;
      }
    }
  }
}
