# src

运行时源码根目录：`main.js` 负责 44/1 分层预加载、Toy 平台桥接初始化、模块装配与 5 个全局自动化接口暴露，`assetUrl.js` 负责构建期内容哈希清单解析，`styles.css` 负责舞台壳、安全区变量、HUD、开幕框、蓄能仪、胶囊排、结算与榜单弹窗及减弱动态样式。

## 入口与子层

- `main.js`：声明 `GAME_RESOURCES`（44 项：28 WebP + 16 非 BGM WAV）与 `DEFERRED_RESOURCES`（1 项 BGM），经 `resolveAssetUrl()` 预热图片与音效，装配 `createToyBridge()`、`GameController`、`AudioEngine`、`GameScene`、`AppUI`，同步 Toy 容器 `--toy-safe-*` 安全区、云存档与榜单/分享回调，并注册 `window.{render_game_to_text,advanceTime,startGame,restartGame,selectBubble}`。
- `assetUrl.js`：导出 `ASSET_MANIFEST` 与 `resolveAssetUrl(path)`；开发态透传相对路径，生产构建期由 `scripts/build.mjs` 注入内容哈希映射。
- `styles.css`：复古剧场 UI 样式、`--safe-{top,right,bottom,left}`（合并 `env(safe-area-inset-*)` 与 `--toy-safe-*`）、`.wave-progress-fill` 合成层动画、`.is-alt` 零回流重播关键帧、`#cinema-overlay` 颗粒/微闪层与响应式断点。
- 子目录：`game/core/`（纯规则）、`game/render/`（Canvas 2D 与输入）、`game/audio/`（Web Audio）、`platform/`（`toyBridge.js` 唯一 Toy SDK 适配层）、`ui/`（DOM 控制器）。

## 红线与不变量

- **单向分层与 SDK 隔离**：`game/core/` 不得引入 DOM、Canvas、平台 SDK 或 `game/render/`、`game/audio/`、`ui/`、`platform/`；仅 `platform/toyBridge.js` 允许直接访问 `window.toy`；`main.js` 是唯一装配点。
- **预加载与内存回收**：`main.js` 必须预加载全部 44 项首屏资源以预热 HTTP 缓存，但 `images` Map 仅保留 Canvas 实际绘制的 15 张纹理（`art/bg/`、`art/sprites/`、`art/ui/board-frame.webp`、`art/ui/slot-hole.webp`），不常驻 13 张纯 CSS UI 图片引用。
- **精确 5 个全局入口**：不得在 `window` 上新增、改名或删除自动化入口。
- **相对路径规范**：所有运行时静态资源必须使用相对路径并经 `resolveAssetUrl()` 解析，禁止根相对路径（`/art/...` 等），以兼容 `/toy/<slug>/` 子路径部署。
- **CSS 合成层约束**：避免对隐藏弹层常驻 `backdrop-filter`，避免在高频动画元素上过渡 `filter` 或 `width`；`prefers-reduced-motion: reduce` 下必须关闭动画并重置 `will-change: auto`。

## 关联 Wiki 与验证

- 关联文档：[系统架构与性能不变量](../docs/architecture.md)、[玩法与 DOM 契约](../docs/design/endless-mode.md)。
- 验证：`npm test && npm run build && npm run toy:check`。
