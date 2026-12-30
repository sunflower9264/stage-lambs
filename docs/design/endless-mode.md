---
type: specification
title: 戏羊羊（STAGE LAMBS）玩法、DOM 与自动化单一契约
updated: 2026-12-30
sources:
  - src/game/core/GameSession.js
  - src/game/core/GameController.js
  - src/game/core/skills.js
  - src/game/core/waves.js
  - src/game/core/patterns.js
  - src/game/core/level.js
  - src/platform/toyBridge.js
  - src/assetUrl.js
  - src/ui/AppUI.js
  - src/main.js
  - scripts/build.mjs
  - scripts/toy-check.mjs
related:
  - ../index.md
  - ../architecture.md
  - ../assets-and-pipelines.md
---

# 戏羊羊（STAGE LAMBS）设计契约（`stage-lambs`）

本文是当前玩法、DOM、资源预加载、自动化接口和验收的单一契约。实现代码与测试脚本都按本文的常量、DOM id、快照字段和音效名对齐。

## 1. 目标与不变量

核心体验是 **4×6 竖屏动态打地鼠泡泡街机**：加载页结束后直接进入 `playing`，盘面 **24 个水泡孔位**（6 行 × 4 列，`132×132` 正方形网格）独立冒出、停留与下沉。无底部常驻技能坞或非交互技能图例栏、无怪物层；底部 **`#active-buffs`** 在首击前隐藏让位 `#play-hint`，首击后显示静默横幅、计时 Buff「主说明卡 + 并发副胶囊」与瞬发技能战果提示。玩家在 **18 秒上限、达标即刻过波** 的递增波次（含末尾 5 秒冲刺、每 3 波主题波与 4 种 4×6 空间阵型刷泡）中达成每波戳爆目标（`wavePopped` / `waveTarget`），靠 `pointerdown` 即时点击、连击分段倍率、极速反应、8 连击保底技能、旋涡真实收割与压轴补刷、舞台礼炮十字爆破与九宫殉爆、磁吸连锁与炸弹护盾冲刺高分与 6 档段位称号。

- 加载页结束后停留在 `idle` 并居中展示 `#start-overlay` 开幕灯牌（`art/ui/start-panel.webp`），点击 `#start-button`（或调用 `window.startGame()`）解锁音频并正式进入 `playing`；无设置、暂停或图鉴；生命爱心归零时进入 `gameover` 并展示 `#gameover-modal` 结算弹窗，点击 `#restart-button`（或调用 `window.restartGame()`）直接开启下一局（不回弹开幕框）。
- **得分、段位与本地最佳**：记录 `score`、`rank`、`wave`、`maxCombo`、`poppedCount`、`quickPopCount`、`skillsTriggered` 与本地持久化的 `bestScore` / `bestWave`（`BEST_SCORE_KEY = 'stage-lambs-best'`，保留历史最佳纪录不丢档）。
- 输入严格限定在 4×6 棋盘的全部 24 个孔位（索引 `0..23`）以及结算页 `#restart-button` 上，纯多指 `pointerdown` 即时点击，无滑消。
- 玩法数值和判定只写在 `src/game/core/`；渲染层与 UI 只读快照、播放反馈，不改规则状态。
- 必须保留且仅暴露 **5 个自动化全局入口**：`window.render_game_to_text()`、`window.advanceTime(ms)`、`window.startGame()`、`window.restartGame()`、`window.selectBubble(index)`。

## 2. 规则数值（单一来源：`GameSession.js` / `waves.js` / `patterns.js` / `skills.js` / `level.js`）

