# src/game/core

纯 JavaScript 游戏规则核心层：零 DOM、零 Canvas 且零平台 SDK 依赖，负责 4×6 棋盘状态机、6 件戏法奇物、18 秒即刻过波、4 种空间阵型、炸弹导演、连击段位与最佳纪录持久化回调接口。

## 模块与入口

- `level.js`：`BOARD_ROWS = 6`、`BOARD_COLS = 4`、`createEmptySlots()`（24 孔位）、`clampedRoll`、`createSeededRandom`。
- `skills.js`：6 件戏法奇物单一注册表（`BOARD_SKILL_IDS`、`BOARD_SKILLS`、`TIMED_SKILL_IDS`、`TIMED_BUFF_FALLBACK_ORDER`、`getSkill`），含 `blocksThorns`、`hitExtendMs`、`maxHitExtendMs`、`description`。
- `waves.js`：`WAVE_DURATION_MS = 18000`、`FINAL_SPRINT_MS = 5000` 与按波次缓存冻结结果的 `getWaveConfig(wave)`。
- `patterns.js`：4 种 4×6 空间阵型（`row-trio` / `diag-twin` / `thorn-guard` / `corner-pair`）生成器。
- `GameSession.js`：纯规则状态机（开局 3 好目标、3 心 + 1 仅防炸弹护盾、1600ms 闲置断连保底、动态奇物蓄能与齐发、同类 Buff 单轮最多叠 1 次、进攻 Buff 击破续时与空盘 100ms 快补、达标即刻过波与旋涡溢出结转、礼炮十字爆破与 3×3 九宫殉爆）。
- `GameController.js`：订阅分发、tick 节流与精确边界 flush、正反馈震动、`localStorage` 键 `stage-lambs-best` 持久化，以及供外层云同步使用的 `onRecordsPersist` 构造回调与 `mergeExternalRecords({ bestScore, bestWave })` 合并入口。

## 红线与不变量

- **纯净无副作用**：`core/` 严禁触碰 DOM、渲染层或 `window.toy`；云存档同步只能通过 `onRecordsPersist` 与 `mergeExternalRecords()` 由外层 `main.js` 桥接；`GameController.getSnapshot()` 必须保持纯只读，严禁在 getter 中写 `localStorage`（仅在过波、结算、开局/重开时落盘）。
- **同帧结算顺序**：`advanceTime()` 中波次超时结算必须先于刷泡，且刷泡前校验 `phase === 'playing'`；刷泡与下一次间隔必须使用步后实时 Buff/冲刺状态。
- **单向契约**：新增技能、阵型或常量必须先在 `skills.js` / `waves.js` / `patterns.js` 声明并同步更新 `docs/design/endless-mode.md` 与单测。
- **热路径零多余分配**：复用冻结配置与单次孔位遍历，避免每帧重复构造配置或扫描数组。

## 关联 Wiki 与验证

- 关联文档：[玩法与数值契约](../../../docs/design/endless-mode.md)、[系统架构与性能不变量](../../../docs/architecture.md)。
- 验证：`npm run test:logic`。
