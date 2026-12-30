---
type: subsystem
title: 音画资产与构建管线
updated: 2026-12-30
sources:
  - src/main.js
  - src/assetUrl.js
  - src/game/render/spriteManifest.js
  - src/game/audio/AudioEngine.js
  - scripts/build.mjs
  - scripts/serve.mjs
  - scripts/toy-check.mjs
  - scripts/generate-audio.mjs
  - scripts/audio/sfx-catalog.mjs
  - scripts/audio/jazz-bgm-score.mjs
  - scripts/process-art-assets.mjs
  - scripts/process-art-assets.py
  - .agents/skills/commercial-game-art-pipeline/SKILL.md
  - .agents/skills/toy/SKILL.md
related:
  - architecture.md
  - design/endless-mode.md
---

# 音画资产与构建管线

本页记录美术、音频、Toy 发布元数据、内容哈希静态构建与发布前体检的单一事实源和同步步骤。完整文件清单与字节数契约见 [endless-mode.md](design/endless-mode.md)。

## 1. 美术资产、序列帧与 Toy 发布元数据

- **运行时资产（`public/art/`，共 29 文件）**：28 张 WebP（`bg/` 1 张 + `ui/` 15 张 + `sprites/` 12 张）+ 1 张页面图标 PNG（`icon-192.png`）。原始中间产物放在本地未入库的 `art-src/`。
- **Toy 发布元数据资产（`toy-assets/`，位于 `public/` 与 `dist/` 之外）**：`toy-assets/icon.png`（512×512 方图 PNG）供 B 站 Toy 平台图标上传，`toy-assets/poster.jpg`（1152×864 精确 4:3 横版封面）供 `--poster` 封面上传（`npm run toy:check` 自动识别 `poster.{png,jpg,jpeg}` 并校验）。
- **生成与对齐**：生成或修图前先读 [commercial-game-art-pipeline](../.agents/skills/commercial-game-art-pipeline/SKILL.md)。处理脚本 `scripts/process-art-assets.mjs`（调用 `scripts/process-art-assets.py`）负责色键抠图去溢色、`--align anchor-stabilize` 躯干防漂移底边对齐打包与坏图自检。
- **图集清单**：所有角色 8 帧序列帧与 6 件奇物纹理登记在 `src/game/render/spriteManifest.js`，窗台锚点由 `SPRITE_MANIFEST.sheets[*].anchorY` 唯一导出。

## 2. 确定性音频管线与 Web Audio

- **运行时资产（`public/audio/`，共 17 个 WAV）**：16 个首屏音效（含 `bomb-boom.wav` 与 `item-cannon.wav`）+ 1 个延迟加载的 16 小节 150 BPM 1930s 复古剧场摇摆爵士 BGM（`stage-lambs-bgm.wav`）。
- **确定性重建**：运行 `npm run generate:audio`（支持 `--only-new` / `--verify`），由 `scripts/generate-audio.mjs` + `scripts/audio/` 经 `FluidR3_GM.sf2` + `fluidsynth` + 卡通拟音 DSP + `ffmpeg` 剧场母带生成。
- **播放引擎（`src/game/audio/AudioEngine.js`）**：可选 `DynamicsCompressorNode` 软限幅主总线、BGM 35ms 淡入（默认 40% 音量）、iOS `suspended`/`interrupted` 双态恢复、`closed` 上下文与 `onended` 防泄漏保护。

## 3. 内容哈希构建、子路径预览与 Toy 体检

- **4 阶段确定性内容哈希构建（`scripts/build.mjs`）**：
  1. 将 `public/art/` 与 `public/audio/` 按 SHA-256 前 8 位内容指纹哈希复制到 `dist/`（跳过 `*.test.js` 及禁止文件）。
  2. 重写 `src/styles.css` 内部 `url(...)` 为对应哈希路径并输出哈希 CSS。
  3. 按拓扑序重写全部 ES 模块的相对 `import`/`export` 路径，并向 `src/assetUrl.js` 注入 `ASSET_MANIFEST` 映射。
  4. 重写 `index.html` 中所有相对 `href`/`src` 引用，强制校验 `index.html < 1 MB` 且零根相对路径（`/art/...` 等）。
- **子路径本地预览**：`npm run preview:toy`（`node scripts/serve.mjs --dist --base /toy/stage-lambs/ --port 4174`），真实还原 `/toy/<slug>/` 子路径挂载。
- **发布前体检（`scripts/toy-check.mjs`）**：`npm run toy:check` 封装 `.agents/skills/toy/scripts/toy_doctor.py`，校验 `dist/` 0 ERROR 且 0 WARN、验证 `toy-assets/icon.png` 方图 PNG 合法性与 `toy-assets/poster.{png,jpg,jpeg}` 4:3 封面合规性，并禁止非法残留文件进入 `dist/`。

## 4. 增删资产的 1:1 同步清单

增删 `public/art/`、`public/audio/` 或 `src/` 模块文件时，按以下顺序同步：

1. 更新 `src/main.js` 中的 `GAME_RESOURCES` 或 `DEFERRED_RESOURCES`（以及 `isCanvasImageResource` 白名单如需 Canvas 绘制），确保运行时均经 `resolveAssetUrl()` 读取相对路径。
2. 若为角色序列帧或技能纹理，同步更新 `src/game/render/spriteManifest.js`。
3. 更新 `docs/design/endless-mode.md` 的资源数量/清单说明。
4. 运行 `npm run test:effects` 验证磁盘与预加载清单 1:1 一致，再运行 `npm run build && npm run toy:check` 确认 `dist/` 哈希构建纯净且 0 ERROR / 0 WARN。
