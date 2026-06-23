import { Cpu, Gauge, Smartphone, Monitor, Check, X, ShieldCheck } from 'lucide-react';
import { useStudio } from '@/state/store';
import { Stat, Bar, Badge } from '@/components/ui';
import { formatBytes, formatPercent, formatRatio } from '@/lib/format';
import { codecLabel } from '@/lib/ktx2/presets';
import type { DeviceCapabilities } from '@/types';

function YesNo({ on }: { on: boolean }) {
  return on ? <Check className="h-3.5 w-3.5 text-ok" /> : <X className="h-3.5 w-3.5 text-bad" />;
}

function CapGrid({ caps }: { caps: DeviceCapabilities }) {
  const items: { label: string; on: boolean }[] = [
    { label: 'WebGL 1', on: caps.webgl1 },
    { label: 'WebGL 2', on: caps.webgl2 },
    { label: 'WebGPU', on: caps.webgpu },
    { label: 'ASTC', on: caps.astc },
    { label: 'ETC2', on: caps.etc2 },
    { label: 'ETC1', on: caps.etc1 },
    { label: 'BC7 (BPTC)', on: caps.bc7 },
    { label: 'S3TC (DXT)', on: caps.s3tc },
    { label: 'PVRTC', on: caps.pvrtc },
    { label: 'Basis transcode', on: caps.basis },
  ];
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 sm:grid-cols-3 lg:grid-cols-5">
      {items.map((i) => (
        <div key={i.label} className="flex items-center justify-between rounded border border-line bg-ink-850 px-2 py-1">
          <span className="text-[11px] text-fg-soft">{i.label}</span>
          <YesNo on={i.on} />
        </div>
      ))}
    </div>
  );
}

export default function ReportView() {
  const perf = useStudio((s) => s.perf);
  const caps = useStudio((s) => s.capabilities);
  const settings = useStudio((s) => s.settings);
  const pages = useStudio((s) => s.pages);

  if (!perf) {
    return <div className="flex h-full items-center justify-center text-sm text-fg-dim">Run a conversion to generate the report.</div>;
  }

  const totalKtx2 = pages.reduce((s, p) => s + p.ktx2Size, 0);
  const totalOrig = pages.reduce((s, p) => s + p.originalSize, 0);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-5 p-5">
        {/* Performance overview */}
        <section>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg">
            <Gauge className="h-4 w-4 text-brand" /> Performance Analysis
            <Badge tone="brand">{codecLabel(settings)}</Badge>
          </h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Download original" value={formatBytes(perf.originalDownload)} tone="brand" />
            <Stat label="Download converted" value={formatBytes(perf.convertedDownload)} tone="ok" sub="estimated for codec" />
            <Stat label="Compression ratio" value={formatRatio(perf.originalDownload / Math.max(1, perf.convertedDownload))} tone="accent" />
            <Stat label="Actual KTX2 written" value={formatBytes(totalKtx2)} sub={`from ${formatBytes(totalOrig)}`} />
            <Stat label="GPU memory saved" value={formatBytes(perf.gpuMemorySaved)} tone="ok" sub={formatPercent((perf.gpuMemorySaved / Math.max(1, perf.gpuMemoryOriginal)) * 100)} />
            <Stat label="RAM saved" value={formatBytes(perf.ramSaved)} tone="ok" />
            <Stat label="Load speedup" value={formatPercent(perf.loadSpeedupPercent)} tone="ok" />
            <Stat label="Est. FPS gain" value={formatPercent(perf.fpsGainPercent)} tone="ok" />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-4">
            <div className="rounded-md border border-line bg-ink-850 p-3">
              <div className="mb-2 flex items-center gap-2 text-xs text-fg-soft">
                <Smartphone className="h-4 w-4 text-info" /> Mobile performance
              </div>
              <Bar pct={perf.mobileScore} tone={perf.mobileScore >= 70 ? 'ok' : 'warn'} />
              <div className="tabular mt-1 text-right text-[11px] text-fg-dim">{perf.mobileScore}/100</div>
            </div>
            <div className="rounded-md border border-line bg-ink-850 p-3">
              <div className="mb-2 flex items-center gap-2 text-xs text-fg-soft">
                <Monitor className="h-4 w-4 text-info" /> Desktop performance
              </div>
              <Bar pct={perf.desktopScore} tone="ok" />
              <div className="tabular mt-1 text-right text-[11px] text-fg-dim">{perf.desktopScore}/100</div>
            </div>
          </div>
        </section>

        {/* Device targets */}
        <section>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg">
            <ShieldCheck className="h-4 w-4 text-brand" /> Optimal compression per target
          </h2>
          <div className="overflow-hidden rounded-md border border-line">
            <table className="w-full text-[11.5px]">
              <thead className="bg-ink-850 text-fg-dim">
                <tr>
                  <th className="px-3 py-1.5 text-left font-medium">Target device</th>
                  <th className="px-3 py-1.5 text-left font-medium">Optimal format</th>
                  <th className="px-3 py-1.5 text-center font-medium">Reachable</th>
                  <th className="px-3 py-1.5 text-left font-medium">Notes</th>
                </tr>
              </thead>
              <tbody>
                {perf.targets.map((t) => (
                  <tr key={t.target} className="border-t border-line-soft">
                    <td className="px-3 py-1.5 text-fg">{t.target}</td>
                    <td className="px-3 py-1.5 text-fg-soft">{t.recommendedCodec}</td>
                    <td className="px-3 py-1.5 text-center">
                      <span className="inline-flex justify-center">
                        <YesNo on={t.supported} />
                      </span>
                    </td>
                    <td className="px-3 py-1.5 text-fg-dim">{t.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Device capabilities */}
        <section>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg">
            <Cpu className="h-4 w-4 text-brand" /> Device compatibility — this machine
          </h2>
          {caps ? (
            <div className="space-y-2">
              <div className="rounded-md border border-line bg-ink-850 px-3 py-2 text-[11px] text-fg-dim">
                <span className="text-fg-soft">{caps.renderer}</span> · {caps.vendor} · max texture{' '}
                <span className="tabular text-fg-soft">{caps.maxTextureSize}px</span>
                {caps.deviceMemoryGB ? ` · ~${caps.deviceMemoryGB} GB RAM` : ''} · {caps.hardwareConcurrency} threads
              </div>
              <CapGrid caps={caps} />
            </div>
          ) : (
            <div className="text-[11px] text-fg-dim">Capabilities unavailable.</div>
          )}
        </section>

        {/* Runtime support */}
        <section>
          <h2 className="mb-2 text-sm font-semibold text-fg">Runtime workflow support</h2>
          <div className="flex flex-wrap gap-2">
            {['WebGL1', 'WebGL2', 'WebGPU', 'PixiJS v7', 'PixiJS v8', 'Spine Runtime'].map((r) => (
              <Badge key={r} tone="ok">
                <Check className="h-3 w-3" /> {r}
              </Badge>
            ))}
          </div>
          <p className="mt-2 text-[11px] leading-snug text-fg-dim">
            KTX2 textures transcode to the native block format of each GPU at load time via Basis Universal, so a single
            export serves every target. Ship the PNG fallback for the rare browser without compressed-texture support.
          </p>
        </section>
      </div>
    </div>
  );
}
