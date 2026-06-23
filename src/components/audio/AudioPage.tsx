import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Music4,
  UploadCloud,
  Download,
  Loader2,
  X,
  AlertTriangle,
  CheckCircle2,
  Mic,
  Package,
  Trash2,
} from 'lucide-react';
import { useAudio, type AudioJob } from '@/state/audioStore';
import { Btn, Segmented, Slider, Toggle, Stat, Bar, Badge, SectionTitle, EmptyHint } from '@/components/ui';
import { formatBytes, formatMs, formatPercent } from '@/lib/format';

const BITRATE_PRESETS = [
  { value: '64', label: '64k' },
  { value: '96', label: '96k' },
  { value: '128', label: '128k' },
];

function savedPercent(inBytes: number, outBytes?: number): number {
  if (!outBytes || inBytes <= 0) return 0;
  return (1 - outBytes / inBytes) * 100;
}

function StatusBadge({ job }: { job: AudioJob }) {
  switch (job.status) {
    case 'running':
      return (
        <Badge tone="brand">
          <Loader2 className="h-3 w-3 animate-spin" /> Convertendo
        </Badge>
      );
    case 'done':
      return (
        <Badge tone="ok">
          <CheckCircle2 className="h-3 w-3" /> Pronto
        </Badge>
      );
    case 'error':
      return (
        <Badge tone="bad">
          <AlertTriangle className="h-3 w-3" /> Erro
        </Badge>
      );
    default:
      return <Badge>Na fila</Badge>;
  }
}

function JobRow({ job }: { job: AudioJob }) {
  const removeJob = useAudio((s) => s.removeJob);
  const downloadOne = useAudio((s) => s.downloadOne);
  const converting = useAudio((s) => s.converting);
  const saved = savedPercent(job.inputSize, job.outputSize);

  return (
    <div className="border-b border-line-soft px-3 py-2.5 last:border-b-0">
      <div className="flex items-center gap-3">
        <Music4 className="h-4 w-4 shrink-0 text-fg-dim" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs text-fg">{job.name}</div>
          <div className="tabular mt-0.5 text-[11px] text-fg-dim">
            {formatBytes(job.inputSize)}
            {job.status === 'done' && (
              <>
                {' → '}
                <span className="text-fg-soft">{formatBytes(job.outputSize ?? 0)}</span>
                {'  ·  '}
                <span className={saved > 0 ? 'text-ok' : 'text-warn'}>
                  {saved > 0 ? '−' : ''}
                  {formatPercent(Math.abs(saved))}
                </span>
                {job.durationMs != null && <span>{'  ·  '}{formatMs(job.durationMs)}</span>}
              </>
            )}
          </div>
        </div>
        <StatusBadge job={job} />
        {job.status === 'done' && (
          <Btn size="sm" variant="ghost" onClick={() => downloadOne(job.id)} title="Baixar .webm">
            <Download className="h-3.5 w-3.5" />
          </Btn>
        )}
        <Btn
          size="sm"
          variant="ghost"
          onClick={() => removeJob(job.id)}
          disabled={converting && job.status === 'running'}
          title="Remover"
        >
          <X className="h-3.5 w-3.5" />
        </Btn>
      </div>
      {job.status === 'done' && saved > 0 && (
        <div className="mt-2 pl-7">
          <Bar pct={saved} tone="ok" />
        </div>
      )}
      {job.status === 'error' && job.error && (
        <div className="mt-1.5 whitespace-pre-wrap pl-7 text-[11px] text-bad">{job.error}</div>
      )}
    </div>
  );
}

