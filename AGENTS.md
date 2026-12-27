# AGENTS.md

## 项目定位

`戏羊羊（STAGE LAMBS）` 是移动端竖屏 H5 **1930s 复古百老汇戏法箱 4×6 动态打地鼠街机游戏**（内部规则 ID `stage-lambs`，离线缓存名 `stage-lambs-cache-v3`）。加载页结束后直接进入 `playing`，盘面固定 **4×6 共 24 个拱形黄铜暗门孔位**（`132×132` 正方形网格），原创角色（百老汇绵羊剧团：奶油爵士羊、礼帽金毛羊、潜水铁盔绵羊完整/破盔、猩红炸弹羊）按 **8 帧序列帧图集 + 底边窗台锚点与拱门裁切** 冒出、待机摇摆、冻结定格、临期预警与下沉，全部击破/十字炮火/电弧/旋涡/冰晶/过波光效由 **60–120fps 纯代码特效** 渲染，全部 UI 组件使用 **Nano Banana 统一生图资产**。无底部常驻技能坞或 `#skill-legend` 图例栏、无怪物层；底部 **`#active-buffs`** 在首击前隐藏让位 `#play-hint`，首击后显示静默横幅、计时 Buff「主说明卡 + 并发副胶囊」与瞬发战果提示。玩家在 **18 秒上限、达标即刻过波** 的递增波次（含末尾 5 秒冲刺、每 3 波主题波与 4 种空间阵型）中达成每波目标（`wavePopped` / `waveTarget`），利用 **`pointerdown` 即时点击**、**6 件戏法奇物技能**、**8 连击保底刷技能** 与 **分段连击倍率（10/25/50）** 冲刺高分与 6 档段位勋章；空洞误触仅断连（`empty-miss`），猩红炸弹羊（护盾可抵挡 1 次）与超时未达标波次（护盾不抵挡）扣心。

本文件与 `docs/design/endless-mode.md` 是当前玩法、DOM、自动化接口和验收的单一契约。

## 关键入口

