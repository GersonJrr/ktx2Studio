/**
 * Format-aware image decoding for the studio.
 *
 * PNG/WebP/JPEG go through the browser (`createImageBitmap`). KTX2 is decoded
 * here so the studio can *load and preview* .ktx2 textures directly — either an
 * already-converted Spine project, or the files this tool just exported:
 *   - uncompressed RGBA8 KTX2  → read the level data (no server needed)
 *   - UASTC / ETC1S / ASTC     → decode via the native `ktx extract` sidecar
 */
import { decodeToRgba, mimeForExt, type RgbaImage } from './decode';
import { readKtx2Header, readUncompressedRgba } from '@/lib/ktx2/ktx2Reader';
import { decodeViaCli } from '@/lib/ktx2/nativeCli';
import { KTX2_IDENTIFIER } from '@/lib/ktx2/format';

/** Cheap magic-number check so we can recognize KTX2 regardless of extension. */
export function isKtx2(bytes: ArrayBuffer): boolean {
  if (bytes.byteLength < KTX2_IDENTIFIER.length) return false;
  const head = new Uint8Array(bytes, 0, KTX2_IDENTIFIER.length);
  for (let i = 0; i < KTX2_IDENTIFIER.length; i++) {
    if (head[i] !== KTX2_IDENTIFIER[i]) return false;
  }
  return true;
}

export async function decodeKtx2ToRgba(bytes: ArrayBuffer): Promise<RgbaImage> {
  const u8 = new Uint8Array(bytes);
  const header = readKtx2Header(u8); // throws on a bad identifier

  // Fast path: our lossless RGBA8 KTX2 needs no WASM at all.
  if (header.supercompressionScheme === 0) {
    try {
      const { rgba, width, height } = readUncompressedRgba(u8);
      return { rgba, width, height };
    } catch {
      // Not RGBA8 (e.g. a raw block format) — fall through to the transcoder.
    }
  }

  // Compressed (UASTC/ETC1S/ASTC) — decode via the native `ktx extract` sidecar.
  try {
    return await decodeViaCli(bytes);
  } catch (e) {
    throw new Error(
      `compressed KTX2 (UASTC/ETC1S/ASTC) could not be decoded: ${(e as Error).message}. ` +
        'This needs the local KTX server — run `npm run server` and install KTX-Software.',
    );
  }
}

/** Decode any supported texture file to RGBA8 by extension (with magic fallback). */
export async function decodeImageFile(bytes: ArrayBuffer, ext: string): Promise<RgbaImage> {
  const e = ext.toLowerCase();
  if (e === 'ktx2' || e === 'basis' || isKtx2(bytes)) {
    return decodeKtx2ToRgba(bytes);
  }
  return decodeToRgba(bytes, mimeForExt(ext));
}
