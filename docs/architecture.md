---
type: architecture
title: 系统架构与性能不变量
updated: 2026-12-30
sources:
  - index.html
  - src/main.js
  - src/assetUrl.js
  - src/styles.css
  - src/platform/toyBridge.js
  - src/game/core/GameSession.js
  - src/game/core/GameController.js
  - src/game/core/waves.js
  - src/game/render/GameScene.js
  - src/game/render/BoardView.js
  - src/game/render/BoardInput.js
  - src/game/render/views.js
  - src/game/render/effects.js
  - src/game/render/cinemaFilter.js
  - src/game/audio/AudioEngine.js
  - src/ui/AppUI.js
  - scripts/build.mjs
  - scripts/toy-check.mjs
  - scripts/perf-mobile.mjs
related:
  - design/endless-mode.md
  - assets-and-pipelines.md
---

# 系统架构与性能不变量

本工程为零框架原生 ES Modules B 站 Toy 静态游戏（部署子路径 `/toy/<slug>/`，默认 slug `stage-lambs`，Node.js 20.19+）。运行、测试与生产哈希构建全部自包含在仓库内，入口总览见 [Wiki 总目录](index.md)，完整玩法与数值契约见 [endless-mode.md](design/endless-mode.md)。

## 1. 模块分层与依赖方向

```text
src/game/core/     纯规则状态机（零 DOM / 零 Canvas / 零音频 / 零平台 SDK 依赖）
  ▲
  ├── src/ui/          DOM 视图、榜单弹窗与无障碍同步（只读快照 + 回调）
  ├── src/game/render/ Canvas 2D 舞台、纯代码特效、35mm 光学层与 pointerdown 输入（只读快照）
  ├── src/game/audio/  Web Audio 软限幅总线与 BGM 生命周期
  └── src/platform/    toyBridge.js（唯一与 window.toy 交互的平台适配层）
        ▲
        └── src/main.js 唯一装配根（44/1 分层预加载 + assetUrl.js 解析 + 5 个全局自动化入口）
```

- **单向数据流**：点击经 `BoardInput` 调用 `GameController.select(index)`，推进 `GameSession` 状态后通过订阅快照驱动 `GameScene` 与 `AppUI`。
- **纯只读快照与云同步解耦**：`GameController.getSnapshot()` 不得产生任何副作用或 `localStorage` 写入；最佳纪录 `stage-lambs-best` 仅在过波、结算、开局/重开时落盘，并通过 `onRecordsPersist` 回调与 `mergeExternalRecords()` 交由 `main.js` 桥接至云存档。
- **精确 5 个全局入口**：`main.js` 在 `window` 上只暴露 `render_game_to_text`、`advanceTime`、`startGame`、`restartGame`、`selectBubble`。

## 2. 启动、预加载、Toy 平台桥接与子路径部署

- **44 / 1 分层加载**：首屏 `GAME_RESOURCES`（28 WebP + 16 非 BGM WAV）经 `resolveAssetUrl()` 预加载完成后隐藏 `#loading-screen` 并停留在 `idle` 展示 `#start-overlay` 开幕灯牌；`DEFERRED_RESOURCES`（1 个 BGM WAV）在后台异步解码。
- **纹理内存隔离**：`main.js` 预加载全部 28 张 WebP 以预热 HTTP 缓存，但仅向 `GameScene.atlas` 保留 Canvas 实际绘制的 15 张纹理（`art/bg/`、`art/sprites/`、`board-frame.webp`、`slot-hole.webp`），及时释放 13 张纯 CSS UI 图片引用。
- **Toy SDK 桥接边界（`src/platform/toyBridge.js`）**：`index.html` 通过 `<script src="https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js" defer></script>` 加载官方 SDK；`toyBridge.js` 是全仓唯一访问 `window.toy` 的模块：
  - **宿主探测**：`isToyHostEnvironment()` 综合 `__TOY_META__`、iframe 嵌套、B 站 UA 与 `bilibili.com` 域名判断宿主，非 Toy 浏览器直接短路，避免 10 秒 RPC 超时。
  - **云存档与排行榜**：云存储键 `CLOUD_RECORD_KEY = 'stage_lambs_best'`；排行榜 `RANK_BOARD_ID = 1`（`all` / `week`、上限 `MAX_TOY_RANK_SCORE = 16777215`、刷新冷却 `5000ms`）；对限流码 `TOY_RATE_LIMIT_CODE = 307044` 自动执行指数退避重试。
  - **容器与生命周期**：调用 `setContainerMode({ orientation: 'portrait', immersive: true })`、监听 `safeArea` 写入 `--toy-safe-{top,right,bottom,left}`（与 `env(safe-area-inset-*)` 合并为 `--safe-*`）、注册 `onPageClose` 停音并刷盘、按能力探测条件启用 `share`。