- `docs/design/endless-mode.md`：4×6 动态打地鼠玩法、18 秒即刻过波与时间奖励、4 种空间阵型、6 件戏法奇物技能、护盾、段位、DOM、资源清单与自动化契约。
- `src/game/core/skills.js`：6 件戏法奇物技能注册表（`BOARD_SKILL_IDS`、`BOARD_SKILLS`、`TIMED_SKILL_IDS`、`TIMED_BUFF_FALLBACK_ORDER`、`getSkill`），名称、短标、图标、时长上限、`hitExtendMs` / `maxHitExtendMs`、`blocksThorns`、`baseScore`、播报与 `description` 说明文案单一来源。
- `src/game/core/waves.js`：18 秒波次上限（`WAVE_DURATION_MS`）、末尾 5 秒冲刺（`FINAL_SPRINT_MS`）与 24 孔位难度/目标/主题曲线（`getWaveConfig(wave)`）。
- `src/game/core/patterns.js`：4 种 4×6 空间阵型刷泡生成器（`SPAWN_PATTERN_IDS`: `row-trio` / `diag-twin` / `thorn-guard` / `corner-pair`、`buildPatternPlacements`）。
- `src/game/core/level.js`：4×6 盘面常量（`BOARD_ROWS = 6` / `BOARD_COLS = 4`）、`clampedRoll`、`createSeededRandom`、`createEmptySlots()`（24 个孔位）。
- `src/game/core/GameSession.js`：纯规则状态机（18s 波次上限与达标即刻过波 + 剩余整秒速度奖励、第 7 波起停用自动无伤回血、`FREE_HEAL_MAX_WAVE = 6`、开局 3 个好目标、3 心生命与 1 层仅防炸弹护盾、空洞断连防抖、好目标自然过期不断连 + `COMBO_DECAY_WINDOW_MS = 1600` 闲置断连仅清 `combo` 保留保底、8 连击保底刷奇物含黄金号角期间非 `blocksThorns` 进攻叠加与触发清零/过期返还 `4`、单技能在场门控与 `MIN_SKILL_LIFETIME_MS = 1400`、同类 Buff 单轮至多叠加 `MAX_BUFF_RESTACKS = 1` 次与进攻型 Buff 手动击破续时 `+150ms` / 上限 `+2500ms` 及空盘快补 `OFFENSIVE_EMPTY_REFILL_MS = 100`、寒霜沙漏真冻停波次时钟、黄金号角 `1.5×` 与保连击、秘法戏帽真实收割 + 溢出结转下波 + Stage Encore 压轴补刷、舞台礼炮全行+全列十字爆破与扫雷 3×3 九宫殉爆、雷音磁铁稀疏补刷与破盔首击连爆、分段连击倍率与 6 档百老汇段位）。
- `src/game/core/GameController.js`：订阅分发、本地最佳纪录持久化（保留 `stage-lambs-best`：`bestScore` / `bestWave` / `isNewBest`）、正反馈震动（`lastWaveCleared` 优先 `wave-up`）与边界 flush 节流。
- `src/game/render/GameScene.js` / `renderCatalog.js` / `BoardView.js` / `BoardInput.js` / `cinemaFilter.js` / `effects.js` / `views.js`：原生 Canvas 2D 渲染（`board-frame.webp` 三段式竖向拉伸至 `668×936`、24 孔位、`SKILL_ICON_SIZE_RATIO = 0.78` 统一预热与绘制、底边窗台锚点与 `clipSlotArch` 暗门拱框裁切、窗台接触影、冒出回弹、冻结定格与霜光、临期预警与抖动、过波视听叠加、单一主导 Buff 边框 + 礼炮橘金星芒烟火边框 + 玫瑰金磁铁电弧边框、十字爆破光束与九宫烟花、紫色旋涡真实吞噬吸流、1930s 35mm 胶片投影光学层 `cinemaFilter.js` 与 `#cinema-overlay` 14fps 银盐颗粒/放映机微闪/暗角/红青微色散）与纯多指 `pointerdown` 即时点击（命中系数 `0.56`）。
- `src/game/audio/AudioEngine.js`：Web Audio 音效、可选 `DynamicsCompressorNode` 软限幅总线与 35ms 淡入循环音乐。
- `src/ui/AppUI.js`：加载页、顶部 `#hud`（`#wave-card` 含 `#hearts-display`、`#shield-badge`、`#wave-quota`、`#wave-progress-fill` 与 `.is-frozen` 冻停态 + `#score-card`）、底部 `#active-buffs`「主说明卡 + 并发副胶囊」技能说明栏（含无 DOM 纯函数 `resolveSkillPanelState`）、`#level-toast`、`#combo-burst`（含 `.is-overdrive`）、`#play-hint`、`#gameover-modal` 结算弹窗与 `#live-region`。
- `src/main.js`：分层预加载（43 / 1）、组装与 exact 5 个全局自动化接口（快照追加 `lastCannonBlast`、`lastWaveCleared`、`lastSpawnPattern`、`lastBuffExtendMs`）。
- `scripts/generate-audio.mjs` 与 `scripts/audio/`：1930s 百老汇大乐队与拟音确定性 WAV 合成管线（`FluidR3_GM.sf2` + `fluidsynth` + 卡通拟音 DSP + `ffmpeg` 剧场母带，支持 `--only-new` / `--verify`）。
- `public/sw.js`：离线缓存与 `CORE_ASSETS` 清单（**66 项**，含 `./src/game/core/patterns.js`、`./src/game/render/spriteManifest.js`、`./src/game/render/cinemaFilter.js`、`./art/sprites/skill-cannon.webp`、`./audio/bomb-boom.wav` 与 `./audio/item-cannon.wav`），缓存名 **`stage-lambs-cache-v3`**。
- `.agents/skills/commercial-game-art-pipeline/SKILL.md` 与 `scripts/process-art-assets.mjs`（调用 `scripts/process-art-assets.py`）：1930s 百老汇绵羊剧团生图规范、色键抠图去溢色、`--align anchor-stabilize` 躯干防漂移底边对齐打包与坏图自检管线。

