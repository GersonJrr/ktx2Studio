/**
 * Runtime GPU / browser capability detection.
 *
 * Drives the device-compatibility report and the "optimal codec per target"
 * recommendations. Pure feature detection — no guessing from user-agent.
 */
import type { DeviceCapabilities } from '@/types';

function makeGl(): { gl: WebGLRenderingContext | WebGL2RenderingContext | null; isV2: boolean } {
  try {
    const canvas = document.createElement('canvas');
    const gl2 = canvas.getContext('webgl2');
    if (gl2) return { gl: gl2, isV2: true };
    const gl1 = (canvas.getContext('webgl') ||
      canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    return { gl: gl1, isV2: false };
  } catch {
    return { gl: null, isV2: false };
  }
}

export function detectCapabilities(): DeviceCapabilities {
  const { gl, isV2 } = makeGl();
  const has = (name: string) => !!gl && !!gl.getExtension(name);

  let renderer = 'Unknown';
  let vendor = 'Unknown';
  let maxTextureSize = 0;

  if (gl) {
    maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      renderer = (gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) as string) || renderer;
      vendor = (gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) as string) || vendor;
    } else {
      renderer = (gl.getParameter(gl.RENDERER) as string) || renderer;
      vendor = (gl.getParameter(gl.VENDOR) as string) || vendor;
    }
  }

  const astc = has('WEBGL_compressed_texture_astc');
  const etc2 = has('WEBGL_compressed_texture_etc');
  const etc1 = has('WEBGL_compressed_texture_etc1');
  const bc7 = has('EXT_texture_compression_bptc');
  const s3tc = has('WEBGL_compressed_texture_s3tc');
  const pvrtc =
    has('WEBGL_compressed_texture_pvrtc') || has('WEBKIT_WEBGL_compressed_texture_pvrtc');

  // Basis Universal transcodes to whatever the device supports.
  const basis = astc || etc2 || bc7 || s3tc || pvrtc;

  const nav = navigator as Navigator;

  return {
    webgl1: !!gl,
    webgl2: isV2,
    webgpu: typeof nav.gpu !== 'undefined',
    astc,
    etc2,
    etc1,
    bc7,
    s3tc,
    pvrtc,
    basis,
    maxTextureSize,
    renderer,
    vendor,
    deviceMemoryGB: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    hardwareConcurrency: nav.hardwareConcurrency || 4,
  };
}
