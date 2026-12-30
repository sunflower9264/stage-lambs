import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const BASE_URL = process.env.GAME_URL || 'http://127.0.0.1:4174/toy/stage-lambs/index.html';
const OUTPUT_DIR = process.env.OUTPUT_DIR
  || fileURLToPath(new URL('../output/e2e-toy/', import.meta.url));
const TOY_SDK_URL = 'https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js';
const MOBILE_VIEWPORT = { width: 390, height: 844 };
const GOOD_KINDS = new Set(['bubble', 'armor', 'golden']);

await mkdir(OUTPUT_DIR, { recursive: true });

const browser = await chromium.launch({ headless: true });

try {
  await runStandaloneDegradedScenario(browser);
  await runMockedToyHostScenario(browser);
  console.log(
    'Toy E2E passed: Scenario A (standalone degraded mode + subpath hashed assets) and Scenario B (mocked Bilibili Toy host: cloud PB merge, dynamic safeArea, leaderboard all/week, zero mid-game cloud/rank writes, gameover submitScore, share, onPageClose) passed with 0 errors.',
  );
} finally {
  await browser.close();
}

function attachFailureGates(page, errors) {
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(`console.error: ${message.text()}`);
    }
  });
  page.on('requestfailed', (request) => {
    errors.push(`requestfailed: ${request.method()} ${request.url()} (${request.failure()?.errorText ?? 'unknown'})`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      errors.push(`http ${response.status()}: ${response.url()}`);
    }
  });
}

async function stubToySdk(page) {
  await page.route(TOY_SDK_URL, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: '',
    });
  });
}

async function waitForStartOverlay(page) {
  await page.waitForFunction(
    () => {
      const loading = document.querySelector('#loading-screen');
      if (!loading || loading.classList.contains('is-visible')) return false;
      const overlay = document.querySelector('#start-overlay');
      if (!overlay || !overlay.classList.contains('is-visible')) return false;
      return typeof window.render_game_to_text === 'function'
        && JSON.parse(window.render_game_to_text()).phase === 'idle';
    },
    null,
    { timeout: 15000, polling: 25 },
  );
}