| 常量 | 值 | 含义 |
| --- | --- | --- |
| `BOARD_ROWS` / `BOARD_COLS` | `6` / `4` | 固定 4×6 共 24 个泡泡孔位（`row 0..5`, `col 0..3`） |
| `MAX_HEARTS` | `3` | 初始与上限生命爱心数 |
| `MAX_SHIELDS` | `1` | 护心护盾上限（开局 `0`） |
| `MAX_GUARD_PER_WAVE` | `1` | 每波翡翠护符最大刷新数量（满心满盾时自动排除出池） |
| `MAX_BUFF_RESTACKS` | `1` | 单个计时 Buff 在一次生效周期内允许同类叠加的最高次数（到期归零后重置） |
| `OFFENSIVE_EMPTY_REFILL_MS` | `100` | 进攻型 Buff（`rushMs` / `cannonMs` / `magnetMs`）期间手动清空盘面可点击目标时的 `spawnTimerMs` 钳制上限（ms） |
| `WAVE_DURATION_MS` | `18000` | 每波倒计时上限（18 秒，达标即刻过波；寒霜沙漏期间暂停） |
| `FINAL_SPRINT_MS` | `5000` | 每波末尾 5 秒冲刺窗口 |
| `FREE_HEAL_MAX_WAVE` | `6` | 免费无伤过波回血生效的最高波次（第 7 波起仅靠翡翠护符续航） |
| `QUICK_POP_WINDOW_MS` | `420` | 冒出后 `420ms` 内戳爆判定为极速戳（`1.5×` 得分） |
| `MISTAKE_DEBOUNCE_MS` | `350` | 同孔位空洞误触防抖窗口（ms） |
| `THORN_SAFE_COOLDOWN_MS` | `650` | 刚点击/清空孔位禁止直接刷出刺泡（炸弹）的保护窗口（ms） |
| `THORN_ARMING_MS` | `200` | 炸弹羊探头未武装保护期（ms，期间门缝红闪预警且点击不扣心不耗盾） |
| `WAVE_TRANSITION_SAFE_MS` | `500` | 过波后禁止刷出炸弹羊的过渡喘息窗口（ms） |
| `BASE_POINTS` | `10` | 基础得分 |
| `COMBO_BONUS_CAP` | `15` | 连击每高 1 点多加 1，最多加 15 |
| `COMBO_DECAY_WINDOW_MS` | `1600` | 棋盘存在非炸弹可点击目标且非寒霜/号角期间，超过 `1600ms` 未有效点击仅重置 `combo`（保留 `comboSinceSkill`） |
| `WAVE_CLEAR_BONUS` | `60` | 达标即刻过波的基础奖励分数 |
| `WAVE_TIME_BONUS_PER_SEC` | `15` | 达标过波时每剩余整秒折算的速度奖励（`ceil(remainingMs / 1000) * 15`） |
| `SKILL_COMBO_GUARANTEE` | `8` | 连续有效命中/破盔 8 次保底刷出奇物（触发才清零，单技能在场门控） |
| `MIN_SKILL_LIFETIME_MS` | `1400` | 戏法奇物在场停留时长下限（ms） |
| `SKILL_EXPIRE_PITY_REFUND` | `4` | 奇物自然过期未点中时保底连击返还上限（`min(comboSinceSkill, 4)`） |
| `RUSH_SCORE_MULTIPLIER` | `1.5` | 黄金号角狂欢期间全局得分倍率（`1.5×`） |
| `VORTEX_CROWD_THRESHOLD` | `3` | 秘法戏帽收割真实好目标触发群体倍率的人数阈值 |
| `VORTEX_CROWD_MULTIPLIER` | `1.5` | 秘法戏帽收割 `>= 3` 个真实好目标时的得分倍率 |
| `VORTEX_BASE_MULTIPLIER` | `1.25` | 秘法戏帽收割 `< 3` 个真实好目标时的基础得分倍率 |
| `VORTEX_ENCORE_COUNT` | `2` | 秘法戏帽收割并结算过波后可见压轴补刷（Stage Encore）的目标数量 |
| `MAGNET_REFILL_TARGET` | `4` | 雷音磁铁触发时盘面稀疏补刷的好目标保底数量 |
| `MAGNET_INSTANT_SPAWNS` | `2` | 雷音磁铁触发时单次最多即时补刷的普通目标数 |
| `CANNON_CROSS_MULTIPLIER` | `1.25` | 舞台礼炮十字爆破好目标得分倍率（`1.25×`） |
| `CANNON_DETONATION_MULTIPLIER` | `2.0` | 舞台礼炮十字扫雷引发 3×3 九宫殉爆好目标得分倍率（`2.0×`） |
| `CANNON_REFILL_TARGET` | `5` | 舞台礼炮触发时盘面稀疏补刷的好目标保底数量 |
| `CANNON_INSTANT_SPAWNS` | `2` | 舞台礼炮触发时单次最多即时补刷的普通目标数 |

- **连击分段倍率与得分公式**：
  - `getComboMultiplier(combo)`：`>= 50` → `2.0`，`>= 25` → `1.5`，`>= 10` → `1.25`，其余 `1.0`。
  - `pointsForCombo(combo) = Math.round((BASE_POINTS + Math.min(Math.max(0, combo - 1), COMBO_BONUS_CAP)) * getComboMultiplier(combo))`
  - 戳爆普通泡 / 已破壳装甲泡 / 黄金泡：`Math.round(pointsForCombo(combo) * (golden ? 3 : 1) * (quickPop ? 1.5 : 1) * (rushMs > 0 ? RUSH_SCORE_MULTIPLIER : 1))`
  - 装甲泡首击（`armor > 0`）：`armor = 0`，递增 `combo`、`maxCombo`、`comboSinceSkill`，得 `Math.round(pointsForCombo(combo) * (quickPop ? 1.5 : 1) * (rushMs > 0 ? RUSH_SCORE_MULTIPLIER : 1))` 分，剩余停留时间延长 `650ms`（仍需次击才计入 `wavePopped`）；舞台礼炮生效期间破盔首击同样触发全行+全列十字爆破与扫雷九宫殉爆（不累加 `comboSinceSkill`），雷音磁铁生效期间破盔首击随后触发电弧连爆最近 1 个好目标（排除自身，且不累加 `comboSinceSkill`）。
