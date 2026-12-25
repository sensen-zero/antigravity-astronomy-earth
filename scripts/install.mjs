#!/usr/bin/env node
// scripts/install.mjs
// Cross-platform one-command installer for Antigravity Astronomy Earth.
// - Verifies prerequisites (Node.js >= 20, Chrome/Edge/Chromium, ffmpeg)
// - Copies plugin files into ~/.gemini/config/plugins/astronomy-earth (unless already there)
// - Runs initial texture download + Himawari-9 live cloud sync + native 2K WebGL render
// - Registers silent background auto-refresh scheduler (Windows Task Scheduler / macOS launchd / Linux cron)

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveBrowser, resolveFfmpeg } from './update-earth.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SOURCE_ROOT = path.resolve(__dirname, '..');

const DEFAULT_PLUGIN_DIR = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'astronomy-earth');
const DEFAULT_DATA_DIR = path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'astronomy-earth');
const DEFAULT_TASK_NAME = 'AntigravityAstronomyEarthSync';

const COPY_FILES = ['plugin.json', 'logo.svg', 'LICENSE', 'README.md', 'README.zh-CN.md'];
const COPY_DIRS = ['themes', 'assets', 'scripts'];

function parseArgs(argv) {
  const opts = {
    pluginDir: DEFAULT_PLUGIN_DIR,
    dataDir: process.env.ASTRONOMY_EARTH_DATA_DIR ? path.resolve(process.env.ASTRONOMY_EARTH_DATA_DIR) : DEFAULT_DATA_DIR,
    interval: 10,
    taskName: DEFAULT_TASK_NAME,
    noSchedule: false,
    skipRender: false,
    width: null,
    height: null,
    viewLat: null,
    viewLon: null,
    help: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--plugin-dir' && argv[i + 1]) opts.pluginDir = path.resolve(argv[++i]);
    else if (a === '--data-dir' && argv[i + 1]) opts.dataDir = path.resolve(argv[++i]);
    else if (a === '--interval' && argv[i + 1]) opts.interval = Math.max(5, Math.min(1440, Number(argv[++i]) || 10));
    else if (a === '--task-name' && argv[i + 1]) opts.taskName = argv[++i];
    else if (a === '--width' && argv[i + 1]) opts.width = argv[++i];
    else if (a === '--height' && argv[i + 1]) opts.height = argv[++i];
    else if (a === '--view-lat' && argv[i + 1]) opts.viewLat = argv[++i];
    else if (a === '--view-lon' && argv[i + 1]) opts.viewLon = argv[++i];
    else if (a === '--no-schedule') opts.noSchedule = true;
    else if (a === '--skip-render') opts.skipRender = true;
  }
  return opts;
}

function printHelp() {
  console.log(`Antigravity Astronomy Earth — Cross-Platform Installer

Usage:
  node scripts/install.mjs [options]

Options:
  --plugin-dir <dir>   Target Antigravity plugin directory (default: ~/.gemini/config/plugins/astronomy-earth)
  --data-dir <dir>     Local cache/texture directory (default: ~/.gemini/antigravity/plugin_data/astronomy-earth)
  --interval <min>     Background sync interval in minutes, >= 5 (default: 10)
  --task-name <name>   Scheduled task / job identifier (default: AntigravityAstronomyEarthSync)
  --width <px>         Render width override for initial render (default: 2560)
  --height <px>        Render height override for initial render (default: 1440)
  --view-lat <deg>     Camera latitude override for initial render (default: 24.0)
  --view-lon <deg>     Camera longitude override for initial render (default: 112.0)
  --no-schedule        Install plugin and render once without creating a background schedule
  --skip-render        Copy files and register schedule without running the initial render
  -h, --help           Show this help message
`);
}

