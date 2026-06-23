/**
 * Spine atlas + skeleton parsing.
 *
 * We deliberately use the *official* spine-core reader (TextureAtlas /
 * SkeletonJson / SkeletonBinary) to extract structured data so that what we
 * validate and what the runtime renders cannot drift apart. The raw atlas text
 * is preserved verbatim for the rewrite step — geometry is never touched.
 */
import {
  TextureAtlas,
  TextureFilter,
  TextureWrap,
  AtlasAttachmentLoader,
  SkeletonJson,
  SkeletonBinary,
  MeshAttachment,
  type SkeletonData,
} from '@esotericsoftware/spine-core';
import type {
  AtlasPageInfo,
  AtlasRegionInfo,
  FileKind,
  LoadedFile,
  ParsedAtlas,
  SkeletonInfo,
  SpineProject,
} from '@/types';
import { extensionOf, uid } from '@/lib/format';
import { legacyRuntimeFor, parseLegacyInfo } from './legacyRuntime';

const IMAGE_EXT = new Set(['png', 'webp', 'jpg', 'jpeg', 'ktx2', 'basis']);

export function classifyFile(name: string): FileKind {
  const ext = extensionOf(name);
  if (ext === 'atlas') return 'atlas';
  if (ext === 'json') return 'skeleton-json';
  if (ext === 'skel') return 'skeleton-binary';
  if (ext === 'spine') return 'spine';
  if (IMAGE_EXT.has(ext)) return 'image';
  return 'unknown';
}

function filterName(f: TextureFilter): string {
  switch (f) {
    case TextureFilter.Nearest:
      return 'Nearest';
    case TextureFilter.Linear:
      return 'Linear';
    case TextureFilter.MipMap:
      return 'MipMapLinearLinear';
    case TextureFilter.MipMapNearestNearest:
      return 'MipMapNearestNearest';
    case TextureFilter.MipMapLinearNearest:
      return 'MipMapLinearNearest';
    case TextureFilter.MipMapNearestLinear:
      return 'MipMapNearestLinear';
    default:
      return 'Linear';
  }
}

function wrapName(w: TextureWrap): string {
  switch (w) {
    case TextureWrap.ClampToEdge:
      return 'ClampToEdge';
    case TextureWrap.Repeat:
      return 'Repeat';
    case TextureWrap.MirroredRepeat:
      return 'MirroredRepeat';
    default:
      return 'ClampToEdge';
  }
}

/** Pull the "format:" value for a page out of the raw text (spine-core drops it). */
function formatForPage(rawText: string, pageName: string): string {
  const lines = rawText.split(/\r?\n/);
  const idx = lines.findIndex((l) => l.trim() === pageName);
  if (idx < 0) return 'RGBA8888';
  for (let i = idx + 1; i < Math.min(idx + 8, lines.length); i++) {
    const m = lines[i].match(/^\s*format:\s*([\w]+)/i);
    if (m) return m[1];
    // Stop at next blank line / region.
    if (lines[i].trim() === '') break;
  }
  return 'RGBA8888';
}

export function parseAtlas(file: LoadedFile): ParsedAtlas {
  const rawText = file.text ?? '';
  const atlas = new TextureAtlas(rawText);

  const pages: AtlasPageInfo[] = atlas.pages.map((p) => ({
    name: p.name,
    width: p.width,
    height: p.height,
    pma: p.pma,
    format: formatForPage(rawText, p.name),
    minFilter: filterName(p.minFilter),
    magFilter: filterName(p.magFilter),
    uWrap: wrapName(p.uWrap),
    vWrap: wrapName(p.vWrap),
    regionCount: atlas.regions.filter((r) => r.page.name === p.name).length,
    resolvedFileId: null,
  }));

  const regions: AtlasRegionInfo[] = atlas.regions.map((r) => ({
    name: r.name,
    page: r.page.name,
    x: r.x,
    y: r.y,
    width: r.width,
    height: r.height,
    degrees: r.degrees,
    offsetX: r.offsetX,
    offsetY: r.offsetY,
    originalWidth: r.originalWidth,
    originalHeight: r.originalHeight,
    index: r.index,
  }));

  return { fileId: file.id, fileName: file.name, rawText, pages, regions, kind: 'spine' };
}

/**
 * Recognize a TexturePacker / PixiJS sprite-sheet JSON (vs a Spine skeleton
 * JSON). Such a file has a `frames` collection plus `meta.image`, and crucially
 * lacks Spine's `bones`/`skeleton` — so a normal skeleton .json is never
 * mistaken for one.
 */
export function isSpriteSheetJson(text: string): boolean {
  try {
    const o = JSON.parse(text) as Record<string, unknown>;
    if (!o || typeof o !== 'object') return false;
    if ('bones' in o || 'skeleton' in o) return false; // Spine skeleton
    const frames = o.frames;
    const hasFrames = !!frames && (Array.isArray(frames) || typeof frames === 'object');
    const meta = o.meta as { image?: unknown } | undefined;
    return hasFrames && typeof meta?.image === 'string';
  } catch {
    return false;
  }
}

