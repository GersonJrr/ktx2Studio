import { useRef } from 'react';
import { UploadCloud, FileJson, Binary, Layers, Image as ImageIcon } from 'lucide-react';
import { useStudio } from '@/state/store';
import { Btn } from '@/components/ui';

const ACCEPT = '.spine,.json,.skel,.atlas,.png,.webp,.jpg,.jpeg,.ktx2,.basis';

export default function DropZone() {
  const addFiles = useStudio((s) => s.addFiles);
  const ref = useRef<HTMLInputElement>(null);

  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="w-full max-w-xl rounded-xl border-2 border-dashed border-line bg-ink-900/60 p-10 text-center">
        <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-brand/10 ring-1 ring-brand/30">
          <UploadCloud className="h-7 w-7 text-brand" />
        </div>
        <h2 className="text-lg font-semibold text-fg">Drop your Spine export or sprite sheet here</h2>
        <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-fg-dim">
          Spine: drag the skeleton, its atlas, and every page texture. Sprite sheet: just the
          TexturePacker/Pixi JSON + its image. Geometry, animations and frame data are preserved exactly;
          only the textures are converted to KTX2.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-[11px] text-fg-soft">
          {[
            { icon: Binary, label: '.skel' },
            { icon: FileJson, label: '.json' },
            { icon: Layers, label: '.atlas' },
            { icon: ImageIcon, label: '.png / .webp' },
            { icon: ImageIcon, label: '.ktx2' },
          ].map((f) => (
            <span key={f.label} className="inline-flex items-center gap-1 rounded-md border border-line bg-ink-850 px-2 py-1">
              <f.icon className="h-3.5 w-3.5 text-fg-dim" /> {f.label}
            </span>
          ))}
        </div>

        <input
          ref={ref}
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
        <div className="mt-6">
          <Btn variant="primary" onClick={() => ref.current?.click()}>
            <UploadCloud className="h-3.5 w-3.5" /> Browse files
          </Btn>
        </div>
      </div>
    </div>
  );
}
