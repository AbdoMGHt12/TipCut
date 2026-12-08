export type AspectRatio = '16:9' | '9:16' | '1:1' | '4:5';

export type ToolTab = 'media' | 'adjust' | 'blur' | 'text' | 'audio';

export type BlurShape = 'rect' | 'circle' | 'ellipse' | 'diamond' | 'custom';

export type BlurMode = 'gaussian' | 'pixelate';

export type KeyframeEasing = 'linear' | 'easeInOut';

export interface MediaAsset {
  id: string;
  name: string;
  type: 'video' | 'audio';
  duration: number;
  width?: number;
  height?: number;
  size: number;
  mimeType: string;
  thumbnails?: string[];
  waveformPeaks?: number[];
  createdAt: number;
}

export interface VideoColorSettings {
  brightness: number; // -100 to 100 (0 = neutral)
  contrast: number;   // -100 to 100 (0 = neutral)
  saturation: number; // -100 to 100 (0 = neutral)
  exposure: number;   // -100 to 100 (0 = neutral)
}

export interface VideoCropSettings {
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0..1
  h: number; // 0..1
}

export interface VideoClip {
  id: string;
  assetId: string;
  name: string;
  trackStart: number;  // timeline start in seconds
  duration: number;    // timeline duration in seconds (after speed)
  sourceStart: number; // source in-point in seconds
  sourceEnd: number;   // source out-point in seconds
  speed: number;       // 0.25 to 4.0
  volume: number;      // 0 to 1.5
  muted: boolean;
  rotation: number;    // 0, 90, 180, 270 or arbitrary degrees
  crop: VideoCropSettings;
  color: VideoColorSettings;
}

export interface BlurKeyframe {
  id: string;
  offset: number; // seconds relative to BlurRegion.startTime (0 .. duration)
  x: number;      // center x normalized 0..1 relative to active video frame
  y: number;      // center y normalized 0..1 relative to active video frame
  width: number;  // normalized 0..1
  height: number; // normalized 0..1
  rotation: number; // degrees
  opacity: number;  // 0..1
  intensity: number; // 1..60 (px blur or pixel block size)
  easing: KeyframeEasing;
}

export interface BlurRegion {
  id: string;
  name: string;
  startTime: number;
  endTime: number;
  shape: BlurShape;
  mode: BlurMode;
  radius: number;  // corner radius 0..100 (% of min side)
  feather: number; // 0..40 px
  intensity: number; // default / fallback intensity
  opacity: number;   // default / fallback opacity
  customPoints?: Array<{ x: number; y: number }>; // relative to -0.5..0.5 box
  keyframes: BlurKeyframe[];
}

export interface TextKeyframe {
  id: string;
  offset: number; // seconds relative to startTime
  x: number;      // 0..1 relative to composition canvas
  y: number;      // 0..1 relative to composition canvas
  scale: number;  // 0.2..4
  rotation: number;
  opacity: number; // 0..1
}

export type StickerType = 'arrow' | 'box' | 'badge' | 'star' | 'circle' | 'highlight';

export interface TextOverlay {
  id: string;
  kind: 'text' | 'sticker';
  text: string;
  stickerType?: StickerType;
  startTime: number;
  endTime: number;
  fontFamily: string;
  fontSize: number;
  color: string;
  align: 'left' | 'center' | 'right';
  outlineColor: string;
  outlineWidth: number;
  shadowBlur: number;
  shadowColor: string;
  backgroundColor?: string;
  keyframes: TextKeyframe[];
}

export type EffectPreset = 'none' | 'cinematic' | 'noir' | 'warm' | 'cool' | 'vivid';

export interface EffectSegment {
  id: string;
  name: string;
  preset: EffectPreset;
  startTime: number;
  endTime: number;
  intensity: number; // 0..1
}

export interface AudioClip {
  id: string;
  assetId: string;
  name: string;
  trackIndex: number; // 0 or 1
  trackStart: number;
  duration: number;
  sourceStart: number;
  volume: number;  // 0..1.5
  fadeIn: number;  // seconds
  fadeOut: number; // seconds
  muted: boolean;
}

export interface ProjectState {
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  clips: VideoClip[];
  blurs: BlurRegion[];
  texts: TextOverlay[];
  effects: EffectSegment[];
  audios: AudioClip[];
  updatedAt: number;
}

export type SelectionTarget =
  | { kind: 'clip'; id: string }
  | { kind: 'blur'; id: string; keyframeId?: string }
  | { kind: 'text'; id: string; keyframeId?: string }
  | { kind: 'effect'; id: string }
  | { kind: 'audio'; id: string }
  | null;

export interface ExportSettings {
  resolution: '480p' | '720p' | '1080p';
  fps: 24 | 30 | 60;
  quality: 'standard' | 'high' | 'master';
}

export interface ExportProgress {
  status: 'idle' | 'preparing' | 'rendering' | 'muxing' | 'complete' | 'error';
  progress: number; // 0..1
  currentFrame: number;
  totalFrames: number;
  formatLabel: string;
  error?: string;
}
