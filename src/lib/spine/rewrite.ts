/**
 * Atlas reference rewriting.
 *
 * The default mutation is swapping each page image file name (e.g.
 * `skeleton.png` → `skeleton.ktx2`); regions, rotations, indices and whitespace
 * are otherwise preserved by operating on the raw text lines.
 *
 * Two extra, opt-in transforms keep the exported atlas consistent with what the
 * encoder actually produced:
 *   - **Padding**: when a page was padded up to a multiple of 4, its `size:` line
 *     is rewritten to the padded dimensions.
 *   - **Downscale**: when a page was shrunk (maxSize budget), its `size:` line
 *     AND every region coordinate line (`bounds:`/`offsets:` new format, or
 *     `xy:`/`size:`/`orig:`/`offset:` old format) are rescaled by the same
 *     factor, so region UVs keep addressing the right texels.
 * Optionally, the page `filter:` min filter is forced to `MipMapLinearLinear`
 * when mipmaps were generated (otherwise the runtime ignores the mip chain and
 * downscaled symbols alias).
 */
import type { ParsedAtlas } from '@/types';
import { replaceExtension } from '@/lib/format';

export interface PageTransform {
  /** Final page dimensions to write into the `size:` line (encoded KTX2 size). */
  width: number;
  height: number;
  /** Scale applied to region coordinates (1 = unchanged, e.g. pad-only). */
  scaleX: number;
  scaleY: number;
}

/** Map of original page name → its size/scale transform. */
export type PagePadMap = Map<string, PageTransform>;

export interface RewriteOptions {
  /** Force each converted page's min filter to MipMapLinearLinear. */
  mipmapFilter?: boolean;
}

export interface AtlasRewriteResult {
  fileName: string;
  text: string;
  /** Map of original page name → new page name. */
  pageMap: Record<string, string>;
}

/** Region coordinate lines whose comma-separated numbers scale with the page. */
const SCALABLE = /^(\s*)(bounds|offsets|xy|orig|offset|size):\s*(.+?)\s*$/i;

/** Scale a comma-separated number list, alternating sx (x/w) and sy (y/h). */
function scaleCsv(csv: string, sx: number, sy: number): string {
  return csv
    .split(',')
    .map((p, i) => {
      const n = Number.parseFloat(p);
      if (!Number.isFinite(n)) return p.trim();
      return String(Math.max(0, Math.round(n * (i % 2 === 0 ? sx : sy))));
    })
    .join(',');
}

/**
 * Returns a new atlas text with each page image line repointed to its KTX2
 * equivalent, plus optional size/coordinate rescaling and mip-filter forcing.
 */
export function rewriteAtlasToKtx2(
  atlas: ParsedAtlas,
  transforms?: PagePadMap,
  opts?: RewriteOptions,
): AtlasRewriteResult {
  if (atlas.kind === 'spritesheet') {
    return rewriteSpriteSheet(atlas, transforms?.get(atlas.pages[0]?.name ?? ''));
  }

  const pageMap: Record<string, string> = {};
  for (const page of atlas.pages) {
    pageMap[page.name] = replaceExtension(page.name, 'ktx2');
  }

  const lines = atlas.rawText.split(/\r?\n/);
  const eol = atlas.rawText.includes('\r\n') ? '\r\n' : '\n';

  let current: PageTransform | null = null;
  let expectPageSize = false;
  let inPage = false;

  const out = lines.map((line) => {
    const trimmed = line.trim();
    if (Object.prototype.hasOwnProperty.call(pageMap, trimmed)) {
      // Preserve any leading whitespace (there normally is none on page lines).
      const lead = line.slice(0, line.length - line.trimStart().length);
      current = transforms?.get(trimmed) ?? null;
      expectPageSize = true;
      inPage = true;
      return `${lead}${pageMap[trimmed]}`;
    }

    // The page `size:` line immediately follows its name line in every Spine
    // atlas format (old `size: W, H` and new `size:W,H`).
    if (expectPageSize) {
      const m = line.match(/^(\s*size:\s*)(\d+)(\s*,\s*)(\d+)(.*)$/i);
      if (m) {
        expectPageSize = false;
        if (current) return `${m[1]}${current.width}${m[3]}${current.height}${m[5]}`;
        return line;
      }
    }

    // Force the mip-sampling min filter when a mip chain was generated.
    if (inPage && opts?.mipmapFilter) {
      const fm = line.match(/^(\s*filter:\s*)([^,\s]+)(\s*,\s*)(.+?)\s*$/i);
      if (fm) return `${fm[1]}MipMapLinearLinear${fm[3]}${fm[4]}`;
    }

    // Region coordinate lines — only rescale when the page was downscaled.
    if (current && (current.scaleX !== 1 || current.scaleY !== 1)) {
      const sm = line.match(SCALABLE);
      if (sm) return `${sm[1]}${sm[2]}:${scaleCsv(sm[3], current.scaleX, current.scaleY)}`;
    }

    return line;
  });

  return { fileName: atlas.fileName, text: out.join(eol), pageMap };
}

