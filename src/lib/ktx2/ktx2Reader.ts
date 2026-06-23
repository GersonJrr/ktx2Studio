/**
 * Minimal KTX2 reader.
 *
 * Enough to (a) verify a file we wrote actually parses, (b) surface header info
 * for reports, and (c) read back level-0 pixels for our *uncompressed* RGBA8
 * KTX2 (the no-WASM round-trip used by the comparison view in fallback mode).
 */
import {
  KTX2_IDENTIFIER,
  VK_FORMAT_R8G8B8A8_SRGB,
  VK_FORMAT_R8G8B8A8_UNORM,
  KTX_SS_NONE,
} from './format';

export interface Ktx2Header {
  vkFormat: number;
  typeSize: number;
  width: number;
  height: number;
  levelCount: number;
  faceCount: number;
  layerCount: number;
  supercompressionScheme: number;
}

function checkIdentifier(bytes: Uint8Array): boolean {
  if (bytes.length < KTX2_IDENTIFIER.length) return false;
  for (let i = 0; i < KTX2_IDENTIFIER.length; i++) {
    if (bytes[i] !== KTX2_IDENTIFIER[i]) return false;
  }
  return true;
}

export function readKtx2Header(bytes: Uint8Array): Ktx2Header {
  if (!checkIdentifier(bytes)) throw new Error('Not a KTX2 file (bad identifier).');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = KTX2_IDENTIFIER.length;
  const vkFormat = dv.getUint32(o, true); o += 4;
  const typeSize = dv.getUint32(o, true); o += 4;
  const width = dv.getUint32(o, true); o += 4;
  const height = dv.getUint32(o, true); o += 4;
  o += 4; // pixelDepth
  const layerCount = dv.getUint32(o, true); o += 4;
  const faceCount = dv.getUint32(o, true); o += 4;
  const levelCount = dv.getUint32(o, true); o += 4;
  const supercompressionScheme = dv.getUint32(o, true); o += 4;
  return { vkFormat, typeSize, width, height, levelCount, faceCount, layerCount, supercompressionScheme };
}

/** Read level-0 RGBA8 from an uncompressed KTX2 we (or a compatible tool) wrote. */
export function readUncompressedRgba(bytes: Uint8Array): { rgba: Uint8Array; width: number; height: number } {
  const header = readKtx2Header(bytes);
  if (header.supercompressionScheme !== KTX_SS_NONE) {
    throw new Error('KTX2 is supercompressed; needs the Basis transcoder.');
  }
  if (header.vkFormat !== VK_FORMAT_R8G8B8A8_UNORM && header.vkFormat !== VK_FORMAT_R8G8B8A8_SRGB) {
    throw new Error(`KTX2 vkFormat ${header.vkFormat} is not RGBA8; needs the Basis transcoder.`);
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Level index sits right after the 12-byte id + 36-byte header + 32-byte index.
  const levelIndexOffset = 12 + 36 + 32;
  const byteOffset = Number(dv.getBigUint64(levelIndexOffset, true));
  const byteLength = Number(dv.getBigUint64(levelIndexOffset + 8, true));
  const expected = header.width * header.height * 4;
  if (byteLength < expected) throw new Error('KTX2 level data shorter than expected.');
  const rgba = bytes.slice(byteOffset, byteOffset + expected);
  return { rgba, width: header.width, height: header.height };
}

export function vkFormatName(vkFormat: number): string {
  switch (vkFormat) {
    case VK_FORMAT_R8G8B8A8_UNORM:
      return 'R8G8B8A8_UNORM';
    case VK_FORMAT_R8G8B8A8_SRGB:
      return 'R8G8B8A8_SRGB';
    case 0:
      return 'UNDEFINED (Basis/UASTC or ETC1S payload)';
    default:
      return `VK_FORMAT(${vkFormat})`;
  }
}