- **开局、刷泡、空间阵型与动态权重**：
  - `start()` 重置为 `playing`、`wave = 1`、`waveRemainingMs = 18000`、`wavePopped = 0`、`waveGuardSpawns = 0`、`hearts = 3`、`shields = 0`、`score = 0`、`combo = 0`、`comboSinceSkill = 0`、`activeBuffs = { freezeMs: 0, magnetMs: 0, rushMs: 0, cannonMs: 0 }`、`lastBuffExtendMs = 0`、`lastCannonBlast = null`、`lastWaveCleared = null`、`lastSpawnPattern = null`，立即生成 **3 颗初始好泡**。
  - **4 种空间阵型（`src/game/core/patterns.js`：`SPAWN_PATTERN_IDS`）**：从第 2 波起，非黄金号角且未触发 8 连击保底时（寒霜沙漏期间保持启用非炸弹阵型），每第 5 次刷新尝试调用 `buildPatternPlacements()`，空位不足时回退单目标生成并记录 `lastSpawnPattern`：
    - `row-trio`：同一行连续 3 格普通泡，刷泡冷却系数 `1.35`。
    - `diag-twin`：对角相邻 2 格（1 金 + 1 普通；`gold-blitz` 主题波为双金），冷却系数 `1.25`。
    - `thorn-guard`：1 颗黄金泡 + 1 颗正交相邻刺泡（非冰霜期，且受 `maxActiveThorns`、防连刷冷却与 `THORN_SAFE_COOLDOWN_MS` 孔位保护约束；不满足时跳过并回退其他阵型），冷却系数 `1.20`。
    - `corner-pair`：关于盘面中心对称的 2 颗好泡（`armor-rush` 主题波带 1 颗装甲泡），冷却系数 `1.25`。
  - `pickSkillId()` 动态权重与门控：进攻技能（`skill-freeze` / `skill-vortex` / `skill-magnet` / `skill-rush` / `skill-cannon`）各 `1.0`；全局每个计时 Buff 在单次生效周期内至多同类叠加 `MAX_BUFF_RESTACKS = 1` 次，当 `activeBuffs[buffKey] > 0 && buffRestacks[buffKey] >= MAX_BUFF_RESTACKS` 时从候选池排除该技能，直至该 Buff 归零后再重新入池；当 `activeBuffs.rushMs > 0` 时，排除 `blocksThorns === true` 的技能（`skill-rush`、`skill-freeze`），聚焦进攻型叠加（`skill-cannon` / `skill-magnet` / `skill-vortex`）与受伤续航（`skill-guard`）；若 **满心满盾（`hearts >= MAX_HEARTS && shields >= MAX_SHIELDS`）**、`waveGuardSpawns >= MAX_GUARD_PER_WAVE` 或盘面已有活跃 `skill-guard`，则直接将 `skill-guard` 排除出候选池；否则 `wave >= 10` 时权重收紧为 `hearts <= 1 ? 0.9 : (hearts === 2 ? 0.5 : 0.2)`，前期为 `hearts <= 1 ? 1.5 : (hearts === 2 ? 1.0 : (shields === 0 ? 0.65 : 0.25))`。
  - `bubble` / `armor` / `golden` 自然超时下沉会记录到 `lastExpiredIndices`（不扣心），且**不再重置 `combo` 与 `comboSinceSkill`**；改由**节奏闲置衰减（`COMBO_DECAY_WINDOW_MS = 1600`）**约束：当 `combo > 0`、盘面存在非炸弹可点击目标且处于非寒霜/非号角期间时，若超过 `1600ms` 未有效点击，仅重置 `combo = 0`（**保留 `comboSinceSkill`**），空盘、寒霜沙漏与黄金号角期间均暂停闲置计时；`thorn` 自然下沉不断连；`skill-*` 自然过期未点中不断连，但将保底计数返还至 `Math.min(comboSinceSkill, SKILL_EXPIRE_PITY_REFUND)`（`4`）。
  - **高压炸弹导演约束**：常规刷泡与 `thorn-guard` 阵型同时受 4 条硬约束与 1 条节奏补偿约束：① 在场刺泡严格不超过 `config.maxActiveThorns`（W1–W2 `1`、W3–W6 `2`、W7–W10 `3`、W11+ `4`）；② 每次刷出刺泡后至少间隔 1 次非刺泡刷泡（`thornCooldownSpawns = 1`），禁止连续出雷；③ 盘面无在场好泡时常规刷泡不出刺泡（被拦截的刺泡区间回流为普通泡，不挤占金泡/装甲泡/技能泡概率）；④ 被点击/清空后的孔位在 `THORN_SAFE_COOLDOWN_MS = 650ms` 内排除在刺泡候选位之外（若无安全空位则回退普通泡）；⑤ 满足可刷雷条件却未出雷时，按 `THORN_PRD_STEP = 0.18` 线性上浮 `thornChance`（上限 `0.92 - skillChance - armorChance - goldenChance`），出雷或过波即清零。
  - **单技能在场门控与保底**：盘面同时至多存在 1 个未触发的奇物（`hasActiveSkill` 为真时关闭随机 `skillChance` 与保底刷新）；奇物停留时长不低于 `MIN_SKILL_LIFETIME_MS = 1400ms`。常规阶段与**黄金号角期间**若 `comboSinceSkill >= SKILL_COMBO_GUARANTEE`（`8`）且盘面无活跃奇物，下一次刷新均强制生成奇物（黄金号角期间仅限保底触发、不走随机 `skillChance`，且通过 `blocksThorns` 排除 `skill-rush` 与 `skill-freeze`）；保底计数仅在**实际点击触发奇物时清零**（自然过期返还至 `4`）。
  - **计时 Buff 叠加延时、单轮叠加封顶、击破续时与空盘快补**：重复触发同类计时 Buff 时不再覆盖剩余时长，而是按 `Math.min(maxDurationMs, currentMs + durationMs)` 叠加延长时间（`freezeMs` `5000/8500ms`、`magnetMs` `6500/11000ms`、`rushMs` `6500/11000ms`、`cannonMs` `6000/10000ms`），并重填该 Buff 的击破续时额度 `maxHitExtendMs`；同时全局限制每个计时 Buff 在单次生效周期内至多同类叠加 `MAX_BUFF_RESTACKS = 1` 次，到期归零后才重置计数，杜绝无限循环。3 个进攻型计时 Buff（`skill-magnet` / `skill-rush` / `skill-cannon`）支持**手动击破续时**（`hitExtendMs = 150ms`，单次触发续时上限 `maxHitExtendMs = 2500ms`，受 `maxDurationMs` 封顶）：仅手动击破好目标与完整铁盔破盔首击触发续时，礼炮十字/殉爆、磁铁连爆与奇物触发不续时；`skill-freeze` 不支持击破续时（`hitExtendMs = 0`）。当次点击获得的总续时毫秒数写入 `lastBuffExtendMs`。当任意进攻型 Buff（`rushMs` / `cannonMs` / `magnetMs`）生效期间手动命中/破盔清空盘面最后一个可点击目标时，将 `spawnTimerMs` 钳制至 `<= OFFENSIVE_EMPTY_REFILL_MS`（`100ms`），防止高爆发清盘后的空洞误触断连。
  - `activeBuffs.freezeMs > 0` 时真正暂停 **`waveRemainingMs` 波次倒计时**与全部在场泡泡的 `elapsedMs` 计时，并暂停刷新 `thorn`（非炸弹阵型保持启用）。
  - `activeBuffs.cannonMs > 0` 时刷泡加速（间隔 `×0.78`，优先级位于黄金号角 `×0.65` 之后、雷音磁铁 `×0.80` 之前，下限 `MIN_SPAWN_INTERVAL_MS = 200ms`，同屏上限 `+2` 至最多 `18`）；每次命中好目标或破盔首击均触发全行 + 全列十字爆破（好目标 `CANNON_CROSS_MULTIPLIER = 1.25×` 得分且穿透铁盔，不累加 `comboSinceSkill`），十字内 `thorn` 炸弹羊无伤清除并引爆其 3×3 九宫格（范围内好目标 `CANNON_DETONATION_MULTIPLIER = 2.0×` 得分、额外相邻炸弹羊无伤清除），先于雷音磁铁电弧连爆结算。
  - `activeBuffs.magnetMs > 0` 时刷泡加速（间隔 `×0.80`，下限 `MIN_SPAWN_INTERVAL_MS = 200ms`，同屏上限 `+2` 至最多 `18`）。
  - `activeBuffs.rushMs > 0` 时刷泡加速（间隔 `×0.65`，下限 `MIN_SPAWN_INTERVAL_MS = 200ms`，同屏上限 `+2` 至最多 `18`）、暂停闲置断连（保连击）且全击 `1.5×` 得分；8 连击保底仍可刷出非 `blocksThorns` 奇物（聚焦 `skill-cannon` / `skill-magnet` / `skill-vortex` 叠加及受伤时的 `skill-guard`，排除 `skill-rush` 与 `skill-freeze`），常规刷新则仅出 `bubble` / `golden`（`goldenChance +0.08` 上限 `0.36`，无新 `thorn`、无 `armor`、无阵型）。
  - 末尾 5 秒冲刺（`waveRemainingMs <= FINAL_SPRINT_MS`）：刷泡间隔 `×0.75`（下限 `MIN_SPAWN_INTERVAL_MS = 200ms`），`goldenChance +0.10`。
