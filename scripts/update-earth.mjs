#!/usr/bin/env node
// scripts/update-earth.mjs
// V4.4 Real-Time 10-Min Ultra-Sharp Native-2K (2560x1440) Still 3D WebGL Earth wallpaper renderer & automated updater for Antigravity.
// - Computes exact astronomical subsolar coordinates from real current UTC time (or --iso <timestamp>)
// - Syncs live 4K (4096x2048) Himawari-9 satellite clouds (via fetch-live-clouds.mjs, offline-safe)
// - Always re-renders on every 10-minute sync (Sun moves 2.5° every 10 min even if satellite timestamp hasn't ticked yet)
// - Renders a single ultra-crisp native 2560x1440 WebGL frame per mode (ZERO fake loop / ZERO cloud oscillation)
// - Encodes directly to static single-frame WebP (libwebp q=96 -> fallback [96, 92, 88], <= 3.85 MiB) via ffmpeg pipe:1 + atomic rename
//
// Zero AI tokens, zero external npm dependencies, zero hardcoded drive letters.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(PLUGIN_ROOT, 'assets');
const DATA_DIR = process.env.ASTRONOMY_EARTH_DATA_DIR
  ? path.resolve(process.env.ASTRONOMY_EARTH_DATA_DIR)
  : path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'astronomy-earth');
const TEXTURES_DIR = path.join(DATA_DIR, 'textures');
const VENDOR_DIR = path.join(DATA_DIR, 'vendor');
const LIVE_DIR = path.join(DATA_DIR, 'live');
const LOG_FILE = path.join(DATA_DIR, 'sync.log');

const DEFAULT_WIDTH = Math.max(640, Math.min(3840, Number(process.env.EARTH_WIDTH) || 2560));
const DEFAULT_HEIGHT = Math.max(360, Math.min(2160, Number(process.env.EARTH_HEIGHT) || 1440));
const DEFAULT_VIEW_LAT = Number.isFinite(Number(process.env.EARTH_VIEW_LAT)) ? Number(process.env.EARTH_VIEW_LAT) : 24.0;
const DEFAULT_VIEW_LON = Number.isFinite(Number(process.env.EARTH_VIEW_LON)) ? Number(process.env.EARTH_VIEW_LON) : 112.0;
const MAX_WEBP_BYTES = Math.floor(3.85 * 1024 * 1024); // Strict safety margin under 4 MiB limit
const WEBP_QUALITY_LADDER = [96, 92, 88];
const WEBP_COMPRESSION_LEVEL = 5;

fs.mkdirSync(ASSETS_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

function log(msg) {
  const now = new Date();
  const stamp = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19);
  const line = `${stamp} ${msg}\n`;
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 256 * 1024) {
      fs.renameSync(LOG_FILE, LOG_FILE + '.old');
    }
    fs.appendFileSync(LOG_FILE, line, 'utf8');
  } catch {}
  if (process.stdout.isTTY || process.argv.includes('--verbose')) {
    process.stdout.write(line);
  }
}

// ---------------- CLI Argument Parser ----------------
function parseArgs(argv) {
  const opts = {
    iso: null,
    outDir: ASSETS_DIR,
    mode: 'both', // 'dark' | 'light' | 'both'
    still: false,
    skipFetch: false,
    force: false,
    verbose: false,
    width: DEFAULT_WIDTH,
    height: DEFAULT_HEIGHT,
    viewLat: DEFAULT_VIEW_LAT,
    viewLon: DEFAULT_VIEW_LON,
    help: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--iso' && argv[i + 1]) opts.iso = argv[++i];
    else if ((a === '--out-dir' || a === '--preview-dir') && argv[i + 1]) opts.outDir = path.resolve(argv[++i]);
    else if (a === '--mode' && argv[i + 1]) opts.mode = argv[++i].toLowerCase();
    else if (a === '--width' && argv[i + 1]) opts.width = Math.max(640, Math.min(3840, Number(argv[++i]) || DEFAULT_WIDTH));
    else if (a === '--height' && argv[i + 1]) opts.height = Math.max(360, Math.min(2160, Number(argv[++i]) || DEFAULT_HEIGHT));
    else if (a === '--view-lat' && argv[i + 1]) opts.viewLat = Number(argv[++i]);
    else if (a === '--view-lon' && argv[i + 1]) opts.viewLon = Number(argv[++i]);
    else if (a === '--still') opts.still = true;
    else if (a === '--skip-fetch') opts.skipFetch = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--verbose') opts.verbose = true;
  }
  return opts;
}

