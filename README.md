<div align="center">

<img src="logo.svg" alt="Astronomy Earth Logo" width="84" />

# Antigravity Astronomy Earth

**Real-Time Native 2K 3D WebGL Earth & Live Himawari-9 Satellite Cloud Theme for Google Antigravity**

English | [简体中文](README.zh-CN.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-4CC9F8.svg)](LICENSE)
[![Zero npm Deps](https://img.shields.io/badge/dependencies-0-34D399.svg)](#highlights)
[![AI Tokens](https://img.shields.io/badge/AI%20tokens-0-F6B94E.svg)](#zero-token-zero-bloat-architecture)

<br />

![Astronomy Earth Twilight Preview](docs/previews/twilight-dark.webp)

</div>

---

## Preview

| Day (Dark Theme) | Twilight Terminator (Dark Theme) |
| :---: | :---: |
| ![Day Dark](docs/previews/day-dark.webp) | ![Twilight Dark](docs/previews/twilight-dark.webp) |
| **Night City Lights (Dark Theme)** | **Day (Light Theme)** |
| ![Night Dark](docs/previews/night-dark.webp) | ![Day Light](docs/previews/day-light.webp) |

---

## Highlights

- **True Astronomical Solar Terminator (Zero Fake Loops):** Calculates the real-time subsolar latitude and longitude from your UTC clock (advancing 2.5° every 10 minutes), rendering sunlit oceans, golden-amber twilight penumbra, Rayleigh + Mie atmospheric limb glow, and crisp night-side city lights without artificial cloud oscillation.
- **Live Himawari-9 Satellite Weather Clouds:** Pulls real full-disk GeoColor satellite imagery from NOAA/CIRA RAMMB SLIDER every 10 minutes (matching Himawari-9's native scan cadence), reprojects it from geostationary coordinates to a 4K equirectangular alpha cloud layer, and falls back gracefully to cached clouds when offline.
- **Native 2K (`2560×1440`) Paired Dark & Light UI Theme:** Razor-sharp static WebP (`q=96`) Home wallpapers paired with calm orbital SVG Chat wallpapers and WCAG AA harmonized syntax/UI palettes.
- **Zero External `npm` Dependencies:** Pure Node.js (`>= 20`) with a built-in PNG decoder/encoder, direct Chrome DevTools Protocol (CDP) headless WebGL capture, and `ffmpeg` WebP encoding.
- **Zero AI Tokens & Fixed Disk Footprint:** Runs 100% locally via your OS scheduler. Never calls an LLM, consumes `0` AI credits, uses `0 MB` RAM between runs, and overwrites files in place (~`18.8 MB` total fixed cache + `256 KB` rotating log).

---

## Requirements

- **Node.js `>= 20`** (uses built-in `fetch` and `WebSocket`)
- **Google Chrome, Microsoft Edge, or Chromium** (auto-detected for headless WebGL rendering; override with `CHROME_PATH`)
- **`ffmpeg`** with `libwebp` support (auto-detected from `PATH`; override with `FFMPEG_PATH`)
  - Windows: `winget install Gyan.FFmpeg`
  - macOS: `brew install ffmpeg`
  - Linux (Debian/Ubuntu): `sudo apt install ffmpeg`

---

## Quick Start

### 1. Clone & Install (Windows / macOS / Linux)

```bash
git clone https://github.com/sensen-zero/antigravity-astronomy-earth.git
cd antigravity-astronomy-earth
node scripts/install.mjs
```

The installer automatically:
1. Checks Node.js, Chrome/Edge/Chromium, and `ffmpeg`.
2. Copies the plugin to `~/.gemini/config/plugins/astronomy-earth`.
3. Downloads base Earth textures & Three.js into `~/.gemini/antigravity/plugin_data/astronomy-earth` (auto-seeding the bundled Milky Way nebula backdrops).
4. Fetches the latest live Himawari-9 clouds and renders native 2K Dark & Light wallpapers for your current clock.
5. Registers a silent 10-minute background auto-sync task:
   - **Windows:** Task Scheduler (`AntigravityAstronomyEarthSync`, silent via `wscript.exe` — zero terminal flash)
   - **macOS:** LaunchAgent (`~/Library/LaunchAgents/com.antigravity.astronomy-earth.plist`)
   - **Linux:** User `crontab` entry

### 2. Apply the Theme in Antigravity

1. Open **Antigravity** → **Settings** → **Appearance / Themes**.
2. Select **Astronomy Earth** and click **Apply**.
3. Switch freely between **Dark** and **Light** modes anytime.

---

## Manual Refresh & Customization

### Instant Manual Refresh

- **Windows:** Double-click `scripts/update-now.cmd`
- **macOS / Linux:** Run `./scripts/update-now.sh`
- **Any OS:**
  ```bash
  node ~/.gemini/config/plugins/astronomy-earth/scripts/update-earth.mjs --force --verbose
  ```

### Custom Resolution, Camera Region, or Preview Time

The default camera focuses on **East Asia / Western Pacific** (`viewLat=24.0`, `viewLon=112.0`) to align with Himawari-9's real-time coverage, at `2560×1440`. You can customize any parameter via CLI flags or environment variables:

```bash
# Render at 1080p
node scripts/update-earth.mjs --width 1920 --height 1080

# Center on another region (uses global fallback clouds outside Himawari-9's disk)
node scripts/update-earth.mjs --view-lat 35.0 --view-lon 139.0

# Render Earth at a specific UTC timestamp (great for previewing sunrise/sunset)
node scripts/update-earth.mjs --iso "2026-12-25T09:45:00Z" --skip-fetch --out-dir ./preview

# Install with a custom sync interval (e.g. every 15 minutes) or without a background schedule
node scripts/install.mjs --interval 15
node scripts/install.mjs --no-schedule
```

Supported environment variables: `EARTH_WIDTH`, `EARTH_HEIGHT`, `EARTH_VIEW_LAT`, `EARTH_VIEW_LON`, `ASTRONOMY_EARTH_DATA_DIR`, `CHROME_PATH`, `FFMPEG_PATH`.

---

## Zero-Token, Zero-Bloat Architecture

| Location | Size | Behavior |
| :--- | :---: | :--- |
| `~/.gemini/config/plugins/astronomy-earth` | ~`1.2 MB` | Theme JSON, scripts, bundled nebula backdrops, and in-place overwritten WebP wallpapers |
| `~/.gemini/antigravity/plugin_data/astronomy-earth` | ~`17.9 MB` | Cached Earth textures, Three.js, and in-place overwritten live Himawari-9 cloud maps |
| `sync.log` | `<= 512 KB` | Auto-rotates at `256 KB` (`sync.log` + `sync.log.old`) |
| OS Temp Directory | `0 B` after run | Ephemeral headless Chrome profile & PNG frames are cleaned with retry backoff in `finally` |

---

## Uninstall

```bash
# Remove only the background auto-refresh schedule
node scripts/uninstall.mjs

# Completely remove scheduler, installed plugin, and cached textures/clouds
node scripts/uninstall.mjs --purge
```

---

## Attribution & Data Sources

- **Live Satellite Cloud Imagery:** JMA **Himawari-9** GeoColor full-disk imagery via [NOAA / CIRA RAMMB SLIDER](https://rammb-slider.cira.colostate.edu/). Please keep polling intervals respectful (`>= 10 minutes`; the installer enforces a `>= 5 minutes` floor).
- **Base Earth Textures:** [NASA Blue Marble](https://visibleearth.nasa.gov/) & [NASA Black Marble 2016](https://earthobservatory.nasa.gov/features/NightLights), downloaded directly to your local cache at install time via open mirrors (`three.js` / `webgl-earth`).
- **3D Rendering Engine:** [Three.js](https://threejs.org/) (MIT License), fetched locally on first run.

---

## License

[MIT](LICENSE)
