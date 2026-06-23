/**
 * Client for the local KTX sidecar (server/index.mjs), which drives the native
 * Khronos `ktx` CLI. This is the ONLY module that knows the HTTP transport.
 *
 * Works on the main thread and inside the conversion worker (uses `fetch`,
 * `FormData`, `atob` — all available in both).
 */
import { decodeToRgba, type RgbaImage } from '@/lib/image/decode';
import type { EncodeSettings } from '@/types';

const API = '/api/ktx';

export interface ServerHealth {
  ok: boolean;
  /** Resolved binary path (e.g. "ktx" or an absolute exe path). */
  path?: string;
  /** First line of `ktx --version`. */
  version?: string;
  /** Failure reason when `ok` is false. */
  error?: string;
}

export interface EncodeViaCliResult {
  /** The encoded KTX2 container bytes. */
  ktx2: Uint8Array;
  /** RGBA round-trip (decoded by `ktx extract`) for preview + metrics. */
  decoded: RgbaImage;
  /** Commands the server ran, for the studio log. */
  log: string;
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Is the sidecar reachable and the `ktx` binary usable? */
export async function checkHealth(): Promise<ServerHealth> {
  try {
    const res = await fetch(`${API}/health`, { method: 'GET' });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    return (await res.json()) as ServerHealth;
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Encode a normalized PNG to KTX2 (and get the decoded round-trip back). */
export async function encodeViaCli(params: {
  pngBlob: Blob;
  settings: EncodeSettings;
}): Promise<EncodeViaCliResult> {
  const form = new FormData();
  form.append('image', params.pngBlob, 'in.png');
  form.append('settings', JSON.stringify(params.settings));

  const res = await fetch(`${API}/convert`, { method: 'POST', body: form });
  const data = (await res.json().catch(() => ({}))) as {
    ktx2Base64?: string;
    pngBase64?: string;
    log?: string;
    error?: string;
  };
  if (!res.ok || !data.ktx2Base64 || !data.pngBase64) {
    const detail = data.error || `KTX server error (HTTP ${res.status})`;
    throw new Error(data.log ? `${detail}\n${data.log}` : detail);
  }

  const ktx2 = base64ToBytes(data.ktx2Base64);
  const pngBytes = base64ToBytes(data.pngBase64);
  const decoded = await decodeToRgba(pngBytes.buffer as ArrayBuffer, 'image/png');
  return { ktx2, decoded, log: data.log ?? '' };
}

/** Decode a (possibly block-compressed) KTX2 back to RGBA via `ktx extract`. */
export async function decodeViaCli(ktx2: ArrayBuffer | Uint8Array): Promise<RgbaImage> {
  const body = ktx2 instanceof Uint8Array ? ktx2 : new Uint8Array(ktx2);
  const res = await fetch(`${API}/decode`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: body as BodyInit,
  });
  const data = (await res.json().catch(() => ({}))) as { pngBase64?: string; error?: string };
  if (!res.ok || !data.pngBase64) {
    throw new Error(data.error || `KTX decode error (HTTP ${res.status})`);
  }
  const pngBytes = base64ToBytes(data.pngBase64);
  return decodeToRgba(pngBytes.buffer as ArrayBuffer, 'image/png');
}