function printHelp() {
  console.log(`Antigravity Astronomy Earth — Real-Time 3D WebGL Earth Renderer (V4.4)

Usage:
  node scripts/update-earth.mjs [options]

Options:
  --iso <ISO-8601>    Render Earth at a specific UTC timestamp (default: now)
  --mode <mode>       dark | light | both (default: both)
  --out-dir <dir>     Output directory (default: ../assets)
  --width <px>        Render width in pixels (default: 2560, env: EARTH_WIDTH)
  --height <px>       Render height in pixels (default: 1440, env: EARTH_HEIGHT)
  --view-lat <deg>    Camera latitude in degrees (default: 24.0, env: EARTH_VIEW_LAT)
  --view-lon <deg>    Camera longitude in degrees (default: 112.0, env: EARTH_VIEW_LON)
  --still             Output lossless PNG instead of WebP
  --skip-fetch        Skip fetching live Himawari-9 clouds (use cached clouds)
  --force             Force re-fetch of latest Himawari-9 cloud frame
  --verbose           Print detailed sync progress to stdout
  -h, --help          Show this help message
`);
}

// ---------------- Exact Astronomical Subsolar Coordinates ----------------
export function computeSubsolarPoint(date) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0; // Days since J2000.0

  const deg2rad = Math.PI / 180;
  const rad2deg = 180 / Math.PI;
  const norm360 = (d) => ((d % 360) + 360) % 360;

  const L = norm360(280.460 + 0.9856474 * n);
  const g = norm360(357.528 + 0.9856003 * n);
  const lambda = L + 1.915 * Math.sin(g * deg2rad) + 0.020 * Math.sin(2 * g * deg2rad);
  const eps = 23.439 - 0.0000004 * n;

  const sinLambda = Math.sin(lambda * deg2rad);
  const cosLambda = Math.cos(lambda * deg2rad);
  const sinEps = Math.sin(eps * deg2rad);
  const cosEps = Math.cos(eps * deg2rad);

  const subsolarLat = Math.asin(sinEps * sinLambda) * rad2deg;
  const raDeg = norm360(Math.atan2(cosEps * sinLambda, cosLambda) * rad2deg);
  const gmstDeg = norm360(280.46061837 + 360.98564736629 * n);

  let subsolarLon = ((raDeg - gmstDeg + 540) % 360) - 180;
  if (subsolarLon < -180) subsolarLon += 360;

  return { subsolarLat, subsolarLon };
}

// ---------------- Dynamic Tool Discovery (Zero Hardcoded Drive Letters!) ----------------
export function resolveFfmpeg() {
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of pathDirs) {
    const direct = path.join(dir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
    if (fs.existsSync(direct) && fs.statSync(direct).isFile()) {
      const head = fs.readFileSync(direct).subarray(0, 2).toString('ascii');
      if (process.platform !== 'win32' || head === 'MZ') return direct;
    }
    if (process.platform === 'win32') {
      const shim = path.join(dir, 'ffmpeg.cmd');
      if (fs.existsSync(shim)) {
        const text = fs.readFileSync(shim, 'utf8');
        const m = text.match(/"([^"]*ffmpeg\.exe)"/i) || text.match(/([^\s"]+ffmpeg\.exe)/i);
        if (m && fs.existsSync(m[1])) return m[1];
      }
    }
  }
  if (process.platform !== 'win32') {
    for (const c of ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg']) {
      if (fs.existsSync(c)) return c;
    }
  }
  return 'ffmpeg';
}

