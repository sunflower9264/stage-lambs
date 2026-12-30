import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { GameSession } from '../src/game/core/GameSession.js';
import { BOARD_COLS, BOARD_ROWS, createSeededRandom } from '../src/game/core/level.js';

const BASE_URL = process.env.GAME_URL || 'http://127.0.0.1:4174';
const IDLE_SAMPLE_MS = Number(process.env.PERF_SAMPLE_MS || 5000);
const BUFF_SAMPLE_MS = Number(process.env.PERF_BUFF_SAMPLE_MS || 1400);
const ASSERT_BUDGET = process.env.PERF_ASSERT === '1';
const EXPECTED_SLOTS = BOARD_ROWS * BOARD_COLS;

function findSeedWithEarlyFreeze() {
  for (let i = 1; i <= 4000; i += 1) {
    const seed = Math.imul(i, 2654435761) >>> 0;
    if (seed === 0) continue;
    const session = new GameSession(createSeededRandom(seed));
    let { snapshot } = session.start();
    for (let step = 0; step < 12 && snapshot.phase === 'playing'; step += 1) {
      if (snapshot.slots.some((slot) => slot.active && slot.kind === 'skill-freeze')) {
        return seed;
      }
      ({ snapshot } = session.advanceTime(420));
    }
  }
  return 2654435761;
}

const sampleSeed = findSeedWithEarlyFreeze();
const browser = await chromium.launch({ headless: true });
const errors = [];

