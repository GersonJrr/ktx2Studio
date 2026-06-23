/**
 * Thin wrapper around the native `ffmpeg` CLI for batch audio transcoding.
 *
 * The browser cannot run a native binary, so this module (loaded by the local
 * sidecar in index.mjs) shells out to `ffmpeg` to transcode MP3 → WebM/Opus:
 *   - `libopus` gives excellent quality-per-byte; VBR by default.
 *   - The container is forced to `webm` and any cover-art video stream dropped.
 *
 * Mirrors the resolution/spawn/concurrency pattern in ktx.mjs so the two
 * sidecars behave identically (env override → PATH → default Windows path).
 */
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_WINDOWS_PATHS = [
  'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe',
  'C:\\ffmpeg\\bin\\ffmpeg.exe',
];
const TIMEOUT_MS = Number(process.env.FFMPEG_TIMEOUT_MS) || 120000;
const MAX_CONCURRENCY = Math.max(1, Number(process.env.FFMPEG_CONCURRENCY) || 1);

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
 * does NOT apply Windows PATHEXT, so a bare `ffmpeg` often fails to locate
 * `ffmpeg.exe`. Scanning PATH + PATHEXT here makes resolution reliable.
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

/**
 * `winget install Gyan.FFmpeg` drops the exe in a versioned package folder and
 * (often) does NOT add it to PATH, so probe those locations explicitly:
 *   %LOCALAPPDATA%\Microsoft\WinGet\Links\ffmpeg.exe          (shim, when present)
 *   %LOCALAPPDATA%\Microsoft\WinGet\Packages\Gyan.FFmpeg_*\ffmpeg-*\bin\ffmpeg.exe
 */
function findWingetFfmpeg() {
  const local = process.env.LOCALAPPDATA;
  if (!local) return [];
  const found = [];
  const link = path.join(local, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe');
  if (existsSync(link)) found.push(link);
  const pkgRoot = path.join(local, 'Microsoft', 'WinGet', 'Packages');
  try {
    for (const entry of readdirSync(pkgRoot)) {
      if (!/^Gyan\.FFmpeg/i.test(entry)) continue;
      const dir = path.join(pkgRoot, entry);
      for (const sub of readdirSync(dir)) {
        const cand = path.join(dir, sub, 'bin', 'ffmpeg.exe');
        if (existsSync(cand)) found.push(cand);
      }
    }
  } catch { /* pkgRoot may not exist */ }
  return found;
}

/** Resolve the `ffmpeg` binary: FFMPEG_BIN → PATH → default Windows install path. */
async function resolveFfmpeg() {
  if (resolution) return resolution;

  const candidates = [];
  if (process.env.FFMPEG_BIN) candidates.push(process.env.FFMPEG_BIN);
  const onPath = findOnPath('ffmpeg');
  if (onPath) candidates.push(onPath);
  if (process.platform === 'win32') {
    for (const p of DEFAULT_WINDOWS_PATHS) if (existsSync(p)) candidates.push(p);
    candidates.push(...findWingetFfmpeg());
  }
  // De-dup while preserving order.
  const tried = [...new Set(candidates)];

  let lastErr = '';
  for (const cand of tried) {
    const r = await runWith(cand, ['-version'], { timeoutMs: 10000 });
    if (r.code === 0) {
      // First line looks like: "ffmpeg version 6.1.1-full_build-www.gyan.dev ..."
      const version = (r.stdout + r.stderr).trim().split('\n')[0].trim() || 'unknown';
      resolution = { ok: true, path: cand, version };
      return resolution;
    }
    lastErr = (r.stderr || r.error?.message || `exit ${r.code}`).trim();
  }

  const triedList = tried.length ? tried.join(', ') : '(no candidates found)';
  resolution = {
    ok: false,
    error:
      `ffmpeg CLI not found. Tried: ${triedList}. ` +
      `Install FFmpeg (e.g. \`winget install Gyan.FFmpeg\`) or set FFMPEG_BIN to ffmpeg.exe. ` +
      `Last error: ${lastErr || 'not found'}`,
  };
  return resolution;
}

function run(args, opts) {
  return runWith(resolution?.path || process.env.FFMPEG_BIN || 'ffmpeg', args, opts);
}

/** Force a fresh binary resolution (used by the /health endpoint + recheck). */
export async function health() {
  resolution = null;
  return resolveFfmpeg();
}

// --- concurrency gate ------------------------------------------------------
// Each `ffmpeg` invocation is already multi-threaded, so we serialize calls by
// default to avoid CPU thrash. Override with FFMPEG_CONCURRENCY.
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

function clampInt(n, lo, hi, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

/**
 * Map audio settings → `ffmpeg` arguments for MP3 → WebM/Opus.
 * Pure + validated. `mode` picks the Opus application profile:
 *   - 'audio' (default): general music/audio.
 *   - 'voice': tuned for speech (`voip`), great for narration/SFX.
 */
export function buildArgs(settings, inPath, outPath) {
  const s = settings || {};
  const bitrate = clampInt(s.bitrateKbps, 8, 510, 96);
  const application = s.mode === 'voice' ? 'voip' : 'audio';
  return [
    '-hide_banner',
    '-nostdin',
    '-y',
    '-i', inPath,
    '-map', '0:a:0',   // first audio stream only
    '-vn',             // drop any cover-art / video stream
    '-c:a', 'libopus',
    '-b:a', `${bitrate}k`,
    '-vbr', 'on',
    '-application', application,
    '-f', 'webm',
    outPath,
  ];
}

// --- operations ------------------------------------------------------------

function firstLine(s) {
  if (!s) return '';
  const t = String(s).trim();
  const nl = t.indexOf('\n');
  return (nl >= 0 ? t.slice(0, nl) : t).slice(0, 500);
}
function lastLines(s, n = 6) {
  if (!s) return '';
  return String(s).trim().split('\n').slice(-n).join('\n');
}
function withLog(err, log) {
  err.log = log;
  return err;
}

/**
 * Transcode `audioBytes` (MP3) to WebM/Opus. Returns the encoded buffer plus
 * the command run (for logs). `inputName` only seeds the temp extension.
 */
export async function convert({ audioBytes, inputName = 'in.mp3', settings }) {
  const r = await resolveFfmpeg();
  if (!r.ok) throw new Error(r.error || 'ffmpeg CLI not available');

  await acquire();
  const dir = await mkdtemp(path.join(os.tmpdir(), 'audioconv-'));
  try {
    const ext = (path.extname(inputName) || '.mp3').toLowerCase();
    const inPath = path.join(dir, `in${ext}`);
    const outPath = path.join(dir, 'out.webm');
    await writeFile(inPath, audioBytes);

    const args = buildArgs(settings, inPath, outPath);
    const res = await run(args);
    if (res.code !== 0 || !existsSync(outPath)) {
      throw withLog(
        new Error(
          `ffmpeg failed (${res.timedOut ? 'timeout' : 'exit ' + res.code}): ${firstLine(res.stderr) || 'no output produced'}`,
        ),
        `$ ffmpeg ${args.join(' ')}\n${res.stderr}`,
      );
    }

    const webm = await readFile(outPath);
    // ffmpeg writes its progress/summary to stderr even on success; keep a tail.
    const log = `$ ffmpeg ${args.join(' ')}\n${lastLines(res.stderr)}`;
    return { webm, log };
  } finally {
    release();
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