export function resolveBrowser() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = [];
  if (process.platform === 'win32') {
    const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
    const rels = [
      path.join('Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join('Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join('Chromium', 'Application', 'chrome.exe'),
    ];
    for (const r of roots) {
      for (const rel of rels) candidates.push(path.join(r, rel));
    }
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    );
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/microsoft-edge'
    );
  }
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  const names = process.platform === 'win32' ? ['chrome.exe', 'msedge.exe'] : ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge'];
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of pathDirs) {
    for (const n of names) {
      const p = path.join(dir, n);
      if (fs.existsSync(p)) return p;
    }
  }
  throw new Error('Could not locate Chrome, Edge, or Chromium executable (set CHROME_PATH if installed elsewhere).');
}

// ---------------- Asset Discovery ----------------
function findFirstExisting(dir, candidates) {
  for (const name of candidates) {
    const full = path.join(dir, name);
    if (fs.existsSync(full) && fs.statSync(full).size > 256) return name;
  }
  return null;
}

function discoverAssets() {
  const threeFile = findFirstExisting(VENDOR_DIR, ['three.module.min.js', 'three.min.js', 'three.module.js']);
  if (!threeFile) throw new Error(`Missing Three.js in ${VENDOR_DIR}. Run fetch-textures.mjs first.`);

  const dayFile = findFirstExisting(TEXTURES_DIR, [
    'earth-day.jpg', 'earth-day.png', 'earth_day.jpg', 'earth-blue-marble.jpg', 'blue-marble.jpg',
  ]);
  const nightFile = findFirstExisting(TEXTURES_DIR, [
    'earth-night.jpg', 'earth-night.png', 'earth_night.jpg', 'earth-black-marble.jpg', 'black-marble.jpg',
  ]);
  const specFile = findFirstExisting(TEXTURES_DIR, [
    'earth-specular.png', 'earth-specular.jpg', 'earth-spec.jpg', 'earth-spec.png', 'earth-water.png', 'earth-water.jpg',
  ]);
  const bumpFile = findFirstExisting(TEXTURES_DIR, [
    'earth-bump.jpg', 'earth-bump.png', 'earth-topology.png', 'earth-topology.jpg',
  ]);
  const normalFile = findFirstExisting(TEXTURES_DIR, [
    'earth-normal.jpg', 'earth-normal.png', 'earth_normal.jpg', 'earth_normal.png',
  ]);
  const nebDarkFile = findFirstExisting(TEXTURES_DIR, ['nebula-dark.jpg', 'nebula-dark.png']);
  const nebLightFile = findFirstExisting(TEXTURES_DIR, ['nebula-light.jpg', 'nebula-light.png']);
  const cloudsFbFile = findFirstExisting(TEXTURES_DIR, ['earth-clouds-fallback.png', 'earth-clouds.png', 'earth-clouds.jpg']);
  const cloudsLiveFile = findFirstExisting(LIVE_DIR, ['latest-clouds-equirect.png', 'latest-clouds.png']);

  if (!dayFile || !nightFile) {
    throw new Error(`Missing Earth day/night textures in ${TEXTURES_DIR}. Run fetch-textures.mjs first.`);
  }

  return {
    threeFile,
    threeKind: 'esm',
    dayFile,
    nightFile,
    specFile,
    bumpFile,
    normalFile,
    nebDarkFile,
    nebLightFile,
    cloudsFbFile,
    cloudsLiveFile,
  };
}

// ---------------- Local Ephemeral HTTP Asset Server (Zero CORS Issues) ----------------
const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
};

function startLocalServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        const pathname = decodeURIComponent(reqUrl.pathname);
        let filePath = null;
        if (pathname === '/' || pathname === '/earth-scene.html') {
          filePath = path.join(__dirname, 'earth-scene.html');
        } else if (pathname.startsWith('/vendor/')) {
          filePath = path.join(VENDOR_DIR, path.basename(pathname));
        } else if (pathname.startsWith('/textures/')) {
          filePath = path.join(TEXTURES_DIR, path.basename(pathname));
        } else if (pathname.startsWith('/live/')) {
          filePath = path.join(LIVE_DIR, path.basename(pathname));
        }
        if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_MAP[ext] || 'application/octet-stream',
          'Cache-Control': 'no-store',
        });
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

