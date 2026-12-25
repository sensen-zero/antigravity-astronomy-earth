#!/usr/bin/env node
// scripts/fetch-live-clouds.mjs
// Pure Node.js (zero npm deps) real-time Himawari-9 GeoColor fetcher + geostationary-to-equirectangular
// alpha cloud extractor for Antigravity Astronomy Earth.
//
// Writes under ~/.gemini/antigravity/plugin_data/astronomy-earth/live/:
//   - latest-himawari.png         (1356x1356 stitched zoom-01, or 678x678 zoom-00 fallback)
//   - latest-clouds-equirect.png  (4096x2048 RGBA white-with-alpha equirectangular live cloud layer,
//                                  seamlessly feathered into global fallback clouds outside Himawari-9's disk)
//   - latest-meta.json            (timestamp, ISO time, projection metadata, source: live|cache|fallback)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

export const DATA_DIR = process.env.ASTRONOMY_EARTH_DATA_DIR
  ? path.resolve(process.env.ASTRONOMY_EARTH_DATA_DIR)
  : path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'astronomy-earth');
export const LIVE_DIR = path.join(DATA_DIR, 'live');
export const TEXTURES_DIR = path.join(DATA_DIR, 'textures');

export const LIVE_PATHS = {
  himawari: path.join(LIVE_DIR, 'latest-himawari.png'),
  cloudsEquirect: path.join(LIVE_DIR, 'latest-clouds-equirect.png'),
  meta: path.join(LIVE_DIR, 'latest-meta.json'),
  fallbackClouds: path.join(TEXTURES_DIR, 'earth-clouds-fallback.png'),
};

const TIMES_URL = 'https://rammb-slider.cira.colostate.edu/data/json/himawari/full_disk/geocolor/latest_times.json';
const USER_AGENT = 'Antigravity-Astronomy-Earth/2.0 (https://antigravity.google)';

// Himawari-9 AHI geostationary orbital parameters (CGMS LRIT/HRIT standard)
const SUB_SAT_LON_DEG = 140.7;
const R_EQ_KM = 6378.137;
const R_POL_KM = 6356.752314;
const H_SAT_KM = 42164.16;
const MAX_SCAN_RAD = Math.asin(R_EQ_KM / H_SAT_KM); // ~0.151853 rad (earth limb angle)

const EQUIRECT_W = 4096;
const EQUIRECT_H = 2048;

