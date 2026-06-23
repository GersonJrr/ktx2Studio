/** Message contract between the main thread and the conversion worker. */
import type { EncodeSettings, Ktx2Mode, PageMetrics } from '@/types';

export interface ConvertPageInput {
  pageName: string;
  ktx2Name: string;
  /** Source PNG/WebP bytes. */
  bytes: ArrayBuffer;
  mime: string;
  declaredWidth: number;
  declaredHeight: number;
  /** Whether to make the optional PNG fallback for this page. */
  makeFallbackPng: boolean;
}

export interface ConvertRequest {
  type: 'convert';
  jobId: string;
  settings: EncodeSettings;
  pages: ConvertPageInput[];
}

export interface PageConversionWire {
  pageName: string;
  ktx2Name: string;
  /** True source dimensions before any downscale (for the VRAM report). */
  sourceWidth: number;
  sourceHeight: number;
  width: number;
  height: number;
  /** Encoded KTX2 dimensions, padded up to a multiple of 4 (GPU block size). */
  paddedWidth: number;
  paddedHeight: number;
  originalSize: number;
  ktx2Size: number;
  gpuBytesOriginal: number;
  gpuBytesKtx2: number;
  mode: Ktx2Mode;
  fallback: boolean;
  /** True if we obtained a real decoded round-trip (lossy metrics are meaningful). */
  decodedAvailable: boolean;
  /** True if the decoded image size differs from the atlas-declared page size. */
  dimensionMismatch: boolean;
  ktx2: ArrayBuffer;
  originalRgba: ArrayBuffer;
  convertedRgba: ArrayBuffer;
  fallbackPng?: ArrayBuffer;
  metrics: PageMetrics;
}

export interface ConvertProgressMsg {
  type: 'progress';
  jobId: string;
  pageName: string;
  stage: string;
  index: number;
  total: number;
}
export interface ConvertPageMsg {
  type: 'page';
  jobId: string;
  page: PageConversionWire;
}
export interface ConvertDoneMsg {
  type: 'done';
  jobId: string;
  encoderActive: boolean;
}
export interface ConvertErrorMsg {
  type: 'error';
  jobId: string;
  message: string;
  pageName?: string;
}
/** Non-fatal: one page failed; the rest of the job continues. */
export interface ConvertPageErrorMsg {
  type: 'page-error';
  jobId: string;
  pageName: string;
  message: string;
}

export type ConvertResponse =
  | ConvertProgressMsg
  | ConvertPageMsg
  | ConvertDoneMsg
  | ConvertErrorMsg
  | ConvertPageErrorMsg;
