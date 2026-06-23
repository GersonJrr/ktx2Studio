/**
 * Legacy Spine runtime bridge.
 *
 * The bundled Pixi runtime is Spine 4.3 and refuses 4.0/4.1 data. To still
 * render those skeletons live, we ship the official `@esotericsoftware/spine-webgl`
 * 4.0 and 4.1 runtimes (aliased) and select the matching one by detected version.
 *
 * Their core APIs are identical for what we use, so everything is typed against
 * the 4.0 module and the 4.1 module is passed through structurally.
 */
import * as spine40 from 'spine-webgl-legacy';
import * as spine41 from 'spine-webgl-41';

export type LegacyRuntimeId = '4.0' | '4.1';
export type LegacyModule = typeof spine40;

/** Which legacy runtime (if any) can render a given skeleton version. */
export function legacyRuntimeFor(version: string | null): LegacyRuntimeId | null {
  if (!version) return null;
  if (version.startsWith('4.0')) return '4.0';
  if (version.startsWith('4.1')) return '4.1';
  return null;
}

export function getLegacyModule(rt: LegacyRuntimeId): LegacyModule {
  return rt === '4.1' ? (spine41 as unknown as LegacyModule) : spine40;
}

export interface LegacyFile {
  binary: boolean;
  bytes: ArrayBuffer;
  text?: string;
}

export interface LegacyInfo {
  version: string | null;
  animations: { name: string; duration: number }[];
  skins: string[];
  boneCount: number;
  slotCount: number;
  skinCount: number;
  meshCount: number;
  attachmentCount: number;
}

/** Parse a legacy skeleton (no textures needed) to populate the UI lists/stats. */
export function parseLegacyInfo(
  rt: LegacyRuntimeId,
  atlasText: string,
  file: LegacyFile,
): LegacyInfo | null {
  const S = getLegacyModule(rt);
  try {
    const atlas = new S.TextureAtlas(atlasText || '\n');
    const loader = new S.AtlasAttachmentLoader(atlas);
    const data = file.binary
      ? new S.SkeletonBinary(loader).readSkeletonData(new Uint8Array(file.bytes))
      : new S.SkeletonJson(loader).readSkeletonData(file.text ?? new TextDecoder().decode(file.bytes));

    let meshCount = 0;
    let attachmentCount = 0;
    for (const skin of data.skins) {
      for (const entry of skin.getAttachments()) {
        attachmentCount += 1;
        if (entry.attachment instanceof S.MeshAttachment) meshCount += 1;
      }
    }

    return {
      version: data.version,
      animations: data.animations.map((a) => ({ name: a.name, duration: a.duration })),
      skins: data.skins.map((s) => s.name),
      boneCount: data.bones.length,
      slotCount: data.slots.length,
      skinCount: data.skins.length,
      meshCount,
      attachmentCount,
    };
  } catch {
    return null;
  }
}
