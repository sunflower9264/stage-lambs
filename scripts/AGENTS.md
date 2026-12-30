# scripts

工程构建、子路径预览、Toy 发布前体检、音画资产管线与自动化验收脚本目录。

## 模块与入口

- `build.mjs` / `build.test.js`：零依赖 4 阶段确定性内容哈希构建至 `dist/`（① `art/` 与 `audio/` 哈希复制、② `styles.css` URL 重写与哈希、③ 拓扑序重写 ES 模块并向 `src/assetUrl.js` 注入 `ASSET_MANIFEST`、④ 重写 `index.html` 且校验 `< 1 MB` 与零根相对路径），自动剔除 `*.test.js` 及禁止产物。
- `serve.mjs`：本地开发/生产静态服务，支持 `--dist` 与 `--base /toy/stage-lambs/` 子路径前缀（`npm run preview:toy`）。
- `toy-check.mjs`：`npm run toy:check` 发布前门禁，调用 `.agents/skills/toy/scripts/toy_doctor.py` 校验 `dist/`（强制 0 ERROR、0 WARN）、校验 `toy-assets/icon.png`（方图 PNG，有 `poster.png` 时同步校验）并拦截禁止文件。
- `generate-audio.mjs` 与 `audio/`（`sfx-catalog.mjs`、`jazz-bgm-score.mjs`、`foley-dsp.mjs`、`midi-writer.mjs`、`render-pipeline.mjs`）：1930s 复古剧场大乐队与拟音确定性 WAV 合成管线（支持 `--only-new` / `--verify`）。
- `process-art-assets.mjs` / `process-art-assets.py`：色键抠图去溢色、`--align anchor-stabilize` 序列帧底边对齐打包与坏图自检（配合 `.agents/skills/commercial-game-art-pipeline/SKILL.md`）。
- `e2e-production.mjs` / `e2e-loading-first-frame.mjs` / `e2e-toy.mjs` / `perf-mobile.mjs`：生产子路径 Playwright 端到端验证、首帧加载壳校验、Toy 桥接与榜单/云同步/安全区专项验收，以及移动端帧率/DOM 写入/回流性能断言（`PERF_ASSERT=1`）。

## 红线与不变量

- **构建纯净与子路径兼容**：`dist/` 严禁包含测试文件、`*.md`、`art-src/`、`toy-assets/`、`toy.yaml` 或旧 PWA 残留文件；全部内部引用必须为相对路径（零 `/...` 根相对路径）。
- **资产清单同步**：通过音画脚本增删 `public/art/` 或 `public/audio/` 文件后，必须同步更新 `src/main.js`（`GAME_RESOURCES` / `DEFERRED_RESOURCES`），并通过 `npm run test:effects`、`npm run build` 与 `npm run toy:check`。
- **E2E 只走公开契约**：验收脚本仅通过页面真实点击、Toy SDK mock 与 5 个全局自动化入口驱动，不侵入内部私有状态。

## 关联 Wiki 与验证

- 关联文档：[音画资产与构建管线](../docs/assets-and-pipelines.md)、[Wiki 总目录](../docs/index.md)。
- 验证：`npm run test:build`、`npm run build && npm run toy:check`、`GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html node scripts/e2e-production.mjs`、`GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html node scripts/e2e-toy.mjs`、`PERF_ASSERT=1 GAME_URL=http://127.0.0.1:4174/toy/stage-lambs/index.html node scripts/perf-mobile.mjs`。
