/**
 * Image decode/encode helpers built on `createImageBitmap` + `OffscreenCanvas`,
 * so they work identically on the main thread and inside workers.
 */

export interface RgbaImage {
  rgba: Uint8Array;
  width: number;
  height: number;
}

/** Copy bytes into a fresh Uint8ClampedArray backed by a plain ArrayBuffer. */
function toClamped(src: Uint8Array | ArrayBuffer, length: number): Uint8ClampedArray<ArrayBuffer> {
  const view = src instanceof Uint8Array ? src : new Uint8Array(src);
  const out = new Uint8ClampedArray(length);
  out.set(view.subarray(0, length));
  return out;
}

export function mimeForExt(ext: string): string {
  switch (ext.toLowerCase()) {
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    default:
      return 'application/octet-stream';
  }
}

function getOffscreen(width: number, height: number): OffscreenCanvas {
  if (typeof OffscreenCanvas === 'undefined') {
    throw new Error('OffscreenCanvas is not available in this environment.');
  }
  return new OffscreenCanvas(width, height);
}

/** Decode PNG/WebP/JPEG bytes to tightly packed RGBA8. */
export async function decodeToRgba(bytes: ArrayBuffer, mime: string): Promise<RgbaImage> {
  const blob = new Blob([bytes], { type: mime });
  const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const { width, height } = bitmap;
  const canvas = getOffscreen(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D | null;
  if (!ctx) throw new Error('Could not acquire 2D context for decoding.');
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const data = ctx.getImageData(0, 0, width, height);
  const length = width * height * 4;
  const out = new Uint8Array(length); // fresh ArrayBuffer-backed copy (transferable)
  out.set(data.data.subarray(0, length));
  return { rgba: out, width, height };
}

/**
 * Pad RGBA up so both dimensions are a multiple of `block` (default 4).
 *
 * GPU block-compressed textures (UASTC→BC7, ETC2, ASTC — all 4×4 base blocks)
 * render BLACK in WebGL when the texture dimensions aren't a multiple of 4. The
 * official `ktx create` happily encodes odd sizes (and `ktx extract` reads them
 * back on the CPU), so the file looks valid — but it's unusable on the GPU. We
 * pad the bottom/right with replicated edge pixels (so linear filtering at a
 * region touching the page edge doesn't bleed transparency). Existing pixels
 * keep their coordinates, so atlas regions stay valid (the page `size:` line is
 * updated to the padded dimensions by the atlas rewrite).
 */
export function padRgbaToBlock(
  rgba: Uint8Array,
  width: number,
  height: number,
  block = 4,
): { rgba: Uint8Array; width: number; height: number; padded: boolean } {
  const pw = Math.ceil(width / block) * block;
  const ph = Math.ceil(height / block) * block;
  if (pw === width && ph === height) return { rgba, width, height, padded: false };

  const out = new Uint8Array(pw * ph * 4);
  for (let y = 0; y < ph; y++) {
    const sy = y < height ? y : height - 1; // clamp into source (replicate last row)
    const srcRow = sy * width * 4;
    const dstRow = y * pw * 4;
    out.set(rgba.subarray(srcRow, srcRow + width * 4), dstRow);
    // Replicate the last column into the padded columns.
    const last = srcRow + (width - 1) * 4;
    for (let x = width; x < pw; x++) {
      const d = dstRow + x * 4;
      out[d] = rgba[last];
      out[d + 1] = rgba[last + 1];
      out[d + 2] = rgba[last + 2];
      out[d + 3] = rgba[last + 3];
    }
  }
  return { rgba: out, width: pw, height: ph, padded: true };
}

/**
 * High-quality area-average downscale of a tightly packed RGBA8 image.
 *
 * Uses box/area resampling (each destination pixel is the area-weighted average
 * of the source pixels it covers), which is the correct, alias-free filter for
 * shrinking and — unlike `canvas.drawImage` — never re-premultiplies the alpha,
 * so it's safe for both straight and premultiplied (`pma:true`) atlases. Only
 * meant for downscaling (dw ≤ sw, dh ≤ sh); returns `src` unchanged if the size
 * already matches.
 */
export function resizeRgbaArea(
  src: Uint8Array,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
): Uint8Array {
  if (dw === sw && dh === sh) return src;
  const out = new Uint8Array(dw * dh * 4);
  const sx = sw / dw;
  const sy = sh / dh;
  for (let dy = 0; dy < dh; dy++) {
    const fy0 = dy * sy;
    const fy1 = (dy + 1) * sy;
    const iy0 = Math.floor(fy0);
    const iy1 = Math.min(sh, Math.ceil(fy1));
    for (let dx = 0; dx < dw; dx++) {
      const fx0 = dx * sx;
      const fx1 = (dx + 1) * sx;
      const ix0 = Math.floor(fx0);
      const ix1 = Math.min(sw, Math.ceil(fx1));
      let r = 0, g = 0, b = 0, a = 0, wsum = 0;
      for (let yy = iy0; yy < iy1; yy++) {
        const wy = Math.min(fy1, yy + 1) - Math.max(fy0, yy);
        if (wy <= 0) continue;
        const row = yy * sw * 4;
        for (let xx = ix0; xx < ix1; xx++) {
          const wx = Math.min(fx1, xx + 1) - Math.max(fx0, xx);
          if (wx <= 0) continue;
          const w = wx * wy;
          const o = row + xx * 4;
          r += src[o] * w;
          g += src[o + 1] * w;
          b += src[o + 2] * w;
          a += src[o + 3] * w;
          wsum += w;
        }
      }
      const di = (dy * dw + dx) * 4;
      if (wsum > 0) {
        out[di] = Math.round(r / wsum);
        out[di + 1] = Math.round(g / wsum);
        out[di + 2] = Math.round(b / wsum);
        out[di + 3] = Math.round(a / wsum);
      }
    }
  }
  return out;
}

/** Crop a tightly packed RGBA image back to the top-left `cropW × cropH`. */
export function cropRgba(
  rgba: Uint8Array,
  width: number,
  cropW: number,
  cropH: number,
): Uint8Array {
  const out = new Uint8Array(cropW * cropH * 4);
  for (let y = 0; y < cropH; y++) {
    const srcRow = y * width * 4;
    out.set(rgba.subarray(srcRow, srcRow + cropW * 4), y * cropW * 4);
  }
  return out;
}

/** Encode RGBA8 back to a PNG Blob (used for optional fallback assets). */
export async function rgbaToPng(image: RgbaImage): Promise<Blob> {
  const { rgba, width, height } = image;
  const canvas = getOffscreen(width, height);
  const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | null;
  if (!ctx) throw new Error('Could not acquire 2D context for encoding.');
  const clamped = toClamped(rgba, width * height * 4);
  ctx.putImageData(new ImageData(clamped, width, height), 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}
