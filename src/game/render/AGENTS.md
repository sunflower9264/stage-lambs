# src/game/render

Canvas 2D 舞台渲染与多指输入层：逻辑坐标系 `720×1460`，负责 4×6 戏法箱盘面、序列帧窗台裁切动画、全量纯代码技能特效、1930s 35mm 光学胶片层与 `pointerdown` 即时点击命中。

## 模块与入口

- `renderCatalog.js`：冻结布局常量（`BOARD_CENTER_Y = 778`、`668×936` 三段式框、`528×792` 网格、`SKILL_ICON_SIZE_RATIO = 0.78`）与封面裁切计算。
- `spriteManifest.js`：绵羊剧团 8 帧序列帧与 6 奇物纹理清单，以及带缓存的 `getSheetFrames` / `getActionClipFrames`。
- `BoardInput.js`：纯多指 `pointerdown` 即时命中（系数 `0.56`），无抬手延迟、无滑消。
- `BoardView.js`：24 孔位底边窗台锚点（`Math.round(y + slotSize * 0.39)`）、`clipSlotArch` 拱门裁切、破盔回弹、冻结定格、临期预警与旋涡/礼炮/磁铁动画协调。
- `GameScene.js`：主循环、`TextureAtlas`、`TintCache`、状态快照消费、音画反馈路由与 `destroy()` 资源释放。
- `effects.js`：`FrameClock`、`TweenManager`、`TimerScheduler`、`SpriteAnimator` 与带 `MAX_PARTICLES = 180` 上限的 `DropletEmitter`。
- `views.js`：棋盘主导边框（`freeze > rush > cannon > magnet > sprint`）、礼炮十字/九宫烟花、磁铁电弧、旋涡吸流、霜罩与粒子绘制。
- `cinemaFilter.js`：1930s 35mm 投影光学层（14fps 胶片量化、窗台接触影、舞台光束、暗角与色散）。

## 红线与不变量

- **只读快照与状态复位**：渲染层不得改写规则状态；`resetRuntime(true)` 杀掉棋盘补间后必须复位 `boardBaseScaleX/Y`；`resolveClearedIndices` 只标记实际播放退场动画的孔位，禁止漏清殉爆相邻炸弹羊；`applyReducedMotion(true)` 清理非活跃孔位时同步置 `view.kind = 'empty'`。
- **渲染热路径性能**：禁止在帧循环中引入 `shadowBlur`、每帧新建渐变或强制布局回流（视口对比按整数 `Math.round`）；`views.js` 与 `cinemaFilter.js` 渐变按 `WeakMap<context>` 缓存，且 `cinemaFilter.js` 严格保持零 `drawImage` 调用；`effects.js` 与 `views.js` 复用缓冲区并限制粒子上限；`gameover` 结算静止后暂停环境气泡补间与空转重绘。
- **绘图上下文卫生**：任何修改 `globalAlpha`、`globalCompositeOperation` 或裁切路径的绘制都必须成对恢复原值；非有限半径/坐标提前返回。

## 关联 Wiki 与验证

- 关联文档：[系统架构与性能不变量](../../../docs/architecture.md)、[玩法与视觉契约](../../../docs/design/endless-mode.md)。
- 验证：`npm run test:effects`；移动端回归 `PERF_ASSERT=1 GAME_URL=http://127.0.0.1:4174 node scripts/perf-mobile.mjs`。
