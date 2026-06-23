import { create } from 'zustand';
import type {
  ConversionResult,
  DeviceCapabilities,
  EncodeSettings,
  LogEntry,
  LogLevel,
  PageConversion,
  PerfEstimate,
  PresetId,
  SpineProject,
  ValidationIssue,
} from '@/types';
import { buildProject, classifyFile, isSpriteSheetJson } from '@/lib/spine/atlas';
import { legacyRuntimeFor } from '@/lib/spine/legacyRuntime';
import { validateProject } from '@/lib/spine/validate';
import { rewriteAll, type PageTransform } from '@/lib/spine/rewrite';
import { DEFAULT_SETTINGS, settingsForPreset } from '@/lib/ktx2/presets';
import { detectCapabilities } from '@/lib/device/capabilities';
import { estimatePerformance } from '@/lib/perf/estimate';
import { buildExportZip, type ExportInput } from '@/lib/export/zip';
import { extensionOf, replaceExtension, uid } from '@/lib/format';
import { mimeForExt } from '@/lib/image/decode';
import { checkHealth, type ServerHealth } from '@/lib/ktx2/nativeCli';
import type { LoadedFile } from '@/types';
import ConvertWorker from '@/workers/convert.worker?worker';
import type { ConvertRequest, ConvertResponse } from '@/workers/protocol';

export type CenterView = 'viewer' | 'atlas' | 'compare' | 'report';
export type ConvertStatus = 'idle' | 'running' | 'done' | 'error';

export interface ViewerControls {
  playing: boolean;
  speed: number;
  animation: string | null;
  skin: string | null;
  zoom: number;
  offsetX: number;
  offsetY: number;
  rotation: number;
  bgColor: string;
  showGrid: boolean;
  pixelPerfect: boolean;
  wireframe: boolean;
  showBounds: boolean;
}

export interface SkeletonSource {
  fileId: string;
  name: string;
  binary: boolean;
  bytes: ArrayBuffer;
  text?: string;
}

interface StudioState {
  // project
  files: LoadedFile[];
  project: SpineProject | null;
  skeletonSource: SkeletonSource | null;
  issues: ValidationIssue[];
  capabilities: DeviceCapabilities | null;
  /** Health of the local KTX sidecar / native `ktx` binary. null = not yet checked. */
  serverHealth: ServerHealth | null;

  // settings
  preset: PresetId;
  settings: EncodeSettings;
  generateFallback: boolean;
  includeReports: boolean;
  qualityThreshold: number;

  // conversion
  status: ConvertStatus;
  progress: { pageName: string; stage: string; index: number; total: number } | null;
  pages: PageConversion[];
  conversion: ConversionResult | null;
  perf: PerfEstimate | null;
  encoderActive: boolean;

  // ui
  centerView: CenterView;
  comparePage: number;
  controls: ViewerControls;
  logs: LogEntry[];
  busy: boolean;

  // actions
  init: () => void;
  checkServer: () => Promise<void>;
  log: (level: LogLevel, message: string) => void;
  clearLogs: () => void;
  addFiles: (files: File[]) => Promise<void>;
  clearProject: () => void;
  setPreset: (preset: PresetId) => void;
  updateSettings: (patch: Partial<EncodeSettings>) => void;
  setGenerateFallback: (v: boolean) => void;
  setIncludeReports: (v: boolean) => void;
  setQualityThreshold: (v: number) => void;
  setCenterView: (v: CenterView) => void;
  setComparePage: (i: number) => void;
  setControls: (patch: Partial<ViewerControls>) => void;
  convert: () => Promise<void>;
  exportZip: () => Promise<void>;
}

const DEFAULT_CONTROLS: ViewerControls = {
  playing: true,
  speed: 1,
  animation: null,
  skin: null,
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  rotation: 0,
  bgColor: '#10141c',
  showGrid: true,
  pixelPerfect: false,
  wireframe: false,
  showBounds: false,
};

