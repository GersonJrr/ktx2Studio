/**
 * Standalone sanity check for the hand-written KTX2 container writer/reader.
 * Run: node scripts/ktx2-roundtrip.ts
 */
import { writeUncompressedKtx2 } from '../src/lib/ktx2/ktx2Writer.ts';
import { readKtx2Header, readUncompressedRgba } from '../src/lib/ktx2/ktx2Reader.ts';
import { VK_FORMAT_R8G8B8A8_SRGB, KTX2_IDENTIFIER } from '../src/lib/ktx2/format.ts';
import { decodeKtx2ToRgba, isKtx2 } from '../src/lib/image/decodeFile.ts';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
}

const width = 7; // deliberately not a multiple of 4 to exercise alignment
const height = 5;
const rgba = new Uint8Array(width * height * 4);
for (let i = 0; i < rgba.length; i++) rgba[i] = (i * 37 + 11) & 0xff;

const ktx2 = writeUncompressedKtx2({ width, height, rgba, srgb: true, premultipliedAlpha: true });

// identifier
for (let i = 0; i < KTX2_IDENTIFIER.length; i++) {
  assert(ktx2[i] === KTX2_IDENTIFIER[i], `identifier byte ${i}`);
}

const header = readKtx2Header(ktx2);
assert(header.vkFormat === VK_FORMAT_R8G8B8A8_SRGB, `vkFormat ${header.vkFormat}`);
assert(header.width === width, 'width');
assert(header.height === height, 'height');
assert(header.levelCount === 1, 'levelCount');
assert(header.faceCount === 1, 'faceCount');
assert(header.supercompressionScheme === 0, 'supercompression none');

const back = readUncompressedRgba(ktx2);
assert(back.width === width && back.height === height, 'roundtrip dims');
assert(back.rgba.length === rgba.length, 'roundtrip length');
for (let i = 0; i < rgba.length; i++) {
  assert(back.rgba[i] === rgba[i], `pixel byte ${i}`);
}

// ---- viewing path: recognize + decode the KTX2 we just wrote ----
assert(isKtx2(ktx2.buffer), 'isKtx2 magic detection');
const viewed = await decodeKtx2ToRgba(ktx2.buffer);
assert(viewed.width === width && viewed.height === height, 'decodeKtx2ToRgba dims');
for (let i = 0; i < rgba.length; i++) {
  assert(viewed.rgba[i] === rgba[i], `decodeKtx2ToRgba pixel ${i}`);
}

console.log(
  `OK — KTX2 ${width}x${height} round-tripped losslessly (${ktx2.length} bytes) and decoded back for viewing.`,
);
