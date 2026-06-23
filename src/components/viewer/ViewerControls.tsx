import {
  Play,
  Pause,
  ZoomIn,
  ZoomOut,
  Maximize2,
  RotateCw,
  RotateCcw,
  Grid3x3,
  Box,
  Spline,
  Crosshair,
} from 'lucide-react';
import { useStudio } from '@/state/store';
import { Btn } from '@/components/ui';
import { clamp } from '@/lib/format';

const BG_SWATCHES = ['#10141c', '#000000', '#1f2430', '#2a2f3a', '#6b7280', '#ffffff', '#1b3a2a', '#3a1b2a'];

export default function ViewerControls() {
  const project = useStudio((s) => s.project);
  const c = useStudio((s) => s.controls);
  const set = useStudio((s) => s.setControls);

  const anims = project?.skeleton?.animations ?? [];
  const skins = project?.skeleton?.skins ?? [];

  return (
    <div className="flex h-10 shrink-0 items-center gap-2 overflow-x-auto border-b border-line bg-ink-850 px-2">
      <Btn size="sm" variant="ghost" onClick={() => set({ playing: !c.playing })} title={c.playing ? 'Pause' : 'Play'}>
        {c.playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
      </Btn>

      <select
        value={c.speed}
        onChange={(e) => set({ speed: Number(e.target.value) })}
        className="rounded border border-line bg-ink-900 px-1.5 py-1 text-[11px] text-fg outline-none"
        title="Playback speed"
      >
        {[0.25, 0.5, 1, 1.5, 2].map((s) => (
          <option key={s} value={s}>
            {s}×
          </option>
        ))}
      </select>

      <div className="mx-1 h-5 w-px bg-line" />

      <select
        value={c.animation ?? ''}
        onChange={(e) => set({ animation: e.target.value || null })}
        disabled={anims.length === 0}
        className="max-w-[150px] rounded border border-line bg-ink-900 px-1.5 py-1 text-[11px] text-fg outline-none disabled:opacity-40"
        title="Animation"
      >
        {anims.length === 0 && <option value="">no animations</option>}
        {anims.map((a) => (
          <option key={a.name} value={a.name}>
            {a.name} ({a.duration.toFixed(1)}s)
          </option>
        ))}
      </select>

      <select
        value={c.skin ?? ''}
        onChange={(e) => set({ skin: e.target.value || null })}
        disabled={skins.length === 0}
        className="max-w-[130px] rounded border border-line bg-ink-900 px-1.5 py-1 text-[11px] text-fg outline-none disabled:opacity-40"
        title="Skin"
      >
        {skins.length === 0 && <option value="">no skins</option>}
        {skins.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>

      <div className="mx-1 h-5 w-px bg-line" />

      <Btn size="sm" variant="ghost" onClick={() => set({ zoom: clamp(c.zoom / 1.2, 0.05, 30) })} title="Zoom out">
        <ZoomOut className="h-3.5 w-3.5" />
      </Btn>
      <span className="tabular w-10 text-center text-[11px] text-fg-soft">{Math.round(c.zoom * 100)}%</span>
      <Btn size="sm" variant="ghost" onClick={() => set({ zoom: clamp(c.zoom * 1.2, 0.05, 30) })} title="Zoom in">
        <ZoomIn className="h-3.5 w-3.5" />
      </Btn>
      <Btn
        size="sm"
        variant="ghost"
        onClick={() => set({ zoom: 1, offsetX: 0, offsetY: 0, rotation: 0 })}
        title="Reset view"
      >
        <Maximize2 className="h-3.5 w-3.5" />
      </Btn>

      <div className="mx-1 h-5 w-px bg-line" />

      <Btn size="sm" variant="ghost" onClick={() => set({ rotation: c.rotation - 15 })} title="Rotate left">
        <RotateCcw className="h-3.5 w-3.5" />
      </Btn>
      <Btn size="sm" variant="ghost" onClick={() => set({ rotation: c.rotation + 15 })} title="Rotate right">
        <RotateCw className="h-3.5 w-3.5" />
      </Btn>

      <div className="mx-1 h-5 w-px bg-line" />

      <div className="flex items-center gap-1" title="Background color">
        {BG_SWATCHES.map((s) => (
          <button
            key={s}
            onClick={() => set({ bgColor: s })}
            className={[
              'h-4 w-4 rounded-sm ring-1 ring-inset ring-white/10 transition-transform hover:scale-110',
              c.bgColor === s ? 'outline outline-1 outline-brand' : '',
            ].join(' ')}
            style={{ background: s }}
          />
        ))}
        <input
          type="color"
          value={c.bgColor}
          onChange={(e) => set({ bgColor: e.target.value })}
          className="h-5 w-5 cursor-pointer rounded-sm border-0 bg-transparent p-0"
          title="Custom"
        />
      </div>

      <div className="mx-1 h-5 w-px bg-line" />

      <Btn size="sm" variant="ghost" active={c.showGrid} onClick={() => set({ showGrid: !c.showGrid })} title="Grid overlay">
        <Grid3x3 className="h-3.5 w-3.5" />
      </Btn>
      <Btn
        size="sm"
        variant="ghost"
        active={c.pixelPerfect}
        onClick={() => set({ pixelPerfect: !c.pixelPerfect })}
        title="Pixel-perfect (nearest filtering)"
      >
        <Crosshair className="h-3.5 w-3.5" />
      </Btn>
      <Btn size="sm" variant="ghost" active={c.wireframe} onClick={() => set({ wireframe: !c.wireframe })} title="Wireframe / meshes">
        <Spline className="h-3.5 w-3.5" />
      </Btn>
      <Btn size="sm" variant="ghost" active={c.showBounds} onClick={() => set({ showBounds: !c.showBounds })} title="Bounding boxes & bones">
        <Box className="h-3.5 w-3.5" />
      </Btn>
    </div>
  );
}