// ---------------- Pure-Node PNG Decoder & Encoder (zero dependencies) ----------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 1; // Sub filter compresses smooth alpha clouds very well
    const srcOff = y * stride;
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? rgba[srcOff + x - 4] : 0;
      raw[rowOff + 1 + x] = (rgba[srcOff + x] - left) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngToRgba(buf) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i++) {
    if (buf[i] !== sig[i]) throw new Error('Invalid PNG signature');
  }
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let palette = null;
  let trns = null;
  const idatChunks = [];

  let off = 8;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString('ascii');
    const data = buf.subarray(off + 8, off + 8 + len);
    off += 12 + len;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      if (bitDepth !== 8) throw new Error(`Unsupported PNG bitDepth ${bitDepth}`);
      if (data[12] !== 0) throw new Error('Interlaced PNG not supported');
    } else if (type === 'PLTE') {
      palette = data;
    } else if (type === 'tRNS') {
      trns = data;
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  const bppMap = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const bpp = bppMap[colorType];
  if (!bpp) throw new Error(`Unsupported PNG colorType ${colorType}`);

  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const rowBytes = width * bpp;
  const recon = new Uint8Array(height * rowBytes);

  for (let y = 0; y < height; y++) {
    const fType = inflated[y * (rowBytes + 1)];
    const srcStart = y * (rowBytes + 1) + 1;
    const dstStart = y * rowBytes;
    for (let x = 0; x < rowBytes; x++) {
      const rawByte = inflated[srcStart + x];
      const a = x >= bpp ? recon[dstStart + x - bpp] : 0;
      const b = y > 0 ? recon[dstStart - rowBytes + x] : 0;
      const c = (x >= bpp && y > 0) ? recon[dstStart - rowBytes + x - bpp] : 0;
      let val;
      if (fType === 0) val = rawByte;
      else if (fType === 1) val = (rawByte + a) & 0xff;
      else if (fType === 2) val = (rawByte + b) & 0xff;
      else if (fType === 3) val = (rawByte + ((a + b) >>> 1)) & 0xff;
      else if (fType === 4) val = (rawByte + paeth(a, b, c)) & 0xff;
      else throw new Error(`Unknown PNG filter ${fType}`);
      recon[dstStart + x] = val;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  if (colorType === 6) {
    rgba.set(recon);
  } else if (colorType === 2) {
    for (let i = 0, j = 0; i < recon.length; i += 3, j += 4) {
      rgba[j] = recon[i];
      rgba[j + 1] = recon[i + 1];
      rgba[j + 2] = recon[i + 2];
      rgba[j + 3] = 255;
    }
  } else if (colorType === 0) {
    for (let i = 0, j = 0; i < recon.length; i++, j += 4) {
      const v = recon[i];
      rgba[j] = v;
      rgba[j + 1] = v;
      rgba[j + 2] = v;
      rgba[j + 3] = 255;
    }
  } else if (colorType === 4) {
    for (let i = 0, j = 0; i < recon.length; i += 2, j += 4) {
      const v = recon[i];
      rgba[j] = v;
      rgba[j + 1] = v;
      rgba[j + 2] = v;
      rgba[j + 3] = recon[i + 1];
    }
  } else if (colorType === 3 && palette) {
    for (let i = 0, j = 0; i < recon.length; i++, j += 4) {
      const idx = recon[i];
      const pi = idx * 3;
      rgba[j] = palette[pi] || 0;
      rgba[j + 1] = palette[pi + 1] || 0;
      rgba[j + 2] = palette[pi + 2] || 0;
      rgba[j + 3] = trns && idx < trns.length ? trns[idx] : 255;
    }
  }
  return { width, height, rgba };
}

function atomicWrite(filePath, data) {
  const tmp = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, filePath);
}

// ---------------- Astronomical Subsolar Calculation ----------------
export function computeSubsolarPoint(date = new Date()) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const L = (280.460 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * (Math.PI / 180);
  const lambda = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * (Math.PI / 180);
  const eps = (23.439 - 0.0000004 * n) * (Math.PI / 180);
  const sinDec = Math.sin(eps) * Math.sin(lambda);
  const decRad = Math.asin(Math.max(-1, Math.min(1, sinDec)));

  // Equation of time (minutes) via RA vs mean longitude
  const raRad = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  let raDeg = (raRad * 180) / Math.PI;
  raDeg = ((raDeg % 360) + 360) % 360;
  let lNorm = ((L % 360) + 360) % 360;
  let eotDeg = lNorm - raDeg;
  if (eotDeg > 180) eotDeg -= 360;
  if (eotDeg < -180) eotDeg += 360;

  const utcHours =
    date.getUTCHours() +
    date.getUTCMinutes() / 60 +
    date.getUTCSeconds() / 3600;
  let lonDeg = (12 - utcHours) * 15 - eotDeg;
  while (lonDeg > 180) lonDeg -= 360;
  while (lonDeg < -180) lonDeg += 360;

  return {
    latDeg: (decRad * 180) / Math.PI,
    lonDeg,
    latRad: decRad,
    lonRad: (lonDeg * Math.PI) / 180,
  };
}

function parseTimestamp(tsStr) {
  const s = String(tsStr);
  return new Date(Date.UTC(
    Number(s.slice(0, 4)),
    Number(s.slice(4, 6)) - 1,
    Number(s.slice(6, 8)),
    Number(s.slice(8, 10)),
    Number(s.slice(10, 12)),
    Number(s.slice(12, 14))
  ));
}

function himawariTileUrl(tsStr, zoom, row, col) {
  const s = String(tsStr);
  const z = String(zoom).padStart(2, '0');
  const r = String(row).padStart(3, '0');
  const c = String(col).padStart(3, '0');
  return `https://rammb-slider.cira.colostate.edu/data/imagery/${s.slice(0, 4)}/${s.slice(4, 6)}/${s.slice(6, 8)}/himawari---full_disk/geocolor/${s}/${z}/${r}_${c}.png`;
}

async function fetchBuffer(url, timeoutMs = 20_000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ac.signal, headers: { 'User-Agent': USER_AGENT } });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(t);
  }
}

