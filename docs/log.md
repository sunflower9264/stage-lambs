# LLM Wiki 编译与演进日志（Log）

本文件按时间倒序追加记录知识库（`docs/` 与各级 `AGENTS.md`）的架构、契约与文档体系变更。单次代码修复细节记录在 Git 提交历史。

---

## [2026-12-30] platform & build | 完成 B 站 Toy 原生静态游戏转型与全仓文档同步

- **移除独立 PWA 与清理发布资产（`public/`、`toy-assets/`）**：移除 `public/sw.js`、`public/manifest.webmanifest` 与 `public/art/icon-512.png`，运行时 `public/art/` 调整为 29 文件（28 WebP + 1 PNG `icon-192.png`），`public/audio/` 保持 17 WAV（44 首屏 + 1 延迟 BGM）；Toy 平台图标迁至 `public/` 与 `dist/` 之外的 `toy-assets/icon.png`（512×512 PNG，4:3 `poster.png` 由用户单独提供）。
- **内容哈希构建、子路径预览与发布前体检（`scripts/build.mjs`、`src/assetUrl.js`、`scripts/serve.mjs`、`scripts/toy-check.mjs`）**：实现零依赖 4 阶段确定性内容哈希构建（`art/`、`audio/`、`styles.css`、拓扑序 ES 模块与 `ASSET_MANIFEST` 注入、重写 `index.html < 1 MB` 且零根相对路径）；新增 `npm run preview:toy`（`--dist --base /toy/stage-lambs/ --port 4174`）与 `npm run toy:check`（封装 `toy_doctor.py`，强制 0 ERROR / 0 WARN）。
- **Toy SDK 桥接与核心纯净边界（`src/platform/toyBridge.js`、`GameController.js`、`AppUI.js`、`styles.css`）**：引入 `toyBridge.js` 作为唯一 `window.toy` 适配层，提供宿主探测、云存档（`stage_lambs_best`）、排行榜（`board: 1`、`all`/`week`、`MAX_TOY_RANK_SCORE = 16777215`、`307044` 指数退避）、容器安全区（`--toy-safe-*` 合并 `--safe-*`）与竖屏沉浸、`onPageClose` 及条件 `share`；`GameController` 保持零 DOM/零 SDK 并通过 `onRecordsPersist` 与 `mergeExternalRecords()` 对接云同步；`AppUI` 新增 `#start-rank-button`、`#gameover-rank-button`、条件 `#gameover-share-button` 与 `#leaderboard-modal`（`playing` 期间零 DOM 写入），完整保留 5 个全局自动化入口。
- **宪法与 LLM Wiki 同步**：更新根与子目录 `AGENTS.md` 及 `docs/{index,architecture,assets-and-pipelines,design/endless-mode,log}.md`，统一验证命令至 `/toy/stage-lambs/index.html` 子路径。

---

## [2026-12-30] feature & art | 开幕开始框、底部黄铜蓄能仪、紧凑道具倒计时胶囊排与后期多奇物起伏曲线

- **专属 1930s UI 美术与缓存同步（`public/art/ui/`、`main.js`、`sw.js`）**：按 `commercial-game-art-pipeline` 生成并抠图 `charge-bar-frame.webp`（黄铜铆钉蓄能仪框）与 `start-panel.webp`（紧凑复古剧场开幕灯牌框），清理废弃 `buff-panel.webp`；`GAME_RESOURCES` 同步为 44 项，`sw.js` 升级至 `stage-lambs-cache-v4`（67 项 `CORE_ASSETS`）。
- **核心蓄能与后期道具起伏（`waves.js`、`GameSession.js`）**：满蓄阈值随波次从 `8 → 4` 递减、同屏奇物上限 `1 → 3`、常规随机奇物率 `7% → 14%`（金星波 `17%`）；引入动作加权充能（普通 `+1` / 极速或金毛 `+2` / 末尾 5 秒冲刺额外 `+1`，AOE 与点奇物不加蓄能）、满蓄当击齐发 `1~3` 个不重复奇物、空洞折半与受伤清零。
- **开局与底部 UI 重构（`AppUI.js`、`styles.css`、`GameScene.js`）**：移除 `#play-hint` 与底部说明大卡；加载结束后停在 `idle` 展示空 4×6 舞台与居中 `#start-overlay`（点击 `#start-button` 开演）；底部留底边距放置常驻 `#charge-meter`，上方以紧凑复古珐琅胶囊排 `#active-buffs` 显示计时道具倒计时。

