import { useEffect, useMemo, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, Maximize2, Frame, Loader2 } from 'lucide-react';
import { useStudio } from '@/state/store';
import { Btn, Badge } from '@/components/ui';
import { decodeImageFile } from '@/lib/image/decodeFile';
import { clamp, formatBytes } from '@/lib/format';
import type { AtlasRegionInfo } from '@/types';

interface Decoded {
  rgba: ArrayBuffer;
  width: number;
  height: number;
}

/**
 * Skeleton-independent inspector: decodes each atlas page (PNG / WebP / KTX2)
 * and shows it with pan/zoom and an optional region overlay. This is how you
 * verify the converted KTX2 textures even when the live skeleton viewer can't
 * run (e.g. a Spine version the bundled runtime can't read).
 */
export default function AtlasView() {
  const project = useStudio((s) => s.project);
  const conversionPages = useStudio((s) => s.pages);

  const pages = useMemo(() => {
    if (!project) return [] as { name: string; regions: AtlasRegionInfo[]; fileId: string | null }[];
    return project.atlases.flatMap((a) =>
      a.pages.map((p) => ({
        name: p.name,
        fileId: p.resolvedFileId,
        regions: a.regions.filter((r) => r.page === p.name),
      })),
    );
  }, [project]);

  const [pageIndex, setPageIndex] = useState(0);
  const [source, setSource] = useState<'original' | 'converted'>('original');
  const [showRegions, setShowRegions] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [decoded, setDecoded] = useState<Decoded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ x: number; y: number } | null>(null);

  const page = pages[Math.min(pageIndex, Math.max(0, pages.length - 1))];
  const hasConversion = conversionPages.length > 0;

  // decode current page + source
  useEffect(() => {
    let cancelled = false;
    setError(null);
    setDecoded(null);
    if (!project || !page) return;

    (async () => {
      setBusy(true);
      try {
        if (source === 'converted') {
          const cp = conversionPages.find((p) => p.pageName === page.name);
          if (!cp) throw new Error('Not converted yet — run Convert first.');
          if (!cancelled) setDecoded({ rgba: cp.convertedRgba, width: cp.width, height: cp.height });
        } else {
          const img = project.images.find((i) => i.id === page.fileId);
          if (!img) throw new Error(`No source file resolved for page "${page.name}".`);
          const dec = await decodeImageFile(img.bytes, img.ext);
          if (!cancelled) setDecoded({ rgba: dec.rgba.buffer as ArrayBuffer, width: dec.width, height: dec.height });
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [project, page, source, conversionPages]);

  // paint decoded → canvas, then fit to view
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !decoded) return;
    canvas.width = decoded.width;
    canvas.height = decoded.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const need = decoded.width * decoded.height * 4;
    if (decoded.rgba.byteLength < need) return;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(decoded.rgba.slice(0, need)), decoded.width, decoded.height), 0, 0);
    fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decoded]);

  function fit() {
    const host = hostRef.current;
    if (!host || !decoded) return;
    const cw = host.clientWidth;
    const ch = host.clientHeight - 8;
    const z = clamp(0.92 * Math.min(cw / decoded.width, ch / decoded.height), 0.02, 8);
    setZoom(z);
    setPan({ x: (cw - decoded.width * z) / 2, y: (ch - decoded.height * z) / 2 });
  }

  function onWheel(e: React.WheelEvent) {
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    setZoom((z) => clamp(z * factor, 0.02, 12));
  }
  function onDown(e: React.PointerEvent) {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY };
  }
  function onMove(e: React.PointerEvent) {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    dragRef.current = { x: e.clientX, y: e.clientY };
    setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
  }
  function onUp(e: React.PointerEvent) {
    (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
    dragRef.current = null;
  }

  if (!project || pages.length === 0) {
    return <div className="flex h-full items-center justify-center text-sm text-fg-dim">Load a project to inspect its atlas pages.</div>;
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* controls */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-ink-850 px-3 py-2">
        <div className="flex gap-1 overflow-x-auto">
          {pages.map((p, i) => (
            <button
              key={p.name}
              onClick={() => setPageIndex(i)}
              className={[
                'rounded px-2 py-1 font-mono text-[11px] transition-colors',
                i === pageIndex ? 'bg-brand/20 text-brand' : 'bg-ink-900 text-fg-dim hover:text-fg-soft',
              ].join(' ')}
            >
              {p.name}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <div className="flex rounded-md border border-line bg-ink-900 p-0.5">
            {(['original', 'converted'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setSource(s)}
                disabled={s === 'converted' && !hasConversion}
                className={[
                  'rounded px-2 py-1 text-[11px] capitalize transition-colors disabled:opacity-40',
                  source === s ? 'bg-ink-700 text-fg' : 'text-fg-dim hover:text-fg-soft',
                ].join(' ')}
              >
                {s === 'converted' ? 'KTX2' : 'Original'}
              </button>
            ))}
          </div>
          <Btn size="sm" variant="ghost" active={showRegions} onClick={() => setShowRegions((v) => !v)} title="Toggle region overlay">
            <Frame className="h-3.5 w-3.5" /> Regions
          </Btn>
          <Btn size="sm" variant="ghost" onClick={() => setZoom((z) => clamp(z / 1.2, 0.02, 12))}>
            <ZoomOut className="h-3.5 w-3.5" />
          </Btn>
          <span className="tabular w-10 text-center text-[11px] text-fg-soft">{Math.round(zoom * 100)}%</span>
          <Btn size="sm" variant="ghost" onClick={() => setZoom((z) => clamp(z * 1.2, 0.02, 12))}>
            <ZoomIn className="h-3.5 w-3.5" />
          </Btn>
          <Btn size="sm" variant="ghost" onClick={fit} title="Fit">
            <Maximize2 className="h-3.5 w-3.5" />
          </Btn>
        </div>
      </div>

      {/* canvas stage */}
      <div
        ref={hostRef}
        className="relative min-h-0 flex-1 overflow-hidden bg-grid"
        style={{ touchAction: 'none', cursor: dragRef.current ? 'grabbing' : 'grab' }}
        onWheel={onWheel}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={onUp}
      >
        {busy && (
          <div className="absolute left-1/2 top-1/2 z-10 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 text-xs text-fg-dim">
            <Loader2 className="h-4 w-4 animate-spin" /> Decoding…
          </div>
        )}
        {error && (
          <div className="absolute left-1/2 top-1/2 z-10 max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-md border border-warn/40 bg-ink-900/90 p-3 text-center text-xs text-warn">
            {error}
          </div>
        )}

        {decoded && (
          <div
            className="absolute left-0 top-0"
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: '0 0' }}
          >
            <canvas ref={canvasRef} style={{ display: 'block', imageRendering: zoom > 3 ? 'pixelated' : 'auto' }} />
            {showRegions && (
              <svg
                className="pointer-events-none absolute left-0 top-0"
                width={decoded.width}
                height={decoded.height}
                viewBox={`0 0 ${decoded.width} ${decoded.height}`}
              >
                {page.regions.map((r) => {
                  const rot = r.degrees === 90 || r.degrees === 270;
                  const w = rot ? r.height : r.width;
                  const h = rot ? r.width : r.height;
                  return (
                    <g key={r.name + r.x + r.y}>
                      <rect
                        x={r.x}
                        y={r.y}
                        width={w}
                        height={h}
                        fill="none"
                        stroke={rot ? '#f472b6' : '#38bdf8'}
                        strokeWidth={Math.max(1, 1.5 / zoom)}
                      />
                      {zoom > 0.35 && (
                        <text x={r.x + 2} y={r.y + 12 / zoom} fontSize={11 / zoom} fill="#e6ebf4">
                          {r.name}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        )}

        {/* info chip */}
        {decoded && (
          <div className="pointer-events-none absolute bottom-2 left-2 rounded-md border border-line bg-ink-950/70 px-2.5 py-1.5 text-[10.5px] text-fg-soft backdrop-blur">
            <span className="tabular">{decoded.width}×{decoded.height}</span> · {page.regions.length} regions
            {source === 'converted' && (
              <>
                {' '}
                ·{' '}
                <Badge tone="accent">
                  KTX2 {formatBytes(conversionPages.find((p) => p.pageName === page.name)?.ktx2Size ?? 0)}
                </Badge>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