async function fetchLatestHimawariDisk(tsStr, log) {
  // Prefer zoom 01 (2x2 stitched = 1356x1356) for crisp cloud detail; fallback to zoom 00 (678x678)
  try {
    const coords = [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ];
    const tileBufs = await Promise.all(
      coords.map(([r, c]) => fetchBuffer(himawariTileUrl(tsStr, 1, r, c), 22_000))
    );
    const decoded = tileBufs.map((b) => decodePngToRgba(b));
    const tw = decoded[0].width;
    const th = decoded[0].height;
    const fullW = tw * 2;
    const fullH = th * 2;
    const fullRgba = new Uint8Array(fullW * fullH * 4);

    for (let idx = 0; idx < 4; idx++) {
      const [row, col] = coords[idx];
      const src = decoded[idx].rgba;
      for (let y = 0; y < th; y++) {
        const srcStart = y * tw * 4;
        const dstStart = ((row * th + y) * fullW + col * tw) * 4;
        fullRgba.set(src.subarray(srcStart, srcStart + tw * 4), dstStart);
      }
    }
    return {
      width: fullW,
      height: fullH,
      rgba: fullRgba,
      pngBuf: encodeRgbaPng(fullW, fullH, fullRgba),
      zoom: 1,
    };
  } catch (err) {
    log?.(`[fetch-live-clouds] Zoom-01 stitch fallback to zoom-00: ${err.message}`);
    const buf = await fetchBuffer(himawariTileUrl(tsStr, 0, 0, 0), 22_000);
    const decoded = decodePngToRgba(buf);
    return {
      width: decoded.width,
      height: decoded.height,
      rgba: decoded.rgba,
      pngBuf: buf,
      zoom: 0,
    };
  }
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Catmull-Rom cubic kernel weights for crisp 1:1 satellite resampling (preserves cumulus edges without bilinear blur)
function cubicWeights(t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    -0.5 * t + t2 - 0.5 * t3,
    1.0 - 2.5 * t2 + 1.5 * t3,
    0.5 * t + 2.0 * t2 - 1.5 * t3,
    -0.5 * t2 + 0.5 * t3,
  ];
}

function sampleDiskBicubicRgb(dRgba, dW, dH, sx, sy) {
  const ix = Math.floor(sx);
  const iy = Math.floor(sy);
  const wx = cubicWeights(sx - ix);
  const wy = cubicWeights(sy - iy);
  let r = 0;
  let g = 0;
  let b = 0;
  for (let m = -1; m <= 2; m++) {
    const yy = Math.max(0, Math.min(dH - 1, iy + m));
    const rowOff = yy * dW;
    const wY = wy[m + 1];
    let rr = 0;
    let gg = 0;
    let bb = 0;
    for (let n = -1; n <= 2; n++) {
      const xx = Math.max(0, Math.min(dW - 1, ix + n));
      const idx = (rowOff + xx) * 4;
      const wX = wx[n + 1];
      rr += dRgba[idx] * wX;
      gg += dRgba[idx + 1] * wX;
      bb += dRgba[idx + 2] * wX;
    }
    r += rr * wY;
    g += gg * wY;
    b += bb * wY;
  }
  return [
    Math.max(0, Math.min(1, r / 255)),
    Math.max(0, Math.min(1, g / 255)),
    Math.max(0, Math.min(1, b / 255)),
  ];
}

// Measure exact pixel disk radius from non-black border of the Himawari full-disk image
function measureDiskRadius(rgba, width, height) {
  const cy = Math.floor(height / 2);
  let left = 0;
  let right = width - 1;
  for (let x = 0; x < width / 2; x++) {
    const i = (cy * width + x) * 4;
    if (rgba[i] + rgba[i + 1] + rgba[i + 2] > 18) {
      left = x;
      break;
    }
  }
  for (let x = width - 1; x > width / 2; x--) {
    const i = (cy * width + x) * 4;
    if (rgba[i] + rgba[i + 1] + rgba[i + 2] > 18) {
      right = x;
      break;
    }
  }
  const cx = (left + right) * 0.5;
  const r = Math.max(width * 0.45, (right - left) * 0.5);
  return { cx, cy: height * 0.5, radius: r };
}