---

## [2026-12-30] gameplay & ux | 补齐结算差距条、连击/充能可视化、Buff 退场与 BGM 动态、炸弹前摇与释放波节奏

- **结算与进度可视（`AppUI.js`、`styles.css`）**：`#gameover-modal` 新增基于真实快照数据的 `.gameover-gap` 差距条（`resolveGameOverGap()`）；`#combo-burst` 新增纯 CSS 1600ms 衰减条（`.is-timer-alt` / `.is-timer-paused`，零静置 DOM 写入）；`#active-buffs` 空窗态实时展示 `奇物充能 X/8`。
- **爆发氛围与收尾预警（`views.js`、`AudioEngine.js`、`GameScene.js`）**：`drawBoardBuffFrame` 在主导 Buff 剩余 `<= 2000ms` 时加快跑马灯闪烁与明暗提醒；`AudioEngine` 新增 `setMusicMood()`（寒霜降速 + 低通滤波，号角/冲刺微提速），零新增音频资源。
- **公平预警与张弛节奏（`GameSession.js`、`waves.js`、`BoardView.js`）**：新增 `THORN_ARMING_MS = 200` 炸弹羊探头未武装保护与窗台红闪（`drawThornArmingSill`）、`WAVE_TRANSITION_SAFE_MS = 500` 过波无雷缓冲，并将 `gold-blitz` 炸弹率收敛至 `0.6×`。

---

## [2026-12-28] docs | 精简根 AGENTS.md 至 50 行内并建立分层护栏与 LLM Wiki

- **根宪法瘦身（`AGENTS.md`、`CLAUDE.md`）**：将根 `AGENTS.md` 压缩至 50 行以内，仅保留项目定位、LLM Wiki 协议、4 条全局红线、目录护栏索引与验证命令；根目录及全部护栏目录新增 `CLAUDE.md -> AGENTS.md` 符号链接。
- **目录级护栏**：新增 `src/AGENTS.md`、`src/game/core/AGENTS.md`、`src/game/render/AGENTS.md`、`src/game/audio/AGENTS.md`、`src/ui/AGENTS.md`、`scripts/AGENTS.md`，将各子系统职责、红线与最小验证就近下沉。
- **LLM Wiki 建设**：新增 `docs/index.md`（按任务快速路由总目录）、`docs/architecture.md`（架构分层与性能/内存不变量）、`docs/assets-and-pipelines.md`（音画管线与 1:1 资产同步清单）与本日志，并为 `docs/design/endless-mode.md` 补齐统一 frontmatter 元数据。

---

## [2026-12-27] perf & fix | 全局 Swarm 审查、P0 Bug 修复、性能优化与 README 重写

- **P0 修复**：修复礼炮 3×3 九宫殉爆残留幽灵炸弹羊、重开后棋盘缩放未复位、`advanceTime` 同帧超时与刷泡顺序及过期 Buff 残留、`triggerSkill` 空盘未快补、`AudioEngine` 关闭态/节点断开/`onended` 清理、`drawBoardBuffFrame` `globalAlpha` 污染、`BoardView` 减弱动态残留 `kind`、`sw.js` 带参离线回退与 `skipWaiting` 竞态、`AppUI` 弹窗 ARIA 焦点陷阱与监听泄漏。
- **性能与内存优化**：`views.js` 与 `cinemaFilter.js` 引入离屏光晕与 `WeakMap<context>` 渐变缓存及模块级缓冲区；`effects.js` 增加 `MAX_PARTICLES = 180` 上限与原地压缩；`GameScene.js` 消除小数视口每帧回流与 `gameover` 空转重绘；`AppUI.js` / `styles.css` 消除 `offsetWidth` 强制回流并改用合成层 `scaleX`；`main.js` 释放 12 张纯 CSS UI 图片引用；`GameController.js` 纯化 `getSnapshot()` 并延后 `localStorage` 落盘。
- **文档与仓库整理**：重写 `README.md` 并附 3 张 390×844 实机截图，更新 `.gitignore` 排除本地工具与中间资产目录。