- **达标即刻过波、超时未达标、空洞、刺泡与结算（`gameOverReason`）**：
  - **达标即刻过波（`tryAdvanceClearedWave(allowCarryover = false)`）**：每次 `select()` 增加 `wavePopped` 后立刻检查 `wavePopped >= targetPops`。达标当次点击保留主 `effect`（如 `pop` / `quick-pop` / `armor-break` / `skill-vortex`），同时立即结算：
    - `timeBonus = Math.ceil(waveRemainingMs / 1000) * WAVE_TIME_BONUS_PER_SEC`，`bonus = WAVE_CLEAR_BONUS + timeBonus`，累加至 `score` 与 `lastScoreDelta`。
    - 若 `!waveDamaged && hearts < MAX_HEARTS && wave <= FREE_HEAL_MAX_WAVE`，回 `+1` 心并置 `lastWaveHealed = true`。
    - 清除在场全部 `thorn`（保留好泡、技能泡与 Buff 倒计时），推进 `wave += 1`；若 `allowCarryover` 为真（仅 `skill-vortex` 收割触发），将超出配额的 `wavePopped - targetPops` 结转至下一波 `wavePopped`（上限 `nextTarget - 1`，记入 `lastWaveCleared.carryoverPops`），否则重置 `wavePopped = 0`；同时重置 `waveGuardSpawns = 0`、`waveRemainingMs = 18000`、`waveDamaged = false`，写入 `lastWaveCleared`。
  - **戳中空洞**（按孔位 `350ms` 防抖）：公平断连（`combo = 0`、`comboSinceSkill = 0`），返回 `effect: 'empty-miss'`，**不扣心、不记 `waveDamaged`**。
  - **戳中 `thorn`**：立即清除刺泡；若有护盾则消耗 1 盾（`lastShieldBlocked = 'thorn'`），保留 `combo`、`comboSinceSkill` 与 `waveDamaged`，返回 `effect: 'shield-block'`；否则扣 1 心、`combo = 0`、`comboSinceSkill = 0`、`waveDamaged = true`，心归零触发 `'thorn'`，否则 `'hurt'`。
  - **波次倒计时归零**（此时必定 `wavePopped < waveTarget`；护盾**仅防炸弹羊，不抵挡超时未达标**）：扣 1 心、`combo = 0`、`comboSinceSkill = 0`、`lastQuotaFailed = true`；心归零触发 `gameover`（`gameOverReason: 'quota'`），否则推进下一波（重置 `waveGuardSpawns = 0`）并触发 `'quota-miss'`。
- **波次难度与主题波曲线（`waves.js`: `getWaveConfig(wave)`，适配 24 孔位）**：
  - 目标配额：`targetPops = Math.min(54, 12 + (wave - 1) * 3)`（W1=12、W2=15、W3=18…W15+=54）。
  - 主题波：每 3 波轮换（`wave % 6 === 3` → `armor-rush` / `铁盔突袭` / 短标 `铁盔`，`armorChance +0.12` 上限 `0.38`；`wave % 6 === 0` → `gold-blitz` / `金星狂欢` / 短标 `金星`，`goldenChance +0.12` 上限 `0.30`、`thornChance ×0.60` 且刷泡间隔 `×0.90` 下限 `200ms`）。
  - 渐进梯度（`step = wave - 1`）：
    - `spawnIntervalMs = Math.max(200, 620 - step * 36)`
    - `maxConcurrent = Math.min(16, 6 + Math.ceil(step * 0.9))`（W1=6，W12+=16；号角/磁铁/礼炮期间 `+2` 至最多 `18`）
    - `bubbleLifetimeMs = Math.max(1250, 2000 - step * 65)`
    - `goldenLifetimeMs = Math.max(1000, 1400 - step * 35)`
    - `thornLifetimeMs = Math.min(bubbleLifetimeMs, Math.max(900, 1850 - step * 80))`（全程不长于同波 `bubbleLifetimeMs`）
    - `maxActiveThorns = Math.min(4, 1 + Math.floor((wave + 1) / 4))`（W1–W2 `1`、W3–W6 `2`、W7–W10 `3`、W11+ `4`）
    - `armorChance = Math.min(0.26, 0.12 + step * 0.015)`（`armor-rush` 上限 `0.38`）
    - `goldenChance = Math.min(0.16, 0.10 + step * 0.005)`（`gold-blitz` 上限 `0.30`）
    - `thornChance = Math.min(0.30, 0.10 + step * 0.018)`
    - `skillChance = Math.min(0.09, 0.07 + step * 0.002)`
