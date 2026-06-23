import { useRef } from 'react';
import {
  FolderOpen,
  Eye,
  Wand2,
  GitCompareArrows,
  Download,
  FileText,
  Loader2,
  Boxes,
  Trash2,
  Images,
  Music4,
} from 'lucide-react';
import { useStudio } from '@/state/store';
import { Btn, Badge } from '@/components/ui';
import { formatBytes } from '@/lib/format';
import { ArrowRight } from 'lucide-react';

const ACCEPT = '.spine,.json,.skel,.atlas,.png,.webp,.jpg,.jpeg,.ktx2,.basis';

export default function TopToolbar() {
  const fileRef = useRef<HTMLInputElement>(null);
  const project = useStudio((s) => s.project);
  const status = useStudio((s) => s.status);
  const busy = useStudio((s) => s.busy);
  const conversion = useStudio((s) => s.conversion);
  const serverHealth = useStudio((s) => s.serverHealth);
  const centerView = useStudio((s) => s.centerView);
  const pages = useStudio((s) => s.pages);

  const addFiles = useStudio((s) => s.addFiles);
  const convert = useStudio((s) => s.convert);
  const exportZip = useStudio((s) => s.exportZip);
  const setCenterView = useStudio((s) => s.setCenterView);
  const clearProject = useStudio((s) => s.clearProject);
  const checkServer = useStudio((s) => s.checkServer);

  const hasConversion = !!conversion;
  const running = status === 'running';
  const serverOk = !!serverHealth?.ok;

  const sizeBefore = pages.reduce((s, p) => s + p.originalSize, 0);
  const sizeAfter = pages.reduce((s, p) => s + p.ktx2Size, 0);
  const savedPct = sizeBefore > 0 ? Math.round((1 - sizeAfter / sizeBefore) * 100) : 0;

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-ink-900 px-3">
      <div className="flex items-center gap-2 pr-2">
        <div className="grid h-7 w-7 place-items-center rounded-md bg-gradient-to-br from-brand/30 to-accent/30 ring-1 ring-brand/40">
          <Boxes className="h-4 w-4 text-brand" />
        </div>
        <div className="leading-none">
          <div className="text-[13px] font-semibold tracking-tight text-fg">
            Spine <span className="text-brand">KTX2</span> Studio
          </div>
          <div className="text-[9.5px] text-fg-dim">texture pipeline · PixiJS v8 · Spine 4.x</div>
        </div>
      </div>

      <div className="mx-1 h-6 w-px bg-line" />

      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT}
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) void addFiles(files);
          e.target.value = '';
        }}
      />

      <Btn variant="ghost" onClick={() => fileRef.current?.click()} title="Open .atlas + .json/.skel + textures">
        <FolderOpen className="h-3.5 w-3.5" /> Open Project
      </Btn>
      <Btn variant="ghost" active={centerView === 'viewer'} onClick={() => setCenterView('viewer')} disabled={!project}>
        <Eye className="h-3.5 w-3.5" /> Preview
      </Btn>
      <Btn variant="ghost" active={centerView === 'atlas'} onClick={() => setCenterView('atlas')} disabled={!project}>
        <Images className="h-3.5 w-3.5" /> Atlas
      </Btn>
      <Btn
        variant="primary"
        onClick={() => void convert()}
        disabled={!project || running || !serverOk}
        title={
          !serverOk
            ? 'KTX server offline — run `npm run server` and install KTX-Software'
            : 'Encode atlas textures to KTX2 with the native ktx CLI'
        }
      >
        {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
        {running ? 'Converting…' : 'Convert'}
      </Btn>
      <Btn variant="ghost" active={centerView === 'compare'} onClick={() => setCenterView('compare')} disabled={!hasConversion}>
        <GitCompareArrows className="h-3.5 w-3.5" /> Compare
      </Btn>
      <Btn variant="ghost" active={centerView === 'report'} onClick={() => setCenterView('report')} disabled={!hasConversion}>
        <FileText className="h-3.5 w-3.5" /> Report
      </Btn>
      <Btn variant="accent" onClick={() => void exportZip()} disabled={!hasConversion || busy}>
        <Download className="h-3.5 w-3.5" /> Download ZIP
      </Btn>

      <div className="ml-auto flex items-center gap-2">
        <a
          href="/audio"
          className="inline-flex items-center gap-1.5 rounded-md border border-line px-2 py-1.5 text-xs font-medium text-fg-soft transition-colors hover:bg-ink-750 hover:text-fg"
          title="Conversor de áudio em lote (MP3 → WebM/Opus)"
        >
          <Music4 className="h-3.5 w-3.5" /> Audio
        </a>
        {pages.length > 0 && (
          <div
            className="tabular flex items-center gap-1.5 rounded-md border border-line bg-ink-850 px-2 py-1 text-[11px]"
            title="Total texture size — before → after compression"
          >
            <span className="text-fg-dim">tex</span>
            <span className="text-fg-soft">{formatBytes(sizeBefore)}</span>
            <ArrowRight className="h-3 w-3 text-fg-dim" />
            <span className="font-semibold text-fg">{formatBytes(sizeAfter)}</span>
            <span className={savedPct >= 0 ? 'text-ok' : 'text-bad'}>
              {savedPct >= 0 ? `−${savedPct}%` : `+${-savedPct}%`}
            </span>
          </div>
        )}
        {serverHealth == null ? (
          <Badge tone="brand">checking ktx…</Badge>
        ) : serverOk ? (
          <span title={`${serverHealth.version ?? ''} · ${serverHealth.path ?? 'ktx'}`}>
            <Badge tone="ok">KTX-Software ✓</Badge>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => void checkServer()}
            title={`${serverHealth.error ?? 'unreachable'} — click to re-check after starting \`npm run server\``}
          >
            <Badge tone="warn">KTX server offline · recheck</Badge>
          </button>
        )}
        {project && (
          <Btn size="sm" variant="ghost" onClick={clearProject} title="Close project">
            <Trash2 className="h-3.5 w-3.5" />
          </Btn>
        )}
      </div>
    </header>
  );
}