// Extract clean cloud opacity [0..1] from a Himawari-9 GeoColor pixel,
// cleanly separating white/cyan-blue clouds from warm city lights, purple night land, winter ground haze, and ocean.
function extractGeoColorCloudAlpha(r, g, b, sinSunAlt, cosZenith) {
  const minC = Math.min(r, g, b);

  // --- Day-side reflectance cloud extraction ---
  // Clouds are neutral bright white/light-gray (high minC, low warm r-b).
  // Oceans have low minC; deserts/red outback have high (r - b).
  const warmExcess = Math.max(0, r - b);
  const greenExcess = Math.max(0, g - b) * 0.4;
  const dayScore = minC - warmExcess * 0.90 - greenExcess;
  const dayCloud = smoothstep(0.28, 0.72, dayScore);

  // --- Night-side GeoColor multispectral IR cloud extraction ---
  // High ice clouds: bright neutral white/gray (minC > 0.30, low lavender tint b-g, low warm r-b)
  // Low liquid clouds: bright sky-blue (b > 0.48, g > 0.34, b - r > 0.06, g > r + 0.02)
  // City lights: warm yellow-orange (r > b + 0.04) -> suppress!
  // Clear night land / cold winter Siberian ground haze: muted purple/lavender where (b - g) > 0.025 and g <= r + 0.03
  const cityLightSuppress = 1.0 - smoothstep(0.025, 0.09, r - b);
  const lavenderHaze = smoothstep(0.015, 0.08, b - g) * (1.0 - smoothstep(0.02, 0.12, g - r));
  // Oblique limb cold-surface IR brightening penalty near cosZenith < 0.42
  const limbHazeBias = (1.0 - smoothstep(0.22, 0.48, cosZenith)) * 0.16;

  // Neutral high/mid IR clouds (bright crisp white cyclones & convection)
  const neutralNight =
    smoothstep(0.26 + limbHazeBias, 0.72, minC - Math.max(0, b - g) * 0.95) *
    cityLightSuppress *
    (1.0 - lavenderHaze * 0.75);

  // Bright cyan-blue low-level liquid-water clouds (g distinctly above r, b bright)
  const cyanLowCloud =
    smoothstep(0.36, 0.64, g) *
    smoothstep(0.50, 0.78, b) *
    smoothstep(0.04, 0.16, b - r) *
    smoothstep(0.015, 0.08, g - r) *
    (1.0 - lavenderHaze * 0.6) *
    0.82;

  const nightCloud = Math.max(neutralNight, cyanLowCloud);

  // Smooth blend across the solar terminator
  const dayWeight = smoothstep(-0.08, 0.12, sinSunAlt);
  return Math.max(0, Math.min(1, nightCloud * (1 - dayWeight) + dayCloud * dayWeight));
}