- **段位称号（`RANKS`）**：

| id | 称号 | 最低分数 |
| --- | --- | --- |
| `bronze` | 青铜戏票 | `0` |
| `silver` | 白银号手 | `4000` |
| `gold` | 黄金名角 | `12000` |
| `platinum` | 铂金台柱 | `24000` |
| `diamond` | 钻石大师 | `42000` |
| `king` | 剧场王者 | `60000` |

## 3. 目标类型与 6 件戏法奇物技能（`src/game/core/skills.js`）

孔位 `kind` 取值：`'empty' | 'bubble' | 'armor' | 'golden' | 'thorn' | 'skill-freeze' | 'skill-vortex' | 'skill-magnet' | 'skill-rush' | 'skill-guard' | 'skill-cannon'`。

| id | 名称 / 短标 | `description`（单一数据源） | 图标 | 主题色 | 时长 / 上限 | 击破续时 / 上限 | `blocksThorns` | 基础分（吃连击/号角倍率） | 效果 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `skill-freeze` | 寒霜沙漏 / `寒霜` | `冻住波次与目标计时，清空炸弹羊` | `sprites/skill-freeze` | `#4ea8de` | `5000ms` / `8500ms` | `0` / `0` | `true` | `25` | 真正冻停 `waveRemainingMs` 波次时钟与全盘目标倒计时、无伤清空在场 `thorn` 并暂停刷炸弹羊（保留非炸弹阵型），同类单轮至多叠加 1 次至 `8500ms`，不支持击破续时 |
| `skill-vortex` | 秘法戏帽 / `戏帽` | `清雷收割全盘目标，溢出结转下波` | `sprites/skill-vortex` | `#9b66f2` | 瞬发 | `0` / `0` | `false` | `30` | 无伤清场全盘 `thorn`，仅真实收割在场好目标（穿透铁盔，优先级 `golden > armor > bubble` 后按索引；`>= 3` 个触发 `1.5×` 群体倍率，否则 `1.25×`），达标过波时将溢出配额结转至下一波（上限 `nextTarget - 1`，写入 `lastWaveCleared.carryoverPops`）；随后可见压轴补刷（Stage Encore）`2` 个目标（真实收割 `<= 1` 个时为 1 金 + 1 普通，否则 2 普通，记录 `encoreIndices`）并钳制 `spawnTimerMs = min(spawnTimerMs, 150)` |
| `skill-magnet` | 雷音磁铁 / `磁铁` | `命中与破盔电弧连爆，击破续时` | `sprites/skill-magnet` | `#ff6fa5` | `6500ms` / `11000ms` | `150ms` / `2500ms` | `false` | `25` | 触发时若在场好目标不足 `4` 个则即时补刷最多 `2` 个普通目标；期间刷泡间隔 `×0.80`、同屏上限 `+2`（至 `18`），每次命中好目标或**破盔首击**都以发光弧线连爆最近 1 个好目标（排除自身、穿透铁盔、优先级 `golden > armor > bubble` 后按索引，电弧连爆不重复累加 `comboSinceSkill`），手动命中/破盔每次续时 `+150ms`（单次触发上限 `+2500ms`），同类单轮至多叠加 1 次至 `11000ms` |
| `skill-rush` | 黄金号角 / `号角` | `1.5× 得分、无新雷保连、击破续时` | `sprites/skill-rush` | `#f5b700` | `6500ms` / `11000ms` | `150ms` / `2500ms` | `true` | `25`（触发即吃 `1.5×`） | 期间全局 `1.5×` 得分、刷泡间隔 `×0.65`（最低 `200ms`）、同屏上限 `+2`（至 `18`）、`goldenChance +0.08`（上限 `0.36`）、不刷新的 `thorn` 且暂停闲置断连保连击（不清空原有炸弹羊，不瞬刷免费金毛羊）；期间 8 连击保底可刷出 `blocksThorns: false` 奇物（聚焦礼炮/磁铁/戏帽进攻叠加及受伤时的护符），常规刷新仍仅出 `bubble` / `golden`；手动命中/破盔每次续时 `+150ms`（单次触发上限 `+2500ms`） |
| `skill-guard` | 翡翠护符 / `护符` | `回 1 心或加 1 盾，防 1 次炸弹` | `sprites/skill-guard` | `#27c993` | 瞬发 | `0` / `0` | `false` | `25` | 每波限刷 1 个，**满心满盾时排除出刷池**（第 10 波起权重收敛）；未满心回 `+1` 心（`'heal'`），满心无盾加 `+1` 盾（`'shield'`，仅抵挡 `thorn` 炸弹），兜底满溢按 `pointsForCombo(combo) * 3 * rushMult` 折算高分（`'overflow'`） |
| `skill-cannon` | 舞台礼炮 / `礼炮` | `十字爆破扫雷殉爆，击破续时` | `sprites/skill-cannon` | `#ff6b35` | `6000ms` / `10000ms` | `150ms` / `2500ms` | `false` | `25` | 触发时若在场好目标不足 `5` 个（`CANNON_REFILL_TARGET`）则即时补刷最多 `2` 个（`CANNON_INSTANT_SPAWNS`）普通目标；期间刷泡间隔 `×0.78`、同屏上限 `+2`（至 `18`），每次命中好目标或**破盔首击**均引爆整行与整列十字范围（好目标 `1.25×` 得分、穿透铁盔、不累加 `comboSinceSkill`），十字内 `thorn` 炸弹羊无伤清除并触发 3×3 九宫殉爆（范围内好目标 `2.0×` 得分、额外相邻炸弹羊无伤清除），先于雷音磁铁电弧连爆结算，手动命中/破盔每次续时 `+150ms`（单次触发上限 `+2500ms`），同类单轮至多叠加 1 次至 `10000ms` |