/**
 * Rewrite a TexturePacker/Pixi sprite-sheet JSON: repoint `meta.image` to the
 * .ktx2, and — only when the page was downscaled — rescale every frame rect and
 * `meta.size`. The no-downscale path edits just the image field with a targeted
 * replace so the JSON keeps its original formatting; the downscale path parses,
 * rescales and re-serializes (numbers change, so formatting is regenerated).
 */
function rewriteSpriteSheet(atlas: ParsedAtlas, transform?: PageTransform): AtlasRewriteResult {
  const oldImage = atlas.pages[0]?.name ?? '';
  const newImage = replaceExtension(oldImage, 'ktx2');
  const pageMap: Record<string, string> = { [oldImage]: newImage };

  const downscaled = !!transform && (transform.scaleX !== 1 || transform.scaleY !== 1);
  if (!downscaled) {
    // Repoint only the `"image": "..."` field; leave everything else verbatim.
    const text = atlas.rawText.replace(
      /("image"\s*:\s*")([^"]+)(")/,
      (_m, pre: string, _val: string, post: string) => `${pre}${newImage}${post}`,
    );
    return { fileName: atlas.fileName, text, pageMap };
  }

  const sx = transform!.scaleX;
  const sy = transform!.scaleY;
  const sc = (n: unknown, s: number) => Math.max(0, Math.round((Number(n) || 0) * s));

  interface Rect { x?: number; y?: number; w?: number; h?: number }
  interface Frame { frame?: Rect; spriteSourceSize?: Rect; sourceSize?: Rect }
  const scaleFrame = (f: Frame) => {
    if (f.frame) {
      f.frame.x = sc(f.frame.x, sx);
      f.frame.y = sc(f.frame.y, sy);
      f.frame.w = sc(f.frame.w, sx);
      f.frame.h = sc(f.frame.h, sy);
    }
    if (f.spriteSourceSize) {
      f.spriteSourceSize.x = sc(f.spriteSourceSize.x, sx);
      f.spriteSourceSize.y = sc(f.spriteSourceSize.y, sy);
      f.spriteSourceSize.w = sc(f.spriteSourceSize.w, sx);
      f.spriteSourceSize.h = sc(f.spriteSourceSize.h, sy);
    }
    if (f.sourceSize) {
      f.sourceSize.w = sc(f.sourceSize.w, sx);
      f.sourceSize.h = sc(f.sourceSize.h, sy);
    }
    // `anchor` / `pivot` are normalized (0..1) and stay unchanged.
  };

  const obj = JSON.parse(atlas.rawText) as {
    frames: Record<string, Frame> | Frame[];
    meta?: { image?: string; size?: { w?: number; h?: number } };
  };
  if (Array.isArray(obj.frames)) obj.frames.forEach(scaleFrame);
  else for (const k of Object.keys(obj.frames)) scaleFrame(obj.frames[k]);
  if (obj.meta) {
    obj.meta.image = newImage;
    if (obj.meta.size) {
      obj.meta.size.w = transform!.width;
      obj.meta.size.h = transform!.height;
    }
  }
  return { fileName: atlas.fileName, text: JSON.stringify(obj, null, 2), pageMap };
}

/** Convenience for the export step. */
export function rewriteAll(
  atlases: ParsedAtlas[],
  transforms?: PagePadMap,
  opts?: RewriteOptions,
): AtlasRewriteResult[] {
  return atlases.map((a) => rewriteAtlasToKtx2(a, transforms, opts));
}
