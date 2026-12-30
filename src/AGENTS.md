# src

运行时源码根目录：`main.js` 负责 43/1 分层预加载、模块装配与 5 个全局自动化接口暴露，`styles.css` 负责舞台壳、HUD、底部 Buff 栏、结算弹窗与减弱动态样式。

## 入口与子层

- `main.js`：声明 `GAME_RESOURCES`（43 项）与 `DEFERRED_RESOURCES`（1 项 BGM），预热图片与音效，装配 `GameController`、`AudioEngine`、`GameScene`、`AppUI`，并注册 `window.{render_game_to_text,advanceTime,startGame,restartGame,selectBubble}`。
- `styles.css`：复古百老汇 UI 样式、`.wave-progress-fill` 合成层动画、`.is-alt` 零回流重播关键帧、`#cinema-overlay` 颗粒/微闪层与响应式断点。
- 子目录：`game/core/`（纯规则）、`game/render/`（Canvas 2D 与输入）、`game/audio/`（Web Audio）、`ui/`（DOM 控制器）。

## 红线与不变量

- **单向分层**：`game/core/` 不得引入 DOM、Canvas 或 `game/render/`、`game/audio/`、`ui/`；`main.js` 是唯一装配点。
- **预加载与内存回收**：`main.js` 必须预加载全部 43 项首屏资源以预热 HTTP 缓存，但 `images` Map 仅保留 Canvas 实际绘制的纹理（`art/bg/`、`art/sprites/`、`art/ui/board-frame.webp`、`art/ui/slot-hole.webp`），不常驻纯 CSS UI 图片引用。
- **精确 5 个全局入口**：不得在 `window` 上新增、改名或删除自动化入口。
- **CSS 合成层约束**：避免对隐藏弹层常驻 `backdrop-filter`，避免在高频动画元素上过渡 `filter` 或 `width`；`prefers-reduced-motion: reduce` 下必须关闭动画并重置 `will-change: auto`。

## 关联 Wiki 与验证

- 关联文档：[系统架构与性能不变量](../docs/architecture.md)、[玩法与 DOM 契约](../docs/design/endless-mode.md)。
- 验证：`npm test && npm run build`。