同时导出 `TIMED_SKILL_IDS`（`['skill-freeze', 'skill-magnet', 'skill-rush', 'skill-cannon']`）与 `TIMED_BUFF_FALLBACK_ORDER`（`['skill-rush', 'skill-cannon', 'skill-magnet', 'skill-freeze']`）作为 `GameSession.js` 与 `AppUI.js` 的单一数据源；每条 `BOARD_SKILLS` 注册项均冻结声明 `blocksThorns` 布尔字段（`skill-freeze` / `skill-rush` 为 `true`，其余 4 项为 `false`），供 `pickSkillId()` 在黄金号角期间过滤屏蔽炸弹类奇物。

## 4. `GameSession` / `GameController` 快照契约

`controller.getSnapshot()` 导出字段：

```js
{
  phase,                                      // 'idle' | 'playing' | 'gameover'
  gameOverReason,                             // null | 'thorn' | 'quota'
  wave, waveRemainingMs, waveDurationMs, waveDamaged,
  wavePopped, waveTarget, waveGuardSpawns,
  waveTheme, waveThemeLabel, waveThemeShortLabel, isFinalSprint,
  hearts, maxHearts,                          // 0..3
  shields, maxShields,                        // 0..1
  score, bestScore, bestWave, isNewBest,
  rank: { id, label, minScore },
  combo, maxCombo, comboSinceSkill, poppedCount, quickPopCount, skillsTriggered,
  activeBuffs: { freezeMs, magnetMs, rushMs, cannonMs },
  rows: 6, cols: 4,
  slots: [{ index, row, col, active, kind, armor, elapsedMs, durationMs }], // length 24
  activeIndices,
  lastSelectedIndex, lastClearedIndices, lastScoreDelta,
  lastSkillTriggered,                         // null | { id, name, icon, row, col, affectedIndices, clearedIndices, devouredGoodIndices?, encoreIndices? }
  lastMagnetChain,                            // null | { fromIndex, toIndex }
  lastCannonBlast,                            // null | { originIndex, crossIndices, detonatedThornIndices, chainIndices }
  lastGuardOutcome,                           // null | 'heal' | 'shield' | 'overflow'
  lastShieldBlocked,                          // null | 'thorn'
  lastWaveCleared,                            // null | { clearedWave, nextWave, bonus, timeBonus, remainingMs, healed, carryoverPops }
  lastSpawnPattern,                           // null | 'row-trio' | 'diag-twin' | 'thorn-guard' | 'corner-pair'
  lastWaveHealed, lastQuotaFailed, lastQuickPop, lastExpiredIndices, lastBuffExtendMs,
}
```

- **效果枚举**：`'none' | 'start' | 'pop' | 'quick-pop' | 'armor-break' | 'skill-freeze' | 'skill-vortex' | 'skill-magnet' | 'skill-rush' | 'skill-guard' | 'skill-cannon' | 'shield-block' | 'quota-miss' | 'empty-miss' | 'hurt' | 'game-over'`（达标即刻过波保留主击 `effect`，通过快照 `lastWaveCleared` 通知表现层）。
- **本地持久化**：`GameController.js` 使用 `localStorage` 键 **`stage-lambs-best`**（安全 `try/catch`），保存 `{ bestScore, bestWave }` 并实时标记 `isNewBest`。
- **震动反馈**：`prefers-reduced-motion` 下关闭；`empty-miss` / `quota-miss` / `hurt` / `game-over` 不震动；正反馈、技能触发（含 `skill-magnet` / `skill-guard` / `skill-cannon`）、`shield-block` 及即刻过波（`lastWaveCleared` 优先触发 `wave-up`）震动。

## 5. 渲染层与布局

- 逻辑坐标系 `720×1460`，居中 4×6 竖屏棋盘：
  - `BOARD_CENTER_Y = 778`
  - `BOARD_FRAME_WIDTH = 668`、`BOARD_FRAME_HEIGHT = 936`
  - `BOARD_PLAY_WIDTH = 528`、`BOARD_PLAY_HEIGHT = 792`（`132×132` 正方形孔位）
  - `COMBAT_TEXT_Y = 266`（位于顶部 `#hud` 底边与棋盘顶边 `310` 之间）