async function runStandaloneDegradedScenario(browserInstance) {
  const context = await browserInstance.newContext({
    viewport: MOBILE_VIEWPORT,
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const errors = [];
  const loadedUrls = [];
  const baseOrigin = new URL(BASE_URL).origin;
  const expectedPrefix = new URL('./', BASE_URL).pathname;

  attachFailureGates(page, errors);
  page.on('response', (response) => {
    if (response.status() >= 200 && response.status() < 400) {
      loadedUrls.push(response.url());
    }
  });
  await stubToySdk(page);

  try {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForStartOverlay(page);

    const sameOriginPaths = loadedUrls
      .filter((url) => url.startsWith(baseOrigin))
      .map((url) => new URL(url).pathname);

    assert.ok(sameOriginPaths.length > 0, 'Scenario A: 应加载同源静态资源');
    const escapedPaths = sameOriginPaths.filter((pathname) => !pathname.startsWith(expectedPrefix));
    assert.deepEqual(
      escapedPaths,
      [],
      `Scenario A: 所有同源资源必须位于 ${expectedPrefix} 子路径下，发现越界路径: ${escapedPaths.join(', ')}`,
    );

    const hasHashedMainJs = sameOriginPaths.some((p) => /\/src\/main\.[a-f0-9]+\.js$/.test(p));
    const hasHashedCss = sameOriginPaths.some((p) => /\/src\/styles\.[a-f0-9]+\.css$/.test(p));
    const hasHashedArt = sameOriginPaths.some((p) => /\/art\/.*\.[a-f0-9]+\.(?:webp|png)$/.test(p));
    const hasHashedAudio = sameOriginPaths.some((p) => /\/audio\/.*\.[a-f0-9]+\.wav$/.test(p));
    assert.equal(hasHashedMainJs, true, `Scenario A: 应在 ${expectedPrefix} 下加载内容哈希 main.*.js`);
    assert.equal(hasHashedCss, true, `Scenario A: 应在 ${expectedPrefix} 下加载内容哈希 styles.*.css`);
    assert.equal(hasHashedArt, true, `Scenario A: 应在 ${expectedPrefix} 下加载内容哈希 art 资源`);
    assert.equal(hasHashedAudio, true, `Scenario A: 应在 ${expectedPrefix} 下加载内容哈希 audio 资源`);

    // Open leaderboard in standalone degraded mode
    await page.locator('#start-rank-button').click();
    await page.locator('#leaderboard-modal.is-visible').waitFor({ state: 'visible', timeout: 5000 });
    const statusText = await page.locator('#leaderboard-status').textContent();
    assert.ok(
      statusText && statusText.includes('B站 Toy'),
      `Scenario A: 离线降级态 #leaderboard-status 应包含 "B站 Toy"，实际 "${statusText}"`,
    );

    await page.locator('#leaderboard-close').click();
    await page.waitForFunction(
      () => {
        const modal = document.querySelector('#leaderboard-modal');
        return Boolean(modal) && !modal.classList.contains('is-visible') && modal.getAttribute('aria-hidden') === 'true';
      },
      null,
      { timeout: 5000 },
    );

    const shareButtonVisible = await page.locator('#gameover-share-button').isVisible();
    const shareButtonHasClass = await page.locator('#gameover-share-button').evaluate(
      (el) => el.classList.contains('is-visible'),
    );
    assert.equal(shareButtonVisible, false, 'Scenario A: 非 Toy 宿主下 #gameover-share-button 不应可见');
    assert.equal(shareButtonHasClass, false, 'Scenario A: 非 Toy 宿主下 #gameover-share-button 不应带 .is-visible');

    assert.deepEqual(errors, [], `Scenario A 不应出现页面、控制台或网络错误:\n${errors.join('\n')}`);
  } finally {
    await context.close();
  }
}

async function runMockedToyHostScenario(browserInstance) {
  const context = await browserInstance.newContext({
    viewport: MOBILE_VIEWPORT,
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const errors = [];
  attachFailureGates(page, errors);
  await stubToySdk(page);

  await page.addInitScript(() => {
    window.__TOY_META__ = { toy_id: 'toy_stage_lambs_test' };
    window.__toyCalls = [];
    window.__forceRankRateLimit = false;
    window.__triggerContainerChange = null;
    window.__triggerPageClose = null;

    const SUPPORTED_ABILITIES = new Set([
      'setContainerMode',
      'getContainerState',
      'onContainerChange',
      'onPageClose',
      'share',
    ]);

    const ALL_RANK_LIST = [
      { rank: 1, score: 48200, nickname: '剧场首席', scoreNote: '第14波 · 钻石大师' },
      { rank: 2, score: 31500, nickname: '爵士鼓手羊', scoreNote: '第10波 · 铂金台柱' },
      { rank: 3, score: 18600, nickname: '金喇叭戏迷', scoreNote: '第7波 · 黄金名角' },
    ];

    const WEEK_RANK_LIST = [
      { rank: 1, score: 25400, nickname: '本周头牌羊', scoreNote: '第9波 · 铂金台柱' },
      { rank: 2, score: 16200, nickname: '周榜冲锋手', scoreNote: '第6波 · 黄金名角' },
      { rank: 3, score: 9400, nickname: '周末爵士迷', scoreNote: '第5波 · 白银号手' },
    ];

    const record = (method, payload) => {
      window.__toyCalls.push({ method, payload });
    };

    window.toy = {
      async isSupport(ability) {
        record('isSupport', ability);
        return SUPPORTED_ABILITIES.has(ability);
      },
      async getCloudStorage(keys) {
        record('getCloudStorage', keys);
        return {
          stage_lambs_best: JSON.stringify({ bestScore: 8888, bestWave: 5 }),
        };
      },
      async setCloudStorage(items) {
        record('setCloudStorage', items);
      },
      async submitScore(req) {
        record('submitScore', req);
      },
      async getRankList(req) {
        record('getRankList', req);
        if (window.__forceRankRateLimit) {
          throw { type: 'http_error', code: 307044, message: '请求过于频繁' };
        }
        return req?.period === 'week' ? WEEK_RANK_LIST : ALL_RANK_LIST;
      },
      async getMyRank(req) {
        record('getMyRank', req);
        return {
          rank: 12,
          score: 8888,
          nickname: '测试玩家',
          scoreNote: '第5波 · 白银号手',
        };
      },
      async setContainerMode(opts) {
        record('setContainerMode', opts);
      },
      async getContainerState() {
        record('getContainerState', null);
        return {
          deviceType: 'mobile',
          orientation: 'portrait',
          immersive: true,
          safeArea: { top: 44, right: 0, bottom: 34, left: 0 },
        };
      },
      onContainerChange(cb) {
        record('onContainerChange', null);
        window.__triggerContainerChange = cb;
        return () => {
          if (window.__triggerContainerChange === cb) {
            window.__triggerContainerChange = null;
          }
        };
      },
      onPageClose(cb) {
        record('onPageClose', null);
        window.__triggerPageClose = cb;
        return () => {
          if (window.__triggerPageClose === cb) {
            window.__triggerPageClose = null;
          }
        };
      },
      async share(req) {
        record('share', req);
      },
    };
  });

  try {
    const seededUrl = `${BASE_URL}${BASE_URL.includes('?') ? '&' : '?'}seed=2654435761`;
    await page.goto(seededUrl, { waitUntil: 'networkidle' });
    await waitForStartOverlay(page);

    // 1. Verify cloud PB merge into game state (start screen no longer renders #start-best or English subtitle)
    await page.waitForFunction(
      () => {
        if (typeof window.render_game_to_text !== 'function') return false;
        const s = JSON.parse(window.render_game_to_text());
        return s.bestScore === 8888 && s.bestWave === 5;
      },
      null,
      { timeout: 5000 },
    );
    assert.equal(await page.locator('#start-best').count(), 0, 'Scenario B: 开幕页不应渲染 #start-best');
    assert.equal(await page.locator('.start-subtitle').count(), 0, 'Scenario B: 开幕页不应渲染英文副标题');
    assert.equal((await page.locator('#start-button').textContent())?.trim(), '开始游戏', 'Scenario B: 开始按钮文案应为 开始游戏');
    assert.equal((await page.locator('#start-rank-button').textContent())?.trim(), '剧场榜', 'Scenario B: 榜单按钮文案应为 剧场榜');

    // Verify .start-card is centered inside #game-shell with no right-edge clipping, and #start-rank-button sits inside .start-card
    const startGeom = await page.evaluate(() => {
      const shell = document.querySelector('#game-shell')?.getBoundingClientRect();
      const card = document.querySelector('.start-card')?.getBoundingClientRect();
      const rankBtn = document.querySelector('#start-rank-button')?.getBoundingClientRect();
      const insideCard = Boolean(document.querySelector('.start-card #start-rank-button'));
      return { shell, card, rankBtn, insideCard };
    });
    assert.equal(startGeom.insideCard, true, 'Scenario B: #start-rank-button 必须位于 .start-card 内部');
    assert.ok(startGeom.shell && startGeom.card && startGeom.rankBtn, 'Scenario B: 缺少开幕页几何信息');
    const leftGap = startGeom.card.left - startGeom.shell.left;
    const rightGap = startGeom.shell.right - startGeom.card.right;
    assert.ok(
      leftGap >= 4 && rightGap >= 4 && Math.abs(leftGap - rightGap) <= 3,
      `Scenario B: .start-card 应在 #game-shell 内居中且不裁切（leftGap=${leftGap.toFixed(1)}, rightGap=${rightGap.toFixed(1)}）`,
    );
    await page.waitForTimeout(260);
    await page.screenshot({ path: join(OUTPUT_DIR, '00-start-overlay-mobile.png') });

    // 2. Verify initial SafeArea CSS variables and dynamic update via onContainerChange
    await page.waitForFunction(
      () => {
        const shell = document.querySelector('#game-shell');
        return shell?.style.getPropertyValue('--toy-safe-top') === '44px'
          && shell?.style.getPropertyValue('--toy-safe-bottom') === '34px'
          && typeof window.__triggerContainerChange === 'function';
      },
      null,
      { timeout: 5000 },
    );

    await page.evaluate(() => {
      window.__triggerContainerChange({
        safeArea: { top: 52, right: 0, bottom: 28, left: 0 },
      });
    });
    const updatedSafeArea = await page.evaluate(() => {
      const shell = document.querySelector('#game-shell');
      return {
        top: shell?.style.getPropertyValue('--toy-safe-top'),
        bottom: shell?.style.getPropertyValue('--toy-safe-bottom'),
      };
    });
    assert.deepEqual(
      updatedSafeArea,
      { top: '52px', bottom: '28px' },
      'Scenario B: onContainerChange 应动态更新 --toy-safe-top 与 --toy-safe-bottom',
    );

    // 3. Leaderboard: 总榜 (3 entries + 第 12 名) -> screenshot -> 周榜 -> close
    await page.locator('#start-rank-button').click();
    await page.locator('#leaderboard-modal.is-visible').waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForFunction(
      () => document.querySelectorAll('#leaderboard-list .leaderboard-row').length === 3
        && (document.querySelector('#leaderboard-me')?.textContent ?? '').includes('第 12 名'),
      null,
      { timeout: 5000 },
    );
    const allNames = await page.locator('#leaderboard-list .leaderboard-name').allTextContents();
    assert.deepEqual(allNames, ['剧场首席', '爵士鼓手羊', '金喇叭戏迷'], 'Scenario B: 总榜应展示 3 条记录');
    assert.equal((await page.locator('#leaderboard-title').textContent())?.trim(), '剧场榜', 'Scenario B: 榜单标题应为 剧场榜');
    const myRankText = await page.locator('#leaderboard-me').textContent();
    assert.ok(myRankText?.includes('第 12 名'), `Scenario B: #leaderboard-me 应包含 "第 12 名"，实际 "${myRankText}"`);
    await page.waitForTimeout(260);
    await page.screenshot({ path: join(OUTPUT_DIR, '01-leaderboard-all.png') });

    await page.locator('#leaderboard-tab-week').click();
    await page.waitForFunction(
      () => (document.querySelector('#leaderboard-list .leaderboard-name')?.textContent ?? '') === '本周头牌羊',
      null,
      { timeout: 5000 },
    );
    const weekNames = await page.locator('#leaderboard-list .leaderboard-name').allTextContents();
    assert.deepEqual(weekNames, ['本周头牌羊', '周榜冲锋手', '周末爵士迷'], 'Scenario B: 切换周榜应展示周榜 3 条记录');

    await page.locator('#leaderboard-close').click();
    await page.waitForFunction(
      () => {
        const modal = document.querySelector('#leaderboard-modal');
        return Boolean(modal) && !modal.classList.contains('is-visible') && modal.getAttribute('aria-hidden') === 'true';
      },
      null,
      { timeout: 5000 },
    );

    // 4. Start game and tap active good bubbles -> 0 setCloudStorage and 0 submitScore calls mid-gameplay
    await page.locator('#start-button').click();
    await page.waitForFunction(
      () => JSON.parse(window.render_game_to_text()).phase === 'playing',
      null,
      { timeout: 10000 },
    );

    let state = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
    const goodSlots = state.slots.filter((s) => s.active && GOOD_KINDS.has(s.kind));
    assert.ok(goodSlots.length > 0, 'Scenario B: 开局应至少有 1 个好目标可点击');
    for (const slot of goodSlots.slice(0, 2)) {
      await page.evaluate((idx) => window.selectBubble(idx), slot.index);
    }
    state = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
    assert.ok(state.score > 0, 'Scenario B: 击破好目标后应获得正分数');

    const midGameWrites = await page.evaluate(() => ({
      setCloudStorage: window.__toyCalls.filter((c) => c.method === 'setCloudStorage').length,
      submitScore: window.__toyCalls.filter((c) => c.method === 'submitScore').length,
    }));
    assert.equal(midGameWrites.setCloudStorage, 0, 'Scenario B: 对局中不应调用 setCloudStorage');
    assert.equal(midGameWrites.submitScore, 0, 'Scenario B: 对局中不应调用 submitScore');

    // 5. Force gameover via quota drain -> 1 submitScore call with board: 1, integer score > 0, non-empty scoreNote
    while (state.phase === 'playing') {
      await page.evaluate((ms) => window.advanceTime(ms), state.waveRemainingMs + 20);
      state = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
    }
    assert.equal(state.phase, 'gameover', 'Scenario B: 耗尽爱心后应进入 gameover');
    await page.locator('#gameover-modal.is-visible').waitFor({ state: 'visible', timeout: 5000 });

    await page.waitForFunction(
      () => window.__toyCalls.filter((c) => c.method === 'submitScore').length === 1,
      null,
      { timeout: 5000 },
    );
    const submitCalls = await page.evaluate(
      () => window.__toyCalls.filter((c) => c.method === 'submitScore'),
    );
    assert.equal(submitCalls.length, 1, 'Scenario B: 结算后应精确触发 1 次 submitScore');
    const submitted = submitCalls[0].payload;
    assert.equal(submitted.board, 1, 'Scenario B: submitScore.board 应为 1');
    assert.equal(Number.isInteger(submitted.score) && submitted.score > 0, true, `Scenario B: submitScore.score 应为正整数，实际 ${submitted.score}`);
    assert.equal(submitted.score, state.score, 'Scenario B: submitScore.score 应等于结算分数');
    assert.ok(
      typeof submitted.scoreNote === 'string' && submitted.scoreNote.trim().length > 0,
      `Scenario B: submitScore.scoreNote 不应为空，实际 "${submitted.scoreNote}"`,
    );

    // 6. On #gameover-modal, #gameover-share-button IS visible; clicking invokes toy.share with path: 'index.html'
    await page.locator('#gameover-share-button.is-visible').waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(260);
    await page.screenshot({ path: join(OUTPUT_DIR, '02-gameover-toy.png') });
    await page.locator('#gameover-share-button').click();
    await page.waitForFunction(
      () => window.__toyCalls.filter((c) => c.method === 'share').length === 1,
      null,
      { timeout: 5000 },
    );
    const shareCalls = await page.evaluate(
      () => window.__toyCalls.filter((c) => c.method === 'share'),
    );
    assert.equal(shareCalls.length, 1, 'Scenario B: 点击分享按钮应触发 1 次 toy.share');
    assert.equal(shareCalls[0].payload?.path, 'index.html', 'Scenario B: toy.share.path 应为 index.html');

    // 7. Triggering onPageClose executes cleanly with 0 errors
    await page.waitForFunction(
      () => typeof window.__triggerPageClose === 'function',
      null,
      { timeout: 5000 },
    );
    await page.evaluate(() => {
      window.__triggerPageClose();
    });
    await page.waitForTimeout(100);

    // 8. Zero errors
    assert.deepEqual(errors, [], `Scenario B 不应出现页面、控制台或网络错误:\n${errors.join('\n')}`);
  } finally {
    await context.close();
  }
}
