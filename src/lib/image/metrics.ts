/**
 * Image-quality metrics for the original ↔ converted comparison.
 *
 * Pure, allocation-conscious functions (run inside a worker). Computes:
 *   - PSNR (dB) and MSE over RGB
 *   - mean SSIM on luminance (non-overlapping 8×8 windows)
 *   - alpha precision, gradient preservation, edge preservation
 *   - an artifact score and the maximum per-pixel delta
 *   - an inferno-ramp difference heatmap (RGBA)
 */
import type { PageMetrics } from '@/types';

const C1 = (0.01 * 255) ** 2; // 6.5025
const C2 = (0.03 * 255) ** 2; // 58.5225
const WINDOW = 8;
const EDGE_THRESHOLD = 24;
/** Per-pixel delta that saturates the heatmap (so small diffs stay visible). */
const HEAT_SCALE = 48;

const INFERNO: [number, number, number][] = [
  [0, 0, 4],
  [40, 11, 84],
  [101, 21, 110],
  [159, 42, 99],
  [212, 72, 66],
  [245, 125, 21],
  [250, 193, 39],
  [252, 255, 164],
];

function inferno(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t)) * (INFERNO.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = INFERNO[i];
  const b = INFERNO[Math.min(INFERNO.length - 1, i + 1)];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

function luminance(rgba: Uint8Array, width: number, height: number): Float32Array {
  const n = width * height;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    // Rec.601 luma.
    out[i] = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
  }
  return out;
}

function gradientMag(lum: Float32Array, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const right = x + 1 < width ? lum[i + 1] : lum[i];
      const down = y + 1 < height ? lum[i + width] : lum[i];
      const dx = right - lum[i];
      const dy = down - lum[i];
      out[i] = Math.sqrt(dx * dx + dy * dy);
    }
  }
  return out;
}

export interface MetricsInput {
  original: Uint8Array;
  converted: Uint8Array;
  width: number;
  height: number;
}

export function computeMetrics(input: MetricsInput): PageMetrics {
  const { original: a, converted: b, width, height } = input;
  const n = width * height;

  // --- MSE / PSNR / alpha / max delta / artifact accumulation ---
  let seRgb = 0;
  let seAlpha = 0;
  let maxDelta = 0;
  let artifactPixels = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const dr = a[o] - b[o];
    const dg = a[o + 1] - b[o + 1];
    const db = a[o + 2] - b[o + 2];
    const da = a[o + 3] - b[o + 3];
    seRgb += dr * dr + dg * dg + db * db;
    seAlpha += da * da;
    const localMax = Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db), Math.abs(da));
    if (localMax > maxDelta) maxDelta = localMax;
    if (localMax > EDGE_THRESHOLD) artifactPixels += 1;
  }
  const mse = seRgb / (n * 3);
  const psnr = mse <= 1e-9 ? 100 : Math.min(100, 10 * Math.log10((255 * 255) / mse));
  const alphaMse = seAlpha / n;
  const alphaPrecision = Math.max(0, 100 * (1 - Math.sqrt(alphaMse) / 255));

  // --- SSIM (luminance, 8×8 non-overlapping windows) ---
  const lumA = luminance(a, width, height);
  const lumB = luminance(b, width, height);
  let ssimSum = 0;
  let windows = 0;
  for (let by = 0; by < height; by += WINDOW) {
    for (let bx = 0; bx < width; bx += WINDOW) {
      const w = Math.min(WINDOW, width - bx);
      const h = Math.min(WINDOW, height - by);
      const count = w * h;
      if (count === 0) continue;
      let sumA = 0;
      let sumB = 0;
      let sumAA = 0;
      let sumBB = 0;
      let sumAB = 0;
      for (let y = 0; y < h; y++) {
        const row = (by + y) * width + bx;
        for (let x = 0; x < w; x++) {
          const va = lumA[row + x];
          const vb = lumB[row + x];
          sumA += va;
          sumB += vb;
          sumAA += va * va;
          sumBB += vb * vb;
          sumAB += va * vb;
        }
      }
      const muA = sumA / count;
      const muB = sumB / count;
      const varA = sumAA / count - muA * muA;
      const varB = sumBB / count - muB * muB;
      const cov = sumAB / count - muA * muB;
      const ssim =
        ((2 * muA * muB + C1) * (2 * cov + C2)) /
        ((muA * muA + muB * muB + C1) * (varA + varB + C2));
      ssimSum += ssim;
      windows += 1;
    }
  }
  const ssim = windows > 0 ? Math.max(0, Math.min(1, ssimSum / windows)) : 1;

  // --- gradient & edge preservation ---
  const gradA = gradientMag(lumA, width, height);
  const gradB = gradientMag(lumB, width, height);
  let gradErr = 0;
  let gradTotal = 0;
  let edgeA = 0;
  let edgeBoth = 0;
  let edgeUnion = 0;
  for (let i = 0; i < n; i++) {
    gradErr += Math.abs(gradA[i] - gradB[i]);
    gradTotal += gradA[i];
    const ea = gradA[i] >= EDGE_THRESHOLD;
    const eb = gradB[i] >= EDGE_THRESHOLD;
    if (ea) edgeA += 1;
    if (ea && eb) edgeBoth += 1;
    if (ea || eb) edgeUnion += 1;
  }
  const gradientPreservation = Math.max(0, 100 * (1 - gradErr / (gradTotal + 1e-6)));
  const edgePreservation = edgeUnion > 0 ? (100 * edgeBoth) / edgeUnion : 100;
  void edgeA;

  const artifactScore = (100 * artifactPixels) / n;

  // --- combined quality % (SSIM-led, PSNR-supported) ---
  const psnrScore = Math.max(0, Math.min(1, (psnr - 20) / 30));
  const qualityPercent = Math.max(
    0,
    Math.min(100, 100 * (0.7 * ssim + 0.2 * psnrScore + 0.1 * (alphaPrecision / 100))),
  );

  // --- heatmap ---
  const heat = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const d = Math.max(
      Math.abs(a[o] - b[o]),
      Math.abs(a[o + 1] - b[o + 1]),
      Math.abs(a[o + 2] - b[o + 2]),
      Math.abs(a[o + 3] - b[o + 3]),
    );
    const [r, g, bl] = inferno(d / HEAT_SCALE);
    heat[o] = r;
    heat[o + 1] = g;
    heat[o + 2] = bl;
    heat[o + 3] = 255;
  }

  return {
    ssim,
    psnr,
    mse,
    qualityPercent,
    alphaPrecision,
    gradientPreservation,
    edgePreservation,
    artifactScore,
    maxDelta,
    heatmap: heat.buffer,
    heatmapWidth: width,
    heatmapHeight: height,
  };
}