/**
 * Parse a sprite-sheet JSON into the same `ParsedAtlas` shape used for Spine
 * atlases: the sheet image becomes the single page, every frame becomes a
 * region. Supports both the Hash (`frames` object) and Array (`frames` list)
 * TexturePacker layouts. The raw text is preserved for the export rewrite.
 */
export function parseSpriteSheet(file: LoadedFile): ParsedAtlas {
  const rawText = file.text ?? '';
  const o = JSON.parse(rawText) as {
    frames: unknown;
    meta?: { image?: string; size?: { w?: number; h?: number }; format?: string };
  };
  const image = String(o.meta?.image ?? '');
  const width = Number(o.meta?.size?.w) || 0;
  const height = Number(o.meta?.size?.h) || 0;

  type RawFrame = {
    filename?: string;
    name?: string;
    frame?: { x?: number; y?: number; w?: number; h?: number };
    rotated?: boolean;
    spriteSourceSize?: { x?: number; y?: number; w?: number; h?: number };
    sourceSize?: { w?: number; h?: number };
  };
  const entries: { name: string; f: RawFrame }[] = Array.isArray(o.frames)
    ? (o.frames as RawFrame[]).map((f) => ({ name: String(f.filename ?? f.name ?? ''), f }))
    : Object.entries(o.frames as Record<string, RawFrame>).map(([name, f]) => ({ name, f }));

  const regions: AtlasRegionInfo[] = entries.map(({ name, f }, i) => {
    const fr = f.frame ?? {};
    const sss = f.spriteSourceSize ?? {};
    const ss = f.sourceSize ?? {};
    return {
      name,
      page: image,
      x: Number(fr.x) || 0,
      y: Number(fr.y) || 0,
      width: Number(fr.w) || 0,
      height: Number(fr.h) || 0,
      degrees: f.rotated ? 90 : 0,
      offsetX: Number(sss.x) || 0,
      offsetY: Number(sss.y) || 0,
      originalWidth: Number(ss.w) || Number(fr.w) || 0,
      originalHeight: Number(ss.h) || Number(fr.h) || 0,
      index: i,
    };
  });

  const pages: AtlasPageInfo[] = [
    {
      name: image,
      width,
      height,
      pma: false, // TexturePacker default is straight alpha unless premultiplied
      format: typeof o.meta?.format === 'string' ? o.meta.format : 'RGBA8888',
      minFilter: 'Linear',
      magFilter: 'Linear',
      uWrap: 'ClampToEdge',
      vWrap: 'ClampToEdge',
      regionCount: regions.length,
      resolvedFileId: null,
    },
  ];

  return { fileId: file.id, fileName: file.name, rawText, pages, regions, kind: 'spritesheet' };
}

function basename(name: string): string {
  const slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
  return slash >= 0 ? name.slice(slash + 1) : name;
}

/** File name without directory or extension, lower-cased. */
function stem(name: string): string {
  const base = basename(name);
  const dot = base.lastIndexOf('.');
  return (dot >= 0 ? base.slice(0, dot) : base).toLowerCase();
}

/**
 * Resolve each atlas page to an uploaded image file. Prefers an exact basename
 * match, then falls back to matching by name-without-extension — so a `.ktx2`
 * file transparently stands in for a `.png` page (and vice versa).
 */
function resolvePageImages(atlas: ParsedAtlas, images: LoadedFile[]): void {
  for (const page of atlas.pages) {
    const want = basename(page.name).toLowerCase();
    let match = images.find((img) => basename(img.name).toLowerCase() === want);
    if (!match) {
      const wantStem = stem(page.name);
      match = images.find((img) => stem(img.name) === wantStem);
    }
    page.resolvedFileId = match?.id ?? null;
  }
}

/** Read the Spine editor version from a .skel binary header (first two strings). */
function readBinaryVersion(bytes: Uint8Array): string | null {
  let pos = 0;
  const readVarint = (): number => {
    let value = 0;
    let shift = 0;
    let b: number;
    do {
      b = bytes[pos++];
      value |= (b & 0x7f) << shift;
      shift += 7;
    } while (b & 0x80 && pos < bytes.length);
    return value >>> 0;
  };
  const readString = (): string | null => {
    const n = readVarint();
    if (n === 0) return null;
    const len = n - 1;
    const s = new TextDecoder().decode(bytes.subarray(pos, pos + len));
    pos += len;
    return s;
  };
  readString(); // hash
  const version = readString(); // version
  return version && /^\d+\.\d+/.test(version) ? version : null;
}

/** Detect the exporting Spine version without a full (version-sensitive) parse. */
export function detectSpineVersion(file: LoadedFile): string | null {
  try {
    if (file.kind === 'skeleton-binary') {
      return readBinaryVersion(new Uint8Array(file.bytes));
    }
    const json = JSON.parse(file.text ?? new TextDecoder().decode(file.bytes));
    const v = json?.skeleton?.spine;
    return typeof v === 'string' ? v : null;
  } catch {
    return null;
  }
}