// ---------------- Zero-Dependency Chrome DevTools Protocol (CDP) Client ----------------
class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', (e) => reject(new Error(`CDP WebSocket error: ${e?.message || 'failed'}`)));
      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
          else res(msg.result);
        }
      });
      ws.addEventListener('close', () => {
        for (const { reject: rej } of this.pending.values()) rej(new Error('CDP socket closed'));
        this.pending.clear();
      });
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try {
      this.ws?.close();
    } catch {}
  }
}

async function launchBrowserCdp(browserBin, width, height) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-earth-chrome-'));
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-extensions',
    '--disable-gpu-sandbox',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--hide-scrollbars',
    '--mute-audio',
    `--window-size=${width},${height}`,
    'about:blank',
  ];

  const proc = spawn(browserBin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

  const devToolsUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => reject(new Error(`Browser startup timed out: ${stderr.slice(0, 400)}`)), 15000);
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
      const m = stderr.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:(\d+)\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve({ wsUrl: m[1], port: Number(m[2]) });
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Browser exited early (code ${code}): ${stderr.slice(0, 400)}`));
    });
  });

  // Discover page target WebSocket URL
  let pageWsUrl = null;
  for (let attempt = 0; attempt < 20; attempt++) {
    const listRes = await fetch(`http://127.0.0.1:${devToolsUrl.port}/json/list`);
    const targets = await listRes.json();
    const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    if (page) {
      pageWsUrl = page.webSocketDebuggerUrl;
      break;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!pageWsUrl) throw new Error('No DevTools page target found');

  const cdp = new CdpClient(pageWsUrl);
  await cdp.connect();

  const cleanup = async () => {
    try { await cdp.send('Browser.close'); } catch {}
    cdp.close();
    try { proc.kill(); } catch {}
    // Retry removal with backoff so Windows Chrome file handle release never leaves orphaned temp profiles
    for (const delayMs of [150, 300, 500, 800, 1200]) {
      await new Promise((r) => setTimeout(r, delayMs));
      try {
        if (!fs.existsSync(userDataDir)) break;
        fs.rmSync(userDataDir, { recursive: true, force: true });
        if (!fs.existsSync(userDataDir)) break;
      } catch {}
    }
  };

  return { cdp, cleanup };
}

// Patch RIFF size header when ffmpeg muxes `-f webp pipe:1` to a non-seekable stdout pipe:
// ffmpeg's webp muxer leaves bytes 4..7 as 0 and writes the 4-byte RIFF size at EOF instead.
function fixPipedWebpRiffHeader(buf) {
  if (
    buf.length < 20 ||
    buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buf.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    throw new Error('Invalid WebP output: missing RIFF/WEBP header');
  }
  const declaredRiffSize = buf.readUInt32LE(4);
  if (declaredRiffSize === buf.length - 8) return buf;

  if (declaredRiffSize === 0) {
    let off = 12;
    while (off + 8 <= buf.length) {
      const fourcc = buf.subarray(off, off + 4).toString('ascii');
      if (!/^[A-Z0-9 ]{4}$/.test(fourcc)) break;
      const chunkSize = buf.readUInt32LE(off + 4);
      const nextOff = off + 8 + chunkSize + (chunkSize & 1);
      if (nextOff > buf.length) break;
      off = nextOff;
    }
    const trailing = buf.length - off;
    const cleanLen = (trailing === 4 && buf.readUInt32LE(off) === off - 8) ? off : buf.length;
    const fixed = Buffer.from(buf.subarray(0, cleanLen));
    fixed.writeUInt32LE(fixed.length - 8, 4);
    return fixed;
  }

  return buf;
}