try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();

  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  page.on('requestfailed', (request) => {
    errors.push(`requestfailed: ${request.method()} ${request.url()} (${request.failure()?.errorText ?? 'unknown'})`);
  });

  await page.route('https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: '',
    });
  });

  await page.addInitScript(() => {
    window.__renderDrawCalls = 0;
    const prototype = window.CanvasRenderingContext2D?.prototype;
    if (prototype?.drawImage) {
      const original = prototype.drawImage;
      prototype.drawImage = function (...args) {
        window.__renderDrawCalls += 1;
        return original.apply(this, args);
      };
    }
  });

  await page.goto(`${BASE_URL}?seed=${sampleSeed}`, { waitUntil: 'networkidle' });
  await page.locator('#loading-screen').waitFor({ state: 'hidden', timeout: 15000 });
  await page.locator('#start-overlay.is-visible #start-button').waitFor({ state: 'visible', timeout: 10000 });
  await page.locator('#start-button').click();
  await page.waitForFunction(
    () => typeof window.render_game_to_text === 'function'
      && JSON.parse(window.render_game_to_text()).phase === 'playing',
    null,
    { timeout: 15000 },
  );

  const initialSnapshot = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
  assert.equal(typeof initialSnapshot.score, 'number', '性能采样契约：快照应包含 numeric score');
  assert.equal(typeof initialSnapshot.wave, 'number', '性能采样契约：快照应包含 numeric wave');
  assert.equal(typeof initialSnapshot.wavePopped, 'number', '性能采样契约：快照应包含 numeric wavePopped');
  assert.equal(typeof initialSnapshot.waveTarget, 'number', '性能采样契约：快照应包含 numeric waveTarget');
  assert.equal(typeof initialSnapshot.hearts, 'number', '性能采样契约：快照应包含 numeric hearts');
  assert.equal(typeof initialSnapshot.shields, 'number', '性能采样契约：快照应包含 numeric shields');
  assert.equal(typeof initialSnapshot.maxShields, 'number', '性能采样契约：快照应包含 numeric maxShields');
  assert.equal(typeof initialSnapshot.isFinalSprint, 'boolean', '性能采样契约：快照应包含 boolean isFinalSprint');
  assert.equal(typeof initialSnapshot.activeBuffs?.magnetMs, 'number', '性能采样契约：activeBuffs 应包含 numeric magnetMs');
  assert.equal(
    initialSnapshot.lastWaveCleared === null || typeof initialSnapshot.lastWaveCleared === 'object',
    true,
    '性能采样契约：快照应包含 lastWaveCleared（null 或对象）',
  );
  assert.equal('lastSpawnPattern' in initialSnapshot, true, '性能采样契约：快照应包含 lastSpawnPattern');
  assert.equal(
    Array.isArray(initialSnapshot.slots) && initialSnapshot.slots.length === EXPECTED_SLOTS,
    true,
    `性能采样契约：快照应包含 ${EXPECTED_SLOTS} 项 slots（4×5）`,
  );
  assert.equal('monster' in initialSnapshot, false, '性能采样契约：快照不应包含旧 monster 字段');
  assert.equal('coins' in initialSnapshot, false, '性能采样契约：快照不应包含旧 coins 字段');
  assert.equal('energy' in initialSnapshot, false, '性能采样契约：快照不应包含旧 energy 字段');
  await page.waitForTimeout(800);

  const session = await context.newCDPSession(page);
  await session.send('Performance.enable');

  const idle = await sampleWindow(page, session, IDLE_SAMPLE_MS);

  // Trigger an on-board skill-freeze naturally via rAF (without switching to manual clock)
  let freezeTriggered = false;
  const deadline = Date.now() + 9000;
  while (Date.now() < deadline && !freezeTriggered) {
    const snap = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
    if (snap.phase !== 'playing') break;
    const freezeSlot = snap.slots.find((slot) => slot.active && slot.kind === 'skill-freeze');
    if (freezeSlot) {
      await page.evaluate((idx) => window.selectBubble(idx), freezeSlot.index);
      freezeTriggered = true;
      break;
    }
    await page.waitForTimeout(160);
  }

  let activeBuff = null;
  if (freezeTriggered) {
    await page.waitForFunction(
      () => (JSON.parse(window.render_game_to_text()).activeBuffs?.freezeMs ?? 0) > 0,
      null,
      { timeout: 1500 },
    );
    await page.waitForFunction(
      () => !document.querySelector('#level-toast')?.classList.contains('is-active')
        && !document.querySelector('#combo-burst')?.classList.contains('is-punch'),
      null,
      { timeout: 2500 },
    );
    const buffBefore = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
    if ((buffBefore.activeBuffs?.freezeMs ?? 0) > BUFF_SAMPLE_MS + 150) {
      activeBuff = await sampleWindow(page, session, BUFF_SAMPLE_MS);
    }
  }

  const result = { idle, activeBuff };
  console.log(JSON.stringify(result, null, 2));

  assert.deepEqual(errors, [], `性能采样期间不应出现页面、控制台或请求错误:\n${errors.join('\n')}`);

  if (ASSERT_BUDGET) {
    assert.ok(idle.fps >= 20, `静置窗口 FPS 应 >= 20，实际 ${idle.fps}`);
    assert.ok(
      idle.renderDrawCallsPerSecond > 0 && idle.renderDrawCallsPerSecond <= 3600,
      `静置窗口绘制调用率应在 (0, 3600]/s，实际 ${idle.renderDrawCallsPerSecond}`,
    );
    assert.ok(
      idle.drawCallsPerFrame <= 55,
      `静置窗口每帧绘制调用应 <= 55，实际 ${idle.drawCallsPerFrame}`,
    );
    assert.ok(
      idle.uiMutationsPerSecond <= 2,
      `静置窗口 DOM 变更率应 <= 2/s（仅 #timer-value 与 #wave-progress-fill 整秒更新），实际 ${idle.uiMutationsPerSecond}，targets=${JSON.stringify(idle.mutationTargets)}`,
    );
    const nonTimerIdleTargets = Object.keys(idle.mutationTargets).filter(
      (key) => !key.startsWith('#timer-value:') && !key.startsWith('#wave-progress-fill:'),
    );
    assert.deepEqual(
      nonTimerIdleTargets,
      [],
      `静置窗口仅允许 #timer-value / #wave-progress-fill 整秒更新，发现多余 DOM 变更: ${JSON.stringify(idle.mutationTargets)}`,
    );

    if (activeBuff) {
      assert.ok(activeBuff.fps >= 20, `活跃技能窗口 FPS 应 >= 20，实际 ${activeBuff.fps}`);
      assert.ok(
        activeBuff.renderDrawCallsPerSecond > 0 && activeBuff.renderDrawCallsPerSecond <= 3600,
        `活跃技能窗口绘制调用率应在 (0, 3600]/s，实际 ${activeBuff.renderDrawCallsPerSecond}`,
      );
      assert.ok(
        activeBuff.drawCallsPerFrame <= 65,
        `活跃技能窗口每帧绘制调用应 <= 65，实际 ${activeBuff.drawCallsPerFrame}`,
      );
      assert.ok(
        activeBuff.uiMutationsPerSecond <= 5,
        `活跃技能窗口 DOM 变更率应 <= 5/s（仅 #timer-value、#wave-progress-fill 与 #active-buffs 整秒更新），实际 ${activeBuff.uiMutationsPerSecond}，targets=${JSON.stringify(activeBuff.mutationTargets)}`,
      );
    }
  }
} finally {
  await browser.close();
}

