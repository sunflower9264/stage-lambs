# 戏羊羊（STAGE LAMBS）LLM Wiki 总目录

本目录维护项目的编译型工程知识库，帮助开发者与编码 Agent 快速定位跨模块心智模型、契约边界与验证命令。

- **唯一行为事实源**：`src/`、`public/` 与单测（各概念页顶部 `sources` 列出权威源码与测试锚点）。
- **维护规约**：见根 [AGENTS.md](../AGENTS.md)；演进记录见 [Wiki 演进日志](log.md)。

## 1. 按开发任务快速路由

| 你要做什么 | 先读哪篇 Wiki | 必看目录护栏 | 最小验证起点 |
| --- | --- | --- | --- |
| 改波次、配额、6 件奇物技能、阵型、炸弹导演或段位数值 | [玩法、DOM 与数值单一契约](design/endless-mode.md) | [src/game/core/AGENTS.md](../src/game/core/AGENTS.md) | `npm run test:logic` |
| 理清启动装配、单向分层、Toy 平台桥接、5 个全局入口或性能/内存红线 | [系统架构与性能不变量](architecture.md) | [src/AGENTS.md](../src/AGENTS.md)、[src/game/render/AGENTS.md](../src/game/render/AGENTS.md) | `npm test` |
| 改 4×6 戏法箱绘制、序列帧窗台裁切、纯代码特效或 35mm 胶片滤镜 | [系统架构与性能不变量](architecture.md)、[玩法与视觉契约](design/endless-mode.md) | [src/game/render/AGENTS.md](../src/game/render/AGENTS.md) | `npm run test:effects`、`PERF_ASSERT=1` |
| 改 HUD、开幕框、蓄能仪、`#active-buffs` 胶囊排、结算/榜单弹窗、安全区或样式 | [玩法、DOM 与数值单一契约](design/endless-mode.md)、[系统架构与性能不变量](architecture.md) | [src/ui/AGENTS.md](../src/ui/AGENTS.md)、[src/AGENTS.md](../src/AGENTS.md) | `npm test`、`scripts/e2e-production.mjs`、`scripts/e2e-toy.mjs` |
| 改 Web Audio 软限幅总线、BGM 生命周期、图片/音效增删、内容哈希构建或 Toy 体检 | [音画资产与构建管线](assets-and-pipelines.md) | [src/game/audio/AGENTS.md](../src/game/audio/AGENTS.md)、[scripts/AGENTS.md](../scripts/AGENTS.md) | `npm run test:effects`、`npm run build && npm run toy:check` |

## 2. 知识库概念页

- [design/endless-mode.md](design/endless-mode.md)：4×6 动态打地鼠玩法数值、6 件奇物注册表、快照字段、关键 DOM ID（含开幕框、蓄能仪与剧场榜单弹窗）、44/1 预加载与 5 个自动化全局入口的单一契约。
- [architecture.md](architecture.md)：零框架单向分层、B 站 Toy 平台 SDK 桥接边界、44/1 分层预加载与 4 阶段内容哈希构建、Canvas 2D / DOM / GC 性能不变量与移动端验收指标。
- [assets-and-pipelines.md](assets-and-pipelines.md)：1930s 绵羊剧团生图与对齐打包管线、复古剧场大乐队确定性音频合成管线、`toy-assets/` 发布元数据、内容哈希构建与 `toy:check` 体检规则。
- [log.md](log.md)：追加式架构演进、文档同步与重大优化日志。

## 3. 全仓目录护栏（`AGENTS.md` / `CLAUDE.md`）与项目技能

每个目录护栏配有同目录 `CLAUDE.md -> AGENTS.md` 符号链接，修改规则只改 `AGENTS.md`：

- [AGENTS.md](../AGENTS.md)：全局宪法、Wiki 协议、红线与完整验证命令。
- [src/AGENTS.md](../src/AGENTS.md)：运行时入口 `main.js`、`assetUrl.js`、`styles.css`、Toy 平台桥接与顶层分层边界。
- [src/game/core/AGENTS.md](../src/game/core/AGENTS.md)：纯规则状态机、缓存、云同步回调与单测护栏。
- [src/game/render/AGENTS.md](../src/game/render/AGENTS.md)：Canvas 2D 舞台、特效缓存与零回流渲染护栏。
- [src/game/audio/AGENTS.md](../src/game/audio/AGENTS.md)：Web Audio 软限幅总线、iOS 恢复与节点防泄漏护栏。
- [src/ui/AGENTS.md](../src/ui/AGENTS.md)：HUD、开幕框、蓄能仪、胶囊排、结算/榜单弹窗、DOM 写入预算与无障碍焦点护栏。
- [scripts/AGENTS.md](../scripts/AGENTS.md)：内容哈希构建、子路径预览、Toy 发布前体检、音画管线与 E2E/性能脚本护栏。
- [commercial-game-art-pipeline](../.agents/skills/commercial-game-art-pipeline/SKILL.md)：1930s 复古剧场绵羊剧团资产生成、色键抠图与底边稳定对齐技能。
- [toy](../.agents/skills/toy/SKILL.md)：B 站 Toy 平台发布、更新、预览与 `toy_doctor.py` 体检技能。
