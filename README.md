# Spine KTX2 Studio

A professional, browser-based studio for game developers that converts **Spine
atlas textures from PNG/WebP to KTX2** — preserving the entire Spine project and
maximizing GPU performance.

Built for PixiJS, the official Spine Runtime, WebGL and WebGPU workflows.

> **The contract:** only the *texture source* changes. Atlas coordinates, UVs,
> regions, rotations, offsets, padding, bones, meshes, weights, animations,
> skins, slots and attachments are **never** touched. The studio rewrites atlas
> page references byte-for-byte (only the image file name changes) and re-wraps
> the pixels as KTX2.

## Highlights

- **Dual live Spine viewer** — original (left) vs. converted KTX2 (right) render
  simultaneously with shared play/pause, animation & skin selectors, zoom, pan,
  rotate, background color, grid, pixel-perfect, wireframe/mesh, bounding boxes,
  and a per-side HUD (FPS, draws, GPU estimate, canvas resolution, pages).
- **Image comparison** — original → converted → difference heatmap, with SSIM,
  PSNR, estimated quality %, compression ratio, alpha precision, gradient &
  edge preservation, and artifact detection. Warns below a configurable quality
  floor (default 98%).
- **Conversion presets** — Ultra (UASTC/ASTC 4×4), Balanced (ASTC 6×6),
  Performance (ETC1S / Basis Universal), and full Custom control (codec, quality,
  compression effort, RDO, Zstandard, mipmaps, color space, alpha weighting,
  normal-map mode, threads, PNG fallback).
- **Spine validation** — missing textures, broken references, duplicate regions,
  invalid page sizes, bad offsets/rotations, region overflow, non-power-of-two
  and oversized textures, runtime-version mismatch, plus a VRAM estimate.
- **Atlas preservation** — never repacks, resizes, crops, or edits UVs/regions/
  meshes/animation data. Optionally repoints atlas references PNG → KTX2.
- **Export** — a runtime-ready ZIP: rewritten atlas, KTX2 textures, untouched
  skeleton, optional PNG fallbacks, conversion/quality/memory/compression
  reports, and a `metadata.json`.
- **Performance & device analysis** — download/VRAM/RAM savings, load & FPS
  estimates, mobile/desktop scores, and optimal-codec recommendations per target
  (Android, iPhone, iPad, Desktop, Steam Deck, low-end), driven by live GPU
  feature detection (ASTC/ETC2/BC7/S3TC/PVRTC, WebGL1/2, WebGPU).

## Tech stack

React · TypeScript · Vite · Tailwind CSS v4 · **PixiJS v8** ·
**official Spine Runtime** (`@esotericsoftware/spine-pixi-v8`, 4.x) · Basis
Universal encoder/transcoder (WASM) · Web Workers · OffscreenCanvas · JSZip.

## Getting started

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production build to dist/
npm run preview  # preview the production build
```

Drag a Spine export (the `.json`/`.skel`, its `.atlas`, and the page `.png`/
`.webp` files) onto the window, choose a preset, hit **Convert**, then
**Compare** / **Report** / **Download ZIP**.

### Native sidecar (KTX + audio)

Real conversions are driven by a local Node/Express sidecar (`server/`) that
shells out to native CLIs. Run both processes together:

```bash
npm run dev:all   # Vite (5173) + sidecar (8787)
```

Install the tools you need (each resolved as env override → `PATH` → default
Windows path; the UI shows a health badge + **Recheck** if missing):

- **KTX-Software** (`ktx`) — texture → KTX2. Windows-x64 build from the
  [KTX-Software releases](https://github.com/KhronosGroup/KTX-Software/releases),
  or set `KTX_BIN`.
- **FFmpeg** (`ffmpeg`) — required for the audio converter below.
  `winget install Gyan.FFmpeg` (or `choco install ffmpeg`, or set `FFMPEG_BIN`).
  Reopen the terminal so `ffmpeg` is on `PATH`, then restart the sidecar.

## Audio converter — `/audio`

A standalone batch converter at http://localhost:5173/audio that transcodes
**MP3 → WebM/Opus** via the native `ffmpeg` sidecar (smaller files, kept
quality). Drag in a batch of `.mp3`, pick an Opus quality preset
(64 / 96 / 128 kbps VBR — default **96k**) or a custom bitrate, optionally turn
on the **voice** profile, then **Converter**. Each row shows before → after size
and % saved; download files individually or all at once as a `.zip`.

Audio env vars: `FFMPEG_TIMEOUT_MS` (default 120000), `FFMPEG_CONCURRENCY`
(default 1), `AUDIO_MAX_UPLOAD` (default 256 MB).

## Encoder modes

The studio always works with **zero configuration**: with no encoder present it
writes **valid, lossless uncompressed RGBA8 KTX2** and measures a real (lossless)
round-trip. To produce real **UASTC / ETC1S / ASTC** and measure true codec
quality, drop the Basis Universal WASM builds into `public/basis/` — see
[`public/basis/README.md`](public/basis/README.md). The toolbar badge shows the
active mode after a conversion.

## Project layout

```
src/
  lib/
    spine/        atlas parsing (official reader), byte-preserving rewrite, validation
    ktx2/         container format, uncompressed writer, reader, Basis WASM glue, presets
    image/        decode/encode, SSIM/PSNR/heatmap metrics
    device/       GPU capability detection
    perf/         performance & per-target estimation
    export/       ZIP packaging + reports
  workers/        conversion worker (decode → encode → transcode → measure)
  components/     viewer (Pixi+Spine), compare, report, layout chrome, UI primitives
  state/          Zustand store orchestrating the pipeline
scripts/          standalone sanity checks (KTX2 round-trip, rewrite/validation)
```

## Sanity checks

```bash
npx tsx scripts/ktx2-roundtrip.ts                              # KTX2 container is lossless & valid
TSX_TSCONFIG_PATH=tsconfig.app.json npx tsx scripts/spine-logic.ts   # rewrite preserves bytes; validation fires
```

## Notes & honesty

- Quality metrics reflect the **actual round-trip**: in lossless-fallback mode
  they read ~100% by definition (clearly labeled); with the Basis encoder
  installed they reflect the true lossy codec.
- Download size / VRAM / FPS figures are **codec-model estimates** (projections
  of what the chosen block format achieves on real GPUs), so they remain
  meaningful even before the encoder is installed. The *actual* exported KTX2
  byte sizes are reported separately in the compression report.
- Multi-threaded encoding needs cross-origin isolation (COOP/COEP) for
  `SharedArrayBuffer`; left disabled by default so CDN/script assets load
  cleanly. The encoder runs single-threaded otherwise.