function checkPrerequisites() {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 20) {
    throw new Error(`Node.js >= 20 is required (found ${process.version}).`);
  }
  const browserBin = resolveBrowser();
  const ffmpegBin = resolveFfmpeg();
  const ffCheck = spawnSync(ffmpegBin, ['-version'], { stdio: 'pipe', windowsHide: true });
  if (ffCheck.status !== 0) {
    const hint =
      process.platform === 'win32'
        ? 'Install via: winget install Gyan.FFmpeg'
        : process.platform === 'darwin'
          ? 'Install via: brew install ffmpeg'
          : 'Install via: sudo apt install ffmpeg';
    throw new Error(`ffmpeg not found or failed to run (${ffmpegBin}). ${hint}`);
  }
  const ffLine = (ffCheck.stdout?.toString('utf8') || '').split(/\r?\n/)[0] || 'ffmpeg ok';
  return { node: process.version, browserBin, ffmpegBin, ffLine };
}

function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function syncPluginFiles(targetPluginDir) {
  const srcNorm = path.resolve(SOURCE_ROOT).toLowerCase();
  const dstNorm = path.resolve(targetPluginDir).toLowerCase();
  if (srcNorm === dstNorm) {
    console.log(`[install] Running directly inside target plugin directory: ${targetPluginDir}`);
    return;
  }
  fs.mkdirSync(targetPluginDir, { recursive: true });
  for (const f of COPY_FILES) {
    const src = path.join(SOURCE_ROOT, f);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(targetPluginDir, f));
    }
  }
  for (const d of COPY_DIRS) {
    const src = path.join(SOURCE_ROOT, d);
    if (fs.existsSync(src)) {
      copyDirRecursive(src, path.join(targetPluginDir, d));
    }
  }
  if (process.platform !== 'win32') {
    const shPath = path.join(targetPluginDir, 'scripts', 'update-now.sh');
    if (fs.existsSync(shPath)) {
      try { fs.chmodSync(shPath, 0o755); } catch {}
    }
  }
  console.log(`[install] Synced plugin files -> ${targetPluginDir}`);
}

function registerWindowsTask(pluginDir, interval, taskName) {
  const scriptsDir = path.join(pluginDir, 'scripts');
  const vbsPath = path.join(scriptsDir, 'run-sync-hidden.vbs');
  const psEscape = (s) => s.replace(/'/g, "''");
  const psScript = `
$ErrorActionPreference = 'Stop'
$taskName = '${psEscape(taskName)}'
$vbsPath = '${psEscape(vbsPath)}'
$scriptsDir = '${psEscape(scriptsDir)}'
$intervalMin = ${interval}
$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('"' + $vbsPath + '"') -WorkingDirectory $scriptsDir
$triggerRepeat = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes $intervalMin)
$triggerLogon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
$desc = "Silent $intervalMin-minute real-time native 2K 3D Earth & Himawari-9 live cloud wallpaper sync for Antigravity (0 AI tokens)"
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($triggerRepeat, $triggerLogon) -Settings $settings -Description $desc -Force | Out-Null
Write-Output "Registered Windows Scheduled Task: $taskName (every $intervalMin min)"
`;
  const res = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript], {
    stdio: 'pipe',
    windowsHide: true,
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    throw new Error(`Windows Task Scheduler registration failed: ${res.stderr || res.stdout}`);
  }
  console.log(`[install] ${res.stdout.trim()}`);
}