- **内容哈希与零 PWA 残留**：独立 PWA 离线缓存与清单文件已移除；`scripts/build.mjs` 执行 4 阶段内容哈希构建并向 `src/assetUrl.js` 注入 `ASSET_MANIFEST`，确保 `dist/` 零根相对路径且 `index.html < 1 MB`，原生适配 `/toy/<slug>/` 子路径。

## 3. 性能与内存不变量

- **Canvas 2D 零渐变风暴与零 `shadowBlur`**：
  - `views.js` 的 `drawAdditiveGlow` 在浏览器环境缓存 64×64 离屏光晕画布（Node 单测自动回退），棋盘边框与霜罩静态渐变按 `WeakMap<context>` 缓存；光束、旋涡丝带、磁铁电弧与瞬态特效复用模块级缓冲区。
  - `cinemaFilter.js` 的窗台接触影、舞台光束与暗角全部按 `WeakMap<context>` 缓存 `CanvasGradient`，严格保持 **0 次 `drawImage`** 调用。
- **粒子上限与帧循环零数组分配**：`DropletEmitter` 限制 `MAX_PARTICLES = 180`（超限淘汰最旧粒子）、原地压缩并预计算 `tintCss`；`TweenManager`、`TimerScheduler`、`SpriteAnimator` 原地更新并预计算 `clip.cycle`。
- **零每帧回流与结算休眠**：`GameScene.startLoop` 用 `Math.round` 对比容器尺寸消除小数视口回流；`gameover` 结算静止后停止环境气泡无限补间并停止空转重绘；`destroy()` 清理 `atlas.scaled` 与 `tintCache`。
- **DOM 写入与合成层预算**：`AppUI` 静置期间 DOM 写入 `<= 2/s`，活跃 Buff 期间 `<= 5/s`，`playing` 期间 `#leaderboard-modal` 零 DOM 写入；连击与通知重播用 `.is-alt` 交替动画代替 `offsetWidth` 同步回流；`#wave-progress-fill` 与 `#charge-fill` 使用 `transform: scaleX(...)`；隐藏弹窗不常驻 `backdrop-filter`；`.cinema-grain` 保持 `inset: -48px` 控制显存占用。
- **核心逻辑热路径**：`waves.js` 缓存冻结的 `getWaveConfig(wave)`；`GameSession.spawnNextBubble()` 单次遍历 24 孔位；`GameController` 缓存 `matchMedia` 查询对象。

## 4. 验收基线

- 单元测试：`npm test`（`test:logic` + `test:effects` + `test:platform` + `test:build`）。
- 构建与 Toy 体检：`npm run build && npm run toy:check`（0 ERROR、0 WARN）。
- 子路径生产 E2E 与首帧：`npm run preview:toy` 后在 `GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html` 运行 `e2e-loading-first-frame.mjs`、`e2e-production.mjs`、`e2e-toy.mjs`。
- 移动端性能门禁：`PERF_ASSERT=1 GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html node scripts/perf-mobile.mjs`（校验 FPS、drawCalls/frame、DOM mutations/s 与 layout ms/s）。
