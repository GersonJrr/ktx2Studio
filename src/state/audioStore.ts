/**
 * State for the standalone batch audio converter at /audio.
 *
 * Deliberately separate from src/state/store.ts (which is all Spine/KTX2) so the
 * audio page stays lightweight and self-contained. Drives the native ffmpeg
 * sidecar via src/lib/audio/nativeCli.ts.
 */
import { create } from 'zustand';
import JSZip from 'jszip';
import {
  convertAudioViaCli,
  getAudioHealth,
  type AudioHealth,
  type AudioSettings,
} from '@/lib/audio/nativeCli';
import { replaceExtension, uid } from '@/lib/format';

export type AudioStatus = 'queued' | 'running' | 'done' | 'error';

export interface AudioJob {
  id: string;
  /** Original file kept so a job can be re-converted with new settings. */
  file: File;
  name: string;
  outName: string;
  inputSize: number;
  status: AudioStatus;
  outputSize?: number;
  durationMs?: number;
  webm?: Uint8Array;
  error?: string;
}

interface AudioState {
  health: AudioHealth | null;
  settings: AudioSettings;
  jobs: AudioJob[];
  converting: boolean;

  checkHealth: () => Promise<void>;
  addFiles: (files: File[]) => void;
  removeJob: (id: string) => void;
  clearAll: () => void;
  updateSettings: (patch: Partial<AudioSettings>) => void;
  convertAll: () => Promise<void>;
  downloadOne: (id: string) => void;
  downloadAllZip: () => Promise<void>;
}

const DEFAULT_SETTINGS: AudioSettings = { bitrateKbps: 96, mode: 'audio' };

/** Accept MP3 by extension or MIME (some browsers report audio/mpeg, audio/mp3). */
function isMp3(file: File): boolean {
  return /\.mp3$/i.test(file.name) || /audio\/(mpeg|mp3)/i.test(file.type);
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const useAudio = create<AudioState>((set, get) => ({
  health: null,
  settings: DEFAULT_SETTINGS,
  jobs: [],
  converting: false,

  checkHealth: async () => {
    const health = await getAudioHealth();
    set({ health });
  },

  addFiles: (files) => {
    const accepted = files.filter(isMp3);
    if (!accepted.length) return;
    const existing = get().jobs;
    const byName = new Set(existing.map((j) => j.name.toLowerCase()));
    const fresh: AudioJob[] = [];
    for (const file of accepted) {
      if (byName.has(file.name.toLowerCase())) continue; // skip duplicates
      byName.add(file.name.toLowerCase());
      fresh.push({
        id: uid('audio'),
        file,
        name: file.name,
        outName: replaceExtension(file.name, 'webm'),
        inputSize: file.size,
        status: 'queued',
      });
    }
    if (fresh.length) set({ jobs: [...existing, ...fresh] });
  },

  removeJob: (id) => set({ jobs: get().jobs.filter((j) => j.id !== id) }),

  clearAll: () => {
    if (get().converting) return;
    set({ jobs: [] });
  },

  updateSettings: (patch) => set({ settings: { ...get().settings, ...patch } }),

  convertAll: async () => {
    if (get().converting) return;
    if (!get().health?.ok) {
      // Refresh health once in case the sidecar just came up.
      await get().checkHealth();
      if (!get().health?.ok) return;
    }

    set({ converting: true });
    const patch = (id: string, p: Partial<AudioJob>) =>
      set({ jobs: get().jobs.map((j) => (j.id === id ? { ...j, ...p } : j)) });

    try {
      // Run sequentially: the sidecar serializes anyway, and this keeps per-file
      // progress legible and avoids uploading every file's bytes at once.
      for (const job of get().jobs) {
        if (job.status === 'done') continue;
        patch(job.id, { status: 'running', error: undefined });
        const started = performance.now();
        try {
          const { webm, originalSize, encodedSize } = await convertAudioViaCli({
            file: job.file,
            settings: get().settings,
          });
          patch(job.id, {
            status: 'done',
            webm,
            inputSize: originalSize || job.inputSize,
            outputSize: encodedSize,
            durationMs: performance.now() - started,
          });
        } catch (e) {
          patch(job.id, { status: 'error', error: (e as Error).message });
        }
      }
    } finally {
      set({ converting: false });
    }
  },

  downloadOne: (id) => {
    const job = get().jobs.find((j) => j.id === id);
    if (!job?.webm) return;
    triggerDownload(new Blob([job.webm as BlobPart], { type: 'audio/webm' }), job.outName);
  },

  downloadAllZip: async () => {
    const done = get().jobs.filter((j) => j.status === 'done' && j.webm);
    if (!done.length) return;
    const zip = new JSZip();
    for (const job of done) zip.file(job.outName, job.webm as Uint8Array);
    const blob = await zip.generateAsync({
      type: 'blob',
      compression: 'STORE', // Opus is already compressed; STORE avoids wasted CPU.
    });
    triggerDownload(blob, 'audio_webm.zip');
  },
}));