export default function AudioPage() {
  const health = useAudio((s) => s.health);
  const settings = useAudio((s) => s.settings);
  const jobs = useAudio((s) => s.jobs);
  const converting = useAudio((s) => s.converting);
  const checkHealth = useAudio((s) => s.checkHealth);
  const addFiles = useAudio((s) => s.addFiles);
  const clearAll = useAudio((s) => s.clearAll);
  const updateSettings = useAudio((s) => s.updateSettings);
  const convertAll = useAudio((s) => s.convertAll);
  const downloadAllZip = useAudio((s) => s.downloadAllZip);

  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  const ffmpegMissing = health != null && !health.ok;
  const doneJobs = jobs.filter((j) => j.status === 'done');
  const pending = jobs.filter((j) => j.status !== 'done').length;
  const totalIn = doneJobs.reduce((a, j) => a + j.inputSize, 0);
  const totalOut = doneJobs.reduce((a, j) => a + (j.outputSize ?? 0), 0);
  const totalSaved = savedPercent(totalIn, totalOut);

  const presetValue = BITRATE_PRESETS.some((p) => Number(p.value) === settings.bitrateKbps)
    ? String(settings.bitrateKbps)
    : '';

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden bg-ink-950 text-fg"
      onDragOver={(e) => {
        if (e.dataTransfer?.types.includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const files = Array.from(e.dataTransfer.files ?? []);
        if (files.length) addFiles(files);
      }}
    >
      {/* Header */}
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-ink-900 px-4">
        <a
          href="/"
          className="inline-flex items-center gap-1.5 rounded-md border border-line px-2 py-1 text-xs text-fg-soft transition-colors hover:bg-ink-750 hover:text-fg"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Studio
        </a>
        <div className="flex items-center gap-2">
          <Music4 className="h-4 w-4 text-brand" />
          <h1 className="text-sm font-semibold">Conversor de áudio em lote</h1>
          <span className="text-xs text-fg-dim">MP3 → WebM / Opus</span>
        </div>
        <div className="ml-auto">
          {health == null ? (
            <Badge>Verificando…</Badge>
          ) : health.ok ? (
            <Badge tone="ok" >
              <CheckCircle2 className="h-3 w-3" /> FFmpeg pronto
            </Badge>
          ) : (
            <Badge tone="bad">
              <AlertTriangle className="h-3 w-3" /> FFmpeg ausente
            </Badge>
          )}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-4 p-5">
          {ffmpegMissing && (
            <div className="rounded-md border border-bad/30 bg-bad/10 px-4 py-3 text-xs text-bad">
              <div className="mb-1 flex items-center gap-1.5 font-medium">
                <AlertTriangle className="h-4 w-4" /> FFmpeg não encontrado
              </div>
              <p className="text-bad/90">
                Instale o FFmpeg para converter. No Windows:{' '}
                <code className="rounded bg-ink-950/60 px-1">winget install Gyan.FFmpeg</code>{' '}
                (ou defina <code className="rounded bg-ink-950/60 px-1">FFMPEG_BIN</code>), reinicie o
                sidecar e clique em “Recheck”.
              </p>
              {health?.error && <p className="mt-1 text-bad/70">{health.error}</p>}
              <div className="mt-2">
                <Btn size="sm" variant="ghost" onClick={() => void checkHealth()}>
                  Recheck
                </Btn>
              </div>
            </div>
          )}

          {/* Settings */}
          <section className="panel rounded-lg">
            <SectionTitle>Qualidade (Opus VBR)</SectionTitle>
            <div className="pb-2">
              <div className="px-3 pb-1 text-[11px] text-fg-dim">Preset de bitrate</div>
              <Segmented
                options={BITRATE_PRESETS}
                value={presetValue}
                onChange={(v) => updateSettings({ bitrateKbps: Number(v) })}
              />
              <Slider
                label="Bitrate"
                value={settings.bitrateKbps}
                min={32}
                max={256}
                step={8}
                onChange={(v) => updateSettings({ bitrateKbps: v })}
                fmt={(v) => `${v} kbps`}
              />
              <Toggle
                label="Otimizar para voz"
                hint="Perfil Opus 'voip' — melhor para narração e efeitos do que música"
                checked={settings.mode === 'voice'}
                onChange={(v) => updateSettings({ mode: v ? 'voice' : 'audio' })}
              />
            </div>
          </section>

          {/* Dropzone */}
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors ${
              dragging ? 'border-brand/70 bg-brand/5' : 'border-line hover:border-ink-500 hover:bg-ink-900/40'
            }`}
          >
            <UploadCloud className="h-8 w-8 text-brand" />
            <span className="text-sm font-medium text-fg">Arraste arquivos .mp3 aqui</span>
            <span className="text-xs text-fg-dim">ou clique para selecionar</span>
            <input
              ref={inputRef}
              type="file"
              accept=".mp3,audio/mpeg,audio/mp3"
              multiple
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                if (files.length) addFiles(files);
                e.target.value = '';
              }}
            />
          </button>

          {/* Aggregate stats */}
          {doneJobs.length > 0 && (
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Convertidos" value={`${doneJobs.length}/${jobs.length}`} tone="brand" />
              <Stat
                label="Tamanho"
                value={formatBytes(totalOut)}
                sub={`de ${formatBytes(totalIn)}`}
                tone="ok"
              />
              <Stat
                label="Economia"
                value={totalSaved > 0 ? `−${formatPercent(totalSaved)}` : formatPercent(Math.abs(totalSaved))}
                tone={totalSaved > 0 ? 'ok' : 'warn'}
              />
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <Btn
              variant="primary"
              onClick={() => void convertAll()}
              disabled={converting || !jobs.length || pending === 0 || ffmpegMissing}
            >
              {converting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mic className="h-3.5 w-3.5" />}
              {converting ? 'Convertendo…' : `Converter ${pending || ''}`.trim()}
            </Btn>
            <Btn
              variant="accent"
              onClick={() => void downloadAllZip()}
              disabled={doneJobs.length === 0}
            >
              <Package className="h-3.5 w-3.5" /> Baixar tudo (.zip)
            </Btn>
            <Btn variant="ghost" onClick={() => clearAll()} disabled={converting || !jobs.length}>
              <Trash2 className="h-3.5 w-3.5" /> Limpar
            </Btn>
          </div>

          {/* Job list */}
          <section className="panel rounded-lg">
            <SectionTitle right={jobs.length ? <span className="text-[11px] text-fg-dim">{jobs.length} arquivo(s)</span> : undefined}>
              Fila
            </SectionTitle>
            {jobs.length === 0 ? (
              <EmptyHint>Nenhum arquivo na fila. Adicione MP3s acima.</EmptyHint>
            ) : (
              <div>
                {jobs.map((job) => (
                  <JobRow key={job.id} job={job} />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-ink-950/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed border-brand/60 px-12 py-10">
            <UploadCloud className="h-10 w-10 text-brand" />
            <span className="text-sm font-medium text-fg">Solte os .mp3 para adicionar à fila</span>
          </div>
        </div>
      )}
    </div>
  );
}
