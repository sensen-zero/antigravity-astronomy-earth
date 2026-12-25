#!/usr/bin/env node
// scripts/fetch-textures.mjs
// Pure Node.js (zero npm deps) texture & vendor acquisition for Antigravity Astronomy Earth.
// Downloads & caches high-resolution equirectangular Earth textures + Three.js r170 ESM
// under ~/.gemini/antigravity/plugin_data/astronomy-earth/.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED_ASSETS_DIR = path.resolve(__dirname, '..', 'assets');

export const DATA_DIR = process.env.ASTRONOMY_EARTH_DATA_DIR
  ? path.resolve(process.env.ASTRONOMY_EARTH_DATA_DIR)
  : path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'astronomy-earth');
export const TEXTURES_DIR = path.join(DATA_DIR, 'textures');
export const VENDOR_DIR = path.join(DATA_DIR, 'vendor');

export const TEXTURE_PATHS = {
  day: path.join(TEXTURES_DIR, 'earth-day.jpg'),
  night: path.join(TEXTURES_DIR, 'earth-night.jpg'),
  lightsMask: path.join(TEXTURES_DIR, 'earth-lights-mask.png'),
  specular: path.join(TEXTURES_DIR, 'earth-specular.png'),
  bump: path.join(TEXTURES_DIR, 'earth-bump.jpg'),
  normal: path.join(TEXTURES_DIR, 'earth-normal.jpg'),
  cloudsFallback: path.join(TEXTURES_DIR, 'earth-clouds-fallback.png'),
  nebulaDark: path.join(TEXTURES_DIR, 'nebula-dark.jpg'),
  nebulaLight: path.join(TEXTURES_DIR, 'nebula-light.jpg'),
  threeJs: path.join(VENDOR_DIR, 'three.min.js'),
};

const DOWNLOAD_SPECS = [
  {
    key: 'day',
    dest: TEXTURE_PATHS.day,
    kind: 'jpeg',
    minBytes: 200_000,
    urls: [
      'https://raw.githubusercontent.com/turban/webgl-earth/master/images/2_no_clouds_4k.jpg',
      'https://cdn.jsdelivr.net/npm/three-globe/example/img/earth-blue-marble.jpg',
      'https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg',
      'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/textures/planets/earth_atmos_2048.jpg',
    ],
  },
  {
    key: 'night',
    dest: TEXTURE_PATHS.night,
    kind: 'jpeg',
    minBytes: 200_000,
    urls: [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/a/af/BlackMarble20161km.jpg/3840px-BlackMarble20161km.jpg',
      'https://assets.science.nasa.gov/dynamicimage/assets/science/esd/eo/images/imagerecords/144000/144898/BlackMarble_2016_01deg.jpg?w=4096',
      'https://cdn.jsdelivr.net/npm/three-globe/example/img/earth-night.jpg',
      'https://unpkg.com/three-globe/example/img/earth-night.jpg',
    ],
  },
  {
    key: 'lightsMask',
    dest: TEXTURE_PATHS.lightsMask,
    kind: 'png',
    minBytes: 100_000,
    urls: [
      'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/textures/planets/earth_lights_2048.png',
      'https://cdn.jsdelivr.net/gh/mrdoob/three.js@dev/examples/textures/planets/earth_lights_2048.png',
    ],
  },
  {
    key: 'specular',
    dest: TEXTURE_PATHS.specular,
    kind: 'png',
    minBytes: 100_000,
    urls: [
      'https://raw.githubusercontent.com/turban/webgl-earth/master/images/water_4k.png',
      'https://cdn.jsdelivr.net/npm/three-globe/example/img/earth-water.png',
      'https://unpkg.com/three-globe/example/img/earth-water.png',
    ],
  },
  {
    key: 'bump',
    dest: TEXTURE_PATHS.bump,
    kind: 'jpeg',
    minBytes: 100_000,
    urls: [
      'https://raw.githubusercontent.com/turban/webgl-earth/master/images/elev_bump_4k.jpg',
    ],
  },
  {
    key: 'normal',
    dest: TEXTURE_PATHS.normal,
    kind: 'jpeg',
    minBytes: 100_000,
    urls: [
      'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/textures/planets/earth_normal_2048.jpg',
      'https://cdn.jsdelivr.net/gh/mrdoob/three.js@dev/examples/textures/planets/earth_normal_2048.jpg',
    ],
  },
  {
    key: 'cloudsFallback',
    dest: TEXTURE_PATHS.cloudsFallback,
    kind: 'png',
    minBytes: 100_000,
    urls: [
      'https://raw.githubusercontent.com/turban/webgl-earth/master/images/fair_clouds_4k.png',
      'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/textures/planets/earth_clouds_1024.png',
    ],
  },
  {
    key: 'threeJs',
    dest: TEXTURE_PATHS.threeJs,
    kind: 'js',
    minBytes: 300_000,
    urls: [
      'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js',
      'https://unpkg.com/three@0.170.0/build/three.module.min.js',
    ],
  },
];

