/**
 * Spine / atlas validation engine.
 *
 * Runs before conversion and warns about anything that could break a Spine
 * project or degrade quality. It never mutates data — it only reports.
 */
import type {
  ParsedAtlas,
  SpineProject,
  ValidationIssue,
  IssueSeverity,
} from '@/types';
import { formatBytes, isPowerOfTwo, uid, extensionOf } from '@/lib/format';
import { readKtx2Header } from '@/lib/ktx2/ktx2Reader';
import { VK_FORMAT_R8G8B8A8_SRGB, VK_FORMAT_R8G8B8A8_UNORM } from '@/lib/ktx2/format';
import { legacyRuntimeFor } from './legacyRuntime';

const LARGE_TEXTURE = 2048;
const VERY_LARGE_TEXTURE = 4096;
const MAX_TEXTURE = 16384;
const VALID_ROTATIONS = new Set([0, 90, 180, 270]);

function issue(
  severity: IssueSeverity,
  code: string,
  title: string,
  detail: string,
  target?: string,
): ValidationIssue {
  return { id: uid('iss'), severity, code, title, detail, target };
}

/** Bytes a page occupies as an uncompressed RGBA8 texture in VRAM. */
export function pageVramBytes(width: number, height: number, mipmaps = false): number {
  const base = width * height * 4;
  return mipmaps ? Math.ceil(base * 1.3334) : base;
}

function validateAtlas(atlas: ParsedAtlas): ValidationIssue[] {
  const out: ValidationIssue[] = [];

  if (atlas.pages.length === 0) {
    out.push(
      issue('error', 'ATLAS_EMPTY', 'Atlas has no pages', `"${atlas.fileName}" parsed with zero texture pages.`, atlas.fileName),
    );
    return out;
  }

  for (const page of atlas.pages) {
    // Missing texture
    if (!page.resolvedFileId) {
      out.push(
        issue(
          'error',
          'MISSING_TEXTURE',
          'Missing texture page',
          `No uploaded image matches atlas page "${page.name}". Add the PNG/WebP for this page.`,
          page.name,
        ),
      );
    }

    // Invalid page size
    if (page.width <= 0 || page.height <= 0) {
      out.push(
        issue('error', 'INVALID_PAGE_SIZE', 'Invalid page size', `Page "${page.name}" declares ${page.width}×${page.height}.`, page.name),
      );
    } else {
      if (page.width > MAX_TEXTURE || page.height > MAX_TEXTURE) {
        out.push(
          issue('error', 'PAGE_TOO_LARGE', 'Page exceeds hardware limits', `Page "${page.name}" is ${page.width}×${page.height}, beyond the ${MAX_TEXTURE}px ceiling of most GPUs.`, page.name),
        );
      } else if (page.width > VERY_LARGE_TEXTURE || page.height > VERY_LARGE_TEXTURE) {
        out.push(
          issue('warning', 'PAGE_VERY_LARGE', 'Very large page', `Page "${page.name}" is ${page.width}×${page.height}. Will not fit comfortably on low-end mobile GPUs.`, page.name),
        );
      } else if (page.width > LARGE_TEXTURE || page.height > LARGE_TEXTURE) {
        out.push(
          issue('info', 'PAGE_LARGE', 'Large page', `Page "${page.name}" is ${page.width}×${page.height}.`, page.name),
        );
      }

      // Non-power-of-two
      if (!isPowerOfTwo(page.width) || !isPowerOfTwo(page.height)) {
        out.push(
          issue('warning', 'NPOT', 'Non-power-of-two page', `Page "${page.name}" (${page.width}×${page.height}) is not power-of-two. ASTC/ETC handle this, but mipmaps and WebGL1 repeat wrap may be restricted.`, page.name),
        );
      }
    }

    if (page.regionCount === 0) {
      out.push(
        issue('info', 'EMPTY_PAGE', 'Page has no regions', `Page "${page.name}" contains no regions.`, page.name),
      );
    }

    if (extensionOf(page.name) === 'ktx2' && page.resolvedFileId) {
      out.push(
        issue('info', 'PAGE_KTX2', 'Page already KTX2', `Page "${page.name}" references a KTX2 texture; the viewer decodes/transcodes it for preview.`, page.name),
      );
    }
  }

  // Region-level checks
  const seenNames = new Map<string, number>();
  const seenBounds = new Map<string, number>();
  for (const r of atlas.regions) {
    const page = atlas.pages.find((p) => p.name === r.page);

    seenNames.set(r.name, (seenNames.get(r.name) ?? 0) + 1);
    const boundsKey = `${r.page}:${r.x},${r.y},${r.width},${r.height}`;
    seenBounds.set(boundsKey, (seenBounds.get(boundsKey) ?? 0) + 1);

    if (!VALID_ROTATIONS.has(r.degrees)) {
      out.push(
        issue('warning', 'BAD_ROTATION', 'Unexpected rotation', `Region "${r.name}" has rotation ${r.degrees}°. Spine packs at 0° or 90°.`, r.name),
      );
    }

    if (page && page.width > 0 && page.height > 0) {
      // Spine rotates regions 90° when packing; the footprint on the page then
      // swaps width/height (see spine-core TextureAtlas u2/v2 computation).
      const rotated = r.degrees === 90 || r.degrees === 270;
      const packedW = rotated ? r.height : r.width;
      const packedH = rotated ? r.width : r.height;
      if (r.x < 0 || r.y < 0 || r.x + packedW > page.width || r.y + packedH > page.height) {
        out.push(
          issue('error', 'REGION_OVERFLOW', 'Region overflows its page', `Region "${r.name}" (${r.x},${r.y} ${packedW}×${packedH}${rotated ? ' rotated' : ''}) does not fit inside page "${r.page}" (${page.width}×${page.height}).`, r.name),
        );
      }
    }

    // Offset sanity: trimmed region must fit inside its original frame.
    if (r.offsetX < 0 || r.offsetY < 0 || r.offsetX + r.width > r.originalWidth || r.offsetY + r.height > r.originalHeight) {
      out.push(
        issue('warning', 'BAD_OFFSET', 'Suspicious region offset', `Region "${r.name}" offset (${r.offsetX},${r.offsetY}) with size ${r.width}×${r.height} does not sit inside its original ${r.originalWidth}×${r.originalHeight} frame.`, r.name),
      );
    }
  }

  for (const [name, count] of seenNames) {
    if (count > 1) {
      out.push(
        issue('warning', 'DUP_REGION_NAME', 'Duplicated region name', `Region name "${name}" appears ${count} times. This is valid only if they are animation frames (indexed).`, name),
      );
    }
  }
  for (const [key, count] of seenBounds) {
    if (count > 1) {
      out.push(
        issue('info', 'DUP_REGION_BOUNDS', 'Identical region bounds', `${count} regions share identical bounds (${key}). Often intentional (aliased frames).`),
      );
    }
  }

  return out;
}