async function fileToLoaded(file: File) {
  const ext = extensionOf(file.name);
  let kind = classifyFile(file.name);
  const bytes = await file.arrayBuffer();
  const isText = kind === 'atlas' || kind === 'skeleton-json';
  const text = isText ? new TextDecoder().decode(bytes) : undefined;
  // A .json may be a Spine skeleton OR a TexturePacker/Pixi sprite sheet —
  // distinguish by content so the sheet acts as its own atlas, not a skeleton.
  if (kind === 'skeleton-json' && text && isSpriteSheetJson(text)) kind = 'spritesheet-json';
  return { id: uid('file'), name: file.name, ext, kind, size: file.size, bytes, text };
}

export const useStudio = create<StudioState>((set, get) => ({
  files: [],
  project: null,
  skeletonSource: null,
  issues: [],
  capabilities: null,
  serverHealth: null,

  preset: 'ultra',
  settings: { ...DEFAULT_SETTINGS.ultra },
  generateFallback: true,
  includeReports: false,
  qualityThreshold: 98,

  status: 'idle',
  progress: null,
  pages: [],
  conversion: null,
  perf: null,
  encoderActive: false,

  centerView: 'viewer',
  comparePage: 0,
  controls: { ...DEFAULT_CONTROLS },
  logs: [],
  busy: false,

  init: () => {
    if (get().capabilities) return;
    try {
      const caps = detectCapabilities();
      set({ capabilities: caps });
      get().log('info', `GPU: ${caps.renderer} · WebGL2 ${caps.webgl2 ? '✓' : '✗'} · WebGPU ${caps.webgpu ? '✓' : '✗'}`);
      get().log(
        'info',
        `Compressed formats — ASTC ${caps.astc ? '✓' : '✗'} · ETC2 ${caps.etc2 ? '✓' : '✗'} · BC7 ${caps.bc7 ? '✓' : '✗'} · S3TC ${caps.s3tc ? '✓' : '✗'} · PVRTC ${caps.pvrtc ? '✓' : '✗'}`,
      );
    } catch (e) {
      get().log('warn', `Capability detection failed: ${(e as Error).message}`);
    }
    get().log('info', 'Ready. Drop a Spine export (.atlas + .json/.skel + .png/.webp) to begin.');
    void get().checkServer();
  },

  checkServer: async () => {
    const h = await checkHealth();
    set({ serverHealth: h });
    if (h.ok) {
      get().log('success', `KTX-Software detected — ${h.version ?? 'ktx'} (${h.path ?? 'ktx'}).`);
    } else {
      get().log(
        'warn',
        `KTX server offline — run \`npm run server\` and install KTX-Software. Convert is disabled. (${h.error ?? 'unreachable'})`,
      );
    }
  },

  log: (level, message) =>
    set((s) => ({
      logs: [...s.logs.slice(-499), { id: uid('log'), ts: Date.now(), level, message }],
    })),

  clearLogs: () => set({ logs: [] }),

  addFiles: async (files) => {
    if (files.length === 0) return;
    set({ busy: true });
    try {
      const loaded = await Promise.all(files.map(fileToLoaded));
      // Merge with the existing set so successive drops accumulate; a new file
      // with the same name replaces the older one.
      const byName = new Map<string, LoadedFile>();
      for (const f of get().files) byName.set(f.name.toLowerCase(), f);
      for (const f of loaded) byName.set(f.name.toLowerCase(), f);
      const all = [...byName.values()];

      const skelFile =
        all.find((f) => f.kind === 'skeleton-binary') ?? all.find((f) => f.kind === 'skeleton-json') ?? null;
      const projectName =
        skelFile?.name.replace(/\.[^.]+$/, '') ??
        all.find((f) => f.kind === 'atlas')?.name?.replace(/\.[^.]+$/, '') ??
        all.find((f) => f.kind === 'spritesheet-json')?.name?.replace(/\.[^.]+$/, '') ??
        'Project';

      const { project, warnings } = buildProject(all, projectName);
      const issues = validateProject(project);

      const skeletonSource: SkeletonSource | null = skelFile
        ? { fileId: skelFile.id, name: skelFile.name, binary: skelFile.kind === 'skeleton-binary', bytes: skelFile.bytes, text: skelFile.text }
        : null;

      set({
        files: all,
        project,
        skeletonSource,
        issues,
        status: 'idle',
        pages: [],
        conversion: null,
        perf: null,
        controls: {
          ...DEFAULT_CONTROLS,
          animation: project.skeleton?.animations[0]?.name ?? null,
          skin: project.skeleton?.skins.find((s) => s !== 'default') ?? project.skeleton?.skins[0] ?? null,
        },
      });

      get().log('success', `Loaded "${project.name}": ${project.atlases.length} atlas, ${project.images.length} image(s).`);
      for (const w of warnings) get().log('warn', w);
      const sk = project.skeleton;
      if (sk && (sk.readable || sk.animations.length > 0)) {
        const rt = legacyRuntimeFor(sk.version);
        get().log(
          'info',
          `Skeleton v${sk.version}${rt ? ` (rendered via Spine ${rt} runtime)` : ''}: ${sk.boneCount} bones, ${sk.slotCount} slots, ${sk.meshCount} meshes, ${sk.animations.length} anim, ${sk.skinCount} skins.`,
        );
      }
      const errs = issues.filter((i) => i.severity === 'error').length;
      const warns = issues.filter((i) => i.severity === 'warning').length;
      if (errs || warns) get().log(warns && !errs ? 'warn' : errs ? 'error' : 'info', `Validation: ${errs} error(s), ${warns} warning(s).`);
      else get().log('success', 'Validation passed with no errors.');
    } catch (e) {
      get().log('error', `Failed to load files: ${(e as Error).message}`);
    } finally {
      set({ busy: false });
    }
  },

  clearProject: () =>
    set({
      files: [],
      project: null,
      skeletonSource: null,
      issues: [],
      pages: [],
      conversion: null,
      perf: null,
      status: 'idle',
      progress: null,
      controls: { ...DEFAULT_CONTROLS },
    }),

  setPreset: (preset) => {
    const next = settingsForPreset(preset, get().settings);
    set({ preset, settings: next });
    get().log('info', `Preset → ${preset}.`);
  },

  updateSettings: (patch) =>
    set((s) => ({ settings: { ...s.settings, ...patch, preset: 'custom' }, preset: 'custom' })),

  setGenerateFallback: (v) => set({ generateFallback: v }),
  setIncludeReports: (v) => set({ includeReports: v }),
  setQualityThreshold: (v) => set({ qualityThreshold: v }),
  setCenterView: (v) => set({ centerView: v }),
  setComparePage: (i) => set({ comparePage: i }),
  setControls: (patch) => set((s) => ({ controls: { ...s.controls, ...patch } })),

  convert: async () => {
    const { project, settings } = get();
    if (!project) {
      get().log('error', 'Nothing to convert — load a project first.');
      return;
    }
    // Re-check the sidecar right before converting so a freshly started server
    // is picked up without a reload.
    if (!get().serverHealth?.ok) await get().checkServer();
    if (!get().serverHealth?.ok) {
      get().log(
        'error',
        'KTX server unavailable — start it with `npm run server` and install KTX-Software (see server/README.md).',
      );
      return;
    }
    const blockingErrors = get().issues.filter(
      (i) => i.severity === 'error' && i.code === 'MISSING_TEXTURE',
    );
    if (blockingErrors.length > 0) {
      get().log('error', `Cannot convert: ${blockingErrors.length} page(s) missing a texture file.`);
    }

    // Build per-page work list across all atlases.
    const inputs: ConvertRequest['pages'] = [];
    for (const atlas of project.atlases) {
      for (const page of atlas.pages) {
        const img = project.images.find((i) => i.id === page.resolvedFileId);
        if (!img) continue;
        inputs.push({
          pageName: page.name,
          ktx2Name: replaceExtension(page.name, 'ktx2'),
          bytes: img.bytes,
          mime: mimeForExt(img.ext),
          declaredWidth: page.width,
          declaredHeight: page.height,
          makeFallbackPng: get().generateFallback,
        });
      }
    }
    if (inputs.length === 0) {
      get().log('error', 'No resolvable atlas pages to convert.');
      return;
    }

    // HD guard. When the atlas asks for mipmapped minification (a "MipMap*" min
    // filter — typical of art authored at 2× and displayed downscaled), the KTX2
    // must carry mip levels or the runtime silently falls back to bilinear on
    // level 0: downscaled symbols then alias/shimmer and read as "crunchy". The
    // Basis encoder only emits mips when settings.mipmaps is on, and the lossless
    // (no-encoder) fallback never writes them at all.
    const mipPages = project.atlases.flatMap((a) =>
      a.pages.filter((p) => p.minFilter.startsWith('MipMap')).map((p) => p.name),
    );
    if (mipPages.length > 0 && !settings.mipmaps) {
      get().log(
        'warn',
        `Atlas requests mipmapped minification (${mipPages.join(', ')}) but mipmaps are OFF — ` +
          'downscaled symbols will alias and lose HD crispness. Enable mipmaps in Custom ' +
          '(keep UASTC) or use the Balanced preset.',
      );
    }

    set({ status: 'running', pages: [], perf: null, conversion: null, progress: null, busy: true });
    get().log('info', `Converting ${inputs.length} page(s) with ${settings.codec.toUpperCase()}…`);
    if (settings.maxSize > 0) {
      get().log(
        'info',
        `Downscale budget: longest edge capped at ${settings.maxSize}px (atlas size/bounds rescaled to match)` +
          (settings.mipmaps ? ', mip filter forced to MipMapLinearLinear.' : '.'),
      );
    }
    const startedAt = Date.now();

    if (settings.codec === 'uastc' && settings.qualityLevel >= 3) {
      get().log('warn', `UASTC encoder effort is high (${['Fastest', 'Fast', 'Default', 'Slow', 'Very slow'][settings.qualityLevel]}) — large pages can take a while. Lower it if it stalls.`);
    }

    const worker = new ConvertWorker();
    const jobId = uid('job');
    const collected: PageConversion[] = [];

    // Stall watchdog: a slow encode is not a freeze, but reassure the user.
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const clearWatchdog = () => {
      if (watchdog) clearTimeout(watchdog);
      watchdog = undefined;
    };
    const armWatchdog = () => {
      clearWatchdog();
      watchdog = setTimeout(() => {
        get().log('info', 'Still encoding… (a slow codec/effort on large pages, not frozen). Lower "Encoder effort" or use Balanced/Performance if needed.');
      }, 40000);
    };

    await new Promise<void>((resolve) => {
      worker.onmessage = (ev: MessageEvent<ConvertResponse>) => {
        const msg = ev.data;
        if (msg.jobId !== jobId) return;
        if (msg.type === 'progress') {
          armWatchdog();
          set({ progress: { pageName: msg.pageName, stage: msg.stage, index: msg.index, total: msg.total } });
        } else if (msg.type === 'page') {
          armWatchdog();
          const w = msg.page;
          const page: PageConversion = {
            pageName: w.pageName,
            ktx2Name: w.ktx2Name,
            sourceWidth: w.sourceWidth,
            sourceHeight: w.sourceHeight,
            width: w.width,
            height: w.height,
            paddedWidth: w.paddedWidth,
            paddedHeight: w.paddedHeight,
            originalSize: w.originalSize,
            ktx2Size: w.ktx2Size,
            gpuBytesOriginal: w.gpuBytesOriginal,
            gpuBytesKtx2: w.gpuBytesKtx2,
            mode: w.mode,
            fallback: w.fallback,
            decodedAvailable: w.decodedAvailable,
            dimensionMismatch: w.dimensionMismatch,
            ktx2: w.ktx2,
            originalRgba: w.originalRgba,
            convertedRgba: w.convertedRgba,
            fallbackPng: w.fallbackPng,
            metrics: w.metrics,
          };
          collected.push(page);
          set({ pages: [...collected] });
          const q = w.metrics.qualityPercent;
          const lvl = q < get().qualityThreshold ? 'warn' : 'success';
          get().log(
            lvl,
            `✓ ${w.ktx2Name} — ${w.mode}${w.fallback ? ' (lossless)' : ''} · ${(w.metrics.ssim).toFixed(3)} SSIM · ${w.metrics.psnr.toFixed(1)} dB · ${q.toFixed(1)}% quality`,
          );
          if (w.dimensionMismatch)
            get().log('warn', `⚠ ${w.pageName}: decoded size differs from atlas-declared page size.`);
        } else if (msg.type === 'page-error') {
          get().log('error', `✗ ${msg.pageName}: ${msg.message}`);
        } else if (msg.type === 'done') {
          clearWatchdog();
          set({ encoderActive: msg.encoderActive });
          worker.terminate();
          resolve();
        } else if (msg.type === 'error') {
          clearWatchdog();
          get().log('error', `Conversion error: ${msg.message}`);
          set({ status: 'error', busy: false });
          worker.terminate();
          resolve();
        }
      };
      const req: ConvertRequest = { type: 'convert', jobId, settings, pages: inputs };
      worker.postMessage(req);
      armWatchdog();
    });

    if (get().status === 'error') return;

    if (collected.length === 0) {
      set({ status: 'idle', busy: false, progress: null });
      get().log('error', 'No pages were converted — every page failed to decode/encode. See the errors above.');
      return;
    }

    const finishedAt = Date.now();
    // Per-page atlas transform: rewrite `size:` to the encoded (padded) dims, and
    // rescale region coordinates when the page was downscaled (scale != 1). Pages
    // that were neither downscaled nor padded need no entry.
    const transforms = new Map<string, PageTransform>();
    for (const p of collected) {
      const scaleX = p.sourceWidth > 0 ? p.width / p.sourceWidth : 1;
      const scaleY = p.sourceHeight > 0 ? p.height / p.sourceHeight : 1;
      const downscaled = p.width !== p.sourceWidth || p.height !== p.sourceHeight;
      const padded = p.paddedWidth !== p.width || p.paddedHeight !== p.height;
      if (downscaled || padded) {
        transforms.set(p.pageName, { width: p.paddedWidth, height: p.paddedHeight, scaleX, scaleY });
      }
    }
    const rewritten = rewriteAll(project.atlases, transforms, { mipmapFilter: settings.mipmaps });
    const perf = estimatePerformance(
      collected.map((p) => ({
        width: p.width,
        height: p.height,
        sourceWidth: p.sourceWidth,
        sourceHeight: p.sourceHeight,
        originalSize: p.originalSize,
      })),
      settings,
      get().capabilities,
    );
    const conversion: ConversionResult = {
      pages: collected,
      rewrittenAtlases: rewritten.map((r) => ({ fileName: r.fileName, text: r.text })),
      startedAt,
      finishedAt,
      settings,
    };
    set({ status: 'done', conversion, perf, busy: false, progress: null, comparePage: 0, centerView: 'compare' });

    const below = collected.filter((p) => p.metrics.qualityPercent < get().qualityThreshold);
    get().log('success', `Conversion finished in ${((finishedAt - startedAt) / 1000).toFixed(2)}s.`);
    if (below.length > 0)
      get().log('warn', `${below.length} page(s) below the ${get().qualityThreshold}% quality floor.`);
  },

  exportZip: async () => {
    const { project, conversion, perf, settings, capabilities, issues, encoderActive, qualityThreshold, skeletonSource, includeReports } = get();
    if (!project || !conversion || !perf) {
      get().log('error', 'Run a conversion before exporting.');
      return;
    }
    set({ busy: true });
    get().log('info', 'Building export package…');
    try {
      const skeleton: ExportInput['skeleton'] = skeletonSource
        ? { name: skeletonSource.name, bytes: skeletonSource.bytes }
        : null;

      const input: ExportInput = {
        projectName: project.name,
        settings,
        encoderActive,
        rewrittenAtlases: conversion.rewrittenAtlases,
        pages: conversion.pages,
        skeleton,
        originalAtlases: project.atlases.map((a) => ({ fileName: a.fileName, text: a.rawText })),
        perf,
        caps: capabilities,
        issues,
        durationMs: conversion.finishedAt - conversion.startedAt,
        qualityThreshold,
        includeReports,
      };
      const blob = await buildExportZip(input);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.name.replace(/\s+/g, '_')}_ktx2.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      get().log('success', `Exported ${a.download} (${(blob.size / 1024 / 1024).toFixed(2)} MB).`);
    } catch (e) {
      get().log('error', `Export failed: ${(e as Error).message}`);
    } finally {
      set({ busy: false });
    }
  },
}));