- **三段式竖向拉伸框体**：`board-frame.webp` 预渲染至 `668×936` 离屏画布，顶部 24% 与底部 24% 保持原比例，中间 52% 竖向拉伸。
- **绵羊剧团序列帧与窗台裁切**：4 类角色图集（`target-sheep-idle` / `target-sheep-action` 爵士羊、`golden-sheep-idle` 金毛羊、`armor-sheep-intact` / `armor-sheep-cracked` 潜水铁盔绵羊、`hazard-bomb-sheep-idle` 猩红炸弹羊）采用底边腰线锚点（`SHEET_ANCHOR_Y`：待机 `(224 - 8) / 224`、动作 `(224 - 16) / 224`）落于暗门木质窗台 `sillY = restY + slotSize * 0.39`，配合 `clipSlotArch` 仅裁切弧形黄铜底沿、上方开放不裁耳朵与礼帽。冻结期间（`freezeMs > 0`）暂停 `SpriteAnimator` 帧更新并叠加 `drawSlotFrostOverlay` 霜光；非冻结且停留进度 `>= 70%` 时触发 `drawSlotExpiryUrgency` 底沿预警与微抖（爵士羊切换 F1 惊慌帧），过期下沉与奇物退场在裁切区内平滑沉入暗门。
- 技能与过波视觉：奇物图标统一按 `SKILL_ICON_SIZE_RATIO = 0.78` 预热与绘制（`sprites/skill-guard.webp`、`sprites/skill-cannon.webp` 等全量走光栅图集，无矢量兜底），在冒出、悬停、受击膨胀（52ms）与过期下沉全流程持续渲染；`skill-vortex` 采用紫色 `#9b66f2` 向心吞噬吸流并仅对真实收割孔位播放爆发（不虚空捏造幻影）；`skill-cannon` 在命中与破盔首击时通过 `CannonBlastView` 渲染整行与整列烟火十字冲击波、被扫雷孔位 3×3 九宫烟花星爆及孔位局部 `'殉爆！'` 浮字；`skill-magnet` 在命中与破盔首击时均触发发光曲线弧光并播连爆动画；棋盘主边框按单一主导优先级 **`freezeMs > rushMs > cannonMs > magnetMs > isFinalSprint`** 渲染（避免多重边框叠糊），其中 `cannonMs` 采用橘金黄铜星芒烟火边框（`#ff6b35` / `#ffd166` / `#f4c048`），`magnetMs` 采用 1930s Art Deco **玫瑰金电弧边框**（`#e04f8a` / `#ff6fa5` / `#f4c048` + 四角星芒），`shields > 0` 翡翠外光环外偏至 `x - 13` 独立可读。达标即刻过波时在保留主击效果的同时叠加 `level-up` 音效、棋盘弹性缩放与过波光扫，并静默隐藏被清场的刺泡（文字播报统一由左侧 `#level-toast` 承担）；`极速！` / `破盔！` / `殉爆！` 浮字锚定在被击孔位正上方（棋盘内），避免与顶部 `#level-toast` 重叠。
- `BoardInput.js`：纯多指 **`pointerdown` 即时点击**（命中系数 `0.56`），直接触发 `onSelect`，覆盖全部 24 孔位（含空洞），移除 `pointermove` 漂移取消与 `pointerup` 延迟提交，无抬手延迟且绝不滑消。
- Canvas `aria-label`：`戏羊羊游戏区：点击冒出的目标，躲开炸弹羊，点击奇物释放绝招`。
- 音频表现：`GameScene.js` 导出 `COMBO_PENTATONIC_RATES` 将连击敲击音映射为 F 大调五声阶梯音高（`F5→G5→A5→C6→D6` 封顶），金毛羊击破叠加 `gimmick-crit` 点缀，舞台礼炮激活与十字爆破触发 `item-cannon`，炸弹羊受伤、致死与礼炮殉爆触发 `bomb-boom`，空洞误触保留柔和 `wrong-wobble`；`AudioEngine.js` 在支持 `createDynamicsCompressor` 时懒创建共享软限幅总线并对 BGM 启用 35ms 线性淡入（不支持时无损回退至 `context.destination`）。
- 尊重 `prefers-reduced-motion: reduce`。

## 6. `AppUI.js` 与 DOM 契约

- `#loading-screen`：`loading-crest.webp` 徽章 `戏羊羊`，背景仅使用 `stage-bg.webp`。
- 顶部 `#hud`（兼容 `320×568`、`390×844`、`1280×800`）：
  - 左侧 `#wave-card`：`#wave-value`（含主题短标 `第 3 波 · 铁盔` / `第 6 波 · 金星`）、`#timer-value`（`18s`，整秒缓存，`<= 5s` `.is-urgent` 与 `.is-sprint`，`freezeMs > 0` 时 `#wave-card` / `#timer-value` / `#wave-progress-fill` 亮 `.is-frozen` 冰蓝冻停态）、`.wave-footer`（内含 `#hearts-display`、`#shield-badge`、`#wave-quota`）、`#wave-progress-fill`（随整秒缓存同步宽度）。
  - 右侧 `#score-card`：`#score-value`（`tabular-nums`）与 `#best-value`（`最佳 N`）。
