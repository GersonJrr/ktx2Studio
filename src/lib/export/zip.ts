/**
 * Production export.
 *
 * Bundles a runtime-ready package: the rewritten atlas(es) pointing at .ktx2,
 * the KTX2 textures, the untouched skeleton, optional PNG fallbacks, four
 * human-readable reports, and a machine-readable metadata.json.
 *
 * Runtime files (atlas, textures, skeleton) sit at the archive root so their
 * relative references resolve exactly as the original project did.
 */
import JSZip from 'jszip';
import type {
  DeviceCapabilities,
  EncodeSettings,
  PageConversion,
  PerfEstimate,
  ValidationIssue,
} from '@/types';
import { codecLabel } from '@/lib/ktx2/presets';
import { formatBytes, formatPercent, formatRatio, replaceExtension } from '@/lib/format';

export interface ExportInput {
  projectName: string;
  settings: EncodeSettings;
  encoderActive: boolean;
  rewrittenAtlases: { fileName: string; text: string }[];
  pages: PageConversion[];
  skeleton: { name: string; bytes: ArrayBuffer } | null;
  /** Original atlas texts, included verbatim for traceability. */
  originalAtlases: { fileName: string; text: string }[];
  perf: PerfEstimate;
  caps: DeviceCapabilities | null;
  issues: ValidationIssue[];
  durationMs: number;
  qualityThreshold: number;
  /** When false, the archive contains only the runtime Spine files (lean export). */
  includeReports: boolean;
}

function totalOriginal(pages: PageConversion[]): number {
  return pages.reduce((s, p) => s + p.originalSize, 0);
}
function totalKtx2(pages: PageConversion[]): number {
  return pages.reduce((s, p) => s + p.ktx2Size, 0);
}

function row(cells: (string | number)[]): string {
  return `| ${cells.join(' | ')} |`;
}

function conversionReport(input: ExportInput): string {
  const { pages, settings, encoderActive } = input;
  const lines: string[] = [];
  lines.push('# Conversion Report');
  lines.push('');
  lines.push(`Project: **${input.projectName}**`);
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push(`Duration: ${(input.durationMs / 1000).toFixed(2)} s`);
  lines.push(`Encoder: **${encoderActive ? 'Basis Universal (real GPU compression)' : 'Uncompressed RGBA8 KTX2 (lossless fallback)'}**`);
  lines.push(`Codec: ${codecLabel(settings)} · color space ${settings.colorSpace.toUpperCase()} · mipmaps ${settings.mipmaps ? 'on' : 'off'}`);
  lines.push('');
  lines.push('> The Spine project (bones, meshes, weights, animations, skins, slots,');
  lines.push('> attachments) is preserved exactly. Atlas page references were repointed');
  lines.push('> to .ktx2.');
  if (settings.maxSize > 0) {
    lines.push('>');
    lines.push(`> Downscale budget active (≤ ${settings.maxSize}px longest edge): page`);
    lines.push('> `size:`/`bounds:`/`offsets:` were rescaled to match the smaller textures');
    lines.push('> (region UVs are preserved). Mip filter forced where mipmaps were generated.');
  }
  lines.push('');
  lines.push(row(['Page', 'Size', 'Mode', 'Original', 'KTX2', 'Ratio']));
  lines.push(row(['---', '---', '---', '---', '---', '---']));
  for (const p of pages) {
    lines.push(
      row([
        p.ktx2Name,
        `${p.width}×${p.height}`,
        p.mode,
        formatBytes(p.originalSize),
        formatBytes(p.ktx2Size),
        formatRatio(p.originalSize / p.ktx2Size),
      ]),
    );
  }
  lines.push('');
  lines.push(`Total original textures: ${formatBytes(totalOriginal(pages))}`);
  lines.push(`Total KTX2 textures: ${formatBytes(totalKtx2(pages))}`);
  return lines.join('\n');
}

