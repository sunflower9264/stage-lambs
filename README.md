# 戏羊羊（STAGE LAMBS）

1930s 复古百老汇戏法箱风格的移动端竖屏 H5 **4×6 动态打地鼠街机游戏**（内部规则 ID `stage-lambs`）。零前端框架与零游戏引擎依赖，基于原生 HTML + CSS + ES Modules + Canvas 2D + Web Audio API 构建，内置 1930s 35mm 银盐胶片投影光学层与确定性百老汇大乐队爵士音频管线。

加载页结束后直接进入 `playing`，盘面固定 **4×6 共 24 个拱形黄铜暗门孔位**（`132×132` 正方形网格），原创绵羊剧团角色（奶油爵士羊、礼帽金毛羊、潜水铁盔绵羊完整/破盔、猩红炸弹羊）按 8 帧序列帧图集与窗台底边裁切冒出、摇摆、冻结定格、临期预警与下沉；全部击破、十字炮火、九宫殉爆、电弧、旋涡与冰晶特效均由 60–120fps 纯代码渲染。

## 游戏截图

| 4×6 百老汇戏法箱舞台 | 奇物技能与连爆特效（雷音磁铁） | 百老汇段位结算弹窗 |
| :---: | :---: | :---: |
| ![4×6 舞台实战](docs/screenshots/gameplay-stage.png) | ![奇物技能与特效](docs/screenshots/gameplay-skills.png) | ![段位结算弹窗](docs/screenshots/gameplay-gameover.png) |

## 核心玩法与机制

| 维度 | 规则说明 |
| --- | --- |
| **盘面与输入** | 固定 **4×6 共 24 孔位**（索引 `0..23`），开局立即冒出 3 只可点目标；纯多指 `pointerdown` 即时点击（命中系数 `0.56`），无抬手延迟、无滑消。 |
| **18 秒即刻过波** | 每波上限 18 秒（`WAVE_DURATION_MS = 18000`），目标配额 `min(54, 12 + (wave - 1) * 3)`；达标当次点击即刻过波、无伤清场炸弹羊并奖励 `60 + ceil(remainingMs / 1000) * 15` 速度分。 |
| **冲刺、主题波与阵型** | 末尾 5 秒（`FINAL_SPRINT_MS = 5000`）刷泡间隔 `×0.75`（下限 `200ms`）且金毛羊概率 `+0.10`；每 3 波轮换 `armor-rush`（铁盔突袭）与 `gold-blitz`（金星狂欢）；第 2 波起每第 5 次刷新尝试生成 4 种 4×6 空间阵型（`row-trio` / `diag-twin` / `thorn-guard` / `corner-pair`）。 |
| **生命、护盾与断连** | `MAX_HEARTS = 3`、`MAX_SHIELDS = 1`；前 6 波无伤且未满心过波自动回 `+1` 心（`FREE_HEAL_MAX_WAVE = 6`）。空洞误触仅断连（`350ms` 按孔位防抖）；好目标自然过期不断连，但有可点目标且非寒霜/号角期间闲置超过 `1600ms` 仅清 `combo`（保留保底）。炸弹羊扣 1 心（护盾可抵挡 1 次并保连击），超时未达标直接扣 1 心（护盾不抵挡）。 |
| **连击倍率与保底** | 分段连击倍率：`10+` `1.25×`、`25+` `1.5×`、`50+` `2.0×`，铁盔首击同样递增连击。连续 8 次有效命中/破盔且盘面无活跃奇物时保底刷 1 件奇物（触发才清零，自然过期返还 `4` 保底进度）；同类计时 Buff 单轮至多叠加 `1` 次，进攻型 Buff 支持手动击破续时（`+150ms`/次，上限 `+2500ms`）。 |
| **百老汇 6 档段位** | `bronze` 青铜戏票 (`0`) / `silver` 白银号手 (`4,000`) / `gold` 黄金名角 (`12,000`) / `platinum` 铂金台柱 (`24,000`) / `diamond` 钻石大师 (`42,000`) / `king` 百老汇王者 (`60,000`)；本地最佳持久化于 `localStorage` 键 `stage-lambs-best`。 |

### 6 件戏法奇物技能（`src/game/core/skills.js`）

