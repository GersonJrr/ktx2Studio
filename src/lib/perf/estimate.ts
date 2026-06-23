/**
 * Performance & device-target estimation.
 *
 * These are *projections* of what the selected codec achieves on real GPUs —
 * download size, VRAM/RAM footprint, load-time and FPS deltas. They use codec
 * models rather than the exported byte size, so they stay meaningful even when
 * the studio is running in lossless-fallback mode (no encoder installed).
 */
import type { DeviceCapabilities, EncodeSettings, PerfEstimate, TargetEstimate } from '@/types';
import { downloadBytesPerPixel, gpuBytesPerPixel } from '@/lib/ktx2/presets';

export interface PageSize {
  width: number;
  height: number;
  /** True source dimensions before downscale (defaults to width/height). */
  sourceWidth?: number;
  sourceHeight?: number;
  originalSize: number;
}

const MOBILE_VRAM_BUDGET = 384 * 1024 * 1024; // generous mid-range mobile texture budget
const DESKTOP_VRAM_BUDGET = 2 * 1024 * 1024 * 1024;

export function estimatePerformance(
  pages: PageSize[],
  settings: EncodeSettings,
  caps: DeviceCapabilities | null,
): PerfEstimate {
  // Encoded pixels (post-downscale) drive the KTX2 footprint; source pixels
  // (full res) drive the "original" baseline so the downscale win is visible.
  const encodedPixels = pages.reduce((s, p) => s + p.width * p.height, 0);
  const sourcePixels = pages.reduce(
    (s, p) => s + (p.sourceWidth ?? p.width) * (p.sourceHeight ?? p.height),
    0,
  );
  const originalDownload = pages.reduce((s, p) => s + p.originalSize, 0);
  const mipFactor = settings.mipmaps ? 4 / 3 : 1;

  const convertedDownload = Math.round(encodedPixels * downloadBytesPerPixel(settings) * (settings.mipmaps ? 1.1 : 1));
  const gpuMemoryOriginal = Math.round(sourcePixels * 4); // RGBA8, no mips on source
  const gpuMemoryKtx2 = Math.round(encodedPixels * gpuBytesPerPixel(settings) * mipFactor);
  const gpuMemorySaved = Math.max(0, gpuMemoryOriginal - gpuMemoryKtx2);
  const ramSaved = gpuMemorySaved; // compressed textures can stay compressed in RAM too

  const downloadRatio = originalDownload > 0 ? convertedDownload / originalDownload : 1;
  // Faster transfer + zero CPU decode (GPU-ready blocks).
  const loadSpeedupPercent = Math.max(0, Math.min(80, (1 - downloadRatio) * 60 + 25));

  const memRatio = gpuMemoryOriginal > 0 ? gpuMemoryKtx2 / gpuMemoryOriginal : 1;
  const fpsGainPercent = Math.max(0, Math.min(35, (1 - memRatio) * 30));

  const mobileScore = Math.round(
    Math.max(20, Math.min(100, 100 - (gpuMemoryKtx2 / MOBILE_VRAM_BUDGET) * 100 + (settings.codec === 'etc1s' ? 8 : 0))),
  );
  const desktopScore = Math.round(
    Math.max(40, Math.min(100, 100 - (gpuMemoryKtx2 / DESKTOP_VRAM_BUDGET) * 100 + 5)),
  );

  return {
    originalDownload,
    convertedDownload,
    gpuMemoryOriginal,
    gpuMemoryKtx2,
    gpuMemorySaved,
    ramSaved,
    loadSpeedupPercent,
    fpsGainPercent,
    mobileScore,
    desktopScore,
    targets: estimateTargets(settings, caps),
  };
}

interface TargetSpec {
  target: string;
  /** Block formats this class of device typically supports. */
  formats: string[];
  optimal: string;
}

const TARGETS: TargetSpec[] = [
  { target: 'Android (modern)', formats: ['ASTC', 'ETC2'], optimal: 'ASTC 6×6 / ETC2' },
  { target: 'iPhone', formats: ['ASTC', 'PVRTC'], optimal: 'ASTC 4×4' },
  { target: 'iPad', formats: ['ASTC', 'PVRTC'], optimal: 'ASTC 4×4' },
  { target: 'Desktop (PC/Mac)', formats: ['BC7', 'S3TC'], optimal: 'BC7 (from UASTC)' },
  { target: 'Steam Deck', formats: ['BC7', 'S3TC', 'ASTC'], optimal: 'BC7 (from UASTC)' },
  { target: 'Low-end / old mobile', formats: ['ETC1', 'ETC2'], optimal: 'ETC1S' },
];

function codecTranscodeTargets(settings: EncodeSettings): string[] {
  // Basis Universal transcodes UASTC → ASTC/BC7; ETC1S → ETC1/ETC2/BC1/PVRTC.
  if (settings.codec === 'etc1s') return ['ETC1', 'ETC2', 'BC7', 'S3TC', 'PVRTC', 'ASTC'];
  return ['ASTC', 'BC7', 'S3TC', 'ETC2'];
}

function estimateTargets(settings: EncodeSettings, _caps: DeviceCapabilities | null): TargetEstimate[] {
  const reach = codecTranscodeTargets(settings);
  return TARGETS.map((t) => {
    const supported = t.formats.some((f) => reach.includes(f));
    return {
      target: t.target,
      recommendedCodec: t.optimal,
      supported,
      note: supported
        ? `${settings.codec.toUpperCase()} transcodes to ${t.formats.find((f) => reach.includes(f))} here.`
        : `No common block format with ${settings.codec.toUpperCase()} — ship the PNG fallback.`,
    };
  });
}