export function readSkeletonInfo(
  skeletonFile: LoadedFile,
  atlasText: string,
): SkeletonInfo {
  const binary = skeletonFile.kind === 'skeleton-binary';
  const info: SkeletonInfo = {
    fileId: skeletonFile.id,
    fileName: skeletonFile.name,
    binary,
    version: detectSpineVersion(skeletonFile),
    readable: false,
    parseError: null,
    hash: null,
    boneCount: 0,
    slotCount: 0,
    skinCount: 0,
    meshCount: 0,
    attachmentCount: 0,
    animations: [],
    skins: [],
  };

  let data: SkeletonData | null = null;
  try {
    const atlas = new TextureAtlas(atlasText || '\n');
    const loader = new AtlasAttachmentLoader(atlas, true);
    if (binary) {
      const reader = new SkeletonBinary(loader);
      data = reader.readSkeletonData(new Uint8Array(skeletonFile.bytes));
    } else {
      const reader = new SkeletonJson(loader);
      const json = skeletonFile.text ?? new TextDecoder().decode(skeletonFile.bytes);
      data = reader.readSkeletonData(json);
    }
  } catch (err) {
    // The bundled (4.3) runtime can't read this skeleton. If a legacy runtime can
    // (4.0/4.1), parse with it to populate the animation/skin lists so the live
    // legacy viewer and its controls work; the detected version drives routing.
    info.readable = false;
    info.parseError = (err as Error).message;
    const rt = legacyRuntimeFor(info.version);
    if (rt) {
      const li = parseLegacyInfo(rt, atlasText, {
        binary,
        bytes: skeletonFile.bytes,
        text: skeletonFile.text,
      });
      if (li) {
        info.animations = li.animations;
        info.skins = li.skins;
        info.boneCount = li.boneCount;
        info.slotCount = li.slotCount;
        info.skinCount = li.skinCount;
        info.meshCount = li.meshCount;
        info.attachmentCount = li.attachmentCount;
        if (li.version) info.version = li.version;
      }
    }
    return info;
  }

  info.readable = true;
  info.version = data.version ?? info.version;
  info.hash = data.hash;
  info.boneCount = data.bones.length;
  info.slotCount = data.slots.length;
  info.skinCount = data.skins.length;
  info.skins = data.skins.map((s) => s.name);
  info.animations = data.animations.map((a) => ({ name: a.name, duration: a.duration }));

  let attachmentCount = 0;
  let meshCount = 0;
  for (const skin of data.skins) {
    for (const entry of skin.getAttachments()) {
      attachmentCount += 1;
      if (entry.attachment instanceof MeshAttachment) meshCount += 1;
    }
  }
  info.attachmentCount = attachmentCount;
  info.meshCount = meshCount;
  return info;
}

export interface BuildProjectResult {
  project: SpineProject;
  warnings: string[];
}

/** Assemble a SpineProject from a flat list of uploaded files. */
export function buildProject(files: LoadedFile[], name: string): BuildProjectResult {
  const warnings: string[] = [];
  const images = files.filter((f) => f.kind === 'image');
  const atlasFiles = files.filter((f) => f.kind === 'atlas');
  const skeletonFile =
    files.find((f) => f.kind === 'skeleton-binary') ??
    files.find((f) => f.kind === 'skeleton-json') ??
    null;

  const atlases: ParsedAtlas[] = [];
  for (const af of atlasFiles) {
    try {
      const parsed = parseAtlas(af);
      resolvePageImages(parsed, images);
      atlases.push(parsed);
    } catch (err) {
      warnings.push(`Failed to parse atlas "${af.name}": ${(err as Error).message}`);
    }
  }

  // Sprite-sheet JSONs (TexturePacker/Pixi) act as their own "atlas": the image
  // is the page, frames are the regions. No skeleton is involved.
  const spriteSheetFiles = files.filter((f) => f.kind === 'spritesheet-json');
  for (const sf of spriteSheetFiles) {
    try {
      const parsed = parseSpriteSheet(sf);
      resolvePageImages(parsed, images);
      atlases.push(parsed);
    } catch (err) {
      warnings.push(`Failed to parse sprite sheet "${sf.name}": ${(err as Error).message}`);
    }
  }

  let skeleton: SkeletonInfo | null = null;
  if (skeletonFile) {
    const spineAtlas = atlases.find((a) => a.kind === 'spine');
    skeleton = readSkeletonInfo(skeletonFile, spineAtlas?.rawText ?? '');
  } else if (atlasFiles.length > 0) {
    // A Spine .atlas needs a skeleton; a sprite-sheet-only project does not.
    warnings.push('No skeleton (.json / .skel) file found in the dropped set.');
  }

  const totalPixels = atlases.reduce(
    (sum, a) => sum + a.pages.reduce((s, p) => s + p.width * p.height, 0),
    0,
  );

  const project: SpineProject = {
    id: uid('proj'),
    name,
    atlases,
    skeleton,
    images,
    totalPixels,
  };

  return { project, warnings };
}