- **已移除 `#skill-legend`、`#play-hint` 与底部道具说明大卡（`.skill-panel-primary`）**；底部改为留有底边距的常驻 1930s 黄铜蓄能仪 **`#charge-meter`**（`art/ui/charge-bar-frame.webp`，由纯函数 `resolveChargeMeterState()` 驱动，含 `#charge-fill`、`#charge-value` 与 `#charge-burst-tag`），并在其正上方以紧凑复古珐琅胶囊排 **`#active-buffs`**（由 `resolveSkillPanelState()` 驱动，`pointer-events: none`）展示当前生效的 1~4 个计时道具整秒倒计时（无活跃计时道具时隐藏 `#active-buffs`）。
- **屏幕居中开幕框 `#start-overlay`**（`art/ui/start-panel.webp`）：加载页隐藏后在 `phase === 'idle'` 显示，后方渲染真实舞台背景与空 4×6 戏法箱，框内仅含 `#start-title`（`戏羊羊`）、`#start-button`（`btn-primary.webp`，「开始游戏」）与 `#start-rank-button`（「剧场榜」）。
- `#combo-burst`：`combo >= 10` 亮 `.is-hot`、`>= 25` 亮 `.is-fever`、`>= 50` 亮 `.is-overdrive`；底部附纯 CSS 合成层 `1600ms` 衰减条（`.combo-timer-fill`，随命中切换 `.is-timer-alt` 重置，寒霜/号角/空盘切 `.is-timer-paused` 暂停，静置零 DOM 写入）。
- `#level-toast`：作为顶部走廊唯一通知横幅（并保留与右侧 `#combo-burst` 的水平间距），播报达标即刻过波（含速通时间奖励与可选 `回血 +1 心` 后缀）、`quota-miss`、全部 6 种技能触发（`skill-freeze` / `skill-vortex` / `skill-magnet` / `skill-rush` / `skill-guard` / `skill-cannon`）、`shield-block` 与受伤提示（`empty-miss` 静默无弹窗）；`极速！` / `破盔！` / `殉爆！` 改为孔位正上方的局部 Canvas 浮字，不再与顶部横幅重叠。
- `#gameover-modal`：仅在 `phase === 'gameover'` 时显示（`.is-visible`、`aria-hidden="false"`），展示 `#gameover-reason`（`点中炸弹羊！` / `本波未达标！`）、`#gameover-rank`（带 `data-rank-id`）、`#gameover-medal`、`#gameover-score`、`#gameover-new-best`、`#gameover-best`、`#gameover-wave`、`#gameover-max-combo`、`#gameover-popped`（`击破 N · 技能 M`）、真实差距条 `.gameover-gap`（由 `resolveGameOverGap()` 驱动，超时显示本波进度，触雷显示距历史最佳或下一段位分差）、`#restart-button`（`再来一局`）、`#gameover-rank-button`（`查看榜单`）与按 Toy 宿主分享能力条件显示的 `#gameover-share-button`（`分享战绩`）。
- `#leaderboard-modal`：剧场榜弹窗（标题「剧场榜」，仅在非 `playing` 阶段打开，`playing` 期间严格保持关闭且**零 DOM 写入**），内含 `#leaderboard-title`、`#leaderboard-close`、`#leaderboard-tab-all`（总榜）、`#leaderboard-tab-week`（周榜）、`#leaderboard-refresh`、`#leaderboard-status`、`#leaderboard-list` 与 `#leaderboard-me`，经 `toyBridge.getLeaderboard()` 读取 Toy 榜单（非 Toy 宿主优雅降级提示）。
- **安全区适配**：`src/styles.css` 定义 `--safe-{top,right,bottom,left}` 合并 `env(safe-area-inset-*)` 与 Toy 容器下发的 `--toy-safe-*`，确保 HUD、连击、蓄能仪与弹窗在刘海屏与 B 站 Toy 沉浸容器中不遮挡。
- 关键 DOM id：`#loading-screen`、`#hud`、`#wave-card`、`#wave-value`、`#timer-value`、`#wave-quota`、`#wave-progress-fill`、`#hearts-display`、`#shield-badge`、`#score-card`、`#score-value`、`#best-value`、`#active-buffs`、`#charge-meter`、`#charge-fill`、`#charge-value`、`#charge-burst-tag`、`#level-toast`、`#combo-burst`、`#start-overlay`、`#start-title`、`#start-button`、`#start-rank-button`、`#gameover-modal`、`#gameover-reason`、`#gameover-rank`、`#gameover-medal`、`#gameover-score`、`#gameover-new-best`、`#gameover-best`、`#gameover-wave`、`#gameover-max-combo`、`#gameover-popped`、`#restart-button`、`#gameover-rank-button`、`#gameover-share-button`、`#leaderboard-modal`、`#leaderboard-title`、`#leaderboard-close`、`#leaderboard-tab-all`、`#leaderboard-tab-week`、`#leaderboard-refresh`、`#leaderboard-status`、`#leaderboard-list`、`#leaderboard-me`、`#live-region`。

## 7. 分层预加载、Toy 构建与平台资产

- `GAME_RESOURCES`（首屏关键资源，共 **44** 项：28 张 WebP + 16 个非 BGM WAV，均经 `src/assetUrl.js` 的 `resolveAssetUrl()` 解析）。
- `DEFERRED_RESOURCES`（后台加载，共 **1** 项：`audio/stage-lambs-bgm.wav`，**`2,457,644` 字节** / `2,400.0` KiB，16 小节 150 BPM 24kHz 立体声 1930s 复古剧场摇摆爵士 BGM）。
- `public/art/` 共 **29** 文件（28 WebP + 1 PNG `icon-192.png`）；`public/audio/` 共 **17** 个 WAV（16 首屏音效含 `bomb-boom.wav` 与 `item-cannon.wav` + 1 BGM，由 `scripts/generate-audio.mjs` + `scripts/audio/` 经 `FluidR3_GM.sf2` + `fluidsynth` + 卡通拟音 DSP + `ffmpeg` 剧场母带确定性生成）。
- Toy 发布元数据资产位于 `public/` 与 `dist/` 之外的 `toy-assets/`：`toy-assets/icon.png`（512×512 PNG），4:3 封面图 `toy-assets/poster.png` 由用户单独提供。
- 生产构建由 `scripts/build.mjs` 执行 4 阶段内容哈希打包并向 `src/assetUrl.js` 注入 `ASSET_MANIFEST`，重写 `index.html`（`< 1 MB` 且零根相对路径），适配 `/toy/<slug>/` 子路径；独立 PWA 文件已移除。

## 8. 自动化接口（exact 5 globals）

```js
window.render_game_to_text() // 返回 JSON 快照（含 phase, gameOverReason, wave, waveRemainingMs, wavePopped, waveTarget, waveTheme, isFinalSprint, hearts, maxHearts, shields, maxShields, score, bestScore, bestWave, isNewBest, rank, combo, maxCombo, poppedCount, quickPopCount, skillsTriggered, activeBuffs{freezeMs,magnetMs,rushMs,cannonMs}, slots[24], activeIndices, last*, lastMagnetChain, lastCannonBlast, lastGuardOutcome, lastShieldBlocked, lastWaveCleared, lastSpawnPattern, lastBuffExtendMs, feedback）
window.advanceTime(ms)       // 手动推进规则时间并 flush
window.startGame()           // 启动一局
window.restartGame()         // 重置并重新开始
window.selectBubble(index)   // 按 0..23 下标点击孔位
```

## 9. 验证命令

```bash
npm test
npm run build && npm run toy:check
npm audit --omit=dev
npm run preview:toy
GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html node scripts/e2e-loading-first-frame.mjs
GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html node scripts/e2e-production.mjs
BROWSER=firefox GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html node scripts/e2e-production.mjs
BROWSER=webkit GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html node scripts/e2e-production.mjs
GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html node scripts/e2e-toy.mjs
PERF_ASSERT=1 GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html node scripts/perf-mobile.mjs
```
