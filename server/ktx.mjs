/**
 * Thin wrapper around the official Khronos KTX-Software `ktx` CLI.
 *
 * The browser cannot run a native binary, so this module (loaded by the local
 * sidecar in index.mjs) shells out to `ktx`:
 *   - `ktx create` encodes a source PNG → KTX2 (UASTC / ETC1S / ASTC).
 *   - `ktx extract` decodes/transcodes the KTX2 back to a PNG so the studio can
 *     show the "Converted" preview and compute SSIM/PSNR/heatmap — this replaces
 *     the old in-browser Basis WASM transcoder.
 *
 * All flag names/values are verified against KTX-Software v5 source
 * (tools/ktx/command_create.cpp, encode_utils_basis.h, encode_utils_astc.h,
 * encode_utils_common.h, command_extract.cpp).
 */
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_WINDOWS_PATH = 'C:\\Program Files\\KTX-Software\\bin\\ktx.exe';
const TIMEOUT_MS = Number(process.env.KTX_TIMEOUT_MS) || 120000;
const MAX_CONCURRENCY = Math.max(1, Number(process.env.KTX_CONCURRENCY) || 1);

// --- binary resolution -----------------------------------------------------

/** @type {{ok:boolean, path?:string, version?:string, error?:string}|null} */
let resolution = null;

function runWith(bin, args, { timeoutMs = TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(bin, args, { shell: false, windowsHide: true });
    } catch (e) {
      resolve({ code: -1, stdout: '', stderr: String(e?.message || e), error: e });
      return;
    }
    const out = [];
    const err = [];
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
    }, timeoutMs);
    child.stdout?.on('data', (d) => out.push(d));
    child.stderr?.on('data', (d) => err.push(d));
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout: '', stderr: String(e?.message || e), error: e });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        code: timedOut ? -2 : code,
        stdout: Buffer.concat(out).toString(),
        stderr: Buffer.concat(err).toString(),
        timedOut,
      });
    });
  });
}

/**
 * Find an executable on PATH ourselves. Node's `spawn(name, …, {shell:false})`
 * does NOT apply Windows PATHEXT, so a bare `ktx` often fails to locate
 * `ktx.exe`. Scanning PATH + PATHEXT here makes resolution reliable.
 */
function findOnPath(name) {
  const rawPath = process.env.PATH || process.env.Path || '';
  const dirs = rawPath.split(path.delimiter).filter(Boolean);
  const isWin = process.platform === 'win32';
  const exts = isWin
    ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').map((e) => e.trim()).filter(Boolean)
    : [''];
  for (const dir of dirs) {
    const base = path.join(dir, name);
    if (!isWin && existsSync(base)) return base;
    for (const ext of exts) {
      const cand = base + ext;
      if (existsSync(cand)) return cand;
    }
  }
  return null;
}

