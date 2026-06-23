import { Sparkles } from 'lucide-react';
import { useStudio } from '@/state/store';
import { SectionTitle, Segmented, Select, Slider, Toggle } from '@/components/ui';
import { PRESET_META } from '@/lib/ktx2/presets';
import type { Codec, ColorSpace, EncodeSettings, PresetId } from '@/types';

export default function RightSidebar() {
  const preset = useStudio((s) => s.preset);
  const settings = useStudio((s) => s.settings);
  const setPreset = useStudio((s) => s.setPreset);
  const update = useStudio((s) => s.updateSettings);
  const generateFallback = useStudio((s) => s.generateFallback);
  const setGenerateFallback = useStudio((s) => s.setGenerateFallback);
  const includeReports = useStudio((s) => s.includeReports);
  const setIncludeReports = useStudio((s) => s.setIncludeReports);
  const qualityThreshold = useStudio((s) => s.qualityThreshold);
  const setQualityThreshold = useStudio((s) => s.setQualityThreshold);
  const caps = useStudio((s) => s.capabilities);

  const isUASTC = settings.codec === 'uastc' || settings.codec === 'astc';
  const maxThreads = Math.max(1, caps?.hardwareConcurrency ?? 4);

  return (
    <aside className="flex w-72 shrink-0 flex-col overflow-y-auto border-l border-line bg-ink-900">
      <SectionTitle>Conversion Presets</SectionTitle>
      <div className="px-3">
        <div className="grid grid-cols-2 gap-1.5">
          {(['ultra', 'balanced', 'performance', 'custom'] as PresetId[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPreset(p)}
              className={[
                'rounded-md border px-2 py-2 text-left transition-colors',
                preset === p
                  ? 'border-brand/60 bg-brand/10'
                  : 'border-line bg-ink-850 hover:border-ink-600',
              ].join(' ')}
            >
              <div className="flex items-center gap-1 text-[11.5px] font-semibold text-fg">
                {p === 'ultra' && <Sparkles className="h-3 w-3 text-brand" />}
                {PRESET_META[p].label}
              </div>
              <div className="mt-0.5 text-[9.5px] leading-tight text-fg-dim">{PRESET_META[p].codec}</div>
            </button>
          ))}
        </div>
        <p className="mt-2 rounded-md bg-ink-850 px-2.5 py-1.5 text-[10.5px] leading-snug text-fg-dim">
          {PRESET_META[preset].blurb}
        </p>
      </div>

      <SectionTitle>Codec</SectionTitle>
      <Select<Codec>
        value={settings.codec}
        onChange={(v) => update({ codec: v })}
        options={[
          { value: 'uastc', label: 'UASTC — highest quality' },
          { value: 'astc', label: 'ASTC — block compression' },
          { value: 'etc1s', label: 'ETC1S — smallest (Basis)' },
        ]}
      />
      {settings.codec === 'astc' && (
        <Select<EncodeSettings['astcBlock']>
          label="ASTC block size"
          value={settings.astcBlock}
          onChange={(v) => update({ astcBlock: v })}
          options={[
            { value: '4x4', label: '4×4 — 8.00 bpp (max quality)' },
            { value: '5x5', label: '5×5 — 5.12 bpp' },
            { value: '6x6', label: '6×6 — 3.56 bpp (balanced)' },
            { value: '8x8', label: '8×8 — 2.00 bpp (smallest)' },
          ]}
        />
      )}

      <SectionTitle>Quality</SectionTitle>
      <Slider
        label={isUASTC ? 'Encoder effort' : 'Encode quality'}
        min={0}
        max={4}
        value={settings.qualityLevel}
        onChange={(v) => update({ qualityLevel: v })}
        fmt={(v) => ['Fastest', 'Fast', 'Default', 'Slow', 'Very slow'][v]}
      />
      {isUASTC && settings.qualityLevel >= 3 && (
        <div className="px-3 pb-1 text-[10px] leading-snug text-warn">
          UASTC “{['', '', '', 'Slow', 'Very slow'][settings.qualityLevel]}” effort can take minutes per large page for an
          imperceptible gain — “Default” is recommended.
        </div>
      )}
      <Slider
        label="Compression effort"
        min={0}
        max={6}
        value={settings.compressionLevel}
        onChange={(v) => update({ compressionLevel: v })}
      />
      {!isUASTC && (
        <Slider
          label="ETC1S / Basis quality"
          min={1}
          max={255}
          value={settings.etc1sQuality}
          onChange={(v) => update({ etc1sQuality: v })}
        />
      )}
      {isUASTC && (
        <>
          <Toggle label="RDO (rate-distortion opt.)" checked={settings.rdo} onChange={(v) => update({ rdo: v })} />
          {settings.rdo && (
            <Slider
              label="RDO quality"
              min={0.2}
              max={3}
              step={0.1}
              value={settings.rdoQuality}
              onChange={(v) => update({ rdoQuality: v })}
              fmt={(v) => v.toFixed(1)}
            />
          )}
        </>
      )}

      <SectionTitle>Container</SectionTitle>
      <Slider
        label="Zstandard supercompression"
        min={0}
        max={22}
        value={settings.zstdLevel}
        onChange={(v) => update({ zstdLevel: v })}
        fmt={(v) => (v === 0 ? 'off' : `level ${v}`)}
      />
      <Toggle label="Generate mipmaps" checked={settings.mipmaps} onChange={(v) => update({ mipmaps: v })} />

      <SectionTitle>Resolution budget</SectionTitle>
      <Select<string>
        label="Downscale (longest edge)"
        value={String(settings.maxSize || 0)}
        onChange={(v) => update({ maxSize: Number(v) })}
        options={[
          { value: '0', label: 'Full — no downscale' },
          { value: '2048', label: '2048 px' },
          { value: '1024', label: '1024 px — mid Spine' },
          { value: '768', label: '768 px' },
          { value: '512', label: '512 px — symbols' },
          { value: '256', label: '256 px' },
        ]}
      />
      <div className="px-3 pb-1 pt-1 text-[10px] leading-snug text-fg-dim">
        {settings.maxSize > 0
          ? `Pages larger than ${settings.maxSize}px (longest edge) are area-resampled; the atlas size:/bounds:/offsets: are rescaled to match. Cap ≈ on-screen size (symbols ~512). ${settings.mipmaps ? 'Mipmaps on → filter set to MipMapLinearLinear.' : 'Turn mipmaps on for downscaled symbols to avoid shimmer.'}`
          : 'Keeps source resolution. Cap the longest edge to fit a VRAM budget (e.g. 512 for reel symbols).'}
      </div>
      <div className="px-3 pb-1 pt-2 text-xs text-fg-soft">Color space</div>
      <Segmented<ColorSpace>
        value={settings.colorSpace}
        onChange={(v) => update({ colorSpace: v })}
        options={[
          { value: 'linear', label: 'Linear (UNORM)' },
          { value: 'srgb', label: 'sRGB' },
        ]}
      />
      <div className="px-3 pb-1 pt-1 text-[10px] leading-snug text-fg-dim">
        {settings.colorSpace === 'linear'
          ? 'Sampled byte-for-byte like the source PNG — correct for PixiJS / Spine / 2D (default).'
          : 'Tags the KTX2 sRGB; use only for a color-managed engine. In gamma-naive 2D this looks washed-out / oversaturated.'}
      </div>

      <SectionTitle>Channels</SectionTitle>
      <Slider
        label="Alpha weighting"
        min={0}
        max={4}
        step={0.5}
        value={settings.alphaWeighting}
        onChange={(v) => update({ alphaWeighting: v })}
        fmt={(v) => `${v.toFixed(1)}×`}
      />
      <Toggle label="Preserve alpha" checked={settings.preserveAlpha} onChange={(v) => update({ preserveAlpha: v })} />
      <Toggle label="Normal map mode" checked={settings.normalMap} onChange={(v) => update({ normalMap: v })} hint="Treat RGB as a tangent-space normal." />

      <SectionTitle>Pipeline</SectionTitle>
      <Slider
        label="Encoder threads"
        min={1}
        max={maxThreads}
        value={Math.min(settings.threads, maxThreads)}
        onChange={(v) => update({ threads: v })}
        fmt={(v) => `${v} / ${maxThreads}`}
      />
      <Toggle
        label="Generate PNG fallback"
        checked={generateFallback}
        onChange={setGenerateFallback}
        hint="For browsers/devices without KTX2."
      />

      <SectionTitle>Export contents</SectionTitle>
      <Toggle
        label="Reports & metadata"
        checked={includeReports}
        onChange={setIncludeReports}
        hint="Off = only the Spine runtime files (atlas, skeleton, KTX2)."
      />

      <SectionTitle>Quality gate</SectionTitle>
      <Slider
        label="Warn below"
        min={80}
        max={100}
        value={qualityThreshold}
        onChange={setQualityThreshold}
        fmt={(v) => `${v}%`}
      />
      <div className="px-3 pb-4 pt-1 text-[10px] leading-snug text-fg-dim">
        Pages whose measured visual similarity drops under this threshold are flagged in the log and reports.
      </div>
    </aside>
  );
}
