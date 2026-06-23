import { useEffect, useRef } from 'react';

interface Props {
  rgba: ArrayBuffer;
  width: number;
  height: number;
  className?: string;
}

/** Paints a tightly-packed RGBA8 buffer onto a canvas, preserving aspect. */
export default function RgbaCanvas({ rgba, width, height, className }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || width <= 0 || height <= 0) return;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const expected = width * height * 4;
    if (rgba.byteLength < expected) return;
    const clamped = new Uint8ClampedArray(rgba.slice(0, expected));
    ctx.putImageData(new ImageData(clamped, width, height), 0, 0);
  }, [rgba, width, height]);

  return (
    <canvas
      ref={ref}
      className={className}
      style={{ width: '100%', height: '100%', objectFit: 'contain', imageRendering: 'auto' }}
    />
  );
}
