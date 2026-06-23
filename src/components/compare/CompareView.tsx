import { AlertTriangle, CheckCircle2, Flame } from 'lucide-react';
import { useStudio } from '@/state/store';
import RgbaCanvas from './RgbaCanvas';
import { Stat, Bar, Badge } from '@/components/ui';
import { formatPercent, formatRatio, formatBytes } from '@/lib/format';

const CHECKER =
  'repeating-conic-gradient(#2a2f3a 0% 25%, #1c2029 0% 50%) 50% / 18px 18px';

function Frame({ title, accent, children }: { title: string; accent: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-col">
      <div className="mb-1.5 flex items-center gap-2">
        <span className="h-2 w-2 rounded-full" style={{ background: accent }} />
        <span className="text-[11px] font-semibold uppercase tracking-wide text-fg-soft">{title}</span>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-md border border-line" style={{ background: CHECKER }}>
        {children}
      </div>
    </div>
  );
}

export default function CompareView() {
  const pages = useStudio((s) => s.pages);
  const idx = useStudio((s) => s.comparePage);
  const setComparePage = useStudio((s) => s.setComparePage);
  const threshold = useStudio((s) => s.qualityThreshold);

  if (pages.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-fg-dim">
        Run a conversion to compare textures.
      </div>
    );
  }

  const page = pages[Math.min(idx, pages.length - 1)];
  const m = page.metrics;
  const below = m.qualityPercent < threshold;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* header: page tabs + verdict */}
      <div className="flex shrink-0 items-center gap-2 border-b border-line bg-ink-850 px-3 py-2">
        <span className="text-[11px] text-fg-dim">Page</span>
        <div className="flex gap-1 overflow-x-auto">
          {pages.map((p, i) => (
            <button
              key={p.pageName}
              onClick={() => setComparePage(i)}
              className={[
                'rounded px-2 py-1 font-mono text-[11px] transition-colors',
                i === idx ? 'bg-brand/20 text-brand' : 'bg-ink-900 text-fg-dim hover:text-fg-soft',
              ].join(' ')}
            >
              {p.ktx2Name}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {page.fallback && <Badge tone="warn">lossless fallback</Badge>}
          {!page.decodedAvailable && !page.fallback && <Badge tone="warn">no transcoder</Badge>}
          {below ? (
            <span className="flex items-center gap-1 text-xs text-bad">
              <AlertTriangle className="h-4 w-4" /> Below {threshold}% quality
            </span>
          ) : (
            <span className="flex items-center gap-1 text-xs text-ok">
              <CheckCircle2 className="h-4 w-4" /> Passes quality gate
            </span>
          )}
        </div>
      </div>

      {/* three-up images */}
      <div className="grid min-h-0 flex-1 grid-cols-3 gap-3 p-3">
        <Frame title="Original" accent="#38bdf8">
          <RgbaCanvas rgba={page.originalRgba} width={page.width} height={page.height} />
        </Frame>
        <Frame title="Converted (KTX2)" accent="#f472b6">
          <RgbaCanvas rgba={page.convertedRgba} width={page.width} height={page.height} />
        </Frame>
        <Frame title="Difference Heatmap" accent="#fbbf24">
          <RgbaCanvas rgba={m.heatmap} width={m.heatmapWidth} height={m.heatmapHeight} />
          <div className="pointer-events-none absolute bottom-1 left-1 flex items-center gap-1 rounded bg-ink-950/70 px-1.5 py-0.5 text-[9px] text-fg-dim">
            <Flame className="h-3 w-3 text-warn" /> low → high Δ
          </div>
        </Frame>
      </div>

      {/* metrics */}
      <div className="shrink-0 space-y-2 border-t border-line bg-ink-900 p-3">
        <div className="grid grid-cols-6 gap-2">
          <Stat label="Quality" value={formatPercent(m.qualityPercent, 1)} tone={below ? 'bad' : 'ok'} />
          <Stat label="SSIM" value={m.ssim.toFixed(4)} tone={m.ssim >= 0.98 ? 'ok' : 'warn'} />
          <Stat label="PSNR" value={`${m.psnr.toFixed(1)} dB`} tone={m.psnr >= 40 ? 'ok' : 'warn'} />
          <Stat label="Compression" value={formatRatio(page.originalSize / page.ktx2Size)} tone="accent" />
          <Stat label="Max Δ" value={m.maxDelta.toFixed(0)} sub="per channel" />
          <Stat label="KTX2 size" value={formatBytes(page.ktx2Size)} sub={`${page.width}×${page.height}`} />
        </div>

        <div className="grid grid-cols-4 gap-x-6 gap-y-1.5 pt-1">
          {[
            { label: 'Alpha precision', v: m.alphaPrecision },
            { label: 'Gradient preservation', v: m.gradientPreservation },
            { label: 'Edge preservation', v: m.edgePreservation },
            { label: 'Artifact-free', v: 100 - m.artifactScore },
          ].map((row) => (
            <div key={row.label}>
              <div className="mb-1 flex items-center justify-between text-[10.5px]">
                <span className="text-fg-dim">{row.label}</span>
                <span className="tabular text-fg-soft">{formatPercent(row.v, 1)}</span>
              </div>
              <Bar pct={row.v} tone={row.v >= 98 ? 'ok' : row.v >= 90 ? 'warn' : 'bad'} />
            </div>
          ))}
        </div>

        {page.fallback && (
          <p className="rounded-md border border-warn/30 bg-warn/10 px-2.5 py-1.5 text-[10.5px] text-warn">
            Written as lossless uncompressed KTX2 (Basis encoder not installed), so metrics read ~100%. Install the
            encoder (see <span className="font-mono">basis/README.md</span>) to measure real lossy codec quality.
          </p>
        )}
      </div>
    </div>
  );
}
