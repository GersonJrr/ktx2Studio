import { useState } from 'react';
import clsx from 'clsx';
import { Terminal, AlertTriangle, MemoryStick, Package, Trash2, Loader2 } from 'lucide-react';
import { useStudio } from '@/state/store';
import { Stat, Bar, Badge } from '@/components/ui';
import { formatBytes, formatPercent, formatRatio } from '@/lib/format';
import type { LogLevel } from '@/types';

type Tab = 'logs' | 'warnings' | 'memory' | 'compression';

const LEVEL_COLOR: Record<LogLevel, string> = {
  info: 'text-fg-soft',
  success: 'text-ok',
  warn: 'text-warn',
  error: 'text-bad',
  debug: 'text-fg-dim',
};

function ts(t: number): string {
  const d = new Date(t);
  return d.toLocaleTimeString('en-US', { hour12: false });
}

export default function BottomPanel() {
  const [tab, setTab] = useState<Tab>('logs');
  const logs = useStudio((s) => s.logs);
  const issues = useStudio((s) => s.issues);
  const perf = useStudio((s) => s.perf);
  const pages = useStudio((s) => s.pages);
  const status = useStudio((s) => s.status);
  const progress = useStudio((s) => s.progress);
  const clearLogs = useStudio((s) => s.clearLogs);

  const warnings = issues.filter((i) => i.severity !== 'info');

  const tabs: { id: Tab; label: string; icon: typeof Terminal; badge?: number }[] = [
    { id: 'logs', label: 'Logs', icon: Terminal },
    { id: 'warnings', label: 'Warnings', icon: AlertTriangle, badge: warnings.length || undefined },
    { id: 'memory', label: 'Memory', icon: MemoryStick },
    { id: 'compression', label: 'Compression', icon: Package },
  ];

  return (
    <div className="flex h-52 shrink-0 flex-col border-t border-line bg-ink-900">
      {/* tab bar */}
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line px-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={clsx(
              'flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-colors',
              tab === t.id ? 'bg-ink-750 text-fg' : 'text-fg-dim hover:text-fg-soft',
            )}
          >
            <t.icon className="h-3.5 w-3.5" />
            {t.label}
            {t.badge ? <Badge tone="warn">{t.badge}</Badge> : null}
          </button>
        ))}

        {status === 'running' && progress && (
          <div className="ml-2 flex items-center gap-2 text-[11px] text-brand">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>
              {progress.stage} — {progress.pageName} ({progress.index + 1}/{progress.total})
            </span>
          </div>
        )}

        <div className="ml-auto flex items-center gap-1">
          {tab === 'logs' && (
            <button onClick={clearLogs} className="flex items-center gap-1 rounded px-2 py-1 text-[10px] text-fg-dim hover:text-fg">
              <Trash2 className="h-3 w-3" /> Clear
            </button>
          )}
        </div>
      </div>

      {/* content */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'logs' && (
          <div className="p-2 font-mono text-[11px] leading-relaxed">
            {logs.length === 0 && <div className="px-1 text-fg-dim">No log entries yet.</div>}
            {logs.map((l) => (
              <div key={l.id} className="flex gap-2">
                <span className="shrink-0 text-fg-dim">{ts(l.ts)}</span>
                <span className={clsx('whitespace-pre-wrap', LEVEL_COLOR[l.level])}>{l.message}</span>
              </div>
            ))}
          </div>
        )}

        {tab === 'warnings' && (
          <div className="p-2 text-[11px]">
            {warnings.length === 0 && <div className="px-1 text-fg-dim">No warnings or errors.</div>}
            {warnings.map((w) => (
              <div key={w.id} className="flex items-start gap-2 border-b border-line-soft py-1.5 last:border-0">
                <Badge tone={w.severity === 'error' ? 'bad' : 'warn'}>{w.code}</Badge>
                <div>
                  <span className="text-fg">{w.title}</span>
                  <span className="text-fg-dim"> — {w.detail}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'memory' && (
          <div className="p-3">
            {!perf ? (
              <div className="text-[11px] text-fg-dim">Run a conversion to estimate memory.</div>
            ) : (
              <div className="grid grid-cols-4 gap-2">
                <Stat label="VRAM original" value={formatBytes(perf.gpuMemoryOriginal)} tone="brand" />
                <Stat label="VRAM KTX2 (est.)" value={formatBytes(perf.gpuMemoryKtx2)} tone="ok" />
                <Stat
                  label="GPU saved"
                  value={formatBytes(perf.gpuMemorySaved)}
                  tone="ok"
                  sub={formatPercent((perf.gpuMemorySaved / Math.max(1, perf.gpuMemoryOriginal)) * 100)}
                />
                <Stat label="RAM saved (est.)" value={formatBytes(perf.ramSaved)} tone="ok" />
              </div>
            )}
          </div>
        )}

        {tab === 'compression' && (
          <div className="p-3">
            {!perf || pages.length === 0 ? (
              <div className="text-[11px] text-fg-dim">Run a conversion to see compression results.</div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-4 gap-2">
                  <Stat label="Download orig." value={formatBytes(perf.originalDownload)} tone="brand" />
                  <Stat label="Download KTX2 (est.)" value={formatBytes(perf.convertedDownload)} tone="ok" />
                  <Stat label="Ratio" value={formatRatio(perf.originalDownload / Math.max(1, perf.convertedDownload))} tone="accent" />
                  <Stat label="Load speedup" value={formatPercent(perf.loadSpeedupPercent)} tone="ok" />
                </div>
                <div className="overflow-hidden rounded-md border border-line">
                  <table className="w-full text-[11px]">
                    <thead className="bg-ink-850 text-fg-dim">
                      <tr>
                        <th className="px-2 py-1 text-left font-medium">Page</th>
                        <th className="px-2 py-1 text-right font-medium">Size</th>
                        <th className="px-2 py-1 text-left font-medium">Mode</th>
                        <th className="px-2 py-1 text-right font-medium">Original</th>
                        <th className="px-2 py-1 text-right font-medium">KTX2</th>
                        <th className="px-2 py-1 text-right font-medium">Ratio</th>
                      </tr>
                    </thead>
                    <tbody className="tabular">
                      {pages.map((p) => (
                        <tr key={p.pageName} className="border-t border-line-soft">
                          <td className="px-2 py-1 font-mono text-fg-soft">{p.ktx2Name}</td>
                          <td className="px-2 py-1 text-right text-fg-dim">
                            {p.width}×{p.height}
                          </td>
                          <td className="px-2 py-1">
                            <Badge tone={p.fallback ? 'warn' : 'ok'}>{p.mode}</Badge>
                          </td>
                          <td className="px-2 py-1 text-right text-fg-soft">{formatBytes(p.originalSize)}</td>
                          <td className="px-2 py-1 text-right text-fg-soft">{formatBytes(p.ktx2Size)}</td>
                          <td className="px-2 py-1 text-right text-brand">{formatRatio(p.originalSize / p.ktx2Size)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-fg-dim">Mobile</span>
                  <Bar pct={perf.mobileScore} tone={perf.mobileScore >= 70 ? 'ok' : 'warn'} />
                  <span className="tabular w-8 text-right text-[10px] text-fg-soft">{perf.mobileScore}</span>
                  <span className="ml-3 text-[10px] text-fg-dim">Desktop</span>
                  <Bar pct={perf.desktopScore} tone="ok" />
                  <span className="tabular w-8 text-right text-[10px] text-fg-soft">{perf.desktopScore}</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
