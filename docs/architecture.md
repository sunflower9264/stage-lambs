---
type: architecture
title: 系统架构与性能不变量
updated: 2026-12-28
sources:
  - index.html
  - public/sw.js
  - src/main.js
  - src/styles.css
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
  - scripts/perf-mobile.mjs
related:
  - design/endless-mode.md
  - assets-and-pipelines.md
---

# 系统架构与性能不变量

本工程为零框架原生 ES Modules H5 游戏（Node.js 20.19+）。运行、测试与生产构建全部自包含在仓库内，入口总览见 [Wiki 总目录](index.md)，完整玩法与数值契约见 [endless-mode.md](design/endless-mode.md)。

## 1. 模块分层与依赖方向

```text
src/game/core/     纯规则状态机（零 DOM / 零 Canvas / 零音频依赖）
  ▲
  ├── src/ui/          DOM 视图与无障碍同步（只读快照）
  ├── src/game/render/ Canvas 2D 舞台、纯代码特效、35mm 光学层与 pointerdown 输入（只读快照）
  └── src/game/audio/  Web Audio 软限幅总线与 BGM 生命周期
        ▲
        └── src/main.js 唯一装配根（43/1 分层预加载 + 5 个全局自动化入口）
```

- **单向数据流**：点击经 `BoardInput` 调用 `GameController.select(index)`，推进 `GameSession` 状态后通过订阅快照驱动 `GameScene` 与 `AppUI`。
- **纯只读快照**：`GameController.getSnapshot()` 不得产生任何副作用或 `localStorage` 写入；最佳纪录 `stage-lambs-best` 仅在过波、结算、开局/重开时落盘。
- **精确 5 个全局入口**：`main.js` 在 `window` 上只暴露 `render_game_to_text`、`advanceTime`、`startGame`、`restartGame`、`selectBubble`。

## 2. 启动、预加载与离线缓存

- **43 / 1 分层加载**：首屏 `GAME_RESOURCES`（27 WebP + 16 非 BGM WAV）加载完成后立即隐藏 `#loading-screen` 并进入 `playing`；`DEFERRED_RESOURCES`（1 个 BGM WAV）在后台异步解码。
- **纹理内存隔离**：`main.js` 预加载全部 27 张 WebP 以预热 HTTP 缓存，但仅向 `GameScene.atlas` 保留 Canvas 实际绘制的 15 张纹理（`art/bg/`、`art/sprites/`、`board-frame.webp`、`slot-hole.webp`），及时释放 12 张纯 CSS UI 图片引用。
- **Service Worker（`public/sw.js`）**：缓存名 `stage-lambs-cache-v3`，覆盖 66 项 `CORE_ASSETS`。`install` 在预缓存完成后链式调用 `self.skipWaiting()`；运行时 `cache.put` 纳入 `event.waitUntil` 并吞掉存储异常；导航请求离线回退 `./`，静态资源匹配启用 `ignoreSearch: true` 兼容 `?seed=` 等参数。

## 3. 性能与内存不变量

- **Canvas 2D 零渐变风暴与零 `shadowBlur`**：
  - `views.js` 的 `drawAdditiveGlow` 在浏览器环境缓存 64×64 离屏光晕画布（Node 单测自动回退），棋盘边框与霜罩静态渐变按 `WeakMap<context>` 缓存；光束、旋涡丝带、磁铁电弧与瞬态特效复用模块级缓冲区。
  - `cinemaFilter.js` 的窗台接触影、舞台光束与暗角全部按 `WeakMap<context>` 缓存 `CanvasGradient`，严格保持 **0 次 `drawImage`** 调用。
- **粒子上限与帧循环零数组分配**：`DropletEmitter` 限制 `MAX_PARTICLES = 180`（超限淘汰最旧粒子）、原地压缩并预计算 `tintCss`；`TweenManager`、`TimerScheduler`、`SpriteAnimator` 原地更新并预计算 `clip.cycle`。
- **零每帧回流与结算休眠**：`GameScene.startLoop` 用 `Math.round` 对比容器尺寸消除小数视口回流；`gameover` 结算静止后停止环境气泡无限补间并停止空转重绘；`destroy()` 清理 `atlas.scaled` 与 `tintCache`。
- **DOM 写入与合成层预算**：`AppUI` 静置期间 DOM 写入 `<= 2/s`，活跃 Buff 期间 `<= 5/s`；连击与通知重播用 `.is-alt` 交替动画代替 `offsetWidth` 同步回流；`#wave-progress-fill` 使用 `transform: scaleX(...)`；`.gameover-modal` 仅在 `.is-visible` 启用 `backdrop-filter`；`.cinema-grain` 保持 `inset: -48px` 控制显存占用。
- **核心逻辑热路径**：`waves.js` 缓存冻结的 `getWaveConfig(wave)`；`GameSession.spawnNextBubble()` 单次遍历 24 孔位；`GameController` 缓存 `matchMedia` 查询对象。

## 4. 验收基线

- 单元测试：`npm test`（`test:logic` + `test:effects`）。
- 生产 E2E 与首帧：`scripts/e2e-production.mjs`、`scripts/e2e-loading-first-frame.mjs`。
- 移动端性能门禁：`PERF_ASSERT=1 GAME_URL=http://127.0.0.1:4174 node scripts/perf-mobile.mjs`（校验 FPS、drawCalls/frame、DOM mutations/s 与 layout ms/s）。
