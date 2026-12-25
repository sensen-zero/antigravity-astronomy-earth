<div align="center">

<img src="logo.svg" alt="Astronomy Earth Logo" width="84" />

# Antigravity Astronomy Earth（反重力天文地球主题）

**面向 Google Antigravity 的原生 2K 实时 3D WebGL 地球与向日葵 9 号卫星云图主题**

[English](README.md) | 简体中文

[![License: MIT](https://img.shields.io/badge/License-MIT-4CC9F8.svg)](LICENSE)
[![零 npm 依赖](https://img.shields.io/badge/%E5%A4%96%E9%83%A8%E4%BE%9D%E8%B5%96-0-34D399.svg)](#核心特性)
[![0 AI Token](https://img.shields.io/badge/AI%20Token-0-F6B94E.svg)](#零-token-与固定硬盘占用设计)

<br />

![Astronomy Earth 晨昏线预览](docs/previews/twilight-dark.webp)

</div>

---

## 效果预览

| 白昼（深色主题） | 晨昏线过渡（深色主题） |
| :---: | :---: |
| ![白昼深色](docs/previews/day-dark.webp) | ![晨昏线深色](docs/previews/twilight-dark.webp) |
| **深夜城市灯光（深色主题）** | **白昼（浅色主题）** |
| ![深夜深色](docs/previews/night-dark.webp) | ![白昼浅色](docs/previews/day-light.webp) |

---

## 核心特性

- **真实天文昼夜晨昏线（零假循环、零云层摆动）**：根据真实 UTC 时钟精确计算太阳直射点经纬度（每 10 分钟推进 `2.5°`），在 3D 球体上呈现真实日照、金橘色晨昏过渡带、瑞利+米氏大气边缘散射与夜侧璀璨城市灯光。
- **向日葵 9 号（Himawari-9）10 分钟实时卫星云图**：直连 NOAA/CIRA RAMMB SLIDER 获取东亚/西太全圆盘 GeoColor 卫星实景，纯本地重投影为 4K 等距圆柱云层透明贴图；断网时自动回退至本地缓存，绝不黑屏或报错中断。
- **原生 2K（`2560×1440`）深浅双色成套主题**：主页为 `q=96` 极致清晰的静态单帧 WebP 壁纸，搭配柔和呼吸动画的 SVG 对话区背景与符合 WCAG AA 对比度标准的深/浅色语法与界面配色。
- **零外部 `npm` 依赖**：纯 Node.js（`>= 20`）实现，内置轻量 PNG 编解码、原生 Chrome DevTools Protocol（CDP）无头 WebGL 截帧与 `ffmpeg` WebP 编码。
- **严格 0 AI Token 消耗 & 硬盘不膨胀**：后台同步完全由操作系统计划任务触发，不调用任何大模型，空闲时 `0 MB` 内存占用，每次刷新原地覆盖，总硬盘占用永久封顶约 `18.8 MB`。

---

## 环境要求

- **Node.js `>= 20`**（使用内置 `fetch` 与 `WebSocket`）
- **Google Chrome / Microsoft Edge / Chromium**（自动探测，用于无头 WebGL 渲染；也可用环境变量 `CHROME_PATH` 指定）
- **`ffmpeg`**（支持 `libwebp`，自动从 `PATH` 探测；也可用环境变量 `FFMPEG_PATH` 指定）
  - Windows：`winget install Gyan.FFmpeg`
  - macOS：`brew install ffmpeg`
  - Linux（Debian/Ubuntu）：`sudo apt install ffmpeg`

---

## 快速安装

### 1. 克隆并一键安装（支持 Windows / macOS / Linux）

```bash
git clone https://github.com/sensen-zero/antigravity-astronomy-earth.git
cd antigravity-astronomy-earth
node scripts/install.mjs
```

安装脚本会自动完成以下步骤：
1. 检查本机 Node.js、Chrome/Edge/Chromium 与 `ffmpeg` 环境。
2. 将主题插件文件同步至 `~/.gemini/config/plugins/astronomy-earth`。
3. 自动下载基础地球贴图与 Three.js 到 `~/.gemini/antigravity/plugin_data/astronomy-earth`，并自动补齐内置的金色银河星云背景图。
4. 立即拉取最新一帧向日葵 9 号实时卫星云图，渲染当前真实时刻的深/浅色原生 2K 壁纸。
5. 自动注册每 10 分钟静默刷新任务：
   - **Windows**：计划任务 `AntigravityAstronomyEarthSync`（通过 `wscript.exe` 静默执行，零黑框闪烁）
   - **macOS**：LaunchAgent（`~/Library/LaunchAgents/com.antigravity.astronomy-earth.plist`）
   - **Linux**：当前用户 `crontab` 定时任务

### 2. 在 Antigravity 中启用主题

1. 打开 **Antigravity** → **Settings（设置）** → **Appearance / Themes（外观/主题）**。
2. 找到 **Astronomy Earth**，点击 **Apply（应用）**。
3. 可随时在深色（Dark）与浅色（Light）模式之间切换。

---

## 手动刷新与自定义参数

### 立即手动刷新

- **Windows**：双击 `scripts/update-now.cmd`
- **macOS / Linux**：运行 `./scripts/update-now.sh`
- **通用命令**：
  ```bash
  node ~/.gemini/config/plugins/astronomy-earth/scripts/update-earth.mjs --force --verbose
  ```

### 自定义分辨率、观测视角或预览时间

默认视角聚焦**东亚/西太平洋**（`viewLat=24.0`、`viewLon=112.0`，与向日葵 9 号卫星实测覆盖区一致），默认分辨率为 `2560×1440`。可通过命令行参数或环境变量自定义：

```bash
# 输出 1080p 分辨率
node scripts/update-earth.mjs --width 1920 --height 1080

# 自定义相机经纬度视角（向日葵 9 号圆盘外区域会自动平滑融合全球云层）
node scripts/update-earth.mjs --view-lat 35.0 --view-lon 139.0

# 渲染指定 UTC 时刻的地球（适合测试日出/日落晨昏线效果）
node scripts/update-earth.mjs --iso "2026-12-25T09:45:00Z" --skip-fetch --out-dir ./preview

# 安装时自定义同步频率（例如每 15 分钟）或不创建后台定时任务
node scripts/install.mjs --interval 15
node scripts/install.mjs --no-schedule
```

支持的环境变量：`EARTH_WIDTH`、`EARTH_HEIGHT`、`EARTH_VIEW_LAT`、`EARTH_VIEW_LON`、`ASTRONOMY_EARTH_DATA_DIR`、`CHROME_PATH`、`FFMPEG_PATH`。

---

## 零 Token 与固定硬盘占用设计

| 目录 / 文件 | 占用大小 | 管理机制 |
| :--- | :---: | :--- |
| `~/.gemini/config/plugins/astronomy-earth` | 约 `1.2 MB` | 主题配置、脚本、星云背景与原地覆盖的深/浅色 WebP 壁纸 |
| `~/.gemini/antigravity/plugin_data/astronomy-earth` | 约 `17.9 MB` | 基础地球贴图、Three.js 及原地覆盖的最新卫星云图缓存 |
| `sync.log` | `<= 512 KB` | 达到 `256 KB` 自动轮转为 `sync.log.old`，永不无限增长 |
| 系统临时目录 | 运行后 `0 B` | 无头浏览器临时配置与截帧目录在 `finally` 中带退避重试自动清理 |

---

## 卸载

```bash
# 仅移除后台定时刷新任务
node scripts/uninstall.mjs

# 彻底移除定时任务、插件目录与所有缓存贴图
node scripts/uninstall.mjs --purge
```

---

## 数据来源与致谢

- **实时卫星云图**：日本气象厅（JMA）**向日葵 9 号（Himawari-9）** GeoColor 全圆盘卫星影像，经由 [NOAA / CIRA RAMMB SLIDER](https://rammb-slider.cira.colostate.edu/) 获取。请保持礼貌的轮询间隔（建议 `>= 10 分钟`，安装脚本已做 `>= 5 分钟` 下限保护）。
- **基础地球贴图**：[NASA Blue Marble](https://visibleearth.nasa.gov/) 与 [NASA Black Marble 2016](https://earthobservatory.nasa.gov/features/NightLights)，首次安装时直接下载到用户本地缓存（`three.js` / `webgl-earth` 开源镜像）。
- **3D 渲染引擎**：[Three.js](https://threejs.org/)（MIT 协议），首次运行时自动缓存至本地。

---

## 开源协议

[MIT](LICENSE)
