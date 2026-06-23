/**
 * Central domain types for Spine KTX2 Studio.
 *
 * The guiding principle: the Spine project (skeleton + atlas geometry) is
 * immutable. Only the *texture source* changes. Every type here reflects that
 * contract — we describe textures and their conversions, never geometry edits.
 */

// ---------------------------------------------------------------------------
// Files & project
// ---------------------------------------------------------------------------

export type FileKind =
  | 'atlas'
  | 'skeleton-json'
  | 'skeleton-binary'
  | 'spritesheet-json'
  | 'image'
  | 'spine'
  | 'unknown';

export interface LoadedFile {
  id: string;
  name: string;
  /** Lower-cased extension without the dot, e.g. "png". */
  ext: string;
  kind: FileKind;
  size: number;
  /** Raw bytes for binary files / images. */
  bytes: ArrayBuffer;
  /** Decoded text for atlas / json. */
  text?: string;
}

export interface AtlasPageInfo {
  /** Image file name exactly as written in the atlas (e.g. "skeleton.png"). */
  name: string;
  width: number;
  height: number;
  /** Premultiplied alpha flag (atlas "pma:" / 4.x default). */
  pma: boolean;
  format: string;
  minFilter: string;
  magFilter: string;
  uWrap: string;
  vWrap: string;
  regionCount: number;
  /** Whether we found a matching uploaded image file for this page. */
  resolvedFileId: string | null;
}

export interface AtlasRegionInfo {
  name: string;
  page: string;
  x: number;
  y: number;
  /** Packed (on-page) size, already accounting for rotation. */
  width: number;
  height: number;
  degrees: number;
  offsetX: number;
  offsetY: number;
  originalWidth: number;
  originalHeight: number;
  index: number;
}

export interface ParsedAtlas {
  fileId: string;
  fileName: string;
  rawText: string;
  pages: AtlasPageInfo[];
  regions: AtlasRegionInfo[];
  /**
   * Source format. 'spine' = a real Spine `.atlas`; 'spritesheet' = a
   * TexturePacker/Pixi JSON sprite sheet synthesized into the same shape (image
   * = page, frames = regions). Drives how the export rewrite serializes it.
   */
  kind: 'spine' | 'spritesheet';
}

export interface SkeletonInfo {
  fileId: string;
  fileName: string;
  binary: boolean;
  /** Clean Spine editor version, e.g. "4.0.64" — detected even when parsing fails. */
  version: string | null;
  /** Whether the bundled-runtime parse succeeded (counts/animations are valid). */
  readable: boolean;
  /** Parse error message when not readable. */
  parseError: string | null;
  hash: string | null;
  boneCount: number;
  slotCount: number;
  skinCount: number;
  meshCount: number;
  attachmentCount: number;
  animations: { name: string; duration: number }[];
  skins: string[];
}

export interface SpineProject {
  id: string;
  name: string;
  atlases: ParsedAtlas[];
  skeleton: SkeletonInfo | null;
  images: LoadedFile[];
  /** Total decoded texture pixels across all pages. */
  totalPixels: number;
}

// ---------------------------------------------------------------------------
// Conversion settings
// ---------------------------------------------------------------------------

export type PresetId = 'ultra' | 'balanced' | 'performance' | 'custom';

export type Codec = 'uastc' | 'etc1s' | 'astc';
export type ColorSpace = 'srgb' | 'linear';

export interface EncodeSettings {
  preset: PresetId;
  codec: Codec;
  /** ASTC block footprint, only relevant for codec === 'astc'. */
  astcBlock: '4x4' | '5x5' | '6x6' | '8x8';
  /** UASTC/ASTC pack quality 0..4 (higher = better, slower). */
  qualityLevel: number;
  /** Basis compression level 0..6 (effort). */
  compressionLevel: number;
  /** ETC1S quality 1..255. */
  etc1sQuality: number;
  /** Rate-distortion optimization for UASTC. */
  rdo: boolean;
  rdoQuality: number;
  /** Zstandard supercompression level 0..22 (0 = off). */
  zstdLevel: number;
  mipmaps: boolean;
  /**
   * Downscale cap: the longest page edge in px (0 = no downscale, keep full
   * resolution). Applied before encoding; the atlas `size:`/`bounds:`/`offsets:`
   * are rescaled to match so the exported package stays self-consistent.
   */
  maxSize: number;
  colorSpace: ColorSpace;
  /** Extra weight on alpha channel fidelity. */
  alphaWeighting: number;
  normalMap: boolean;
  /** Preserve premultiplied alpha flag of the source. */
  preserveAlpha: boolean;
  threads: number;
}

