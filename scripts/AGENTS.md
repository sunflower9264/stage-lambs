# scripts

工程构建、本地服务、音画资产管线与自动化验收脚本目录。

## 模块与入口

- `build.mjs` / `serve.mjs`：复制运行时产物至 `dist/`（自动剔除 `*.test.js`），以及本地开发/预览静态服务。
- `generate-audio.mjs` 与 `audio/`（`sfx-catalog.mjs`、`jazz-bgm-score.mjs`、`foley-dsp.mjs`、`midi-writer.mjs`、`render-pipeline.mjs`）：1930s 百老汇大乐队与拟音确定性 WAV 合成管线（支持 `--only-new` / `--verify`）。
- `process-art-assets.mjs` / `process-art-assets.py`：色键抠图去溢色、`--align anchor-stabilize` 序列帧底边对齐打包与坏图自检（配合 `.agents/skills/commercial-game-art-pipeline/SKILL.md`）。
- `e2e-production.mjs` / `e2e-loading-first-frame.mjs` / `perf-mobile.mjs`：生产构建 Playwright 端到端验证、首帧加载壳校验与移动端帧率/DOM 写入/回流性能断言（`PERF_ASSERT=1`）。

## 红线与不变量

- **构建纯净**：`dist/` 严禁包含测试文件、`art-src/` 源图或本地调试工具。
- **资产清单同步**：通过音画脚本增删 `public/art/` 或 `public/audio/` 文件后，必须同步更新 `src/main.js`、`public/sw.js`（及缓存名）并通过 `npm run test:effects` 1:1 校验。
- **E2E 只走公开契约**：验收脚本仅通过页面真实点击与 5 个全局自动化入口驱动，不侵入内部私有状态。

## 关联 Wiki 与验证

- 关联文档：[音画资产与构建管线](../docs/assets-and-pipelines.md)、[Wiki 总目录](../docs/index.md)。
- 验证：`npm run build`、`GAME_URL=http://127.0.0.1:4174 node scripts/e2e-production.mjs`、`PERF_ASSERT=1 GAME_URL=http://127.0.0.1:4174 node scripts/perf-mobile.mjs`。