// ---------------- FFmpeg Static Single-Frame WebP Encoder (ALWAYS async pipe:1 -> fs.writeFileSync!) ----------------
function runFfmpegPipeAsync(ffmpegBin, ffArgs, destFile, label, postProcess = null) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegBin, ffArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const outChunks = [];
    const errChunks = [];
    proc.stdout.on('data', (chunk) => outChunks.push(chunk));
    proc.stderr.on('data', (chunk) => errChunks.push(chunk));
    proc.on('error', (err) => reject(new Error(`${label} spawn error: ${err.message}`)));
    proc.on('close', (code) => {
      let stdoutBuf = Buffer.concat(outChunks);
      if (code !== 0 || stdoutBuf.length === 0) {
        const errText = Buffer.concat(errChunks).toString('utf8');
        reject(new Error(`${label} failed (code ${code}): ${errText || 'empty stdout'}`));
        return;
      }
      try {
        if (postProcess) stdoutBuf = postProcess(stdoutBuf);
        fs.writeFileSync(destFile, stdoutBuf);
        resolve(stdoutBuf.length);
      } catch (err) {
        reject(err);
      }
    });
  });
}

async function encodeStillWebp({ ffmpegBin, pngFile, outFile, width, height }) {
  const tmpOut = `${outFile}.tmp.${process.pid}.webp`;
  let finalBytes = 0;
  let chosenQuality = WEBP_QUALITY_LADDER[0];

  for (const q of WEBP_QUALITY_LADDER) {
    chosenQuality = q;
    const ffArgs = [
      '-v', 'error',
      '-i', pngFile,
      '-c:v', 'libwebp',
      '-quality', String(q),
      '-compression_level', String(WEBP_COMPRESSION_LEVEL),
      '-preset', 'picture',
      '-f', 'webp',
      'pipe:1',
    ];
    finalBytes = await runFfmpegPipeAsync(
      ffmpegBin,
      ffArgs,
      tmpOut,
      `Static WebP encode (${width}x${height} q=${q} cl=${WEBP_COMPRESSION_LEVEL})`,
      fixPipedWebpRiffHeader
    );
    if (finalBytes <= MAX_WEBP_BYTES) break;
  }

  if (finalBytes > 4 * 1024 * 1024) {
    try { fs.rmSync(tmpOut, { force: true }); } catch {}
    throw new Error(`Encoded static WebP exceeded 4 MiB (${finalBytes} bytes)`);
  }

  fs.renameSync(tmpOut, outFile);
  return {
    bytes: finalBytes,
    quality: chosenQuality,
    compressionLevel: WEBP_COMPRESSION_LEVEL,
    width,
    height,
  };
}

// ---------------- Optional Texture & Live Cloud Refresh ----------------
async function ensureTexturesAndLiveClouds(skipFetch, force = false, verbose = false) {
  const subLog = verbose ? log : () => {};
  const fetchTexturesPath = path.join(__dirname, 'fetch-textures.mjs');
  if (fs.existsSync(fetchTexturesPath)) {
    try {
      const mod = await import(pathToFileURL(fetchTexturesPath).href);
      if (typeof mod.ensureTextures === 'function') {
        await mod.ensureTextures({ log: subLog });
      } else if (typeof mod.fetchTextures === 'function') {
        await mod.fetchTextures({ log: subLog });
      } else if (!fs.existsSync(path.join(VENDOR_DIR, 'three.min.js')) && !fs.existsSync(path.join(VENDOR_DIR, 'three.module.min.js'))) {
        spawnSync(process.execPath, [fetchTexturesPath], { stdio: 'pipe', windowsHide: true, timeout: 120000 });
      }
    } catch (err) {
      log(`Warn: fetch-textures check error (continuing with cached files): ${err.message}`);
    }
  }

  if (skipFetch) return { cloudStatus: 'skipped' };

  const fetchCloudsPath = path.join(__dirname, 'fetch-live-clouds.mjs');
  if (fs.existsSync(fetchCloudsPath)) {
    try {
      const mod = await import(pathToFileURL(fetchCloudsPath).href);
      if (typeof mod.fetchLiveClouds === 'function') {
        return await mod.fetchLiveClouds({ force, log: subLog });
      }
      const r = spawnSync(process.execPath, [fetchCloudsPath, ...(force ? ['--force'] : [])], { stdio: 'pipe', windowsHide: true, timeout: 60000 });
      return { cloudStatus: r.status === 0 ? 'ok' : `exit-${r.status}` };
    } catch (err) {
      log(`Warn: live cloud fetch failed (using cached clouds): ${err.message}`);
      return { cloudStatus: 'cached-fallback' };
    }
  }
  return { cloudStatus: 'no-script' };
}

