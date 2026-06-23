import { useEffect, useRef, useState } from 'react';
import { Application, Container, Graphics } from 'pixi.js';
import { SpineDebugRenderer, type Spine } from '@esotericsoftware/spine-pixi-v8';
import { buildSpine, type PageTextureData, type SkeletonSourceData } from './spineBuild';
import type { ViewerControls } from '@/state/store';

export interface ViewerStats {
  fps: number;
  drawCalls: number;
  resolution: string;
  textureCount: number;
}

interface Props {
  label: string;
  accent: string;
  atlasText: string | null;
  skeleton: SkeletonSourceData | null;
  pages: Map<string, PageTextureData> | null;
  controls: ViewerControls;
  gpuBytes: number;
  /** Bumped by the parent to force a rebuild (e.g. after a new conversion). */
  rebuildKey: string;
  placeholder?: string;
}

function hexToNum(hex: string): number {
  return parseInt(hex.replace('#', ''), 16) || 0x000000;
}

function formatMB(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function SpineViewer({
  label,
  accent,
  atlasText,
  skeleton,
  pages,
  controls,
  gpuBytes,
  rebuildKey,
  placeholder,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<Application | null>(null);
  const viewportRef = useRef<Container | null>(null);
  const gridRef = useRef<Graphics | null>(null);
  const spineRef = useRef<Spine | null>(null);
  const debugRef = useRef<SpineDebugRenderer | null>(null);
  const controlsRef = useRef(controls);
  const fitScaleRef = useRef(1);
  const sizeRef = useRef({ w: 1, h: 1 });
  const readyRef = useRef(false);

  const [stats, setStats] = useState<ViewerStats>({ fps: 0, drawCalls: 0, resolution: '—', textureCount: 0 });
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  controlsRef.current = controls;

  // --- create the Pixi application once ---
  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return;

    const app = new Application();
    app
      .init({
        antialias: true,
        preference: 'webgl',
        backgroundColor: hexToNum(controlsRef.current.bgColor),
        resolution: Math.min(2, window.devicePixelRatio || 1),
        autoDensity: true,
        width: host.clientWidth || 600,
        height: host.clientHeight || 400,
      })
      .then(() => {
        if (cancelled) {
          app.destroy(true);
          return;
        }
        appRef.current = app;
        host.appendChild(app.canvas);
        app.canvas.style.width = '100%';
        app.canvas.style.height = '100%';
        app.canvas.style.display = 'block';

        const grid = new Graphics();
        const viewport = new Container();
        gridRef.current = grid;
        viewportRef.current = viewport;
        app.stage.addChild(grid, viewport);
        readyRef.current = true;
        setReady(true);

        let acc = 0;
        app.ticker.add((ticker) => {
          const c = controlsRef.current;
          app.renderer.background.color = hexToNum(c.bgColor);
          const { w, h } = sizeRef.current;
          const vp = viewportRef.current;
          if (vp) {
            const scale = fitScaleRef.current * c.zoom;
            vp.scale.set(scale, scale);
            vp.position.set(w / 2 + c.offsetX, h / 2 + c.offsetY);
            vp.rotation = (c.rotation * Math.PI) / 180;
          }
          const sp = spineRef.current;
          if (sp) sp.state.timeScale = c.playing ? c.speed : 0;

          acc += ticker.deltaMS;
          if (acc > 400) {
            acc = 0;
            const sp2 = spineRef.current;
            let draws = 0;
            if (sp2) {
              for (const slot of sp2.skeleton.slots) {
                if (slot.appliedPose.attachment) draws += 1;
              }
            }
            setStats((s) => ({
              ...s,
              fps: Math.round(app.ticker.FPS),
              drawCalls: draws,
            }));
          }
        });

        drawGrid();
        applyResize();
      })
      .catch((e) => {
        if (!cancelled) setError((e as Error).message);
      });

    const ro = new ResizeObserver(() => applyResize());
    ro.observe(host);

    return () => {
      cancelled = true;
      ro.disconnect();
      readyRef.current = false;
      try {
        spineRef.current?.destroy();
      } catch {
        /* ignore */
      }
      spineRef.current = null;
      const a = appRef.current;
      appRef.current = null;
      if (a) {
        try {
          a.destroy(true, { children: true });
        } catch {
          /* ignore */
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyResize() {
    const app = appRef.current;
    const host = hostRef.current;
    if (!app || !host) return;
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    sizeRef.current = { w, h };
    app.renderer.resize(w, h);
    setStats((s) => ({ ...s, resolution: `${w}×${h}` }));
    refit();
    drawGrid();
  }

  function refit() {
    const sp = spineRef.current;
    const { w, h } = sizeRef.current;
    if (!sp) return;
    try {
      const b = sp.getLocalBounds();
      const bw = Math.max(1, b.width);
      const bh = Math.max(1, b.height);
      sp.pivot.set(b.x + bw / 2, b.y + bh / 2);
      fitScaleRef.current = 0.82 * Math.min(w / bw, h / bh);
    } catch {
      fitScaleRef.current = 1;
    }
  }

  function drawGrid() {
    const grid = gridRef.current;
    const { w, h } = sizeRef.current;
    if (!grid) return;
    grid.clear();
    if (!controlsRef.current.showGrid) return;
    const step = 32;
    const minor = 0x223047;
    const axis = 0x33507a;
    for (let x = (w / 2) % step; x < w; x += step) {
      grid.moveTo(x, 0).lineTo(x, h).stroke({ width: 1, color: minor, alpha: 0.5 });
    }
    for (let y = (h / 2) % step; y < h; y += step) {
      grid.moveTo(0, y).lineTo(w, y).stroke({ width: 1, color: minor, alpha: 0.5 });
    }
    grid.moveTo(w / 2, 0).lineTo(w / 2, h).stroke({ width: 1, color: axis, alpha: 0.8 });
    grid.moveTo(0, h / 2).lineTo(w, h / 2).stroke({ width: 1, color: axis, alpha: 0.8 });
  }

  // --- (re)build spine when inputs change (and once the Pixi app is ready) ---
  useEffect(() => {
    if (!ready) return;
    rebuild();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atlasText, skeleton, pages, rebuildKey, ready]);

  function rebuild() {
    const viewport = viewportRef.current;
    if (!viewport || !readyRef.current) return;
    // tear down previous
    if (spineRef.current) {
      try {
        viewport.removeChild(spineRef.current);
        spineRef.current.destroy();
      } catch {
        /* ignore */
      }
      spineRef.current = null;
    }
    setError(null);
    if (!atlasText || !skeleton || !pages || pages.size === 0) {
      setStats((s) => ({ ...s, textureCount: 0 }));
      return;
    }
    try {
      const built = buildSpine(atlasText, skeleton, pages, controlsRef.current.pixelPerfect);
      spineRef.current = built.spine;
      viewport.addChild(built.spine);
      setStats((s) => ({ ...s, textureCount: built.textures.length }));
      applyAnimationSkin();
      applyDebug();
      refit();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function applyAnimationSkin() {
    const sp = spineRef.current;
    if (!sp) return;
    const c = controlsRef.current;
    try {
      if (c.skin) {
        sp.skeleton.setSkin(c.skin);
        sp.skeleton.setupPoseSlots();
      }
    } catch {
      /* skin may not exist */
    }
    try {
      if (c.animation) {
        sp.state.setAnimation(0, c.animation, true);
      } else {
        sp.skeleton.setupPose();
      }
    } catch {
      /* animation may not exist */
    }
  }

  function applyDebug() {
    const sp = spineRef.current;
    if (!sp) return;
    const c = controlsRef.current;
    const on = c.wireframe || c.showBounds;
    if (on) {
      if (!debugRef.current) debugRef.current = new SpineDebugRenderer();
      const d = debugRef.current;
      d.drawMeshTriangles = c.wireframe;
      d.drawMeshHull = c.wireframe;
      d.drawRegionAttachments = c.wireframe;
      d.drawBoundingBoxes = c.showBounds;
      d.drawBones = c.showBounds;
      d.drawPaths = c.showBounds;
      sp.debug = d;
    } else {
      sp.debug = undefined;
    }
  }

  // react to animation / skin changes
  useEffect(() => {
    applyAnimationSkin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controls.animation, controls.skin]);

  // react to debug toggles
  useEffect(() => {
    applyDebug();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controls.wireframe, controls.showBounds]);

  // react to grid toggle
  useEffect(() => {
    drawGrid();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controls.showGrid]);

  // react to pixel-perfect (update texture sampling without full rebuild)
  useEffect(() => {
    const sp = spineRef.current;
    if (!sp) return;
    // textures are owned by spine atlas pages; simplest is a rebuild.
    rebuild();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controls.pixelPerfect]);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div ref={hostRef} className="absolute inset-0" />

      {/* label chip */}
      <div className="pointer-events-none absolute left-2 top-2 z-10 flex items-center gap-2">
        <span
          className="rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide"
          style={{ background: `${accent}22`, color: accent, border: `1px solid ${accent}55` }}
        >
          {label}
        </span>
      </div>

      {/* HUD */}
      <div className="pointer-events-none absolute right-2 top-2 z-10 rounded-md border border-line bg-ink-950/70 px-2.5 py-1.5 text-[10.5px] leading-tight text-fg-soft backdrop-blur tabular">
        <div className="flex items-center justify-between gap-3">
          <span className="text-fg-dim">FPS</span>
          <span className={stats.fps >= 50 ? 'text-ok' : stats.fps >= 30 ? 'text-warn' : 'text-bad'}>{stats.fps}</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-fg-dim">Draws</span>
          <span>{stats.drawCalls}</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-fg-dim">GPU</span>
          <span>{formatMB(gpuBytes)}</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-fg-dim">Canvas</span>
          <span>{stats.resolution}</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-fg-dim">Pages</span>
          <span>{stats.textureCount}</span>
        </div>
      </div>

      {error && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-4">
          <div className="max-w-sm rounded-md border border-bad/40 bg-ink-900/90 p-3 text-center text-xs text-bad">
            Viewer error: {error}
          </div>
        </div>
      )}
      {!error && (!atlasText || !skeleton || !pages || pages.size === 0) && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
          <div className="text-center text-xs text-fg-dim">{placeholder ?? 'No preview available'}</div>
        </div>
      )}
    </div>
  );
}