function qualityReport(input: ExportInput): string {
  const { pages, qualityThreshold } = input;
  const lines: string[] = [];
  lines.push('# Quality Report');
  lines.push('');
  lines.push(`Quality floor: **${qualityThreshold}%** — pages below this are flagged.`);
  lines.push('');
  lines.push(row(['Page', 'Quality', 'SSIM', 'PSNR (dB)', 'Alpha', 'Edges', 'Gradients', 'Artifacts', 'Max Δ']));
  lines.push(row(['---', '---', '---', '---', '---', '---', '---', '---', '---']));
  for (const p of pages) {
    const m = p.metrics;
    if (!m) {
      lines.push(row([p.ktx2Name, 'n/a', '-', '-', '-', '-', '-', '-', '-']));
      continue;
    }
    const flag = m.qualityPercent < qualityThreshold ? ' ⚠️' : '';
    lines.push(
      row([
        p.ktx2Name + flag,
        formatPercent(m.qualityPercent, 1),
        m.ssim.toFixed(4),
        m.psnr.toFixed(2),
        formatPercent(m.alphaPrecision, 1),
        formatPercent(m.edgePreservation, 1),
        formatPercent(m.gradientPreservation, 1),
        formatPercent(m.artifactScore, 2),
        m.maxDelta.toFixed(0),
      ]),
    );
  }
  lines.push('');
  if (input.pages.some((p) => p.fallback)) {
    lines.push('> Note: pages were written as lossless uncompressed KTX2 (no encoder');
    lines.push('> installed), so quality is ~100% by definition. Install the Basis');
    lines.push('> encoder (see basis/README.md) to measure real lossy codec quality.');
  } else if (input.pages.some((p) => p.metrics && !p.decodedAvailable)) {
    lines.push('> Note: some pages were compressed but could not be decoded back');
    lines.push('> (transcoder missing), so their metrics may be incomplete.');
  }
  return lines.join('\n');
}

function memoryReport(input: ExportInput): string {
  const { perf, pages } = input;
  const lines: string[] = [];
  lines.push('# Memory Report');
  lines.push('');
  lines.push(row(['Metric', 'Original (RGBA8)', 'KTX2 (estimated)', 'Saved']));
  lines.push(row(['---', '---', '---', '---']));
  lines.push(
    row([
      'GPU / VRAM',
      formatBytes(perf.gpuMemoryOriginal),
      formatBytes(perf.gpuMemoryKtx2),
      `${formatBytes(perf.gpuMemorySaved)} (${formatPercent((perf.gpuMemorySaved / Math.max(1, perf.gpuMemoryOriginal)) * 100)})`,
    ]),
  );
  lines.push(row(['System RAM', formatBytes(perf.gpuMemoryOriginal), formatBytes(perf.gpuMemoryKtx2), formatBytes(perf.ramSaved)]));
  lines.push('');
  lines.push('## Per page (GPU footprint)');
  lines.push('');
  lines.push(row(['Page', 'Original', 'KTX2 (est.)']));
  lines.push(row(['---', '---', '---']));
  for (const p of pages) {
    lines.push(row([p.ktx2Name, formatBytes(p.gpuBytesOriginal), formatBytes(p.gpuBytesKtx2)]));
  }
  return lines.join('\n');
}

function compressionReport(input: ExportInput): string {
  const { perf, settings, caps } = input;
  const lines: string[] = [];
  lines.push('# Compression Report');
  lines.push('');
  lines.push('## Settings');
  lines.push('```json');
  lines.push(JSON.stringify(settings, null, 2));
  lines.push('```');
  lines.push('');
  lines.push('## Download size (estimated for codec)');
  lines.push(row(['Metric', 'Value']));
  lines.push(row(['---', '---']));
  lines.push(row(['Original download', formatBytes(perf.originalDownload)]));
  lines.push(row(['Converted download', formatBytes(perf.convertedDownload)]));
  lines.push(row(['Compression ratio', formatRatio(perf.originalDownload / Math.max(1, perf.convertedDownload))]));
  lines.push(row(['Load speedup', formatPercent(perf.loadSpeedupPercent)]));
  lines.push(row(['Est. FPS gain', formatPercent(perf.fpsGainPercent)]));
  lines.push(row(['Mobile score', `${perf.mobileScore}/100`]));
  lines.push(row(['Desktop score', `${perf.desktopScore}/100`]));
  lines.push('');
  lines.push('## Device targets');
  lines.push(row(['Target', 'Optimal', 'Reachable', 'Note']));
  lines.push(row(['---', '---', '---', '---']));
  for (const t of perf.targets) {
    lines.push(row([t.target, t.recommendedCodec, t.supported ? 'yes' : 'no', t.note]));
  }
  if (caps) {
    lines.push('');
    lines.push('## This machine');
    lines.push(`- Renderer: ${caps.renderer}`);
    lines.push(`- WebGL2: ${caps.webgl2} · WebGPU: ${caps.webgpu}`);
    lines.push(`- ASTC: ${caps.astc} · ETC2: ${caps.etc2} · BC7: ${caps.bc7} · S3TC: ${caps.s3tc} · PVRTC: ${caps.pvrtc}`);
    lines.push(`- Max texture size: ${caps.maxTextureSize}`);
  }
  return lines.join('\n');
}