function buildEquirectCloudMap(disk, tsDate, fallbackPath, log) {
  let fallback = null;
  if (fallbackPath && fs.existsSync(fallbackPath)) {
    try {
      fallback = decodePngToRgba(fs.readFileSync(fallbackPath));
    } catch (err) {
      log?.(`[fetch-live-clouds] Warning: could not decode fallback cloud map: ${err.message}`);
    }
  }

  const subsolar = computeSubsolarPoint(tsDate);
  const sinSunLat = Math.sin(subsolar.latRad);
  const cosSunLat = Math.cos(subsolar.latRad);
  const sunLonRad = subsolar.lonRad;

  const { cx, cy, radius } = measureDiskRadius(disk.rgba, disk.width, disk.height);
  const subSatLonRad = (SUB_SAT_LON_DEG * Math.PI) / 180;
  const fRatioSq = (R_POL_KM / R_EQ_KM) ** 2;

  const outRgba = new Uint8Array(EQUIRECT_W * EQUIRECT_H * 4);
  const dW = disk.width;
  const dH = disk.height;
  const dRgba = disk.rgba;

  for (let py = 0; py < EQUIRECT_H; py++) {
    // Equirectangular: py=0 -> +90 deg (North), py=H-1 -> -90 deg (South)
    const v = (py + 0.5) / EQUIRECT_H;
    const latRad = (0.5 - v) * Math.PI;
    const sinLat = Math.sin(latRad);
    const cosLat = Math.cos(latRad);
    const phiC = Math.atan(fRatioSq * Math.tan(latRad));
    const cosPhiC = Math.cos(phiC);
    const sinPhiC = Math.sin(phiC);
    const zSurf = R_POL_KM * sinPhiC;

    const fbY = fallback ? Math.min(fallback.height - 1, Math.floor(v * fallback.height)) : 0;

    for (let px = 0; px < EQUIRECT_W; px++) {
      // Standard Three.js SphereGeometry equirectangular UV: u=0 -> -180 deg, u=0.5 -> 0 deg, u=1 -> +180 deg
      const u = (px + 0.5) / EQUIRECT_W;
      const lonRad = (u - 0.5) * 2 * Math.PI;

      // Sample global fallback cloud alpha
      let fbAlpha = 0;
      if (fallback) {
        const fbX = Math.min(fallback.width - 1, Math.floor(u * fallback.width));
        const fi = (fbY * fallback.width + fbX) * 4;
        // fair_clouds_4k.png stores cloud brightness in RGB and alpha in A
        const fbLuma = (fallback.rgba[fi] + fallback.rgba[fi + 1] + fallback.rgba[fi + 2]) / (3 * 255);
        const fbA = fallback.rgba[fi + 3] / 255;
        fbAlpha = fbLuma * fbA;
      }

      // Check visibility from Himawari-9 (140.7°E, 0°N)
      let dLon = lonRad - subSatLonRad;
      if (dLon > Math.PI) dLon -= 2 * Math.PI;
      if (dLon < -Math.PI) dLon += 2 * Math.PI;

      const cosZenith = cosLat * Math.cos(dLon);
      let finalAlpha = fbAlpha;

      // Earth limb horizon is at cosZenith = Re / H (~0.1513).
      // Smoothly blend live satellite clouds from cosZenith 0.19 -> 0.34 into global fallback clouds!
      if (cosZenith > 0.26) {
        const xSurf = R_EQ_KM * cosPhiC * Math.cos(dLon);
        const ySurf = R_EQ_KM * cosPhiC * Math.sin(dLon);
        const vx = H_SAT_KM - xSurf;
        const vy = ySurf;
        const vz = zSurf;

        const scanX = Math.atan2(vy, vx);
        const scanY = Math.atan2(vz, Math.hypot(vx, vy));

        const sx = cx + (scanX / MAX_SCAN_RAD) * radius;
        const sy = cy - (scanY / MAX_SCAN_RAD) * radius;

        const ix = Math.floor(sx);
        const iy = Math.floor(sy);
        if (ix >= 2 && ix < dW - 3 && iy >= 2 && iy < dH - 3) {
          // Catmull-Rom bicubic sample from stitched Himawari-9 full-disk PNG (preserves 100% native detail!)
          const [r, g, b] = sampleDiskBicubicRgb(dRgba, dW, dH, sx, sy);

          const sinSunAlt = sinLat * sinSunLat + cosLat * cosSunLat * Math.cos(lonRad - sunLonRad);
          const liveAlpha = extractGeoColorCloudAlpha(r, g, b, sinSunAlt, cosZenith);

          const blend = smoothstep(0.28, 0.50, cosZenith);
          finalAlpha = fbAlpha * (1 - blend) + liveAlpha * blend;
        }
      }

      const oi = (py * EQUIRECT_W + px) * 4;
      const aByte = Math.max(0, Math.min(255, Math.round(finalAlpha * 255)));
      outRgba[oi] = 255;
      outRgba[oi + 1] = 255;
      outRgba[oi + 2] = 255;
      outRgba[oi + 3] = aByte;
    }
  }

  return encodeRgbaPng(EQUIRECT_W, EQUIRECT_H, outRgba);
}

function readExistingMeta() {
  try {
    if (fs.existsSync(LIVE_PATHS.meta)) {
      return JSON.parse(fs.readFileSync(LIVE_PATHS.meta, 'utf8'));
    }
  } catch {}
  return null;
}

