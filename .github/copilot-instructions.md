# 戏羊羊（STAGE LAMBS）开发说明

- 本项目为 `stage-lambs` 1930s 复古百老汇戏法箱 4×5 竖屏动态打地鼠街机游戏，使用原生 HTML、CSS、ES Modules JavaScript、Canvas 2D 与 Web Audio API（Node.js 20.19+），不引入前端或游戏框架。
- 玩法、DOM、资源与自动化契约以 `AGENTS.md` 和 `docs/design/endless-mode.md` 为单一事实来源。
- 界面与流程：加载页结束后直接进入 `playing`，无主菜单、设置、暂停、图鉴、怪物层、底部常驻技能坞或 `#skill-legend`。生命爱心归零时进入 `gameover` 并展示 `#gameover-modal`，点击 `#restart-button` 或调用 `window.restartGame()` 立即开新局。
- 规则层位于 `src/game/core/`（`GameSession.js`、`GameController.js`、`level.js`、`waves.js`、`patterns.js`、`skills.js`），以导出常量与 `npm test` 为准：
  - 固定 4×5 共 20 孔位（`0..19`），开局冒出 3 颗好泡；每波上限 18 秒（`WAVE_DURATION_MS = 18000`），达成 `waveTarget` 当次点击即刻过波并按 `60 + ceil(remainingMs / 1000) * 15` 发放奖励，前 6 波无伤且未满心过波回 `+1` 心。
  - 含末尾 5 秒冲刺（刷新间隔下限 `200ms`）、每 3 波主题波（`armor-rush` 铁盔突袭 / `gold-blitz` 金星狂欢）与 4 种空间阵型（`row-trio` / `diag-twin` / `thorn-guard` / `corner-pair`）。
  - 5 件戏法奇物技能：`skill-freeze`（寒霜沙漏）、`skill-vortex`（秘法戏帽）、`skill-magnet`（雷音磁铁）、`skill-rush`（黄金号角）、`skill-guard`（翡翠护符）；连续 8 次有效命中或破盔保底刷出奇物。
  - 3 心生命与 1 层护盾（`MAX_HEARTS = 3`、`MAX_SHIELDS = 1`），空洞误触仅断连（`350ms` 按孔位防抖），炸弹羊与超时未达标扣 1 心（护盾可抵挡 1 次）；分段连击倍率（`10+` `1.25×`、`25+` `1.5×`、`50+` `2.0×`），6 档段位（`青铜戏票 0` 到 `百老汇王者 36000`），本地最佳纪录保存在 `stage-lambs-best`。
- 表现层位于 `src/game/render/`（`GameScene.js`、`renderCatalog.js`、`spriteManifest.js`、`BoardView.js`、`BoardInput.js`、`effects.js`、`views.js`）、`src/game/audio/AudioEngine.js` 和 `src/ui/AppUI.js`。表现层只读快照并播放反馈，不复制或修改规则状态；输入仅使用多指 `pointerdown` 即时点击；底部 `#active-buffs` 保持首击前隐藏与严格键值缓存，控制 DOM 写入频率；尊重 `prefers-reduced-motion: reduce`。
- 自动化接口由 `src/main.js` 装配，必须保持且仅暴露 5 个全局入口：`window.render_game_to_text()`、`window.advanceTime(ms)`、`window.startGame()`、`window.restartGame()`、`window.selectBubble(index)`，并保持契约中的所有 DOM ID 与快照字段。
- 素材与缓存：`public/art/` 含 28 个文件（26 WebP + 2 PNG），`public/audio/` 含 16 个 WAV（15 首屏音效含 `bomb-boom.wav` + 1 后台 BGM，可用 `npm run generate:audio` 重建）；首屏 `GAME_RESOURCES` 41 项（`1,428.5` KiB）+ 1 项后台加载（`audio/stage-lambs-bgm.wav`，`2,400.0` KiB）；`public/sw.js` 缓存名 `stage-lambs-cache`，含 63 项 `CORE_ASSETS`。增删素材时同步 `src/main.js`、`public/sw.js` 并升级缓存名。
- 常用命令：`npm run dev`、`npm test`、`npm run build`、`npm audit --omit=dev`；运行 `npm run preview -- --port 4174` 后可执行 `GAME_URL=http://127.0.0.1:4174 node scripts/e2e-production.mjs`（支持 `BROWSER=firefox|webkit`）、`node scripts/e2e-loading-first-frame.mjs` 与 `PERF_ASSERT=1 ... node scripts/perf-mobile.mjs`。
- 边界与纪律：不新增账号、联网、排行榜、支付、埋点或第三方服务；只做与任务直接相关的最小改动。
