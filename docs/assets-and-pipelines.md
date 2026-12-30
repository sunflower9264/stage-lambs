---
type: subsystem
title: 音画资产与构建管线
updated: 2026-12-28
sources:
  - public/sw.js
  - src/main.js
  - src/game/render/spriteManifest.js
  - src/game/audio/AudioEngine.js
  - scripts/build.mjs
  - scripts/generate-audio.mjs
  - scripts/audio/sfx-catalog.mjs
  - scripts/audio/jazz-bgm-score.mjs
  - scripts/process-art-assets.mjs
  - scripts/process-art-assets.py
  - .agents/skills/commercial-game-art-pipeline/SKILL.md
related:
  - architecture.md
  - design/endless-mode.md
---

# 音画资产与构建管线

本页记录美术、音频、离线缓存与静态构建的单一事实源和同步步骤。完整文件清单与字节数契约见 [endless-mode.md](design/endless-mode.md)。

## 1. 美术资产与序列帧管线

- **运行时资产（`public/art/`，共 30 文件）**：28 张 WebP（`bg/` 1 张 + `ui/` 15 张 + `sprites/` 12 张）+ 2 张 PWA 图标 PNG。原始中间产物放在本地未入库的 `art-src/`。
- **生成与对齐**：生成或修图前先读 [commercial-game-art-pipeline](../.agents/skills/commercial-game-art-pipeline/SKILL.md)。处理脚本 `scripts/process-art-assets.mjs`（调用 `scripts/process-art-assets.py`）负责色键抠图去溢色、`--align anchor-stabilize` 躯干防漂移底边对齐打包与坏图自检。
- **图集清单**：所有角色 8 帧序列帧与 6 件奇物纹理登记在 `src/game/render/spriteManifest.js`，窗台锚点由 `SPRITE_MANIFEST.sheets[*].anchorY` 唯一导出。

## 2. 确定性音频管线与 Web Audio

- **运行时资产（`public/audio/`，共 17 个 WAV）**：16 个首屏音效（含 `bomb-boom.wav` 与 `item-cannon.wav`）+ 1 个延迟加载的 16 小节 150 BPM 百老汇大乐队摇摆爵士 BGM（`stage-lambs-bgm.wav`）。
- **确定性重建**：运行 `npm run generate:audio`（支持 `--only-new` / `--verify`），由 `scripts/generate-audio.mjs` + `scripts/audio/` 经 `FluidR3_GM.sf2` + `fluidsynth` + 卡通拟音 DSP + `ffmpeg` 剧场母带生成。
- **播放引擎（`src/game/audio/AudioEngine.js`）**：可选 `DynamicsCompressorNode` 软限幅主总线、BGM 35ms 淡入（默认 40% 音量）、iOS `suspended`/`interrupted` 双态恢复、`closed` 上下文与 `onended` 防泄漏保护。

## 3. 增删资产的 1:1 同步清单

增删 `public/art/`、`public/audio/` 或 `src/` 模块文件时，按以下顺序同步：

1. 更新 `src/main.js` 中的 `GAME_RESOURCES` 或 `DEFERRED_RESOURCES`（以及 `CANVAS_TEXTURE_PREFIXES`/白名单如需 Canvas 绘制）。
2. 若为角色序列帧或技能纹理，同步更新 `src/game/render/spriteManifest.js`。
3. 更新 `public/sw.js` 中的 `CORE_ASSETS` 并升级 `CACHE_NAME` 版本号。
4. 更新 `docs/design/endless-mode.md` 的资源数量/清单说明。
5. 运行 `npm run test:effects` 验证磁盘、预加载清单与 SW 缓存 1:1 一致，再运行 `npm run build` 确认 `dist/` 构建纯净。