export async function fetchLiveClouds({ force = false, log = console.log } = {}) {
  fs.mkdirSync(LIVE_DIR, { recursive: true });
  const existingMeta = readExistingMeta();

  try {
    const timesBuf = await fetchBuffer(TIMES_URL, 15_000);
    const timesJson = JSON.parse(timesBuf.toString('utf8'));
    const timestamps = timesJson?.timestamps_int;
    if (!Array.isArray(timestamps) || timestamps.length === 0) {
      throw new Error('No timestamps in Himawari-9 latest_times.json');
    }
    const latestTs = String(timestamps[0]);

    if (
      !force &&
      existingMeta &&
      existingMeta.timestamp === latestTs &&
      existingMeta.cloudsEquirect?.width === EQUIRECT_W &&
      existingMeta.cloudsEquirect?.height === EQUIRECT_H &&
      fs.existsSync(LIVE_PATHS.himawari) &&
      fs.existsSync(LIVE_PATHS.cloudsEquirect)
    ) {
      log?.(`[fetch-live-clouds] Already up-to-date (${latestTs}, ${EQUIRECT_W}x${EQUIRECT_H})`);
      return { ...existingMeta, source: 'cache-fresh' };
    }

    log?.(`[fetch-live-clouds] Fetching Himawari-9 GeoColor ${latestTs}...`);
    const disk = await fetchLatestHimawariDisk(latestTs, log);
    const tsDate = parseTimestamp(latestTs);

    atomicWrite(LIVE_PATHS.himawari, disk.pngBuf);
    log?.(`[fetch-live-clouds] Saved latest-himawari.png (${disk.width}x${disk.height}, zoom=${disk.zoom}, ${(disk.pngBuf.length / 1024).toFixed(1)} KiB)`);

    const equirectBuf = buildEquirectCloudMap(disk, tsDate, LIVE_PATHS.fallbackClouds, log);
    atomicWrite(LIVE_PATHS.cloudsEquirect, equirectBuf);
    log?.(`[fetch-live-clouds] Extracted latest-clouds-equirect.png (${EQUIRECT_W}x${EQUIRECT_H}, ${(equirectBuf.length / 1024).toFixed(1)} KiB)`);

    const meta = {
      timestamp: latestTs,
      isoTime: tsDate.toISOString(),
      fetchedAt: new Date().toISOString(),
      source: 'live',
      satellite: 'Himawari-9',
      product: 'full_disk/geocolor',
      subSatelliteLonDeg: SUB_SAT_LON_DEG,
      orbitRadiusRatio: Number((H_SAT_KM / R_EQ_KM).toFixed(5)),
      himawari: {
        path: LIVE_PATHS.himawari,
        width: disk.width,
        height: disk.height,
        zoom: disk.zoom,
        bytes: disk.pngBuf.length,
      },
      cloudsEquirect: {
        path: LIVE_PATHS.cloudsEquirect,
        width: EQUIRECT_W,
        height: EQUIRECT_H,
        bytes: equirectBuf.length,
      },
      fallbackCloudsPath: LIVE_PATHS.fallbackClouds,
    };
    atomicWrite(LIVE_PATHS.meta, JSON.stringify(meta, null, 2));
    return meta;
  } catch (err) {
    log?.(`[fetch-live-clouds] Offline/fetch warning: ${err.message}`);
    if (fs.existsSync(LIVE_PATHS.himawari) && fs.existsSync(LIVE_PATHS.cloudsEquirect)) {
      const cached = {
        ...(existingMeta || {}),
        source: 'cache',
        offlineError: err.message,
        himawari: existingMeta?.himawari || { path: LIVE_PATHS.himawari },
        cloudsEquirect: existingMeta?.cloudsEquirect || { path: LIVE_PATHS.cloudsEquirect },
        fallbackCloudsPath: LIVE_PATHS.fallbackClouds,
      };
      log?.(`[fetch-live-clouds] Keeping cached live clouds (${cached.timestamp || 'unknown'})`);
      return cached;
    }
    return {
      source: 'fallback',
      offlineError: err.message,
      cloudsEquirect: { path: LIVE_PATHS.fallbackClouds },
      fallbackCloudsPath: LIVE_PATHS.fallbackClouds,
    };
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const force = process.argv.includes('--force');
  const result = await fetchLiveClouds({ force });
  console.log(JSON.stringify(result, null, 2));
}
