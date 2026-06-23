import { useEffect, useRef, useState } from 'react';
import type {
  Skeleton,
  AnimationState,
  SceneRenderer,
  GLTexture,
  ManagedWebGLRenderingContext,
} from 'spine-webgl-legacy';
import { getLegacyModule, type LegacyRuntimeId } from '@/lib/spine/legacyRuntime';
import type { PageTextureData, SkeletonSourceData } from './spineBuild';
import type { ViewerStats } from './SpineViewer';
import type { ViewerControls } from '@/state/store';

interface Props {
  label: string;
  accent: string;
  runtime: LegacyRuntimeId;
  atlasText: string | null;
  skeleton: SkeletonSourceData | null;
  pages: Map<string, PageTextureData> | null;
  controls: ViewerControls;
  gpuBytes: number;
  rebuildKey: string;
  placeholder?: string;
}

const PREMULTIPLIED_ALPHA = true; // Spine atlases are premultiplied by default.

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function toImageData(data: PageTextureData): ImageData {
  const len = data.width * data.height * 4;
  const out = new Uint8ClampedArray(len);
  out.set(new Uint8Array(data.rgba).subarray(0, len));
  return new ImageData(out, data.width, data.height);
}

function formatMB(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function LegacySpineViewer({
  label,
  accent,
  runtime,
  atlasText,
  skeleton,
  pages,
  controls,
  gpuBytes,
  rebuildKey,
  placeholder,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const glRef = useRef<WebGLRenderingContext | WebGL2RenderingContext | null>(null);
  const contextRef = useRef<ManagedWebGLRenderingContext | null>(null);
  const rendererRef = useRef<SceneRenderer | null>(null);
  const skeletonRef = useRef<Skeleton | null>(null);
  const stateRef = useRef<AnimationState | null>(null);
  const texturesRef = useRef<GLTexture[]>([]);
  const boundsRef = useRef({ cx: 0, cy: 0, w: 1, h: 1 });
  const sizeRef = useRef({ w: 1, h: 1 });
  const dprRef = useRef(1);
  const controlsRef = useRef(controls);
  const rafRef = useRef(0);
  const lastRef = useRef(0);
  const fpsAccRef = useRef(0);
  const fpsCountRef = useRef(0);

  const [ready, setReady] = useState(false);
  const [stats, setStats] = useState<ViewerStats>({ fps: 0, drawCalls: 0, resolution: '—', textureCount: 0 });
  const [error, setError] = useState<string | null>(null);

  controlsRef.current = controls;

  // --- create GL renderer once (per runtime) ---
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const S = getLegacyModule(runtime);

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    host.appendChild(canvas);
    canvasRef.current = canvas;

    const opts: WebGLContextAttributes = { alpha: true, premultipliedAlpha: false, antialias: true };
    const gl = (canvas.getContext('webgl2', opts) || canvas.getContext('webgl', opts)) as
      | WebGL2RenderingContext
      | WebGLRenderingContext
      | null;
    if (!gl) {
      setError('WebGL is not available.');
      return;
    }
    glRef.current = gl;

    try {
      const context = new S.ManagedWebGLRenderingContext(gl as WebGLRenderingContext);
      contextRef.current = context;
      rendererRef.current = new S.SceneRenderer(canvas, context);
      setReady(true);
    } catch (e) {
      setError((e as Error).message);
      return;
    }

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      dprRef.current = dpr;
      const w = Math.max(1, Math.floor((host.clientWidth || 1) * dpr));
      const h = Math.max(1, Math.floor((host.clientHeight || 1) * dpr));
      canvas.width = w;
      canvas.height = h;
      sizeRef.current = { w, h };
      setStats((s) => ({ ...s, resolution: `${host.clientWidth}×${host.clientHeight}` }));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    const render = () => {
      rafRef.current = requestAnimationFrame(render);
      const r = rendererRef.current;
      const glc = glRef.current;
      if (!r || !glc) return;

      const now = performance.now();
      const dt = lastRef.current ? Math.min(0.05, (now - lastRef.current) / 1000) : 0;
      lastRef.current = now;
      const c = controlsRef.current;

      const { w, h } = sizeRef.current;
      glc.viewport(0, 0, w, h);
      const [cr, cg, cb] = hexRgb(c.bgColor);
      glc.clearColor(cr, cg, cb, 1);
      glc.clear(glc.COLOR_BUFFER_BIT);

      const sk = skeletonRef.current;
      const st = stateRef.current;
      if (sk && st) {
        st.timeScale = c.playing ? c.speed : 0;
        st.update(dt);
        st.apply(sk);
        sk.updateWorldTransform();

        const b = boundsRef.current;
        const fitZoom = Math.max(b.w / (0.85 * w), b.h / (0.85 * h)) || 1;
        const cam = r.camera;
        cam.setViewport(w, h);
        cam.zoom = fitZoom / Math.max(0.02, c.zoom);
        cam.position.x = b.cx - c.offsetX * dprRef.current * cam.zoom;
        cam.position.y = b.cy + c.offsetY * dprRef.current * cam.zoom;
        cam.update();

        r.begin();
        r.drawSkeleton(sk, PREMULTIPLIED_ALPHA);
        if (c.wireframe || c.showBounds) {
          const dbg = r.skeletonDebugRenderer;
          dbg.drawMeshTriangles = c.wireframe;
          dbg.drawMeshHull = c.wireframe;
          dbg.drawRegionAttachments = c.wireframe;
          dbg.drawBoundingBoxes = c.showBounds;
          dbg.drawBones = c.showBounds;
          dbg.drawPaths = c.showBounds;
          r.drawSkeletonDebug(sk, PREMULTIPLIED_ALPHA);
        }
        r.end();
      }

      // throttled FPS / draw stats
      fpsAccRef.current += dt;
      fpsCountRef.current += 1;
      if (fpsAccRef.current >= 0.4) {
        const fps = Math.round(fpsCountRef.current / fpsAccRef.current);
        let draws = 0;
        if (sk) for (const slot of sk.slots) if (slot.getAttachment()) draws += 1;
        setStats((s) => ({ ...s, fps, drawCalls: draws }));
        fpsAccRef.current = 0;
        fpsCountRef.current = 0;
      }
    };
    rafRef.current = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafRef.current);
      ro.disconnect();
      setReady(false);
      for (const t of texturesRef.current) {
        try {
          t.dispose();
        } catch {
          /* ignore */
        }
      }
      texturesRef.current = [];
      skeletonRef.current = null;
      stateRef.current = null;
      try {
        rendererRef.current?.dispose();
      } catch {
        /* ignore */
      }
      rendererRef.current = null;
      try {
        (glRef.current?.getExtension('WEBGL_lose_context') as { loseContext?: () => void } | null)?.loseContext?.();
      } catch {
        /* ignore */
      }
      glRef.current = null;
      contextRef.current = null;
      canvas.remove();
      canvasRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtime]);

  // --- (re)build skeleton + textures ---
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;

    (async () => {
      const S = getLegacyModule(runtime);
      const context = contextRef.current;
      if (!context) return;

      // dispose previous
      for (const t of texturesRef.current) {
        try {
          t.dispose();
        } catch {
          /* ignore */
        }
      }
      texturesRef.current = [];
      skeletonRef.current = null;
      stateRef.current = null;
      setError(null);

      if (!atlasText || !skeleton || !pages || pages.size === 0) {
        setStats((s) => ({ ...s, textureCount: 0 }));
        return;
      }

      try {
        const atlas = new S.TextureAtlas(atlasText);
        const textures: GLTexture[] = [];
        for (const page of atlas.pages) {
          const data = pages.get(page.name);
          if (!data) throw new Error(`No texture for atlas page "${page.name}".`);
          const bitmap = await createImageBitmap(toImageData(data), { premultiplyAlpha: 'none' });
          if (cancelled) {
            bitmap.close();
            return;
          }
          const tex = new S.GLTexture(context, bitmap);
          tex.setFilters(
            controlsRef.current.pixelPerfect ? S.TextureFilter.Nearest : S.TextureFilter.Linear,
            controlsRef.current.pixelPerfect ? S.TextureFilter.Nearest : S.TextureFilter.Linear,
          );
          textures.push(tex);
          page.setTexture(tex);
        }

        const loader = new S.AtlasAttachmentLoader(atlas);
        const sd = skeleton.binary
          ? new S.SkeletonBinary(loader).readSkeletonData(new Uint8Array(skeleton.bytes))
          : new S.SkeletonJson(loader).readSkeletonData(
              skeleton.text ?? new TextDecoder().decode(skeleton.bytes),
            );

        const sk = new S.Skeleton(sd);
        const state = new S.AnimationState(new S.AnimationStateData(sd));

        sk.setToSetupPose();
        sk.updateWorldTransform();
        const rect = sk.getBoundsRect();
        boundsRef.current = {
          cx: rect.x + rect.width / 2,
          cy: rect.y + rect.height / 2,
          w: Math.max(1, rect.width),
          h: Math.max(1, rect.height),
        };

        skeletonRef.current = sk;
        stateRef.current = state;
        texturesRef.current = textures;
        setStats((s) => ({ ...s, textureCount: textures.length }));
        applyAnimSkin();
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atlasText, skeleton, pages, rebuildKey, ready, runtime, controls.pixelPerfect]);

  function applyAnimSkin() {
    const sk = skeletonRef.current;
    const st = stateRef.current;
    if (!sk || !st) return;
    const c = controlsRef.current;
    try {
      if (c.skin) {
        sk.setSkinByName(c.skin);
        sk.setSlotsToSetupPose();
      }
    } catch {
      /* skin may not exist */
    }
    try {
      if (c.animation) st.setAnimation(0, c.animation, true);
      else sk.setToSetupPose();
    } catch {
      /* animation may not exist */
    }
  }

  useEffect(() => {
    applyAnimSkin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controls.animation, controls.skin]);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div ref={hostRef} className="absolute inset-0" />

      <div className="pointer-events-none absolute left-2 top-2 z-10 flex items-center gap-2">
        <span
          className="rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide"
          style={{ background: `${accent}22`, color: accent, border: `1px solid ${accent}55` }}
        >
          {label}
        </span>
        <span className="rounded bg-ink-950/70 px-1.5 py-0.5 text-[9.5px] text-fg-dim">Spine {runtime} runtime</span>
      </div>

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
