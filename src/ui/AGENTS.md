# src/ui

DOM 界面控制层：管理加载页 `#loading-screen`、顶部 `#hud`、开幕灯牌 `#start-overlay`（含 `#start-rank-button`）、底部蓄能仪 `#charge-meter` 与计时胶囊排 `#active-buffs`、顶部通知 `#level-toast`、连击爆发 `#combo-burst`、结算弹窗 `#gameover-modal`（含 `#gameover-rank-button` 与条件显示的 `#gameover-share-button`）、剧场排行榜弹窗 `#leaderboard-modal` 与无障碍播报 `#live-region`。

## 模块与入口

- `AppUI.js`：导出无 DOM 纯函数 `resolveSkillPanelState()`、`resolveChargeMeterState()`、`resolveGameOverGap()`（供单测与视图共享），以及整秒缓存与 `lastSkillPanelKey` 缓存驱动的 `AppUI` 控制器；通过构造回调 `onLoadLeaderboard` / `onShareResult` 与 `setShareAvailable()` 接入 Toy 榜单与分享，不直接访问 `window.toy`。

## 红线与不变量

- **DOM 写入预算**：静置期间仅 `#timer-value` 与 `#wave-progress-fill` 整秒更新（`<= 2/s`），活跃 Buff 期间 `<= 5/s`；`phase === 'playing'` 期间 `#leaderboard-modal` 保持关闭且**零 DOM 写入**；禁止在点击热路径触发同步强制回流（如 `offsetWidth`，连击与横幅重播使用 `.is-alt` 交替动画，`#wave-progress-fill` 与 `#charge-fill` 使用 `transform: scaleX(...)`）。
- **关键 DOM ID 冻结**：不得删改 `docs/design/endless-mode.md` 列出的关键 DOM ID（含开幕框、蓄能仪、结算与排行榜弹窗节点），不得恢复 `#skill-legend`、`#play-hint` 或底部常驻技能坞。
- **无障碍与安全区**：隐藏 `#start-overlay`、`#gameover-modal`、`#leaderboard-modal` 设置 `aria-hidden="true"` 前必须先对内部聚焦元素调用 `blur()`；弹窗与按钮监听器经 `AbortController` 在 `destroy()` 统一解绑；布局边距统一通过 `src/styles.css` 的 `--safe-*`（合并 `env(safe-area-inset-*)` 与 `--toy-safe-*`）适配。

## 关联 Wiki 与验证

- 关联文档：[玩法与 DOM 契约](../../docs/design/endless-mode.md)、[系统架构与性能不变量](../../docs/architecture.md)。
- 验证：`npm test`、`GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html node scripts/e2e-production.mjs` 与 `GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html node scripts/e2e-toy.mjs`。