// ---------------- Main Pipeline ----------------
async function main() {
  const t0 = Date.now();
  const opts = parseArgs(process.argv);
  if (opts.help) {
    printHelp();
    return;
  }
  const targetDate = opts.iso ? new Date(opts.iso) : new Date();
  if (Number.isNaN(targetDate.getTime())) {
    throw new Error(`Invalid --iso timestamp: ${opts.iso}`);
  }

  fs.mkdirSync(opts.outDir, { recursive: true });

  // 1. Ensure textures & check latest live 4K Himawari-9 satellite clouds (offline-safe).
  //    NOTE: Even if Himawari-9's satellite timestamp hasn't ticked yet (source='cache-fresh'),
  //    we ALWAYS proceed to render because the real Sun advances 2.5° every 10 minutes!
  const cloudInfo = await ensureTexturesAndLiveClouds(opts.skipFetch, opts.force, opts.verbose);

  // 2. Discover local assets, browser, and ffmpeg
  const assets = discoverAssets();
  const browserBin = resolveBrowser();
  const ffmpegBin = opts.still ? null : resolveFfmpeg();

  // 3. Exact astronomical Sun position for real wall-clock time (or --iso)
  const { subsolarLat, subsolarLon } = computeSubsolarPoint(targetDate);

  // 4. Start local ephemeral HTTP server & Headless Chrome CDP
  const { server, baseUrl } = await startLocalServer();
  const { cdp, cleanup } = await launchBrowserCdp(browserBin, opts.width, opts.height);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-earth-frames-'));

  try {
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: opts.width,
      height: opts.height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const q = new URLSearchParams({
      w: String(opts.width),
      h: String(opts.height),
      sunLat: subsolarLat.toFixed(4),
      sunLon: subsolarLon.toFixed(4),
      viewLat: opts.viewLat.toFixed(2),
      viewLon: opts.viewLon.toFixed(2),
      globeY: '0.43',
      camDist: '4.92',
      threeUrl: `/vendor/${assets.threeFile}`,
      threeKind: assets.threeKind,
      dayUrl: `/textures/${assets.dayFile}`,
      nightUrl: `/textures/${assets.nightFile}`,
    });
    if (assets.specFile) q.set('specUrl', `/textures/${assets.specFile}`);
    if (assets.bumpFile) q.set('bumpUrl', `/textures/${assets.bumpFile}`);
    if (assets.normalFile) q.set('normalUrl', `/textures/${assets.normalFile}`);
    if (assets.nebDarkFile) q.set('nebDarkUrl', `/textures/${assets.nebDarkFile}`);
    if (assets.nebLightFile) q.set('nebLightUrl', `/textures/${assets.nebLightFile}`);
    if (assets.cloudsLiveFile) q.set('cloudsLiveUrl', `/live/${assets.cloudsLiveFile}`);
    if (assets.cloudsFbFile) q.set('cloudsUrl', `/textures/${assets.cloudsFbFile}`);

    const sceneUrl = `${baseUrl}/earth-scene.html?${q.toString()}`;
    await cdp.send('Page.navigate', { url: sceneUrl });

    // Wait for Three.js + textures + initial shader compile
    const readyEval = await cdp.send('Runtime.evaluate', {
      expression: `
        new Promise((resolve, reject) => {
          const check = () => {
            if (window.__EARTH_READY_PROMISE__) {
              window.__EARTH_READY_PROMISE__.then(resolve).catch((e) => reject(String(e)));
            } else {
              setTimeout(check, 50);
            }
          };
          check();
        })
      `,
      awaitPromise: true,
      returnByValue: true,
    });

    if (readyEval.exceptionDetails) {
      throw new Error(`WebGL init failed: ${readyEval.exceptionDetails.exception?.description || readyEval.exceptionDetails.text}`);
    }
    const initInfo = readyEval.result?.value || {};

    const modesToRender = opts.mode === 'both' ? ['dark', 'light'] : [opts.mode];
    const results = {};
    const encodeJobs = [];

    for (const mode of modesToRender) {
      const evalRes = await cdp.send('Runtime.evaluate', {
        expression: `window.__RENDER_FRAME__(${JSON.stringify(mode)}, 0, 1)`,
        awaitPromise: true,
        returnByValue: true,
      });
      if (evalRes.exceptionDetails) {
        throw new Error(`Render frame ${mode} failed: ${evalRes.exceptionDetails.exception?.description || evalRes.exceptionDetails.text}`);
      }
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      const pngBuf = Buffer.from(shot.data, 'base64');
      const pngFile = path.join(workDir, `earth-home-${mode}.png`);
      fs.writeFileSync(pngFile, pngBuf);

      if (opts.still) {
        const outPng = path.join(opts.outDir, `earth-home-${mode}.png`);
        const tmpPng = `${outPng}.tmp.${process.pid}.png`;
        fs.copyFileSync(pngFile, tmpPng);
        fs.renameSync(tmpPng, outPng);
        results[mode] = {
          path: outPng,
          bytes: fs.statSync(outPng).size,
          width: opts.width,
          height: opts.height,
          frames: 1,
          format: 'png',
        };
      } else {
        const outWebp = path.join(opts.outDir, `earth-home-${mode}.webp`);
        // Launch async static WebP encode immediately so Dark encodes in parallel with Light capture & Light encode!
        encodeJobs.push(
          encodeStillWebp({
            ffmpegBin,
            pngFile,
            outFile: outWebp,
            width: opts.width,
            height: opts.height,
          }).then((enc) => {
            results[mode] = {
              path: outWebp,
              bytes: enc.bytes,
              quality: enc.quality,
              compressionLevel: enc.compressionLevel,
              width: enc.width,
              height: enc.height,
              frames: 1,
              format: 'webp-static',
            };
          })
        );
      }
    }

    if (encodeJobs.length > 0) {
      await Promise.all(encodeJobs);
    }

    const summary = {
      version: 'V4.4',
      updatedAt: new Date().toISOString(),
      targetIso: targetDate.toISOString(),
      subsolarLat: Number(subsolarLat.toFixed(3)),
      subsolarLon: Number(subsolarLon.toFixed(3)),
      earthDiameterPx: initInfo.earthDiameterPx,
      hasNormal: initInfo.hasNormal,
      hasCloudsLive: initInfo.hasCloudsLive,
      cloudInfo,
      results,
      elapsedMs: Date.now() - t0,
    };

    if (opts.outDir === ASSETS_DIR && !opts.still) {
      fs.writeFileSync(path.join(DATA_DIR, 'last-sync.json'), JSON.stringify(summary, null, 2), 'utf8');
    }

    const parts = Object.entries(results).map(
      ([m, r]) => `${m}=${(r.bytes / 1024 / 1024).toFixed(2)}MiB${r.quality ? `(${r.width}x${r.height},q${r.quality})` : ''}`
    );
    log(
      `Rendered 3D Earth V4.4 Real-Time 2K OK (${targetDate.toISOString()}, sun=${subsolarLat.toFixed(1)}°,${subsolarLon.toFixed(1)}°, ` +
      `static 1f) | ${parts.join(' ')} in ${summary.elapsedMs}ms`
    );

    if (process.stdout.isTTY || opts.verbose) {
      console.log(JSON.stringify(summary, null, 2));
    }
  } finally {
    await cleanup();
    server.close();
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch {}
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((err) => {
    log(`ERROR: ${err.stack || err.message}`);
    console.error(err.stack || err.message);
    process.exit(1);
  });
}
