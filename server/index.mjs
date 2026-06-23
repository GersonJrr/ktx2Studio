/**
 * Local sidecar server for Spine KTX2 Studio.
 *
 * Bridges the browser app to the native Khronos `ktx` CLI (see ktx.mjs) and the
 * native `ffmpeg` CLI (see ffmpeg.mjs). Runs alongside Vite (`npm run dev:all`);
 * the Vite dev server proxies `/api` here.
 *
 *   GET  /api/ktx/health    → { ok, version, path, error? }
 *   POST /api/ktx/convert   → multipart { image, settings } → { ktx2Base64, pngBase64, log }
 *   POST /api/ktx/decode    → raw KTX2 bytes → { pngBase64 }
 *   GET  /api/audio/health  → { ok, version, path, error? }
 *   POST /api/audio/convert → multipart { audio, settings } → { webmBase64, originalSize, encodedSize, log }
 */
import express from 'express';
import multer from 'multer';
import * as ktx from './ktx.mjs';
import * as ffmpeg from './ffmpeg.mjs';

const PORT = Number(process.env.KTX_SERVER_PORT) || 8787;
const MAX_UPLOAD = Number(process.env.KTX_MAX_UPLOAD) || 64 * 1024 * 1024; // 64 MB
const AUDIO_MAX_UPLOAD = Number(process.env.AUDIO_MAX_UPLOAD) || 256 * 1024 * 1024; // 256 MB

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD } });
// MP3s (esp. long tracks) routinely exceed the 64 MB texture cap, so audio gets
// its own, larger limit.
const uploadAudio = multer({ storage: multer.memoryStorage(), limits: { fileSize: AUDIO_MAX_UPLOAD } });

// Minimal CORS so the endpoints also work when hit directly (the Vite proxy
// keeps it same-origin in dev, so this is just defensive).
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.get('/api/ktx/health', async (_req, res) => {
  try {
    const info = await ktx.health();
    res.json(info);
  } catch (e) {
    res.json({ ok: false, error: String(e?.message || e) });
  }
});

app.post('/api/ktx/convert', upload.single('image'), async (req, res) => {
  try {
    if (!req.file) return res.status(422).json({ error: 'Missing "image" file part.' });
    let settings;
    try {
      settings = JSON.parse(req.body?.settings ?? '');
    } catch {
      return res.status(422).json({ error: 'Invalid or missing "settings" JSON.' });
    }
    const { ktx2, png, log } = await ktx.convert({ imageBytes: req.file.buffer, settings });
    console.log(`[ktx] convert ok (${ktx2.length} B ktx2)\n${log}`);
    res.json({ ktx2Base64: ktx2.toString('base64'), pngBase64: png.toString('base64'), log });
  } catch (e) {
    console.error(`[ktx] convert failed: ${e?.message || e}`);
    res.status(500).json({ error: String(e?.message || e), log: e?.log });
  }
});

app.post(
  '/api/ktx/decode',
  express.raw({ type: () => true, limit: MAX_UPLOAD }),
  async (req, res) => {
    try {
      if (!req.body || !req.body.length) return res.status(422).json({ error: 'Empty KTX2 body.' });
      const { png } = await ktx.decode(req.body);
      res.json({ pngBase64: png.toString('base64') });
    } catch (e) {
      console.error(`[ktx] decode failed: ${e?.message || e}`);
      res.status(500).json({ error: String(e?.message || e) });
    }
  },
);

// --- audio (ffmpeg) --------------------------------------------------------

app.get('/api/audio/health', async (_req, res) => {
  try {
    const info = await ffmpeg.health();
    res.json(info);
  } catch (e) {
    res.json({ ok: false, error: String(e?.message || e) });
  }
});

app.post('/api/audio/convert', uploadAudio.single('audio'), async (req, res) => {
  try {
    if (!req.file) return res.status(422).json({ error: 'Missing "audio" file part.' });
    let settings;
    try {
      settings = JSON.parse(req.body?.settings ?? '');
    } catch {
      return res.status(422).json({ error: 'Invalid or missing "settings" JSON.' });
    }
    const originalSize = req.file.buffer.length;
    const { webm, log } = await ffmpeg.convert({
      audioBytes: req.file.buffer,
      inputName: req.file.originalname,
      settings,
    });
    console.log(`[audio] convert ok: ${req.file.originalname} ${originalSize} → ${webm.length} B`);
    res.json({
      webmBase64: webm.toString('base64'),
      originalSize,
      encodedSize: webm.length,
      log,
    });
  } catch (e) {
    console.error(`[audio] convert failed: ${e?.message || e}`);
    res.status(500).json({ error: String(e?.message || e), log: e?.log });
  }
});

const server = app.listen(PORT, () => {
  console.log(`[ktx] sidecar listening on http://localhost:${PORT}`);
  ktx
    .health()
    .then((h) => {
      if (h.ok) console.log(`[ktx] KTX-Software ${h.version} at ${h.path}`);
      else console.warn(`[ktx] ${h.error}`);
    })
    .catch((e) => console.warn(`[ktx] health check failed: ${e?.message || e}`));
  ffmpeg
    .health()
    .then((h) => {
      if (h.ok) console.log(`[audio] ${h.version} at ${h.path}`);
      else console.warn(`[audio] ${h.error}`);
    })
    .catch((e) => console.warn(`[audio] health check failed: ${e?.message || e}`));
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(
      `[ktx] Port ${PORT} is already in use. Set KTX_SERVER_PORT to a free port ` +
        `and update the '/api' proxy target in vite.config.ts to match.`,
    );
  } else {
    console.error('[ktx] server error:', e);
  }
  process.exit(1);
});