// ---------------------------------------------------------------------------
// Conversion results
// ---------------------------------------------------------------------------

export type Ktx2Mode = 'basis-uastc' | 'basis-etc1s' | 'uncompressed';

export interface PageConversion {
  pageName: string;
  /** New file name once the extension is swapped to .ktx2. */
  ktx2Name: string;
  /** True source page dimensions, before any downscale (for the VRAM report). */
  sourceWidth: number;
  sourceHeight: number;
  /** Working dimensions actually encoded (== source unless downscaled). */
  width: number;
  height: number;
  /** Encoded KTX2 dimensions, padded up to a multiple of 4 (GPU block size). */
  paddedWidth: number;
  paddedHeight: number;
  originalSize: number;
  ktx2Size: number;
  /** Estimated GPU footprint in bytes (uncompressed in VRAM vs. compressed). */
  gpuBytesOriginal: number;
  gpuBytesKtx2: number;
  mode: Ktx2Mode;
  /** True when the real Basis encoder was unavailable and we wrote uncompressed KTX2. */
  fallback: boolean;
  /** True if we obtained a real decoded round-trip (so lossy metrics are meaningful). */
  decodedAvailable: boolean;
  /** True if the decoded image size differs from the atlas-declared page size. */
  dimensionMismatch: boolean;
  ktx2: ArrayBuffer;
  /** RGBA of the source page (for comparison + left viewer rebuild). */
  originalRgba: ArrayBuffer;
  /** RGBA after the KTX2 round-trip (for comparison + right viewer). */
  convertedRgba: ArrayBuffer;
  /** Optional PNG fallback bytes for browsers without KTX2 support. */
  fallbackPng?: ArrayBuffer;
  metrics: PageMetrics;
}

export interface ConversionResult {
  pages: PageConversion[];
  rewrittenAtlases: { fileName: string; text: string }[];
  startedAt: number;
  finishedAt: number;
  settings: EncodeSettings;
}

// ---------------------------------------------------------------------------
// Quality metrics
// ---------------------------------------------------------------------------

export interface PageMetrics {
  ssim: number; // 0..1
  psnr: number; // dB
  mse: number;
  qualityPercent: number; // 0..100
  alphaPrecision: number; // 0..100
  gradientPreservation: number; // 0..100
  edgePreservation: number; // 0..100
  artifactScore: number; // 0..100 (lower = fewer artifacts)
  maxDelta: number; // 0..255
  /** RGBA heatmap of per-pixel difference. */
  heatmap: ArrayBuffer;
  heatmapWidth: number;
  heatmapHeight: number;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export type IssueSeverity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  id: string;
  severity: IssueSeverity;
  code: string;
  title: string;
  detail: string;
  target?: string;
}

// ---------------------------------------------------------------------------
// Device capabilities & performance
// ---------------------------------------------------------------------------

export interface DeviceCapabilities {
  webgl1: boolean;
  webgl2: boolean;
  webgpu: boolean;
  astc: boolean;
  etc2: boolean;
  etc1: boolean;
  bc7: boolean;
  s3tc: boolean;
  pvrtc: boolean;
  basis: boolean;
  maxTextureSize: number;
  renderer: string;
  vendor: string;
  deviceMemoryGB: number | null;
  hardwareConcurrency: number;
}

export interface TargetEstimate {
  target: string;
  recommendedCodec: string;
  supported: boolean;
  note: string;
}

export interface PerfEstimate {
  originalDownload: number;
  convertedDownload: number;
  gpuMemoryOriginal: number;
  gpuMemoryKtx2: number;
  gpuMemorySaved: number;
  ramSaved: number;
  loadSpeedupPercent: number;
  fpsGainPercent: number;
  mobileScore: number; // 0..100
  desktopScore: number; // 0..100
  targets: TargetEstimate[];
}

// ---------------------------------------------------------------------------
// Logging
// ---------------------------------------------------------------------------

export type LogLevel = 'info' | 'success' | 'warn' | 'error' | 'debug';

export interface LogEntry {
  id: string;
  ts: number;
  level: LogLevel;
  message: string;
}
