/**
 * Conversion presets and the canonical default settings for each.
 *
 * Color space defaults to **linear (UNORM)** on purpose: Spine/PixiJS and most
 * HTML5 2D renderers are gamma-naive — they sample texture bytes raw and send
 * them straight to a non-color-managed canvas. Tagging the KTX2 as sRGB makes
 * the GPU apply an sRGB↔linear conversion the source PNG never got, which shows
 * up as washed-out / oversaturated "HDR-looking" color. UNORM makes the KTX2
 * sample byte-for-byte like the original PNG. (Switch to sRGB only for a fully
 * color-managed / sRGB-correct engine.) The encoder still optimizes for sRGB
 * *perception* — that quality metric is decoupled from this container flag.
 */
import type { EncodeSettings, PresetId } from '@/types';

export const DEFAULT_SETTINGS: Record<Exclude<PresetId, 'custom'>, EncodeSettings> = {
  ultra: {
    preset: 'ultra',
    codec: 'uastc',
    astcBlock: '4x4',
    // UASTC pack effort. Level 2 ("default") is already near-lossless; levels 3-4
    // are dramatically slower for an imperceptible gain (4 = "VerySlow" and can
    // take minutes per 2048² page single-threaded). Keep Ultra fast & reliable.
    qualityLevel: 2,
    compressionLevel: 5,
    etc1sQuality: 255,
    rdo: false,
    rdoQuality: 0.5,
    zstdLevel: 18,
    mipmaps: false,
    maxSize: 0,
    colorSpace: 'linear',
    alphaWeighting: 1,
    normalMap: false,
    preserveAlpha: true,
    threads: 1,
  },
  balanced: {
    preset: 'balanced',
    codec: 'astc',
    astcBlock: '6x6',
    qualityLevel: 3,
    compressionLevel: 4,
    etc1sQuality: 192,
    rdo: true,
    rdoQuality: 1.0,
    zstdLevel: 12,
    mipmaps: true,
    maxSize: 0,
    colorSpace: 'linear',
    alphaWeighting: 1,
    normalMap: false,
    preserveAlpha: true,
    threads: 1,
  },
  performance: {
    preset: 'performance',
    codec: 'etc1s',
    astcBlock: '8x8',
    qualityLevel: 2,
    compressionLevel: 2,
    etc1sQuality: 128,
    rdo: true,
    rdoQuality: 1.5,
    zstdLevel: 6,
    mipmaps: true,
    maxSize: 0,
    colorSpace: 'linear',
    alphaWeighting: 1,
    normalMap: false,
    preserveAlpha: true,
    threads: 1,
  },
};

export const PRESET_META: Record<PresetId, { label: string; blurb: string; codec: string }> = {
  ultra: {
    label: 'Ultra Quality',
    blurb: 'UASTC / ASTC 4×4 · maximum fidelity, preserve alpha. Best for hero art.',
    codec: 'UASTC',
  },
  balanced: {
    label: 'Balanced',
    blurb: 'ASTC 6×6 · optimized quality vs. performance. Great default for slots.',
    codec: 'ASTC 6×6',
  },
  performance: {
    label: 'Performance',
    blurb: 'ETC1S / Basis Universal · smallest size, widest device reach.',
    codec: 'ETC1S',
  },
  custom: {
    label: 'Custom',
    blurb: 'Full manual control over every encoder parameter.',
    codec: 'Custom',
  },
};

export function settingsForPreset(preset: PresetId, current: EncodeSettings): EncodeSettings {
  if (preset === 'custom') return { ...current, preset: 'custom' };
  // maxSize is a pipeline/output budget, orthogonal to the quality preset —
  // carry it across preset switches instead of resetting it.
  return { ...DEFAULT_SETTINGS[preset], maxSize: current.maxSize };
}

/** Human-readable codec label for reports/UI. */
export function codecLabel(s: EncodeSettings): string {
  switch (s.codec) {
    case 'uastc':
      return `UASTC 4×4${s.zstdLevel > 0 ? ' + Zstd' : ''}`;
    case 'astc':
      return `ASTC ${s.astcBlock}`;
    case 'etc1s':
      return 'ETC1S (Basis Universal)';
  }
}

/** Approximate bits-per-pixel of the compressed payload, for size estimation. */
export function bppForSettings(s: EncodeSettings): number {
  switch (s.codec) {
    case 'uastc':
      return 8; // UASTC is a fixed 8 bpp (before Zstd supercompression)
    case 'astc': {
      const blockTexels: Record<EncodeSettings['astcBlock'], number> = {
        '4x4': 16,
        '5x5': 25,
        '6x6': 36,
        '8x8': 64,
      };
      return 128 / blockTexels[s.astcBlock]; // 128-bit ASTC block
    }
    case 'etc1s':
      return 2; // ETC1S ~2 bpp + palette overhead, handled separately
  }
}

export function zstdFactor(level: number): number {
  return level > 0 ? 0.8 : 1.0;
}

/** Estimated *download* bytes per pixel for the chosen codec. */
export function downloadBytesPerPixel(s: EncodeSettings): number {
  switch (s.codec) {
    case 'uastc':
      return 1.0 * zstdFactor(s.zstdLevel); // 8 bpp, optionally Zstd
    case 'astc':
      return (bppForSettings(s) / 8) * zstdFactor(s.zstdLevel);
    case 'etc1s':
      return 0.1 + (s.etc1sQuality / 255) * 0.35; // BasisLZ entropy-coded
  }
}

/** Estimated *VRAM* bytes per pixel (GPU stores the transcoded block format). */
export function gpuBytesPerPixel(s: EncodeSettings): number {
  switch (s.codec) {
    case 'uastc':
      return 1.0; // → ASTC 4×4 / BC7 (8 bpp)
    case 'astc':
      return bppForSettings(s) / 8;
    case 'etc1s':
      return 0.5; // → ETC2 / BC1 (~4 bpp)
  }
}
