import { useEffect, useMemo, useRef, useState } from 'react';
import SpineViewer from './SpineViewer';
import LegacySpineViewer from './LegacySpineViewer';
import type { PageTextureData } from './spineBuild';
import { useStudio } from '@/state/store';
import { decodeImageFile } from '@/lib/image/decodeFile';
import { legacyRuntimeFor } from '@/lib/spine/legacyRuntime';
import { clamp } from '@/lib/format';

type PageMap = Map<string, PageTextureData>;

export default function DualViewer() {
  const project = useStudio((s) => s.project);
  const skeletonSource = useStudio((s) => s.skeletonSource);
  const pages = useStudio((s) => s.pages);
  const controls = useStudio((s) => s.controls);
  const setControls = useStudio((s) => s.setControls);

  const atlasText = project?.atlases[0]?.rawText ?? null;

  const skeleton = useMemo(
    () => (skeletonSource ? { binary: skeletonSource.binary, bytes: skeletonSource.bytes, text: skeletonSource.text } : null),
    [skeletonSource],
  );

  // Converted page textures come straight from the conversion round-trip.
  const convertedPages = useMemo<PageMap | null>(() => {
    if (pages.length === 0) return null;
    const m: PageMap = new Map();
    for (const p of pages) m.set(p.pageName, { rgba: p.convertedRgba, width: p.width, height: p.height });
    return m;
  }, [pages]);

  // Original page textures: prefer the decoded buffers from conversion, else
  // decode the source images directly so the left viewer works pre-conversion.
  const [decodedOriginals, setDecodedOriginals] = useState<PageMap | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (pages.length > 0) {
      const m: PageMap = new Map();
      for (const p of pages) m.set(p.pageName, { rgba: p.originalRgba, width: p.width, height: p.height });
      setDecodedOriginals(m);
      return;
    }
    if (!project) {
      setDecodedOriginals(null);
      return;
    }
    (async () => {
      const m: PageMap = new Map();
      for (const atlas of project.atlases) {
        for (const page of atlas.pages) {
          const img = project.images.find((i) => i.id === page.resolvedFileId);
          if (!img) continue;
          try {
            const dec = await decodeImageFile(img.bytes, img.ext);
            m.set(page.name, { rgba: dec.rgba.buffer as ArrayBuffer, width: dec.width, height: dec.height });
          } catch (e) {
            console.warn(`Could not decode "${img.name}":`, (e as Error).message);
          }
        }
      }
      if (!cancelled) setDecodedOriginals(m.size ? m : null);
    })();
    return () => {
      cancelled = true;
    };
  }, [project, pages]);

  const gpuOriginal = useMemo(
    () => (decodedOriginals ? [...decodedOriginals.values()].reduce((s, p) => s + p.width * p.height * 4, 0) : 0),
    [decodedOriginals],
  );
  const gpuConverted = useMemo(() => pages.reduce((s, p) => s + p.gpuBytesKtx2, 0), [pages]);

  const convertedRebuildKey = useMemo(
    () => pages.map((p) => `${p.pageName}:${p.ktx2Size}:${p.mode}`).join('|'),
    [pages],
  );

  // shared pan / zoom
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  function onPointerDown(e: React.PointerEvent) {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY };
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    dragRef.current = { x: e.clientX, y: e.clientY };
    setControls({ offsetX: controls.offsetX + dx, offsetY: controls.offsetY + dy });
  }
  function onPointerUp(e: React.PointerEvent) {
    (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
    dragRef.current = null;
  }
  function onWheel(e: React.WheelEvent) {
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    setControls({ zoom: clamp(controls.zoom * factor, 0.05, 30) });
  }

  const hasProject = !!project;
  // 4.0/4.1 skeletons can't be read by the bundled 4.3 Pixi runtime — render them
  // with the dedicated legacy WebGL runtime instead.
  const legacyRt = legacyRuntimeFor(project?.skeleton?.version ?? null);

  return (
    <div
      className="relative h-full w-full select-none bg-grid"
      style={{ touchAction: 'none', cursor: dragRef.current ? 'grabbing' : 'grab' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
      onWheel={onWheel}
    >
      <div className="grid h-full w-full grid-cols-2">
        <div className="relative border-r border-line">
          {legacyRt ? (
            <LegacySpineViewer
              label="Original"
              accent="#38bdf8"
              runtime={legacyRt}
              atlasText={atlasText}
              skeleton={skeleton}
              pages={decodedOriginals}
              controls={controls}
              gpuBytes={gpuOriginal}
              rebuildKey="original"
              placeholder={hasProject ? 'Decoding source textures…' : 'Drop a Spine project to preview'}
            />
          ) : (
            <SpineViewer
              label="Original"
              accent="#38bdf8"
              atlasText={atlasText}
              skeleton={skeleton}
              pages={decodedOriginals}
              controls={controls}
              gpuBytes={gpuOriginal}
              rebuildKey="original"
              placeholder={hasProject ? 'Decoding source textures…' : 'Drop a Spine project to preview'}
            />
          )}
        </div>
        <div className="relative">
          {legacyRt ? (
            <LegacySpineViewer
              label="KTX2 Converted"
              accent="#f472b6"
              runtime={legacyRt}
              atlasText={atlasText}
              skeleton={skeleton}
              pages={convertedPages}
              controls={controls}
              gpuBytes={gpuConverted}
              rebuildKey={convertedRebuildKey || 'converted'}
              placeholder={hasProject ? 'Run Convert to generate the KTX2 preview' : ' '}
            />
          ) : (
            <SpineViewer
              label="KTX2 Converted"
              accent="#f472b6"
              atlasText={atlasText}
              skeleton={skeleton}
              pages={convertedPages}
              controls={controls}
              gpuBytes={gpuConverted}
              rebuildKey={convertedRebuildKey || 'converted'}
              placeholder={hasProject ? 'Run Convert to generate the KTX2 preview' : ' '}
            />
          )}
        </div>
      </div>

      {/* center seam */}
      <div className="pointer-events-none absolute inset-y-0 left-1/2 z-10 w-px -translate-x-1/2 bg-brand/30" />
    </div>
  );
}