function metadata(input: ExportInput): string {
  const { pages, perf, settings, caps } = input;
  return JSON.stringify(
    {
      generator: 'Spine KTX2 Studio 1.0',
      generatedAt: new Date().toISOString(),
      project: input.projectName,
      encoder: input.encoderActive ? 'basis-universal' : 'uncompressed-ktx2',
      settings,
      summary: {
        pages: pages.length,
        originalTextureBytes: totalOriginal(pages),
        ktx2TextureBytes: totalKtx2(pages),
        estimatedDownloadOriginal: perf.originalDownload,
        estimatedDownloadConverted: perf.convertedDownload,
        gpuMemoryOriginal: perf.gpuMemoryOriginal,
        gpuMemoryKtx2: perf.gpuMemoryKtx2,
        gpuMemorySaved: perf.gpuMemorySaved,
      },
      pages: pages.map((p) => ({
        page: p.pageName,
        ktx2: p.ktx2Name,
        width: p.width,
        height: p.height,
        mode: p.mode,
        originalSize: p.originalSize,
        ktx2Size: p.ktx2Size,
        metrics: p.metrics
          ? {
              ssim: p.metrics.ssim,
              psnr: p.metrics.psnr,
              qualityPercent: p.metrics.qualityPercent,
              alphaPrecision: p.metrics.alphaPrecision,
              edgePreservation: p.metrics.edgePreservation,
              gradientPreservation: p.metrics.gradientPreservation,
              artifactScore: p.metrics.artifactScore,
            }
          : null,
      })),
      capabilities: caps,
      validation: input.issues.map((i) => ({ severity: i.severity, code: i.code, title: i.title })),
    },
    null,
    2,
  );
}

const README = `Spine KTX2 Studio — export package
====================================

Runtime files (atlas, .ktx2 textures, skeleton) are at the archive root, so the
relative references inside the atlas resolve exactly as before. Drop them into
your project in place of the originals.

If a /fallback folder is present, it contains PNG copies for browsers/devices
without KTX2 support — wire them up via your loader's format detection.

Reports live in /reports. metadata.json describes the exact conversion settings.
`;

export async function buildExportZip(input: ExportInput): Promise<Blob> {
  const zip = new JSZip();

  // Rewritten atlas(es) at root.
  for (const a of input.rewrittenAtlases) {
    zip.file(a.fileName, a.text);
  }

  // KTX2 textures (preserve any relative path embedded in the page name).
  for (const p of input.pages) {
    zip.file(p.ktx2Name, p.ktx2);
    if (p.fallbackPng) {
      zip.file(`fallback/${replaceExtension(p.ktx2Name, 'png')}`, p.fallbackPng);
    }
  }

  // Untouched skeleton.
  if (input.skeleton) {
    zip.file(input.skeleton.name, input.skeleton.bytes);
  }

  // Everything below is supplementary — included only on request. By default the
  // archive holds just the runtime Spine files: atlas + skeleton + KTX2 textures
  // (+ PNG fallbacks if generated).
  if (input.includeReports) {
    const orig = zip.folder('original');
    for (const a of input.originalAtlases) {
      orig?.file(a.fileName, a.text);
    }
    const reports = zip.folder('reports');
    reports?.file('conversion-report.md', conversionReport(input));
    reports?.file('quality-report.md', qualityReport(input));
    reports?.file('memory-report.md', memoryReport(input));
    reports?.file('compression-report.md', compressionReport(input));
    zip.file('metadata.json', metadata(input));
    zip.file('README.txt', README);
  }

  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}
