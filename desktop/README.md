# BlendForge Desktop (Windows .exe) — original Electron shell

This is our own desktop packaging for BlendForge: a small Electron shell
(`main.js` + `serve.js`, both original code in this repo) that serves the
BlendForge web build (`dist/`) from a loopback HTTP server and opens it in a
native window. It is the Windows counterpart of the Android APK pipeline.

## Run it (developer)

Prereq: Node 20+. From the repo root, build the web app once:

```bash
npm ci            # repo root deps (builds the web app toolchain)
npm run build     # creates dist/
cd desktop
npm ci            # Electron + electron-builder
npm start         # copies ../dist in and launches the desktop app
```

## Build the Windows .exe

```bash
cd desktop
npm run prepare:web   # rebuild web + copy dist/ here
npm run dist:win      # electron-builder --win
```

Output in `desktop/release/`:
- `BlendForge-<version>-setup.exe` — installer (per-user, desktop + Start Menu shortcuts)
- `BlendForge-<version>-portable.exe` — single-file portable build, no install

## Release automation

`.github/workflows/release-windows.yml` builds both EXEs on a Windows runner
and attaches them to the same GitHub Release as the Android APK
(`blendforge-<tag>.apk`). Dispatch it with a tag (e.g. `v1.4.0`) — or just
push a `v*` tag and both release workflows run.

Notes: builds are unsigned (no code-signing certificate), so Windows
SmartScreen may warn on first launch — choose "More info → Run anyway".
