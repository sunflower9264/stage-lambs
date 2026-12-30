# src/ui

DOM 界面控制层：管理加载页、顶部 `#hud`、底部 `#active-buffs` 技能说明栏、顶部通知 `#level-toast`、连击爆发 `#combo-burst`、首击提示 `#play-hint`、结算弹窗 `#gameover-modal` 与无障碍播报 `#live-region`。

## 模块与入口

- `AppUI.js`：导出无 DOM 纯函数 `resolveSkillPanelState()`（供单测与 `#active-buffs` 共享），以及整秒缓存与 `lastSkillPanelKey` 缓存驱动的 `AppUI` 控制器。

## 红线与不变量

- **DOM 写入预算**：静置期间仅 `#timer-value` 与 `#wave-progress-fill` 整秒更新（`<= 2/s`），活跃 Buff 期间 `<= 5/s`；首击前隐藏 `#active-buffs` 且零写入；禁止在点击热路径触发同步强制回流（如 `offsetWidth`，连击与横幅重播使用 `.is-alt` 交替动画，`#wave-progress-fill` 使用 `transform: scaleX(...)`）。
- **关键 DOM ID 冻结**：不得删改 `AGENTS.md` / `docs/design/endless-mode.md` 列出的 27 个关键 DOM ID，不得恢复 `#skill-legend` 或底部常驻技能坞。
- **无障碍与监听清理**：隐藏 `#gameover-modal` 设置 `aria-hidden="true"` 前必须先对内部聚焦元素调用 `blur()`；弹窗与按钮监听器经 `AbortController` 在 `destroy()` 统一解绑。

## 关联 Wiki 与验证

- 关联文档：[玩法与 DOM 契约](../../docs/design/endless-mode.md)、[系统架构与性能不变量](../../docs/architecture.md)。
- 验证：`npm test` 与 `GAME_URL=http://127.0.0.1:4174 node scripts/e2e-production.mjs`。