export function validateProject(project: SpineProject): ValidationIssue[] {
  const out: ValidationIssue[] = [];

  if (project.atlases.length === 0) {
    out.push(issue('error', 'NO_ATLAS', 'No atlas found', 'Drop the .atlas file that describes your texture pages.'));
  }

  for (const atlas of project.atlases) {
    out.push(...validateAtlas(atlas));
  }

  // Skeleton checks
  const skel = project.skeleton;
  if (!skel) {
    out.push(issue('error', 'NO_SKELETON', 'No skeleton found', 'Drop a .json or .skel file. Conversion can still run, but the live viewer needs it.'));
  } else if (!skel.readable) {
    const rt = legacyRuntimeFor(skel.version);
    if (rt) {
      out.push(
        issue(
          'info',
          'SKELETON_LEGACY',
          'Legacy Spine skeleton',
          `"${skel.fileName}" is Spine ${skel.version}. The bundled 4.3 runtime can't read it, so the live viewer renders it with the dedicated Spine ${rt} runtime — no re-export needed.`,
          skel.fileName,
        ),
      );
    } else {
      out.push(
        issue(
          'error',
          'SKELETON_UNREADABLE',
          'Skeleton could not be read',
          `${skel.parseError ?? 'Parse failed'}${skel.version ? ` (exported with Spine ${skel.version})` : ''}. The studio renders Spine 4.0–4.3; re-export from a matching editor. Texture conversion + the Compare/Atlas views still work.`,
          skel.fileName,
        ),
      );
    }
  } else {
    const v = skel.version ?? '';
    if (v && !v.startsWith('4.3') && !v.startsWith('4.2')) {
      out.push(
        issue('warning', 'RUNTIME_VERSION', 'Skeleton version note', `Skeleton exported with Spine ${v}; the bundled runtime is 4.3. It loaded, but re-export from a matching editor for best fidelity.`, skel.fileName),
      );
    }
    if (skel.animations.length === 0) {
      out.push(issue('info', 'NO_ANIMATIONS', 'No animations', 'The skeleton has no animations to preview.'));
    }
    if (skel.meshCount === 0) {
      out.push(issue('info', 'NO_MESHES', 'No mesh attachments', 'No deformable meshes detected (region-only skeleton).'));
    }
  }

  // Compressed-KTX2 sources need the Basis transcoder to be read back.
  for (const img of project.images) {
    if (extensionOf(img.name) !== 'ktx2') continue;
    try {
      const h = readKtx2Header(new Uint8Array(img.bytes));
      const compressed =
        h.supercompressionScheme !== 0 ||
        (h.vkFormat !== VK_FORMAT_R8G8B8A8_UNORM && h.vkFormat !== VK_FORMAT_R8G8B8A8_SRGB);
      if (compressed) {
        out.push(
          issue(
            'info',
            'KTX2_COMPRESSED_SOURCE',
            'Compressed KTX2 source',
            `"${img.name}" is a compressed KTX2 (UASTC/ETC1S/ASTC). It is decoded with the bundled Basis transcoder for preview/Compare. Note: KTX2 is normally the output — to (re)convert art, load the original PNG/WebP.`,
            img.name,
          ),
        );
      }
    } catch {
      out.push(issue('warning', 'KTX2_UNREADABLE', 'Unreadable KTX2', `"${img.name}" could not be parsed as a KTX2 container.`, img.name));
    }
  }

  // Memory estimate
  const vram = project.atlases.reduce(
    (sum, a) => sum + a.pages.reduce((s, p) => s + pageVramBytes(p.width, p.height), 0),
    0,
  );
  if (vram > 0) {
    out.push(
      issue(
        vram > 256 * 1024 * 1024 ? 'warning' : 'info',
        'MEMORY_ESTIMATE',
        'Estimated GPU memory',
        `Uncompressed, these atlases need ~${formatBytes(vram)} of VRAM. KTX2 compression typically cuts this by 4–8×.`,
      ),
    );
  }

  return out;
}

export function countBySeverity(issues: ValidationIssue[]) {
  return {
    error: issues.filter((i) => i.severity === 'error').length,
    warning: issues.filter((i) => i.severity === 'warning').length,
    info: issues.filter((i) => i.severity === 'info').length,
  };
}