## 工作规则

- 规则与界面：无怪物、无底部常驻技能坞、无 `#skill-legend`。固定 **4×6 共 24 孔位**（索引 `0..23`），开局立即冒出 3 颗好泡；`MAX_HEARTS = 3`、`MAX_SHIELDS = 1`、`MAX_BUFF_RESTACKS = 1`、`OFFENSIVE_EMPTY_REFILL_MS = 100`、`WAVE_DURATION_MS = 18000`、`FREE_HEAL_MAX_WAVE = 6`、`WAVE_CLEAR_BONUS = 60`、`WAVE_TIME_BONUS_PER_SEC = 15`、`COMBO_BONUS_CAP = 15`、`COMBO_DECAY_WINDOW_MS = 1600`、`MIN_SKILL_LIFETIME_MS = 1400`、`SKILL_EXPIRE_PITY_REFUND = 4`。击破达标当次点击即刻过波（清场刺泡，按 `ceil(remainingMs / 1000) * 15 + 60` 奖励，保留主击 `effect` 并写入 `lastWaveCleared`，其中 `skill-vortex` 结转溢出至 `carryoverPops`）；前 6 波无伤且未满心回 `+1` 心。好目标自然超时下沉不扣心且不断连（保留 `combo` 与 `comboSinceSkill`）；棋盘存在非炸弹可点击目标且非寒霜/号角期间超过 `1600ms` 未有效点击时仅重置 `combo = 0`（保留 `comboSinceSkill`，空盘/寒霜/号角暂停计时）。超时未达标直接扣 1 心并断连（`'quota-miss'`，护盾**不抵挡**超时未达标）。空洞误触仅断连（`empty-miss`，`350ms` 按孔位防抖）；刺泡有盾免伤保连击（`'shield-block'`），否则扣 1 心。顶部 `#wave-card` 在 `freezeMs > 0` 时亮 `.is-frozen` 冻停态；底部 **`#active-buffs`**（`pointer-events: none`）采用「主说明卡 + 并发副胶囊」（由 `resolveSkillPanelState()` 驱动）：首击前隐藏让位 `#play-hint`（静置期 0 DOM 写入）；首击后无技能显示静默横幅（常规波 `8 连击保底刷奇物 · 击破续时叠加` / 主题波提示）；触发计时技能时 `.skill-panel-primary` 展示图标/名称/`description`/整秒倒计时；2–4 技能叠加时最新触发居主卡并显示 `.skill-panel-stack`（`×N 叠加`），其余计时 Buff 缩入 `.skill-panel-secondary.has-secondary` 副胶囊并在主位到期后自动升格；`skill-vortex` / `skill-guard` 占主卡 `1400ms` 展示战果且不顶掉副胶囊倒计时；`#play-hint` 位于底部安全区原位。
- 连击、段位与波次曲线：分段倍率 `getComboMultiplier(combo)`（`10+` `1.25×`、`25+` `1.5×`、`50+` `2.0×`），`pointsForCombo(combo) = Math.round((10 + min(max(0, combo - 1), 15)) * mult)`；铁盔首击也递增连击并吃倍率（礼炮期间触发十字爆破与九宫殉爆，磁铁期间同步触发电弧连爆）。6 档段位：`bronze` 青铜戏票 `0` / `silver` 白银号手 `4000` / `gold` 黄金名角 `12000` / `platinum` 铂金台柱 `24000` / `diamond` 钻石大师 `42000` / `king` 百老汇王者 `60000`。波次目标 `min(54, 12 + (wave - 1) * 3)`，`spawnIntervalMs >= 200`（W1 `620`），`maxConcurrent = min(16, 6 + ceil(step * 0.9))`（W1 `6`、W12+ `16`，号角/磁铁/礼炮期间 `+2` 至 `18`），`bubbleLifetimeMs = max(1250, 2000 - step * 65)`，`goldenLifetimeMs = max(1000, 1400 - step * 35)`，`thornLifetimeMs = min(bubbleLifetimeMs, max(900, 1850 - step * 80))`，`maxActiveThorns = min(4, 1 + floor((wave + 1) / 4))`，`thornChance <= 0.30`；炸弹导演受同屏上限、防连刷（`thornCooldownSpawns = 1`）、无好目标不刷雷、刚点击孔位保护（`THORN_SAFE_COOLDOWN_MS = 650ms`）与 PRD 节奏补偿（`THORN_PRD_STEP = 0.18`）约束，被拦截区间回流普通目标；主题波 `armor-rush`（铁盔突袭，`armorChance <= 0.38`）、`gold-blitz`（金星狂欢，`goldenChance <= 0.30`）。
- 6 件戏法奇物技能（`src/game/core/skills.js`，每项声明 `blocksThorns`，单技能在场门控、`MIN_SKILL_LIFETIME_MS = 1400`、保底触发才清零/过期返还 `4`、同类计时 Buff 单轮至多叠加 `MAX_BUFF_RESTACKS = 1` 次延时并到期归零后重置、进攻型计时 Buff 手动命中/破盔击破续时 `+150ms` / 单次触发上限 `+2500ms` 写入 `lastBuffExtendMs`、进攻型 Buff 期间清空盘面可点击目标钳制 `spawnTimerMs <= 100ms` 即 `OFFENSIVE_EMPTY_REFILL_MS`、基础分吃连击与号角倍率）：
  - `skill-freeze`（寒霜沙漏，短标 `寒霜`，`5000ms` / 上限 `8500ms`，`hitExtendMs = 0`，`blocksThorns = true`，`#4ea8de`，`sprites/skill-freeze`，`baseScore = 25`）：真正冻停 `waveRemainingMs` 与全盘目标计时，无伤清空在场 `thorn` 并暂停刷炸弹羊（保留非炸弹阵型），不支持击破续时，HUD 亮 `.is-frozen`。
  - `skill-vortex`（秘法戏帽，短标 `戏帽`，瞬发，`blocksThorns = false`，`#9b66f2`，`sprites/skill-vortex`，`baseScore = 30`）：无伤清场 `thorn`；仅真实收割在场好目标（穿透铁盔，优先级 `golden > armor > bubble` 后按索引，`>= 3` 个 `1.5×` 群体倍率，否则 `1.25×`），达标过波时溢出结转下波（上限 `nextTarget - 1`，写入 `lastWaveCleared.carryoverPops`）；随后可见压轴补刷（Stage Encore）`2` 个目标（收割 `<= 1` 个时 1 金 + 1 普通，否则 2 普通，记录 `lastSkillTriggered.encoreIndices`）并设 `spawnTimerMs = min(spawnTimerMs, 150)`。
  - `skill-magnet`（雷音磁铁，短标 `磁铁`，`6500ms` / 上限 `11000ms`，`hitExtendMs = 150` / `maxHitExtendMs = 2500`，`blocksThorns = false`，`#ff6fa5`，`sprites/skill-magnet`，`baseScore = 25`）：触发时在场好目标不足 `4` 个则即时补刷最多 `2` 个普通目标；期间刷泡间隔 `×0.80`、同屏上限 `+2`（至 `18`），每次命中好目标或**破盔首击**均以发光弧线连爆最近 1 个好目标（排除自身、穿透铁盔、连爆不累加 `comboSinceSkill`）并触发手动击破续时，棋盘采用玫瑰金 Art Deco 边框。
  - `skill-rush`（黄金号角，短标 `号角`，`6500ms` / 上限 `11000ms`，`hitExtendMs = 150` / `maxHitExtendMs = 2500`，`blocksThorns = true`，`#f5b700`，`sprites/skill-rush`，`baseScore = 25`）：期间全局 `1.5×` 得分（`RUSH_SCORE_MULTIPLIER = 1.5`）、刷泡间隔 `×0.65`（最低 `200ms`）、同屏上限 `+2`（至 `18`）、`goldenChance +0.08`（上限 `0.36`）、无新炸弹羊、暂停闲置断连保连击且支持手动击破续时（不清空原有炸弹羊，不瞬刷免费金毛羊）；期间 8 连击保底可刷出 `blocksThorns: false` 奇物（聚焦礼炮/磁铁/戏帽进攻叠加及受伤时的护符，排除 `skill-rush` 与 `skill-freeze`），常规刷新仍仅出 `bubble` / `golden`。
  - `skill-guard`（翡翠护符，短标 `护符`，瞬发，`blocksThorns = false`，`#27c993`，`sprites/skill-guard`，`baseScore = 25`）：每波限 `1` 个且**满心满盾时排除出池**（`wave >= 10` 权重收紧）；未满心 `'heal'`，满心无盾 `'shield'`（仅防炸弹），兜底满溢 `'overflow'` 按 `pointsForCombo(combo) * 3 * rushMult` 折算高分。
  - `skill-cannon`（舞台礼炮，短标 `礼炮`，`6000ms` / 上限 `10000ms`，`hitExtendMs = 150` / `maxHitExtendMs = 2500`，`blocksThorns = false`，`#ff6b35`，`sprites/skill-cannon`，`baseScore = 25`）：触发时在场好目标不足 `5` 个（`CANNON_REFILL_TARGET = 5`）则即时补刷最多 `2` 个（`CANNON_INSTANT_SPAWNS = 2`）普通目标；期间刷泡间隔 `×0.78`、同屏上限 `+2`（至 `18`），每次命中好目标或**破盔首击**均引爆整行与整列十字范围（好目标 `CANNON_CROSS_MULTIPLIER = 1.25×` 得分、穿透铁盔、不累加 `comboSinceSkill`）并触发手动击破续时，十字内 `thorn` 炸弹羊无伤清除并触发 3×3 九宫殉爆（范围内好目标 `CANNON_DETONATION_MULTIPLIER = 2.0×` 得分、额外相邻炸弹羊无伤清除，写入 `lastCannonBlast` 与 `activeBuffs.cannonMs`，先于磁铁连爆结算），棋盘采用橘金星芒烟火边框并播放 `item-cannon.wav`。