/** Resolve the `ktx` binary: KTX_BIN → PATH → default Windows install path. */
async function resolveKtx() {
  if (resolution) return resolution;

  const candidates = [];
  if (process.env.KTX_BIN) candidates.push(process.env.KTX_BIN);
  const onPath = findOnPath('ktx');
  if (onPath) candidates.push(onPath);
  if (process.platform === 'win32' && existsSync(DEFAULT_WINDOWS_PATH)) {
    candidates.push(DEFAULT_WINDOWS_PATH);
  }
  // De-dup while preserving order.
  const tried = [...new Set(candidates)];

  let lastErr = '';
  let badArchPath = '';
  let missingDllPath = '';
  for (const cand of tried) {
    const r = await runWith(cand, ['--version'], { timeoutMs: 10000 });
    if (r.code === 0) {
      const version = (r.stdout + r.stderr).trim().split('\n')[0].trim() || 'unknown';
      resolution = { ok: true, path: cand, version };
      return resolution;
    }
    lastErr = (r.stderr || r.error?.message || `exit ${r.code}`).trim();
    const onDisk = path.isAbsolute(cand) && existsSync(cand);
    // 0xC0000135 STATUS_DLL_NOT_FOUND — the exe is fine but a dependent DLL
    // (typically the MSVC runtime) is missing.
    if (onDisk && (r.code === 3221225781 || r.code === -1073741515)) {
      missingDllPath = cand;
    } else if (
      onDisk &&
      r.error &&
      (r.error.code === 'UNKNOWN' || /not a valid|valid application|exec format|%1 is not/i.test(lastErr))
    ) {
      // The file is on disk but won't launch → almost always a CPU-architecture
      // mismatch (e.g. an arm64 build installed on x64).
      badArchPath = cand;
    }
  }

  let error;
  if (missingDllPath) {
    error =
      `Found ktx at "${missingDllPath}" but it can't start — a required DLL is missing (exit 0xC0000135). ` +
      `Install the Microsoft Visual C++ Redistributable (x64) from ` +
      `https://aka.ms/vs/17/release/vc_redist.x64.exe, then re-check. Last error: ${lastErr}`;
  } else if (badArchPath) {
    error =
      `Found ktx at "${badArchPath}" but it failed to launch — this is almost always a CPU ` +
      `architecture mismatch. This machine is ${process.arch} (${process.env.PROCESSOR_ARCHITECTURE || 'unknown'}); ` +
      `install the matching KTX-Software build (Windows-x64 for AMD64). Last error: ${lastErr}`;
  } else {
    const triedList = tried.length ? tried.join(', ') : '(no candidates found)';
    error =
      `ktx CLI not found. Tried: ${triedList}. ` +
      `Install KTX-Software (Windows-x64) or set KTX_BIN to ktx.exe. Last error: ${lastErr || 'not found'}`;
  }
  resolution = { ok: false, error };
  return resolution;
}

function run(args, opts) {
  return runWith(resolution?.path || process.env.KTX_BIN || 'ktx', args, opts);
}

/** Force a fresh binary resolution (used by the /health endpoint + recheck). */
export async function health() {
  resolution = null;
  return resolveKtx();
}

// --- concurrency gate ------------------------------------------------------
// Each `ktx` invocation is already multi-threaded, so we serialize calls by
// default to avoid CPU thrash. Override with KTX_CONCURRENCY.
let active = 0;
const waiters = [];
function acquire() {
  if (active < MAX_CONCURRENCY) {
    active++;
    return Promise.resolve();
  }
  return new Promise((res) => waiters.push(res));
}
function release() {
  const next = waiters.shift();
  if (next) next();
  else active--;
}

// --- argument building -----------------------------------------------------

const ASTC_QUALITY = ['fastest', 'fast', 'medium', 'thorough', 'exhaustive'];
const ASTC_BLOCKS = ['4x4', '5x5', '6x6', '8x8'];

