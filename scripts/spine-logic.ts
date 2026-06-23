/**
 * Verifies the two core guarantees without a browser:
 *   1. Atlas rewrite changes ONLY page image file names (byte-preserving else).
 *   2. The validation engine flags the issues it should.
 * Run: npx tsx scripts/spine-logic.ts
 */
import { rewriteAtlasToKtx2 } from '../src/lib/spine/rewrite.ts';
import { validateProject } from '../src/lib/spine/validate.ts';
import type { ParsedAtlas, SpineProject } from '../src/types/index.ts';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
}

// ---- 1. rewrite preserves everything but the page name ----
const rawText = [
  '',
  'hero.png',
  'size: 256, 128',
  'format: RGBA8888',
  'filter: Linear, Linear',
  'repeat: none',
  'pma: true',
  'head',
  '  bounds: 2, 2, 64, 64',
  '  rotate: 90',
  '  index: -1',
  'hero2.png',
  'size: 64, 64',
  'logo',
  '  bounds: 1, 1, 32, 32',
  '  index: -1',
  '',
].join('\n');

const atlas: ParsedAtlas = {
  fileId: 'a1',
  fileName: 'hero.atlas',
  rawText,
  pages: [
    { name: 'hero.png', width: 256, height: 128, pma: true, format: 'RGBA8888', minFilter: 'Linear', magFilter: 'Linear', uWrap: 'ClampToEdge', vWrap: 'ClampToEdge', regionCount: 1, resolvedFileId: null },
    { name: 'hero2.png', width: 64, height: 64, pma: true, format: 'RGBA8888', minFilter: 'Linear', magFilter: 'Linear', uWrap: 'ClampToEdge', vWrap: 'ClampToEdge', regionCount: 1, resolvedFileId: null },
  ],
  regions: [],
};

const r = rewriteAtlasToKtx2(atlas);
const before = rawText.split('\n');
const after = r.text.split('\n');
assert(before.length === after.length, 'line count preserved');
for (let i = 0; i < before.length; i++) {
  if (before[i] === 'hero.png') assert(after[i] === 'hero.ktx2', `page1 line ${i}`);
  else if (before[i] === 'hero2.png') assert(after[i] === 'hero2.ktx2', `page2 line ${i}`);
  else assert(after[i] === before[i], `untouched line ${i}: "${before[i]}" -> "${after[i]}"`);
}
assert(r.pageMap['hero.png'] === 'hero.ktx2' && r.pageMap['hero2.png'] === 'hero2.ktx2', 'pageMap');

// ---- 2. validation flags the right issues ----
const project: SpineProject = {
  id: 'p',
  name: 'test',
  atlases: [
    {
      fileId: 'a',
      fileName: 'bad.atlas',
      rawText: '',
      pages: [
        // NPOT + missing texture
        { name: 'page.png', width: 100, height: 100, pma: false, format: 'RGBA8888', minFilter: 'Linear', magFilter: 'Linear', uWrap: 'ClampToEdge', vWrap: 'ClampToEdge', regionCount: 1, resolvedFileId: null },
      ],
      regions: [
        // overflows the 100x100 page
        { name: 'huge', page: 'page.png', x: 90, y: 90, width: 64, height: 64, degrees: 0, offsetX: 0, offsetY: 0, originalWidth: 64, originalHeight: 64, index: -1 },
      ],
    },
  ],
  skeleton: null,
  images: [],
  totalPixels: 10000,
};

const issues = validateProject(project);
const codes = new Set(issues.map((i) => i.code));
assert(codes.has('MISSING_TEXTURE'), 'detects missing texture');
assert(codes.has('NPOT'), 'detects non-power-of-two');
assert(codes.has('REGION_OVERFLOW'), 'detects region overflow');
assert(codes.has('NO_SKELETON'), 'detects missing skeleton');

// ---- 3. rotated regions must NOT false-positive as overflow ----
// A 90°-rotated region: stored 131×299, footprint on page is 299×131.
const rotProject: SpineProject = {
  id: 'p2',
  name: 'rot',
  atlases: [
    {
      fileId: 'a2',
      fileName: 'character.atlas',
      rawText: '',
      pages: [
        { name: 'character.png', width: 2048, height: 2048, pma: true, format: 'RGBA8888', minFilter: 'Linear', magFilter: 'Linear', uWrap: 'ClampToEdge', vWrap: 'ClampToEdge', regionCount: 1, resolvedFileId: 'img2' },
      ],
      regions: [
        // y(1786)+height(299)=2085 > 2048 if NOT rotated; rotated footprint y+131=1917 fits.
        { name: 'mc_calf_right', page: 'character.png', x: 1699, y: 1786, width: 131, height: 299, degrees: 90, offsetX: 0, offsetY: 0, originalWidth: 131, originalHeight: 299, index: -1 },
      ],
    },
  ],
  skeleton: null,
  images: [{ id: 'img2', name: 'character.png', ext: 'png', kind: 'image', size: 1, bytes: new ArrayBuffer(1) }],
  totalPixels: 2048 * 2048,
};
const rotIssues = validateProject(rotProject);
assert(!rotIssues.some((i) => i.code === 'REGION_OVERFLOW'), 'rotated region within bounds is NOT flagged');

console.log(`OK — atlas rewrite is byte-preserving; validation produced ${issues.length} issues incl. ${[...codes].join(', ')}.`);