function registerMacLaunchAgent(pluginDir, dataDir, interval, taskName) {
  const label = `com.antigravity.${taskName.toLowerCase().replace(/[^a-z0-9.-]/g, '-')}`;
  const agentsDir = path.join(os.homedir(), 'Library', 'LaunchAgents');
  fs.mkdirSync(agentsDir, { recursive: true });
  const plistPath = path.join(agentsDir, `${label}.plist`);
  const updateScript = path.join(pluginDir, 'scripts', 'update-earth.mjs');
  const logOut = path.join(dataDir, 'launchd.log');
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${process.execPath}</string>
    <string>${updateScript}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>StartInterval</key>
  <integer>${interval * 60}</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${logOut}</string>
  <key>StandardErrorPath</key>
  <string>${logOut}</string>
</dict>
</plist>
`;
  fs.writeFileSync(plistPath, plist, 'utf8');
  spawnSync('launchctl', ['unload', plistPath], { stdio: 'ignore' });
  const loadRes = spawnSync('launchctl', ['load', '-w', plistPath], { stdio: 'pipe', encoding: 'utf8' });
  if (loadRes.status !== 0) {
    throw new Error(`launchctl load failed: ${loadRes.stderr || loadRes.stdout}`);
  }
  console.log(`[install] Registered macOS LaunchAgent: ${plistPath} (every ${interval} min)`);
}

function registerLinuxCron(pluginDir, interval, taskName) {
  const updateScript = path.join(pluginDir, 'scripts', 'update-earth.mjs');
  const marker = `# ${taskName}`;
  const cronExpr = interval < 60 ? `*/${interval} * * * *` : `0 */${Math.max(1, Math.round(interval / 60))} * * *`;
  const entry = `${cronExpr} "${process.execPath}" "${updateScript}" >/dev/null 2>&1 ${marker}`;

  const existing = spawnSync('crontab', ['-l'], { stdio: 'pipe', encoding: 'utf8' });
  const lines = existing.status === 0
    ? existing.stdout.split(/\r?\n/).filter((l) => l.trim() && !l.includes(marker))
    : [];
  lines.push(entry);

  const installRes = spawnSync('crontab', ['-'], {
    input: lines.join('\n') + '\n',
    stdio: ['pipe', 'pipe', 'pipe'],
    encoding: 'utf8',
  });
  if (installRes.status !== 0) {
    throw new Error(`crontab registration failed: ${installRes.stderr || installRes.stdout}`);
  }
  console.log(`[install] Registered Linux crontab job: ${cronExpr} (${marker})`);
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    printHelp();
    return;
  }

  console.log('=== Antigravity Astronomy Earth Installer ===');
  const envCheck = checkPrerequisites();
  console.log(`[check] Node.js: ${envCheck.node}`);
  console.log(`[check] Browser: ${envCheck.browserBin}`);
  console.log(`[check] FFmpeg:  ${envCheck.ffLine}`);

  syncPluginFiles(opts.pluginDir);

  if (!opts.skipRender) {
    console.log('[install] Running initial texture setup, live Himawari-9 cloud sync, and 2K WebGL render...');
    const updateScript = path.join(opts.pluginDir, 'scripts', 'update-earth.mjs');
    const args = [updateScript, '--verbose'];
    if (opts.width) args.push('--width', String(opts.width));
    if (opts.height) args.push('--height', String(opts.height));
    if (opts.viewLat) args.push('--view-lat', String(opts.viewLat));
    if (opts.viewLon) args.push('--view-lon', String(opts.viewLon));

    const runRes = spawnSync(process.execPath, args, {
      stdio: 'inherit',
      env: { ...process.env, ASTRONOMY_EARTH_DATA_DIR: opts.dataDir },
    });
    if (runRes.status !== 0) {
      throw new Error(`Initial render failed with exit code ${runRes.status}`);
    }
  }

  if (!opts.noSchedule) {
    if (process.platform === 'win32') {
      registerWindowsTask(opts.pluginDir, opts.interval, opts.taskName);
    } else if (process.platform === 'darwin') {
      registerMacLaunchAgent(opts.pluginDir, opts.dataDir, opts.interval, opts.taskName);
    } else {
      registerLinuxCron(opts.pluginDir, opts.interval, opts.taskName);
    }
  } else {
    console.log('[install] Skipped background scheduler (--no-schedule).');
  }

  console.log('\nInstallation complete!');
  console.log(`- Plugin location: ${opts.pluginDir}`);
  console.log(`- Data cache:      ${opts.dataDir}`);
  console.log('- Next step:       Open Antigravity -> Settings -> Appearance / Themes -> select "Astronomy Earth" -> Apply.');
}

main().catch((err) => {
  console.error(`[install] ERROR: ${err.message}`);
  process.exit(1);
});
