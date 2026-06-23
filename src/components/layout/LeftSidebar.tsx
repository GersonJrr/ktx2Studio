import { useState } from 'react';
import {
  FileJson,
  Binary,
  Image as ImageIcon,
  Layers,
  AlertTriangle,
  AlertCircle,
  Info,
  CheckCircle2,
  ChevronRight,
  ChevronDown,
} from 'lucide-react';
import clsx from 'clsx';
import { useStudio } from '@/state/store';
import { SectionTitle, EmptyHint, Badge } from '@/components/ui';
import { countBySeverity } from '@/lib/spine/validate';
import { formatBytes } from '@/lib/format';
import type { IssueSeverity } from '@/types';

function SeverityIcon({ s }: { s: IssueSeverity }) {
  if (s === 'error') return <AlertCircle className="h-3.5 w-3.5 shrink-0 text-bad" />;
  if (s === 'warning') return <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warn" />;
  return <Info className="h-3.5 w-3.5 shrink-0 text-info" />;
}

function Row({ children, indent = 0 }: { children: React.ReactNode; indent?: number }) {
  return (
    <div
      className="flex items-center gap-2 py-1 pr-2 text-xs text-fg-soft"
      style={{ paddingLeft: 12 + indent * 14 }}
    >
      {children}
    </div>
  );
}

export default function LeftSidebar() {
  const project = useStudio((s) => s.project);
  const issues = useStudio((s) => s.issues);
  const [showFiles, setShowFiles] = useState(true);
  const [showValidation, setShowValidation] = useState(true);

  const counts = countBySeverity(issues);

  return (
    <aside className="flex w-64 shrink-0 flex-col overflow-hidden border-r border-line bg-ink-900">
      <SectionTitle
        right={
          <button onClick={() => setShowFiles((v) => !v)} className="text-fg-dim hover:text-fg">
            {showFiles ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
        }
      >
        Project Files
      </SectionTitle>

      {showFiles && (
        <div className="max-h-[45%] overflow-y-auto pb-2">
          {!project && <EmptyHint>No project loaded. Use Open Project or drag &amp; drop files here.</EmptyHint>}

          {project?.skeleton && (
            <Row>
              {project.skeleton.binary ? (
                <Binary className="h-3.5 w-3.5 text-accent" />
              ) : (
                <FileJson className="h-3.5 w-3.5 text-accent" />
              )}
              <span className="truncate" title={project.skeleton.fileName}>
                {project.skeleton.fileName}
              </span>
              {project.skeleton.version && (
                <Badge tone={project.skeleton.readable ? 'default' : 'brand'}>{`v${project.skeleton.version}`}</Badge>
              )}
            </Row>
          )}

          {project?.atlases.map((atlas) => (
            <div key={atlas.fileId}>
              <Row>
                <Layers className="h-3.5 w-3.5 text-brand" />
                <span className="truncate" title={atlas.fileName}>
                  {atlas.fileName}
                </span>
                <span className="ml-auto text-[10px] text-fg-dim">{atlas.regions.length} reg</span>
              </Row>
              {atlas.pages.map((page) => (
                <Row key={page.name} indent={1}>
                  <span
                    className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', page.resolvedFileId ? 'bg-ok' : 'bg-bad')}
                    title={page.resolvedFileId ? 'texture resolved' : 'texture missing'}
                  />
                  <span className="truncate" title={page.name}>
                    {page.name}
                  </span>
                  <span className="ml-auto text-[10px] tabular text-fg-dim">
                    {page.width}×{page.height}
                  </span>
                </Row>
              ))}
            </div>
          ))}

          {project && project.images.length > 0 && (
            <>
              <div className="px-3 pb-1 pt-2 text-[10px] uppercase tracking-wide text-fg-dim">Textures</div>
              {project.images.map((img) => (
                <Row key={img.id} indent={1}>
                  <ImageIcon className="h-3.5 w-3.5 text-fg-dim" />
                  <span className="truncate" title={img.name}>
                    {img.name}
                  </span>
                  <span className="ml-auto text-[10px] tabular text-fg-dim">{formatBytes(img.size)}</span>
                </Row>
              ))}
            </>
          )}
        </div>
      )}

      <div className="border-t border-line" />

      <SectionTitle
        right={
          <div className="flex items-center gap-1">
            {counts.error > 0 && <Badge tone="bad">{counts.error}</Badge>}
            {counts.warning > 0 && <Badge tone="warn">{counts.warning}</Badge>}
            <button onClick={() => setShowValidation((v) => !v)} className="text-fg-dim hover:text-fg">
              {showValidation ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        }
      >
        Validation
      </SectionTitle>

      {showValidation && (
        <div className="flex-1 overflow-y-auto pb-2">
          {!project && <EmptyHint>Load a project to run validation.</EmptyHint>}
          {project && issues.length === 0 && (
            <div className="flex items-center gap-2 px-3 py-2 text-xs text-ok">
              <CheckCircle2 className="h-4 w-4" /> All checks passed.
            </div>
          )}
          {issues.map((iss) => (
            <div key={iss.id} className="border-b border-line-soft px-3 py-2 last:border-0">
              <div className="flex items-start gap-2">
                <SeverityIcon s={iss.severity} />
                <div className="min-w-0">
                  <div className="text-[11.5px] font-medium text-fg">{iss.title}</div>
                  <div className="mt-0.5 text-[10.5px] leading-snug text-fg-dim">{iss.detail}</div>
                  {iss.target && <div className="mt-0.5 truncate font-mono text-[10px] text-brand/80">{iss.target}</div>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