- 阵型、节奏与输入：从第 2 波起，非黄金号角且未触发 8 连击保底时（寒霜沙漏期间保留非炸弹阵型）每第 5 次刷新尝试生成 4 种阵型（`row-trio` / `diag-twin` / `thorn-guard` / `corner-pair`），记录 `lastSpawnPattern`。连续 `8` 次有效命中/破盔且盘面无活跃奇物时保底刷 1 件奇物（黄金号角期间同样触发保底并排除 `blocksThorns: true` 奇物；触发才清零，过期返还至 `4`）；末尾 `5s` 冲刺间隔 `×0.75`、`goldenChance +0.10`。渲染逻辑坐标 `720×1460`（`BOARD_CENTER_Y = 778`、`668×936` 三段式框、`528×792` 4×6 网格、`COMBAT_TEXT_Y = 266`、`SKILL_ICON_SIZE_RATIO = 0.78`）；棋盘主边框按 `freezeMs > rushMs > cannonMs > magnetMs > isFinalSprint` 单一主导渲染；顶部提示统一由左侧 `#level-toast` 承担（收紧 `max-width` 避让右侧 `#combo-burst`），`极速！` / `破盔！` / `殉爆！` 改为孔位正上方局部浮字。输入纯多指 **`pointerdown` 即时提交**（命中系数 `0.56`），无抬手延迟、无滑消。
- 规则与呈现分离：判定、数值和状态转换只写在 `src/game/core/`；`AppUI.sync()` 严格整秒缓存与 `lastSkillPanelKey` 缓存，首击前与无变化帧对 `#active-buffs` 零 DOM 写入，静置期间仅 `#timer-value` / `#wave-progress-fill` 整秒更新（`<= 2/s`），活跃 Buff 期间 `<= 5/s`。
- 关键 DOM ID：`#loading-screen`、`#hud`、`#wave-card`、`#wave-value`、`#timer-value`、`#wave-quota`、`#wave-progress-fill`、`#hearts-display`、`#shield-badge`、`#score-card`、`#score-value`、`#best-value`、`#active-buffs`、`#level-toast`、`#combo-burst`、`#play-hint`、`#gameover-modal`、`#gameover-reason`、`#gameover-rank`、`#gameover-score`、`#gameover-new-best`、`#gameover-best`、`#gameover-wave`、`#gameover-max-combo`、`#gameover-popped`、`#restart-button`、`#live-region`。
- 自动化契约：必须保持且仅暴露 **5 个全局入口**：`window.render_game_to_text()`、`window.advanceTime(ms)`、`window.startGame()`、`window.restartGame()`、`window.selectBubble(index)`。
- 反馈与音频：尊重 `prefers-reduced-motion`；震动仅用于正反馈、技能触发、护盾抵挡与过波（`empty-miss` / `quota-miss` / `hurt` / `game-over` 不震动）；连击敲击音按 `COMBO_PENTATONIC_RATES`（F 大调五声阶梯）递升，金毛羊叠加 `gimmick-crit` 点缀，舞台礼炮激活与十字爆破触发 `item-cannon`，炸弹羊与礼炮殉爆触发 `bomb-boom` 爆音，`AudioEngine` 提供可选 `DynamicsCompressorNode` 软限幅总线与 35ms BGM 淡入；默认音乐音量 40%，`visibilitychange` 仅在 `playing` 恢复音乐。
- 加载体积与素材：`public/art/` 含 **27 张 WebP** + **2 张 PNG**（共 29 文件：`bg/` 1 + `ui/` 14 + `sprites/` 12 + 图标 2）；`public/audio/` 含 **17 个 WAV**（16 首屏音效含 `bomb-boom.wav` 与 `item-cannon.wav` + 1 BGM，由 `scripts/generate-audio.mjs` + `scripts/audio/` 经 `FluidR3_GM.sf2` + `fluidsynth` + 卡通拟音 DSP + `ffmpeg` 剧场母带确定性生成）。首屏 `GAME_RESOURCES` **43 项**（27 WebP + 16 非 BGM WAV，合计 `1,506,450` B / `1,471.1` KiB）；`DEFERRED_RESOURCES` **1 项**（`audio/stage-lambs-bgm.wav`，`2,457,644` B / `2,400.0` KiB，16 小节 150 BPM 24kHz 立体声 1930s 百老汇大乐队摇摆爵士 BGM）。增删素材时同步 `src/main.js`、`public/sw.js` 并升级缓存名。
- 服务边界：不新增未授权的账号、联网、排行榜、支付、埋点或第三方服务；开发阶段不涉及部署，待游戏完成后再按用户要求处理部署。
- 改动纪律：只做与任务直接相关的最小改动，保留用户已有改动，不使用破坏性 Git 操作。

## 验证命令

```bash
npm install
npm test
npm run build
npm audit --omit=dev
npm run preview -- --port 4174
GAME_URL=http://127.0.0.1:4174 node scripts/e2e-production.mjs
BROWSER=firefox GAME_URL=http://127.0.0.1:4174 node scripts/e2e-production.mjs
BROWSER=webkit GAME_URL=http://127.0.0.1:4174 node scripts/e2e-production.mjs
GAME_URL=http://127.0.0.1:4174 node scripts/e2e-loading-first-frame.mjs
PERF_ASSERT=1 GAME_URL=http://127.0.0.1:4174 node scripts/perf-mobile.mjs
```

生产静态产物在 `dist/`；`public/sw.js` 提供基础离线缓存，缓存名 `stage-lambs-cache-v3`（66 项 `CORE_ASSETS`），部署到 HTTPS 后注册。
