/// <reference lib="webworker" />
/**
 * Conversion worker.
 *
 * For each atlas page: decode the source → normalize to a clean RGBA8 PNG →
 * encode to KTX2 with the native `ktx` CLI (via the local sidecar) → use the
 * decoded round-trip the server returns to measure quality. Heavy pixel work
 * stays off the UI thread; results are posted with transferable buffers so
 * nothing is copied.
 */
import { decodeToRgba, rgbaToPng, padRgbaToBlock, cropRgba, resizeRgbaArea } from '@/lib/image/decode';
import { isKtx2, decodeKtx2ToRgba } from '@/lib/image/decodeFile';
import { encodeViaCli } from '@/lib/ktx2/nativeCli';
import { gpuBytesPerPixel } from '@/lib/ktx2/presets';
import { computeMetrics } from '@/lib/image/metrics';
import type { EncodeSettings, Ktx2Mode } from '@/types';
import type { ConvertRequest, ConvertResponse, PageConversionWire } from './protocol';

const ctx = self as unknown as DedicatedWorkerGlobalScope;

function post(msg: ConvertResponse, transfer: Transferable[] = []): void {
  ctx.postMessage(msg, transfer);
}

async function convertPage(
  jobId: string,
  settings: EncodeSettings,
  page: ConvertRequest['pages'][number],
  index: number,
  total: number,
): Promise<{ wire: PageConversionWire; encoderActive: boolean }> {
  const emit = (stage: string) =>
    post({ type: 'progress', jobId, pageName: page.pageName, stage, index, total });

  emit('Decoding source');
  const src = isKtx2(page.bytes)
    ? await decodeKtx2ToRgba(page.bytes)
    : await decodeToRgba(page.bytes, page.mime);
  const sourceWidth = src.width;
  const sourceHeight = src.height;

  // Optional downscale: cap the longest edge to settings.maxSize (0 = off). The
  // resized image becomes the working image for everything downstream (encode,
  // metrics, viewer, fallback); the atlas size:/bounds: are rescaled to match in
  // the store's rewrite step so the exported package stays self-consistent.
  let width = sourceWidth;
  let height = sourceHeight;
  let originalRgba = src.rgba;
  const cap = Math.max(0, Math.floor(settings.maxSize || 0));
  const longest = Math.max(sourceWidth, sourceHeight);
  if (cap > 0 && longest > cap) {
    emit('Downscaling');
    const scale = cap / longest;
    width = Math.max(1, Math.round(sourceWidth * scale));
    height = Math.max(1, Math.round(sourceHeight * scale));
    originalRgba = resizeRgbaArea(src.rgba, sourceWidth, sourceHeight, width, height);
  }

  // The encoder always produces a real (lossy) KTX2 via the native CLI now, so
  // there is no "lossless fallback" mode and a decoded round-trip is always
  // available (the server runs `ktx extract`).
  const mode: Ktx2Mode = settings.codec === 'etc1s' ? 'basis-etc1s' : 'basis-uastc';
  const fallback = false;

  emit('Encoding KTX2 (native ktx)');
  // GPU block-compressed KTX2 (UASTC→BC7 / ETC2 / ASTC) renders BLACK when the
  // texture dimensions aren't a multiple of 4. Pad up to the next multiple of 4
  // before encoding; the atlas page `size:` is updated to match (rewrite.ts).
  // Normalizing to a clean RGBA8 PNG also lets `ktx create` accept any source
  // (png/webp/jpg/ktx2) with pixels identical to `originalRgba`.
  const padded = padRgbaToBlock(originalRgba, width, height, 4);
  const pngBlob = await rgbaToPng({ rgba: padded.rgba, width: padded.width, height: padded.height });
  const result = await encodeViaCli({ pngBlob, settings });
  const ktx2 = result.ktx2;

  let convertedRgba: Uint8Array;
  let decodedAvailable: boolean;
  if (result.decoded.width === padded.width && result.decoded.height === padded.height) {
    // Crop the round-trip back to the true page size for metrics + preview.
    convertedRgba = padded.padded
      ? cropRgba(result.decoded.rgba, padded.width, width, height)
      : result.decoded.rgba;
    decodedAvailable = true;
  } else {
    // Round-trip dimensions diverged (unexpected) — show source and flag that
    // lossy metrics aren't meaningful.
    convertedRgba = originalRgba.slice(0);
    decodedAvailable = false;
  }

  emit('Measuring quality');
  const metrics = computeMetrics({ original: originalRgba, converted: convertedRgba, width, height });

  let fallbackPng: ArrayBuffer | undefined;
  if (page.makeFallbackPng) {
    emit('Building PNG fallback');
    try {
      const blob = await rgbaToPng({ rgba: originalRgba, width, height });
      fallbackPng = await blob.arrayBuffer();
    } catch {
      fallbackPng = undefined;
    }
  }

  // "Original" footprint is the TRUE source resolution (so the VRAM report shows
  // the win from downscaling); the KTX2 footprint uses the encoded (padded) dims.
  const gpuBytesOriginal = sourceWidth * sourceHeight * 4;
  const gpuBytesKtx2 = Math.round(
    padded.width * padded.height * gpuBytesPerPixel(settings) * (settings.mipmaps ? 4 / 3 : 1),
  );

  const wire: PageConversionWire = {
    pageName: page.pageName,
    ktx2Name: page.ktx2Name,
    sourceWidth,
    sourceHeight,
    width,
    height,
    paddedWidth: padded.width,
    paddedHeight: padded.height,
    originalSize: page.bytes.byteLength,
    ktx2Size: ktx2.byteLength,
    gpuBytesOriginal,
    gpuBytesKtx2,
    mode,
    fallback,
    decodedAvailable,
    // Compare against the SOURCE dims (not the post-downscale width) so an
    // intentional downscale doesn't trip a false "size differs" warning.
    dimensionMismatch:
      (page.declaredWidth > 0 && page.declaredWidth !== sourceWidth) ||
      (page.declaredHeight > 0 && page.declaredHeight !== sourceHeight),
    ktx2: ktx2.buffer as ArrayBuffer,
    originalRgba: originalRgba.buffer as ArrayBuffer,
    convertedRgba: convertedRgba.buffer as ArrayBuffer,
    fallbackPng,
    metrics,
  };
  return { wire, encoderActive: true };
}

ctx.onmessage = async (ev: MessageEvent<ConvertRequest>) => {
  const req = ev.data;
  if (req.type !== 'convert') return;
  const { jobId, settings, pages } = req;
  let anyEncoder = false;

  try {
    for (let i = 0; i < pages.length; i++) {
      try {
        const { wire, encoderActive } = await convertPage(jobId, settings, pages[i], i, pages.length);
        anyEncoder = anyEncoder || encoderActive;
        const transfer: Transferable[] = [
          wire.ktx2,
          wire.originalRgba,
          wire.convertedRgba,
          wire.metrics.heatmap,
        ];
        if (wire.fallbackPng) transfer.push(wire.fallbackPng);
        post({ type: 'page', jobId, page: wire }, transfer);
      } catch (pageErr) {
        // One page failing must not abort the whole job.
        post({ type: 'page-error', jobId, pageName: pages[i].pageName, message: (pageErr as Error).message });
      }
    }
    post({ type: 'done', jobId, encoderActive: anyEncoder });
  } catch (err) {
    post({ type: 'error', jobId, message: (err as Error).message });
  }
};