async function sampleWindow(page, cdpSession, durationMs) {
  await page.evaluate(() => {
    const probe = {
      running: true,
      frames: 0,
      mutations: 0,
      mutationTargets: {},
      startDrawCalls: window.__renderDrawCalls,
      startTime: performance.now(),
      rafId: 0,
      observer: null,
    };
    const onFrame = () => {
      if (!probe.running) return;
      probe.frames += 1;
      probe.rafId = requestAnimationFrame(onFrame);
    };
    probe.rafId = requestAnimationFrame(onFrame);

    const observer = new MutationObserver((records) => {
      probe.mutations += records.length;
      for (const record of records) {
        const element = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
        const selector = element?.id
          ? `#${element.id}`
          : element?.className
            ? `.${String(element.className).trim().replaceAll(' ', '.')}`
            : record.type;
        const key = `${selector}:${record.attributeName || record.type}`;
        probe.mutationTargets[key] = (probe.mutationTargets[key] || 0) + 1;
      }
    });
    observer.observe(document.querySelector('#ui-layer'), {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    });
    probe.observer = observer;
    window.__perfProbe = probe;
  });

  const before = await readMetrics(cdpSession);
  await page.waitForTimeout(durationMs);
  const after = await readMetrics(cdpSession);

  const probe = await page.evaluate(() => {
    const active = window.__perfProbe;
    active.running = false;
    cancelAnimationFrame(active.rafId);
    active.observer.disconnect();
    return {
      frames: active.frames,
      mutations: active.mutations,
      mutationTargets: active.mutationTargets,
      drawCalls: window.__renderDrawCalls - active.startDrawCalls,
      elapsedMs: Math.max(1, performance.now() - active.startTime),
    };
  });

  const seconds = probe.elapsedMs / 1000;
  return {
    sampleSeconds: Number(seconds.toFixed(3)),
    frames: probe.frames,
    fps: Number((probe.frames / seconds).toFixed(1)),
    renderDrawCallsPerSecond: Number((probe.drawCalls / seconds).toFixed(1)),
    drawCallsPerFrame: Number((probe.frames > 0 ? probe.drawCalls / probe.frames : 0).toFixed(2)),
    uiMutationsPerSecond: Number((probe.mutations / seconds).toFixed(1)),
    mainThreadTaskMsPerSecond: Number((((after.TaskDuration - before.TaskDuration) * 1000) / seconds).toFixed(1)),
    scriptMsPerSecond: Number((((after.ScriptDuration - before.ScriptDuration) * 1000) / seconds).toFixed(1)),
    layoutMsPerSecond: Number((((after.LayoutDuration - before.LayoutDuration) * 1000) / seconds).toFixed(1)),
    mutationTargets: Object.fromEntries(
      Object.entries(probe.mutationTargets).sort((a, b) => b[1] - a[1]).slice(0, 8),
    ),
  };
}

async function readMetrics(cdp) {
  const response = await cdp.send('Performance.getMetrics');
  return Object.fromEntries(response.metrics.map(({ name, value }) => [name, value]));
}
