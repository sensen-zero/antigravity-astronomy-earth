#!/usr/bin/env node
// scripts/uninstall.mjs
// Cross-platform uninstaller for Antigravity Astronomy Earth.
// By default removes the background scheduler only; pass --remove-plugin, --remove-data, or --purge to remove files too.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_PLUGIN_DIR = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'astronomy-earth');
const DEFAULT_DATA_DIR = path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'astronomy-earth');
const DEFAULT_TASK_NAME = 'AntigravityAstronomyEarthSync';

function parseArgs(argv) {
  const opts = {
    pluginDir: DEFAULT_PLUGIN_DIR,
    dataDir: process.env.ASTRONOMY_EARTH_DATA_DIR ? path.resolve(process.env.ASTRONOMY_EARTH_DATA_DIR) : DEFAULT_DATA_DIR,
    taskName: DEFAULT_TASK_NAME,
    removePlugin: false,
    removeData: false,
    help: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--plugin-dir' && argv[i + 1]) opts.pluginDir = path.resolve(argv[++i]);
    else if (a === '--data-dir' && argv[i + 1]) opts.dataDir = path.resolve(argv[++i]);
    else if (a === '--task-name' && argv[i + 1]) opts.taskName = argv[++i];
    else if (a === '--remove-plugin') opts.removePlugin = true;
    else if (a === '--remove-data') opts.removeData = true;
    else if (a === '--purge') {
      opts.removePlugin = true;
      opts.removeData = true;
    }
  }
  return opts;
}

function printHelp() {
  console.log(`Antigravity Astronomy Earth — Cross-Platform Uninstaller

Usage:
  node scripts/uninstall.mjs [options]

Options:
  --plugin-dir <dir>   Target plugin directory (default: ~/.gemini/config/plugins/astronomy-earth)
  --data-dir <dir>     Target cache directory (default: ~/.gemini/antigravity/plugin_data/astronomy-earth)
  --task-name <name>   Scheduled task / job identifier (default: AntigravityAstronomyEarthSync)
  --remove-plugin      Also delete the installed plugin directory
  --remove-data        Also delete downloaded textures and live cloud cache
  --purge              Remove scheduler, plugin directory, and cached data
  -h, --help           Show this help message
`);
}

function removeWindowsTask(taskName) {
  const psEscape = (s) => s.replace(/'/g, "''");
  const psScript = `
$taskName = '${psEscape(taskName)}'
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  Write-Output "Removed Windows Scheduled Task: $taskName"
} else {
  Write-Output "Windows Scheduled Task not found (already removed): $taskName"
}
`;
  const res = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript], {
    stdio: 'pipe',
    windowsHide: true,
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    throw new Error(`Failed to remove Windows Scheduled Task: ${res.stderr || res.stdout}`);
  }
  console.log(`[uninstall] ${res.stdout.trim()}`);
}

function removeMacLaunchAgent(taskName) {
  const label = `com.antigravity.${taskName.toLowerCase().replace(/[^a-z0-9.-]/g, '-')}`;
  const plistPath = path.join(os.homedir(), 'Library', 'LaunchAgents', `${label}.plist`);
  if (fs.existsSync(plistPath)) {
    spawnSync('launchctl', ['unload', '-w', plistPath], { stdio: 'ignore' });
    fs.rmSync(plistPath, { force: true });
    console.log(`[uninstall] Removed macOS LaunchAgent: ${plistPath}`);
  } else {
    console.log(`[uninstall] macOS LaunchAgent not found: ${plistPath}`);
  }
}

function removeLinuxCron(taskName) {
  const marker = `# ${taskName}`;
  const existing = spawnSync('crontab', ['-l'], { stdio: 'pipe', encoding: 'utf8' });
  if (existing.status !== 0) {
    console.log('[uninstall] No user crontab found.');
    return;
  }
  const before = existing.stdout.split(/\r?\n/);
  const after = before.filter((l) => !l.includes(marker));
  if (after.length === before.length) {
    console.log(`[uninstall] No matching crontab entry found (${marker}).`);
    return;
  }
  const clean = after.filter((l) => l.trim()).join('\n');
  spawnSync('crontab', ['-'], { input: clean ? clean + '\n' : '', stdio: ['pipe', 'pipe', 'pipe'] });
  console.log(`[uninstall] Removed Linux crontab entry (${marker}).`);
}

function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    printHelp();
    return;
  }

  console.log('=== Antigravity Astronomy Earth Uninstaller ===');
  if (process.platform === 'win32') {
    removeWindowsTask(opts.taskName);
  } else if (process.platform === 'darwin') {
    removeMacLaunchAgent(opts.taskName);
  } else {
    removeLinuxCron(opts.taskName);
  }

  if (opts.removePlugin) {
    if (fs.existsSync(opts.pluginDir)) {
      fs.rmSync(opts.pluginDir, { recursive: true, force: true });
      console.log(`[uninstall] Removed plugin directory: ${opts.pluginDir}`);
    } else {
      console.log(`[uninstall] Plugin directory already absent: ${opts.pluginDir}`);
    }
  }

  if (opts.removeData) {
    if (fs.existsSync(opts.dataDir)) {
      fs.rmSync(opts.dataDir, { recursive: true, force: true });
      console.log(`[uninstall] Removed data cache directory: ${opts.dataDir}`);
    } else {
      console.log(`[uninstall] Data cache directory already absent: ${opts.dataDir}`);
    }
  }

  console.log('Done.');
}

try {
  main();
} catch (err) {
  console.error(`[uninstall] ERROR: ${err.message}`);
  process.exit(1);
}
