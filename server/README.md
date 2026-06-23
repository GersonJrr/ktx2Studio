# KTX sidecar server

This small Node server lets the (browser-based) Spine KTX2 Studio drive the
**official Khronos `ktx` CLI** (KTX-Software) for encoding. A browser can't run
a native binary, so the app POSTs each atlas page here; the server runs
`ktx create` (encode) + `ktx extract` (decode for preview/metrics) and returns
the bytes.

## 1. Install KTX-Software (the `ktx` binary)

Download the official Windows build from the Releases page:
<https://github.com/KhronosGroup/KTX-Software/releases>

The installer puts `ktx.exe` at `C:\Program Files\KTX-Software\bin\ktx.exe` and
usually adds it to `PATH`. Verify:

```powershell
ktx --version
```

If `ktx` is not on `PATH`, point the server at it explicitly:

```powershell
$env:KTX_BIN = "C:\Program Files\KTX-Software\bin\ktx.exe"
```

## 2. Run

```powershell
npm install          # first time only (express, multer, concurrently)
npm run dev:all      # Vite (5173) + this server (8787) together
```

Or run the server on its own: `npm run server`.

The app calls `/api/...`, which Vite proxies to this server. When the server or
the `ktx` binary is unavailable, the **Convert** button is disabled and the
toolbar shows a status badge (click it to re-check after starting the server).

## Endpoints

- `GET  /api/ktx/health` → `{ ok, version, path, error? }`
- `POST /api/ktx/convert` → multipart `image` (PNG) + `settings` (JSON) → `{ ktx2Base64, pngBase64, log }`
- `POST /api/ktx/decode` → raw KTX2 bytes → `{ pngBase64 }`

## Environment variables

| Var | Default | Meaning |
|-----|---------|---------|
| `KTX_BIN` | (auto) | Absolute path to `ktx.exe`. Overrides PATH/default lookup. |
| `KTX_SERVER_PORT` | `8787` | Port to listen on. **Keep in sync with the `/api` proxy in `vite.config.ts`.** |
| `KTX_TIMEOUT_MS` | `120000` | Per-invocation timeout (a slow high-effort encode is killed after this). |
| `KTX_CONCURRENCY` | `1` | Max concurrent `ktx` processes (each is already multi-threaded). |
| `KTX_MAX_UPLOAD` | `67108864` | Max upload size in bytes (64 MB). |

## Production note

`npm run build` produces a **static** SPA (`dist/`). This sidecar must run as a
separate process (it spawns a native binary, so it can't live on a static CDN).
To deploy, serve `dist/` behind a reverse proxy that forwards `/api` to this
server. Without a reachable `/api`, conversion stays disabled.