function validateBuffer(buf, kind, minBytes) {
  if (!buf || buf.length < minBytes) {
    return { ok: false, reason: `too small (${buf ? buf.length : 0} < ${minBytes})` };
  }
  if (kind === 'jpeg') {
    if (buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
      return { ok: false, reason: 'invalid JPEG header' };
    }
    return { ok: true };
  }
  if (kind === 'png') {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    for (let i = 0; i < sig.length; i++) {
      if (buf[i] !== sig[i]) return { ok: false, reason: 'invalid PNG header' };
    }
    return { ok: true };
  }
  if (kind === 'js') {
    const head = buf.subarray(0, 512).toString('utf8').trimStart();
    if (head.startsWith('<') || /^<!doctype/i.test(head) || /^<html/i.test(head)) {
      return { ok: false, reason: 'HTML error page returned instead of JS' };
    }
    if (!head.includes('Three.js') && !buf.includes(Buffer.from('WebGLRenderer'))) {
      return { ok: false, reason: 'does not appear to be Three.js bundle' };
    }
    return { ok: true };
  }
  return { ok: true };
}

export function readImageDimensions(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const buf = fs.readFileSync(filePath);
  if (buf.length < 24) return null;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), format: 'png', bytes: buf.length };
  }
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i++;
        continue;
      }
      while (i < buf.length && buf[i] === 0xff) i++;
      if (i >= buf.length) break;
      const marker = buf[i++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (i + 1 >= buf.length) break;
      const len = buf.readUInt16BE(i);
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (i + 6 < buf.length) {
          return {
            height: buf.readUInt16BE(i + 3),
            width: buf.readUInt16BE(i + 5),
            format: 'jpeg',
            bytes: buf.length,
          };
        }
      }
      i += len;
    }
  }
  return { width: null, height: null, format: 'unknown', bytes: buf.length };
}

function isFileValid(spec) {
  if (!fs.existsSync(spec.dest)) return false;
  try {
    const stat = fs.statSync(spec.dest);
    if (stat.size < spec.minBytes) return false;
    const fd = fs.openSync(spec.dest, 'r');
    const head = Buffer.alloc(Math.min(1024, stat.size));
    fs.readSync(fd, head, 0, head.length, 0);
    fs.closeSync(fd);
    if (spec.kind === 'js') {
      const text = head.toString('utf8').trimStart();
      return !text.startsWith('<');
    }
    return validateBuffer(head, spec.kind, Math.min(spec.minBytes, head.length)).ok;
  } catch {
    return false;
  }
}

async function downloadWithFallback(spec, timeoutMs = 45_000) {
  const errors = [];
  for (const url of spec.urls) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: ac.signal,
        headers: { 'User-Agent': 'Antigravity-Astronomy-Earth/2.0 (https://antigravity.google)' },
      });
      if (!res.ok) {
        errors.push(`${url} -> HTTP ${res.status}`);
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      const check = validateBuffer(buf, spec.kind, spec.minBytes);
      if (!check.ok) {
        errors.push(`${url} -> ${check.reason}`);
        continue;
      }
      const tmp = `${spec.dest}.tmp.${process.pid}`;
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, spec.dest);
      return { source: url, bytes: buf.length };
    } catch (err) {
      errors.push(`${url} -> ${err.message}`);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`Failed to fetch ${spec.key}: ${errors.join(' | ')}`);
}

export async function ensureTextures({ force = false, log = console.log } = {}) {
  fs.mkdirSync(TEXTURES_DIR, { recursive: true });
  fs.mkdirSync(VENDOR_DIR, { recursive: true });

  const results = {};
  await Promise.all(
    DOWNLOAD_SPECS.map(async (spec) => {
      if (!force && isFileValid(spec)) {
        const meta = spec.kind === 'js'
          ? { bytes: fs.statSync(spec.dest).size, format: 'esm-js' }
          : readImageDimensions(spec.dest);
        results[spec.key] = { path: spec.dest, cached: true, ...meta };
        return;
      }
      log?.(`[fetch-textures] Downloading ${spec.key}...`);
      const dl = await downloadWithFallback(spec);
      const meta = spec.kind === 'js'
        ? { bytes: dl.bytes, format: 'esm-js' }
        : readImageDimensions(spec.dest);
      results[spec.key] = { path: spec.dest, cached: false, source: dl.source, ...meta };
      log?.(`[fetch-textures] Saved ${spec.key}: ${meta.width ? `${meta.width}x${meta.height}, ` : ''}${(dl.bytes / 1024).toFixed(1)} KiB`);
    })
  );

  for (const [key, filePath, bundledName] of [
    ['nebulaDark', TEXTURE_PATHS.nebulaDark, 'nebula-dark.jpg'],
    ['nebulaLight', TEXTURE_PATHS.nebulaLight, 'nebula-light.jpg'],
  ]) {
    if (!fs.existsSync(filePath)) {
      const bundled = path.join(BUNDLED_ASSETS_DIR, bundledName);
      if (fs.existsSync(bundled)) {
        fs.copyFileSync(bundled, filePath);
        log?.(`[fetch-textures] Seeded bundled ${bundledName} -> ${filePath}`);
      }
    }
    if (fs.existsSync(filePath)) {
      results[key] = { path: filePath, cached: true, ...readImageDimensions(filePath) };
    } else {
      results[key] = { path: filePath, missing: true };
    }
  }

  return results;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const force = process.argv.includes('--force');
  try {
    const manifest = await ensureTextures({ force });
    console.log(JSON.stringify(manifest, null, 2));
  } catch (err) {
    console.error(`[fetch-textures] ERROR: ${err.message}`);
    process.exit(1);
  }
}