function clampInt(n, lo, hi, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

/**
 * Map EncodeSettings → `ktx create` arguments. Pure + validated; mirrors the
 * codec semantics that the old Basis path used. Throws on an unknown codec.
 */
export function buildCreateArgs(settings, inPath, outPath) {
  const s = settings || {};
  const srgb = s.colorSpace === 'srgb';
  const args = ['create'];

  if (s.codec === 'astc') {
    const block = ASTC_BLOCKS.includes(s.astcBlock) ? s.astcBlock : '6x6';
    // ASTC is selected by the format itself — there is NO `--encode astc`.
    args.push('--format', `ASTC_${block}_${srgb ? 'SRGB' : 'UNORM'}_BLOCK`);
    args.push('--astc-quality', ASTC_QUALITY[clampInt(s.qualityLevel, 0, 4, 2)]);
  } else if (s.codec === 'etc1s') {
    args.push('--format', srgb ? 'R8G8B8A8_SRGB' : 'R8G8B8A8_UNORM');
    args.push('--encode', 'basis-lz');
    args.push('--qlevel', String(clampInt(s.etc1sQuality, 1, 255, 128)));
    args.push('--clevel', String(clampInt(s.compressionLevel, 0, 6, 2)));
  } else if (s.codec === 'uastc') {
    args.push('--format', srgb ? 'R8G8B8A8_SRGB' : 'R8G8B8A8_UNORM');
    args.push('--encode', 'uastc');
    args.push('--uastc-quality', String(clampInt(s.qualityLevel, 0, 4, 2)));
    if (s.rdo) {
      args.push('--uastc-rdo');
      const lambda = Number(s.rdoQuality);
      args.push('--uastc-rdo-l', String(Number.isFinite(lambda) && lambda > 0 ? lambda : 1.0));
    }
  } else {
    throw new Error(`Unsupported codec: ${s.codec}`);
  }

  // Zstd supercompression is illegal with ETC1S/basis-lz.
  if (s.codec !== 'etc1s' && Number(s.zstdLevel) > 0) {
    args.push('--zstd', String(clampInt(s.zstdLevel, 1, 22, 18)));
  }

  // Normal-map optimization is a Basis-encoder option (not ASTC).
  if (s.normalMap && s.codec !== 'astc') args.push('--normal-mode');

  if (s.mipmaps) args.push('--generate-mipmap');

  // Force the transfer function WITHOUT converting pixels (assign, never
  // convert) so the KTX2 samples byte-for-byte like the source PNG. Default
  // 'linear' (UNORM) keeps gamma-naive 2D engines (Spine/Pixi) from
  // oversaturating. See src/lib/ktx2/presets.ts for the rationale.
  args.push('--assign-tf', srgb ? 'srgb' : 'linear');

  args.push(inPath, outPath);
  return args;
}

// --- operations ------------------------------------------------------------

function firstLine(s) {
  if (!s) return '';
  const t = String(s).trim();
  const nl = t.indexOf('\n');
  return (nl >= 0 ? t.slice(0, nl) : t).slice(0, 500);
}
function withLog(err, log) {
  err.log = log;
  return err;
}

/**
 * Encode `imageBytes` (PNG) to KTX2 with `ktx create`, then decode it back to a
 * PNG with `ktx extract`. Returns both buffers + the commands run (for logs).
 */
export async function convert({ imageBytes, settings }) {
  const r = await resolveKtx();
  if (!r.ok) throw new Error(r.error || 'ktx CLI not available');

  await acquire();
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ktxconv-'));
  try {
    const inPath = path.join(dir, 'in.png');
    const outPath = path.join(dir, 'out.ktx2');
    const decPath = path.join(dir, 'decoded.png');
    await writeFile(inPath, imageBytes);

    const createArgs = buildCreateArgs(settings, inPath, outPath);
    const created = await run(createArgs);
    if (created.code !== 0) {
      throw withLog(
        new Error(`ktx create failed (${created.timedOut ? 'timeout' : 'exit ' + created.code}): ${firstLine(created.stderr)}`),
        `$ ktx ${createArgs.join(' ')}\n${created.stderr}`,
      );
    }

    const extractArgs = ['extract', outPath, decPath];
    const extracted = await run(extractArgs);
    if (extracted.code !== 0) {
      throw withLog(
        new Error(`ktx extract failed (${extracted.timedOut ? 'timeout' : 'exit ' + extracted.code}): ${firstLine(extracted.stderr)}`),
        `$ ktx ${extractArgs.join(' ')}\n${extracted.stderr}`,
      );
    }

    const ktx2 = await readFile(outPath);
    const png = await readFile(decPath);
    const log = `$ ktx ${createArgs.join(' ')}\n$ ktx ${extractArgs.join(' ')}`;
    return { ktx2, png, log };
  } finally {
    release();
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Decode a (possibly compressed) KTX2 back to a PNG via `ktx extract`. */
export async function decode(ktx2Bytes) {
  const r = await resolveKtx();
  if (!r.ok) throw new Error(r.error || 'ktx CLI not available');

  await acquire();
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ktxdec-'));
  try {
    const inPath = path.join(dir, 'in.ktx2');
    const outPath = path.join(dir, 'out.png');
    await writeFile(inPath, ktx2Bytes);
    const args = ['extract', inPath, outPath];
    const extracted = await run(args);
    if (extracted.code !== 0) {
      throw new Error(`ktx extract failed (${extracted.timedOut ? 'timeout' : 'exit ' + extracted.code}): ${firstLine(extracted.stderr)}`);
    }
    const png = await readFile(outPath);
    return { png };
  } finally {
    release();
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
