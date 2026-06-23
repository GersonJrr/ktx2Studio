import { useEffect, useState } from 'react';
import { UploadCloud, AlertTriangle } from 'lucide-react';
import { useStudio } from '@/state/store';
import TopToolbar from '@/components/layout/TopToolbar';
import LeftSidebar from '@/components/layout/LeftSidebar';
import RightSidebar from '@/components/layout/RightSidebar';
import BottomPanel from '@/components/layout/BottomPanel';
import DualViewer from '@/components/viewer/DualViewer';
import ViewerControls from '@/components/viewer/ViewerControls';
import CompareView from '@/components/compare/CompareView';
import ReportView from '@/components/report/ReportView';
import AtlasView from '@/components/atlas/AtlasView';
import DropZone from '@/components/files/DropZone';
import { legacyRuntimeFor } from '@/lib/spine/legacyRuntime';

function collectFiles(dt: DataTransfer): File[] {
  return Array.from(dt.files ?? []);
}

export default function App() {
  const init = useStudio((s) => s.init);
  const project = useStudio((s) => s.project);
  const centerView = useStudio((s) => s.centerView);
  const addFiles = useStudio((s) => s.addFiles);
  const setCenterView = useStudio((s) => s.setCenterView);
  const [dragging, setDragging] = useState(false);

  // Only nag when the skeleton can't be rendered at all — 4.0/4.1 are handled by
  // the legacy WebGL runtimes, so those should NOT show the re-export hint.
  const skeletonUnreadable =
    !!project?.skeleton &&
    !project.skeleton.readable &&
    !legacyRuntimeFor(project.skeleton.version);

  useEffect(() => {
    init();
  }, [init]);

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
        const files = collectFiles(e.dataTransfer);
        if (files.length) void addFiles(files);
      }}
    >
      <TopToolbar />

      <div className="flex min-h-0 flex-1">
        <LeftSidebar />

        <main className="relative flex min-w-0 flex-1 flex-col bg-ink-950">
          {!project ? (
            <DropZone />
          ) : (
            <>
              {centerView === 'viewer' && (
                <>
                  <ViewerControls />
                  <div className="relative min-h-0 flex-1">
                    <DualViewer />
                    {skeletonUnreadable && (
                      <div className="pointer-events-none absolute inset-x-0 top-2 z-20 flex justify-center">
                        <div className="pointer-events-auto flex items-center gap-2 rounded-md border border-warn/40 bg-ink-900/90 px-3 py-1.5 text-[11px] text-warn backdrop-blur">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Skeleton can’t be read — the studio renders Spine 4.0–4.3; re-export from a matching editor.
                          <button onClick={() => setCenterView('atlas')} className="rounded bg-warn/20 px-1.5 py-0.5 font-medium text-warn hover:bg-warn/30">
                            Open Atlas view
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
              {centerView === 'atlas' && <AtlasView />}
              {centerView === 'compare' && <CompareView />}
              {centerView === 'report' && <ReportView />}
            </>
          )}

          {dragging && (
            <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-ink-950/80 backdrop-blur-sm">
              <div className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed border-brand/60 px-12 py-10">
                <UploadCloud className="h-10 w-10 text-brand" />
                <span className="text-sm font-medium text-fg">Drop to load into the studio</span>
              </div>
            </div>
          )}
        </main>

        <RightSidebar />
      </div>

      <BottomPanel />
    </div>
  );
}