| 技能 ID | 名称 / 短标 | 时长 / 上限 | 核心效果 |
| --- | --- | --- | --- |
| `skill-freeze` | **寒霜沙漏** / `寒霜` | `5000ms` / `8500ms` | 真正冻停波次倒计时与全盘目标计时，无伤清场炸弹羊并暂停刷雷（保留非炸弹阵型），HUD 亮 `.is-frozen` 冻停态。 |
| `skill-vortex` | **秘法戏帽** / `戏帽` | 瞬发 | 无伤清场炸弹羊；真实收割在场好目标（穿透铁盔，`>= 3` 个享 `1.5×` 群体倍率，达标溢出可结转下波），随后触发压轴补刷（Stage Encore）2 只可见目标。 |
| `skill-magnet` | **雷音磁铁** / `磁铁` | `6500ms` / `11000ms` | 在场好目标不足 4 只时即时补刷最多 2 只；刷泡 `×0.80`、同屏上限 `+2`；每次命中或**破盔首击**以发光电弧连爆最近 1 只好目标（穿透铁盔）并续时 `+150ms`。 |
| `skill-rush` | **黄金号角** / `号角` | `6500ms` / `11000ms` | 全局 `1.5×` 得分、刷泡 `×0.65`（下限 `200ms`）、同屏上限 `+2`、金毛羊概率 `+0.08`、暂停闲置断连且不刷炸弹羊，支持击破续时；期间 8 连击保底可叠刷进攻奇物。 |
| `skill-guard` | **翡翠护符** / `护符` | 瞬发 | 每波限 1 个且满心满盾不出池；未满心回 `+1` 心，满心无盾加 `+1` 护盾（仅防炸弹），满溢折算高分。 |
| `skill-cannon` | **舞台礼炮** / `礼炮` | `6000ms` / `10000ms` | 在场好目标不足 5 只时即时补刷最多 2 只；刷泡 `×0.78`、同屏上限 `+2`；每次命中或**破盔首击**引爆全行+全列十字（好目标 `1.25×` 穿透铁盔），命中十字内炸弹羊无伤触发 3×3 九宫殉爆（好目标 `2.0×`），支持击破续时。 |

## 项目架构

```text
├── index.html                      # 竖屏舞台壳、HUD、底部 Buff 栏与结算弹窗 DOM
├── public/
│   ├── art/                        # 27 张 WebP（背景/UI/序列帧/奇物图标）+ 2 张 PWA PNG
│   ├── audio/                      # 17 个 WAV（16 首屏拟音音效 + 1 后台加载百老汇摇摆爵士 BGM）
│   ├── manifest.webmanifest        # PWA 清单
│   └── sw.js                       # Service Worker（stage-lambs-cache-v3，66 项离线缓存）
├── src/
│   ├── main.js                     # 分层预加载（43 首屏 / 1 延迟 BGM）、组装与 5 个全局自动化接口
│   ├── styles.css                  # 复古百老汇 UI、合成层动画与响应式/减弱动态适配
│   ├── ui/AppUI.js                 # HUD、底部「主说明卡 + 并发副胶囊」Buff 栏、结算弹窗与无障碍播报
│   └── game/
│       ├── core/                   # 纯规则状态机：GameSession / GameController / skills / waves / patterns / level
│       ├── render/                 # Canvas 2D 渲染：GameScene / BoardView / BoardInput / views / effects / cinemaFilter / renderCatalog / spriteManifest
│       └── audio/AudioEngine.js    # Web Audio 引擎（DynamicsCompressorNode 软限幅总线 + 35ms 淡入循环音乐）
├── scripts/                        # 静态构建、本地预览、音频合成管线、E2E 与移动端性能压测
└── docs/design/endless-mode.md     # 完整玩法、DOM、资源与验收单一契约
```

## 快速开始与验证

需要 **Node.js 20.19+**。

```bash
# 安装依赖
npm install

# 本地开发服务器
npm run dev

# 运行全部单元测试（核心逻辑 + 渲染/特效/音频）
npm test

# 构建生产静态产物至 dist/
npm run build

# 启动生产预览并运行 E2E、首帧加载与移动端性能回归
npm run preview -- --port 4174
GAME_URL=http://127.0.0.1:4174 node scripts/e2e-production.mjs
GAME_URL=http://127.0.0.1:4174 node scripts/e2e-loading-first-frame.mjs
PERF_ASSERT=1 GAME_URL=http://127.0.0.1:4174 node scripts/perf-mobile.mjs
```

> 可选跨浏览器 E2E：`BROWSER=firefox` / `BROWSER=webkit`；音频素材可通过 `npm run generate:audio`（支持 `--only-new` / `--verify`）确定性重建。

## 自动化接口

页面仅暴露以下 5 个全局自动化入口：

```js
window.render_game_to_text() // 返回完整 JSON 状态快照（含 slots[24]、activeBuffs、lastCannonBlast、lastWaveCleared 等）
window.advanceTime(ms)       // 手动推进规则时间并 flush
window.startGame()           // 启动一局
window.restartGame()         // 重置并重新开始
window.selectBubble(index)   // 按 0..23 下标点击孔位
```

更多细节请参阅 [docs/design/endless-mode.md](docs/design/endless-mode.md) 与 [AGENTS.md](AGENTS.md)。
