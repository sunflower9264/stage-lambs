# src/game/audio

Web Audio 音频引擎层：管理首屏 16 个 SFX 音效播放、后台 1 首循环爵士 BGM（默认 40% 音量、35ms 淡入）与可选 `DynamicsCompressorNode` 软限幅主总线。

## 模块与入口

- `AudioEngine.js`：懒初始化 `AudioContext`、共享软限幅主总线（不支持时无损回退 `context.destination`）、`unlock()`、`playSfx()`、`syncMusic()`、`flushMusic()` 与 `destroy()`。

## 红线与不变量

- **无 Web Audio 降级**：在 Node 单测或缺少 `AudioContext` 的环境中必须静默降级，不抛异常。
- **生命周期与节点安全**：`playSfx()` 与 `flushMusic()` 必须拦截 `context.state === 'closed'`；音量参数经 `Number.isFinite` 消毒；`source.start(0)` 抛错时在 `catch` 中断开 `source`/`gain` 防泄漏；`musicSource` 必须绑定 `onended` 清理失效引用以防系统中断后无法恢复播放。
- **iOS 恢复与前台策略**：在 `suspended` 与 iOS Safari `interrupted` 状态下均尝试 `resume()`；`visibilitychange` 仅在 `phase === 'playing'` 时恢复 BGM。

## 关联 Wiki 与验证

- 关联文档：[音画资产与构建管线](../../../docs/assets-and-pipelines.md)、[系统架构与性能不变量](../../../docs/architecture.md)。
- 验证：`npm run test:effects`。
