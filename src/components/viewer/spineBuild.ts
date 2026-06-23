/**
 * Builds a live PixiJS Spine object from in-memory pieces, with manual page
 * textures. This is what lets the right-hand viewer render the *converted*
 * pixels (round-tripped RGBA) against the exact same skeleton + atlas geometry
 * as the left-hand original — the only difference is the texture source.
 */
import { Texture } from 'pixi.js';
import {
  TextureAtlas,
  AtlasAttachmentLoader,
  SkeletonJson,
  SkeletonBinary,
  type SkeletonData,
} from '@esotericsoftware/spine-core';
import { Spine, SpineTexture } from '@esotericsoftware/spine-pixi-v8';

export interface PageTextureData {
  rgba: ArrayBuffer;
  width: number;
  height: number;
}

export interface SkeletonSourceData {
  binary: boolean;
  bytes: ArrayBuffer;
  text?: string;
}

export interface BuiltSpine {
  spine: Spine;
  data: SkeletonData;
  textures: Texture[];
}

/** RGBA bytes → a Pixi texture via a canvas upload (works everywhere). */
export function textureFromRgba(data: PageTextureData, pixelPerfect: boolean): Texture {
  const { width, height } = data;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable for texture upload.');
  const clamped = new Uint8ClampedArray(data.rgba.slice(0));
  ctx.putImageData(new ImageData(clamped, width, height), 0, 0);
  const tex = Texture.from(canvas);
  tex.source.scaleMode = pixelPerfect ? 'nearest' : 'linear';
  tex.source.label = `${width}x${height}`;
  return tex;
}

/**
 * @param atlasText   raw .atlas text (geometry untouched)
 * @param skeleton    .json text or .skel bytes
 * @param pages       pageName → RGBA pixels
 */
export function buildSpine(
  atlasText: string,
  skeleton: SkeletonSourceData,
  pages: Map<string, PageTextureData>,
  pixelPerfect: boolean,
): BuiltSpine {
  const atlas = new TextureAtlas(atlasText);
  const textures: Texture[] = [];

  for (const page of atlas.pages) {
    const data = pages.get(page.name);
    if (!data) {
      throw new Error(`No texture provided for atlas page "${page.name}".`);
    }
    const tex = textureFromRgba(data, pixelPerfect);
    textures.push(tex);
    page.setTexture(SpineTexture.from(tex.source));
  }

  const loader = new AtlasAttachmentLoader(atlas, true);
  let data: SkeletonData;
  if (skeleton.binary) {
    data = new SkeletonBinary(loader).readSkeletonData(new Uint8Array(skeleton.bytes));
  } else {
    const json = skeleton.text ?? new TextDecoder().decode(skeleton.bytes);
    data = new SkeletonJson(loader).readSkeletonData(json);
  }

  const spine = new Spine(data);
  return { spine, data, textures };
}
