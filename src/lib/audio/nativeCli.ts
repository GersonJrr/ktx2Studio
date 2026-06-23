/**
 * Client for the local audio sidecar (server/index.mjs → ffmpeg.mjs), which
 * drives the native `ffmpeg` CLI. This is the ONLY module that knows the HTTP
 * transport for audio conversion.
 *
 * Mirrors src/lib/ktx2/nativeCli.ts.
 */

const API = '/api/audio';

export interface AudioHealth {
  ok: boolean;
  /** Resolved binary path (e.g. "ffmpeg" or an absolute exe path). */
  path?: string;
  /** First line of `ffmpeg -version`. */
  version?: string;
  /** Failure reason when `ok` is false. */
  error?: string;
}

export interface AudioSettings {
  /** Opus target bitrate in kbps (VBR). */
  bitrateKbps: number;
  /** Opus application profile. */
  mode: 'audio' | 'voice';
}

export interface ConvertAudioResult {
  /** The encoded WebM/Opus container bytes. */
  webm: Uint8Array;
  /** Source size in bytes (as the server measured it). */
  originalSize: number;
  /** Encoded size in bytes. */
  encodedSize: number;
  /** The command the server ran, for the log. */
  log: string;
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Is the sidecar reachable and the `ffmpeg` binary usable? */
export async function getAudioHealth(): Promise<AudioHealth> {
  try {
    const res = await fetch(`${API}/health`, { method: 'GET' });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    return (await res.json()) as AudioHealth;
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Transcode one MP3 file to WebM/Opus via the native ffmpeg sidecar. */
export async function convertAudioViaCli(params: {
  file: File;
  settings: AudioSettings;
}): Promise<ConvertAudioResult> {
  const form = new FormData();
  form.append('audio', params.file, params.file.name);
  form.append('settings', JSON.stringify(params.settings));

  const res = await fetch(`${API}/convert`, { method: 'POST', body: form });
  const data = (await res.json().catch(() => ({}))) as {
    webmBase64?: string;
    originalSize?: number;
    encodedSize?: number;
    log?: string;
    error?: string;
  };
  if (!res.ok || !data.webmBase64) {
    const detail = data.error || `Audio server error (HTTP ${res.status})`;
    throw new Error(data.log ? `${detail}\n${data.log}` : detail);
  }

  const webm = base64ToBytes(data.webmBase64);
  return {
    webm,
    originalSize: data.originalSize ?? params.file.size,
    encodedSize: data.encodedSize ?? webm.length,
    log: data.log ?? '',
  };
}
