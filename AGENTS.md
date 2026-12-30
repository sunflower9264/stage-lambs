# AGENTS.md

`戏羊羊`（规则 ID `stage-lambs`）是 B 站 Toy 原生竖屏静态游戏（部署路径 `/toy/<slug>/`，默认 slug `stage-lambs`），题材为 1930s 复古剧场戏法箱 4×6 动态打地鼠街机，零框架依赖（原生 HTML/CSS/ES Modules + Canvas 2D + Web Audio）。游戏行为以 `src/`、`public/` 和单测为准。

本文件是全局宪法。目录级 `AGENTS.md` 记录各子模块的职责、边界红线与验证命令；冲突时以离被改文件最近的 `AGENTS.md` 为准，聊天明确指令优先。每个含 `AGENTS.md` 的目录都有同目录 `CLAUDE.md` 符号链接，规则只改 `AGENTS.md`。

## LLM Wiki 知识库

跨模块知识维护在 `docs/`：总入口 [docs/index.md](docs/index.md)，玩法与 DOM 单一契约 [docs/design/endless-mode.md](docs/design/endless-mode.md)，演进日志 [docs/log.md](docs/log.md)。

- **查**：改陌生模块前先读 `docs/index.md` 定位 1–2 篇概念页与目标目录 `AGENTS.md`，再顺页头 `sources` 读源码与测试。
- **写**：规则契约、架构分层、资源清单或构建链路变更时，同步更新对应文档与 `docs/log.md`；纯单点修复只写提交说明。

## 全局红线

- **规则与表现分离**：判定、数值和状态转换只写在 `src/game/core/`（零 DOM、零 Canvas、零平台 SDK）；渲染与 UI 只读快照。无怪物层、无底部常驻技能坞、无 `#skill-legend`。
- **平台 SDK 边界**：`src/platform/toyBridge.js` 是唯一与 `window.toy` 交互的模块，必须做宿主探测（非 Toy 宿主不触发 10s RPC 超时）、`307044` 指数退避与无损降级；不新增未授权联网、账号、埋点或第三方服务。
- **契约锁定**：固定 4×6（24 孔位）纯多指 `pointerdown` 即时点击；仅暴露 5 个全局自动化入口（`render_game_to_text`、`advanceTime`、`startGame`、`restartGame`、`selectBubble`）；严守 `AppUI` 关键 DOM ID 与写入预算（静置 `<= 2/s`，活跃 Buff `<= 5/s`，`playing` 期间榜单零 DOM 写入）。
- **素材与 Toy 构建同步**：首屏 44 项资源 + 延迟 1 项 BGM（`public/art/` 29 文件 + `public/audio/` 17 WAV）；`scripts/build.mjs` 执行 4 阶段内容哈希构建并注入 `src/assetUrl.js` `ASSET_MANIFEST`（零根相对路径、`index.html < 1 MB`）；Toy 发布元数据位于 `toy-assets/`，增删资源须同步 `src/main.js` 并通过 `npm run test:effects` 与 `npm run toy:check`。
- **体验与改动边界**：尊重 `prefers-reduced-motion`；震动仅用于正反馈、护盾与过波；只做最小改动，不执行未授权的破坏性 Git 操作。

## 目录护栏

- [src/AGENTS.md](src/AGENTS.md)：启动装配、分层预加载、Toy 平台桥接与跨模块依赖方向。
- [src/game/core/AGENTS.md](src/game/core/AGENTS.md)：纯规则状态机、6 件戏法奇物、波次/阵型曲线与最佳纪录持久化。
- [src/game/render/AGENTS.md](src/game/render/AGENTS.md)：720×1460 Canvas 2D 舞台、序列帧窗台裁切、纯代码特效、35mm 胶片光学层与多指输入。
- [src/game/audio/AGENTS.md](src/game/audio/AGENTS.md)：Web Audio 软限幅总线与 BGM 生命周期。
- [src/ui/AGENTS.md](src/ui/AGENTS.md)：HUD、开幕框、蓄能仪、`#active-buffs` 胶囊排、结算与剧场榜单弹窗、无回流 DOM 同步。
- [scripts/AGENTS.md](scripts/AGENTS.md)：内容哈希构建、子路径预览、Toy 发布前体检、音画管线、E2E 与移动端性能压测。

## 验证命令

```bash
npm test                                                                                   # 全部单测（logic + effects + platform + build）
npm run build && npm run toy:check                                                         # 生产哈希构建至 dist/ + Toy 0 ERROR/0 WARN 体检
npm run preview:toy                                                                        # 子路径本地预览（http://127.0.0.1:4174/toy/stage-lambs/）
GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html node scripts/e2e-loading-first-frame.mjs
GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html node scripts/e2e-production.mjs
GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html node scripts/e2e-toy.mjs
PERF_ASSERT=1 GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html node scripts/perf-mobile.mjs
```
