import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CLOUD_RECORD_KEY,
  MAX_TOY_RANK_SCORE,
  RANK_BOARD_ID,
  RANK_REFRESH_COOLDOWN_MS,
  TOY_RATE_LIMIT_CODE,
  callWithRateLimitBackoff,
  clampRankScore,
  createToyBridge,
  formatScoreNote,
  isRateLimitError,
  isToyHostEnvironment,
  normalizeRankEntry,
  parseCloudRecord,
} from './toyBridge.js';

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('exports required constants', () => {
  assert.equal(CLOUD_RECORD_KEY, 'stage_lambs_best');
  assert.equal(RANK_BOARD_ID, 1);
  assert.equal(MAX_TOY_RANK_SCORE, 16777215);
  assert.equal(TOY_RATE_LIMIT_CODE, 307044);
  assert.equal(RANK_REFRESH_COOLDOWN_MS, 5000);
});

test('isToyHostEnvironment detects Toy host and rejects standalone browsers', () => {
  const standalone = {};
  standalone.self = standalone;
  standalone.top = standalone;

  assert.equal(
    isToyHostEnvironment(
      standalone,
      { userAgent: 'Mozilla/5.0 Chrome/120.0' },
      { hostname: '127.0.0.1' },
    ),
    false,
  );
  assert.equal(
    isToyHostEnvironment(
      standalone,
      { userAgent: 'Mozilla/5.0 Safari/605.1' },
      { hostname: 'evilbilibili.com' },
    ),
    false,
  );
  assert.equal(isToyHostEnvironment(null, null, null), false);

  assert.equal(
    isToyHostEnvironment(
      { self: {}, top: {} },
      { userAgent: 'Mozilla/5.0' },
      { hostname: 'localhost' },
    ),
    true,
  );

  const crossOriginIframe = { self: {} };
  Object.defineProperty(crossOriginIframe, 'top', {
    get() {
      throw new Error('Blocked a frame with origin');
    },
  });
  assert.equal(
    isToyHostEnvironment(crossOriginIframe, { userAgent: '' }, { hostname: 'localhost' }),
    true,
  );

  assert.equal(
    isToyHostEnvironment(
      { ...standalone, __TOY_META__: { slug: 'stage-lambs' } },
      { userAgent: '' },
      { hostname: 'localhost' },
    ),
    true,
  );

  assert.equal(
    isToyHostEnvironment(
      standalone,
      { userAgent: 'Mozilla/5.0 BiliApp/8.0' },
      { hostname: 'localhost' },
    ),
    true,
  );
  assert.equal(
    isToyHostEnvironment(
      standalone,
      { userAgent: 'Mozilla/5.0 BiliHarmony/1.0' },
      { hostname: 'localhost' },
    ),
    true,
  );
  assert.equal(
    isToyHostEnvironment(
      standalone,
      { userAgent: 'Mozilla/5.0' },
      { hostname: 'toy.bilibili.com' },
    ),
    true,
  );
  assert.equal(
    isToyHostEnvironment(
      standalone,
      { userAgent: 'Mozilla/5.0' },
      { hostname: 'bilibili.com' },
    ),
    true,
  );
});

test('isRateLimitError matches 307044 and ignores other errors', () => {
  assert.equal(isRateLimitError({ code: 307044 }), true);
  assert.equal(isRateLimitError({ type: 'http_error', code: 307044 }), true);
  assert.equal(isRateLimitError({ code: '307044' }), true);

  assert.equal(isRateLimitError({ code: 500 }), false);
  assert.equal(isRateLimitError(new Error('timeout')), false);
  assert.equal(isRateLimitError(null), false);
  assert.equal(isRateLimitError(undefined), false);
});

test('clampRankScore clamps integers to 0..16777215', () => {
  assert.equal(clampRankScore(-100), 0);
  assert.equal(clampRankScore(0), 0);
  assert.equal(clampRankScore(1234.9), 1234);
  assert.equal(clampRankScore(MAX_TOY_RANK_SCORE), MAX_TOY_RANK_SCORE);
  assert.equal(clampRankScore(MAX_TOY_RANK_SCORE + 9999), MAX_TOY_RANK_SCORE);
  assert.equal(clampRankScore(Number.NaN), 0);
  assert.equal(clampRankScore(Number.POSITIVE_INFINITY), 0);
  assert.equal(clampRankScore(undefined), 0);
});

test('formatScoreNote formats wave/rankLabel and truncates to 200 code points safely', () => {
  assert.equal(formatScoreNote({ wave: 7, rankLabel: '戏法宗师' }), '第7波 · 戏法宗师');
  assert.equal(formatScoreNote({ wave: 3 }), '第3波');
  assert.equal(formatScoreNote({ rankLabel: '头牌羊羊' }), '头牌羊羊');
  assert.equal(formatScoreNote({}), '');

  const longEmoji = '🐑'.repeat(250);
  const formatted = formatScoreNote({ wave: 2, rankLabel: longEmoji });
  const chars = Array.from(formatted);
  assert.equal(chars.length, 200);
  assert.equal(chars.at(-1), '🐑');
});

test('parseCloudRecord parses valid payloads and rejects malformed inputs', () => {
  assert.deepEqual(parseCloudRecord('{"bestScore":1280,"bestWave":5}'), {
    bestScore: 1280,
    bestWave: 5,
  });
  assert.deepEqual(parseCloudRecord({ bestScore: 99.8, bestWave: -2 }), {
    bestScore: 99,
    bestWave: 0,
  });
  assert.deepEqual(parseCloudRecord('{"bestScore":420}'), {
    bestScore: 420,
    bestWave: 0,
  });
  assert.equal(parseCloudRecord(null), null);
  assert.equal(parseCloudRecord(''), null);
  assert.equal(parseCloudRecord('{broken json'), null);
  assert.equal(parseCloudRecord('{}'), null);
  assert.equal(parseCloudRecord('[]'), null);
});

test('normalizeRankEntry normalizes standard, alias, and missing fields', () => {
  assert.deepEqual(
    normalizeRankEntry(
      {
        rank: 2,
        score: 8800,
        nickname: '剧场小羊',
        avatar: 'https://example.com/a.png',
        scoreNote: '第8波 · 头牌',
        isSelf: true,
      },
      0,
    ),
    {
      rank: 2,
      score: 8800,
      nickname: '剧场小羊',
      avatar: 'https://example.com/a.png',
      scoreNote: '第8波 · 头牌',
      isSelf: true,
    },
  );

  assert.deepEqual(
    normalizeRankEntry(
      {
        score: MAX_TOY_RANK_SCORE + 50,
        uname: '观众甲',
        face: 'https://example.com/b.png',
        is_self: 1,
      },
      3,
    ),
    {
      rank: 4,
      score: MAX_TOY_RANK_SCORE,
      nickname: '观众甲',
      avatar: 'https://example.com/b.png',
      scoreNote: '',
      isSelf: true,
    },
  );

  assert.deepEqual(normalizeRankEntry(null, 5), {
    rank: 6,
    score: 0,
    nickname: '匿名观众',
    avatar: '',
    scoreNote: '',
    isSelf: false,
  });
});

test('callWithRateLimitBackoff retries 307044 with exponential backoff and stops immediately on other errors', async () => {
  const sleeps = [];
  const sleep = async (ms) => {
    sleeps.push(ms);
  };

  let attempts = 0;
  const recovered = await callWithRateLimitBackoff(
    async () => {
      attempts += 1;
      if (attempts < 3) {
        throw { type: 'http_error', code: TOY_RATE_LIMIT_CODE };
      }
      return 'ok-value';
    },
    { maxRetries: 2, baseDelayMs: 1500, sleep },
  );

  assert.deepEqual(recovered, { ok: true, value: 'ok-value' });
  assert.deepEqual(sleeps, [1500, 3000]);

  const exhaustedSleeps = [];
  const exhausted = await callWithRateLimitBackoff(
    async () => {
      throw { code: TOY_RATE_LIMIT_CODE };
    },
    { maxRetries: 2, baseDelayMs: 100, sleep: async (ms) => exhaustedSleeps.push(ms) },
  );
  assert.equal(exhausted.ok, false);
  assert.equal(exhausted.rateLimited, true);
  assert.deepEqual(exhaustedSleeps, [100, 200]);

  const nonRateLimitSleeps = [];
  let nonRateAttempts = 0;
  const otherErr = await callWithRateLimitBackoff(
    async () => {
      nonRateAttempts += 1;
      throw { type: 'not_logged_in', message: 'login required' };
    },
    { maxRetries: 2, baseDelayMs: 100, sleep: async (ms) => nonRateLimitSleeps.push(ms) },
  );
  assert.equal(otherErr.ok, false);
  assert.equal(otherErr.rateLimited, false);
  assert.equal(otherErr.reason, 'not_logged_in');
  assert.equal(nonRateAttempts, 1);
  assert.deepEqual(nonRateLimitSleeps, []);
});

test('non-Toy host degrades immediately without calling any SDK RPC method', async () => {
  let called = 0;
  const failIfCalled = () => {
    called += 1;
    throw new Error('SDK RPC must not be called outside Toy host');
  };

  const bridge = createToyBridge({
    isHost: false,
    toy: {
      getCloudStorage: failIfCalled,
      setCloudStorage: failIfCalled,
      submitScore: failIfCalled,
      getRankList: failIfCalled,
      getMyRank: failIfCalled,
      isSupport: failIfCalled,
      setContainerMode: failIfCalled,
      getContainerState: failIfCalled,
      onContainerChange: failIfCalled,
      onPageClose: failIfCalled,
      share: failIfCalled,
    },
  });

  assert.equal(bridge.isAvailable(), false);
  assert.equal(await bridge.loadCloudRecord(), null);
  assert.deepEqual(await bridge.saveCloudRecord({ bestScore: 500, bestWave: 2 }), {
    ok: false,
    skipped: true,
  });
  assert.deepEqual(await bridge.submitScore({ score: 500, wave: 2, rankLabel: 'A' }), {
    ok: false,
    skipped: true,
  });
  assert.deepEqual(await bridge.getLeaderboard({ period: 'all' }), {
    ok: false,
    status: 'unavailable',
    list: [],
    myRank: null,
    fromCache: false,
  });
  const cleanupContainer = await bridge.initContainer({ onSafeAreaChange: failIfCalled });
  cleanupContainer();
  const cleanupClose = await bridge.onPageClose(() => {});
  cleanupClose();
  assert.equal(await bridge.checkShareSupport(), false);
  assert.deepEqual(await bridge.shareResult({ score: 500, wave: 2 }), {
    ok: false,
    skipped: true,
  });
  assert.equal(called, 0);
});

test('cloud storage loads baseline, deduplicates monotonically, and coalesces concurrent writes', async () => {
  const writes = [];
  let inFlight = 0;
  let maxConcurrent = 0;
  const firstWrite = createDeferred();
  const secondWrite = createDeferred();

  const toy = {
    async getCloudStorage(keys) {
      assert.deepEqual(keys, [CLOUD_RECORD_KEY]);
      return { [CLOUD_RECORD_KEY]: JSON.stringify({ bestScore: 1000, bestWave: 4 }) };
    },
    async setCloudStorage(payload) {
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      writes.push(JSON.parse(payload[CLOUD_RECORD_KEY]));
      try {
        if (writes.length === 1) {
          await firstWrite.promise;
        } else {
          await secondWrite.promise;
        }
      } finally {
        inFlight -= 1;
      }
    },
  };

  const bridge = createToyBridge({ isHost: true, toy, sleep: async () => {} });

  const loaded = await bridge.loadCloudRecord();
  assert.deepEqual(loaded, { bestScore: 1000, bestWave: 4 });

  // Unchanged or lower record is skipped
  assert.deepEqual(await bridge.saveCloudRecord({ bestScore: 1000, bestWave: 4 }), {
    ok: true,
    skipped: true,
  });
  assert.deepEqual(await bridge.saveCloudRecord({ bestScore: 900, bestWave: 3 }), {
    ok: true,
    skipped: true,
  });
  assert.equal(writes.length, 0);

  // Concurrent writes: #1 starts immediately, #2 and #3 coalesce into a single trailing write
  const p1 = bridge.saveCloudRecord({ bestScore: 1500, bestWave: 4 });
  const p2 = bridge.saveCloudRecord({ bestScore: 1800, bestWave: 5 });
  const p3 = bridge.saveCloudRecord({ bestScore: 1700, bestWave: 7 });

  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0], { bestScore: 1500, bestWave: 4 });

  firstWrite.resolve();
  assert.deepEqual(await p1, { ok: true });

  // Flush #2 carries the monotonic max of #2 and #3: score 1800, wave 7
  secondWrite.resolve();
  const [r2, r3] = await Promise.all([p2, p3]);
  assert.deepEqual(r2, { ok: true });
  assert.deepEqual(r3, { ok: true });

  assert.equal(maxConcurrent, 1);
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[1], { bestScore: 1800, bestWave: 7 });

  // Already synced baseline skips further redundant saves
  assert.deepEqual(await bridge.saveCloudRecord({ bestScore: 1800, bestWave: 7 }), {
    ok: true,
    skipped: true,
  });
  assert.equal(writes.length, 2);
});

test('submitScore clamps score, deduplicates non-improving scores, and retries 307044', async () => {
  const submissions = [];
  const sleeps = [];
  let shouldRateLimitOnce = true;

  const toy = {
    async submitScore(params) {
      submissions.push(params);
      if (shouldRateLimitOnce) {
        shouldRateLimitOnce = false;
        throw { code: TOY_RATE_LIMIT_CODE };
      }
    },
  };

  const bridge = createToyBridge({
    isHost: true,
    toy,
    backoffBaseMs: 250,
    sleep: async (ms) => sleeps.push(ms),
  });

  // Zero / negative scores are skipped
  assert.deepEqual(await bridge.submitScore({ score: 0, wave: 1 }), { ok: true, skipped: true });
  assert.equal(submissions.length, 0);

  // Submits with backoff recovery
  const first = await bridge.submitScore({ score: 2450.7, wave: 6, rankLabel: '明星羊' });
  assert.deepEqual(first, { ok: true, score: 2450, scoreNote: '第6波 · 明星羊' });
  assert.deepEqual(sleeps, [250]);
  assert.equal(submissions.length, 2);
  assert.deepEqual(submissions[0], {
    board: RANK_BOARD_ID,
    score: 2450,
    scoreNote: '第6波 · 明星羊',
  });

  // Equal or lower score is skipped
  assert.deepEqual(await bridge.submitScore({ score: 2450, wave: 6 }), { ok: true, skipped: true });
  assert.deepEqual(await bridge.submitScore({ score: 1200, wave: 3 }), { ok: true, skipped: true });
  assert.equal(submissions.length, 2);

  // Overflow score is clamped to MAX_TOY_RANK_SCORE
  const capped = await bridge.submitScore({ score: 99999999, wave: 20 });
  assert.deepEqual(capped, { ok: true, score: MAX_TOY_RANK_SCORE, scoreNote: '第20波' });
  assert.equal(submissions.at(-1).score, MAX_TOY_RANK_SCORE);
});

test('getLeaderboard fetches sequentially, caches per period, enforces refresh cooldown, and degrades myRank gracefully', async () => {
  let currentTime = 10000;
  const callOrder = [];
  let myRankBehavior = 'ok';

  const toy = {
    async getRankList({ board, period, limit, withScoreNote }) {
      assert.equal(board, RANK_BOARD_ID);
      assert.equal(limit, 20);
      assert.equal(withScoreNote, true);
      callOrder.push(`list:${period}:start`);
      await Promise.resolve();
      callOrder.push(`list:${period}:end`);
      return [
        { rank: 1, score: 5000, uname: '头牌羊', face: 'https://img/1.png', scoreNote: '第10波' },
      ];
    },
    async getMyRank({ board, period, withScoreNote }) {
      assert.equal(board, RANK_BOARD_ID);
      assert.equal(withScoreNote, true);
      callOrder.push(`my:${period}`);
      if (myRankBehavior === 'not_logged_in') {
        throw { type: 'not_logged_in', message: 'not logged in' };
      }
      return { rank: 9, score: 1200, nickname: '我', scoreNote: '第4波' };
    },
  };

  const bridge = createToyBridge({
    isHost: true,
    toy,
    now: () => currentTime,
    sleep: async () => {},
  });

  // First fetch for 'all': strictly sequential (list ends before myRank starts)
  const first = await bridge.getLeaderboard({ period: 'all' });
  assert.equal(first.ok, true);
  assert.equal(first.status, 'ready');
  assert.equal(first.fromCache, false);
  assert.equal(first.list.length, 1);
  assert.equal(first.list[0].nickname, '头牌羊');
  assert.equal(first.myRank.rank, 9);
  assert.equal(first.myRank.isSelf, true);
  assert.deepEqual(callOrder, ['list:all:start', 'list:all:end', 'my:all']);

  // Second non-forced call uses cache
  const cached = await bridge.getLeaderboard({ period: 'all' });
  assert.equal(cached.fromCache, true);
  assert.equal(callOrder.length, 3);

  // Forced refresh within cooldown returns cache + remaining cooldown ms
  currentTime += 2000;
  const throttled = await bridge.getLeaderboard({ period: 'all', forceRefresh: true });
  assert.equal(throttled.ok, true);
  assert.equal(throttled.fromCache, true);
  assert.equal(throttled.cooldownRemainingMs, RANK_REFRESH_COOLDOWN_MS - 2000);
  assert.equal(callOrder.length, 3);

  // Separate period ('week') is cached independently and tolerates not_logged_in myRank
  myRankBehavior = 'not_logged_in';
  const week = await bridge.getLeaderboard({ period: 'week' });
  assert.equal(week.ok, true);
  assert.equal(week.status, 'ready');
  assert.equal(week.fromCache, false);
  assert.equal(week.list.length, 1);
  assert.equal(week.myRank, null);

  // Forced refresh after cooldown expires hits SDK again
  currentTime += RANK_REFRESH_COOLDOWN_MS;
  const refreshed = await bridge.getLeaderboard({ period: 'all', forceRefresh: true });
  assert.equal(refreshed.ok, true);
  assert.equal(refreshed.fromCache, false);
  assert.equal(refreshed.myRank, null);
});

test('getLeaderboard reports rate_limited when getRankList exhausts 307044 retries', async () => {
  const sleeps = [];
  const bridge = createToyBridge({
    isHost: true,
    backoffBaseMs: 50,
    maxRetries: 1,
    sleep: async (ms) => sleeps.push(ms),
    toy: {
      async getRankList() {
        throw { type: 'http_error', code: TOY_RATE_LIMIT_CODE };
      },
    },
  });

  const res = await bridge.getLeaderboard({ period: 'all' });
  assert.deepEqual(res, {
    ok: false,
    status: 'rate_limited',
    list: [],
    myRank: null,
    fromCache: false,
  });
  assert.deepEqual(sleeps, [50]);
});

test('initContainer, onPageClose, checkShareSupport, and shareResult respect capability checks and cleanup', async () => {
  const modeCalls = [];
  const safeAreas = [];
  const shareCalls = [];
  const isSupportCalls = [];
  let containerListener = null;
  let containerUnsubscribed = false;
  let pageCloseListener = null;
  let pageCloseUnsubscribed = false;

  const toy = {
    async isSupport(ability) {
      isSupportCalls.push(ability);
      return true;
    },
    async setContainerMode(opts) {
      modeCalls.push(opts);
    },
    async getContainerState() {
      return {
        orientation: 'portrait',
        immersive: true,
        safeArea: { top: 44, right: 0, bottom: 34, left: 0 },
      };
    },
    onContainerChange(cb) {
      containerListener = cb;
      return () => {
        containerUnsubscribed = true;
      };
    },
    onPageClose(cb) {
      pageCloseListener = cb;
      return () => {
        pageCloseUnsubscribed = true;
      };
    },
    async share(payload) {
      shareCalls.push(payload);
    },
  };

  const bridge = createToyBridge({ isHost: true, toy });

  const cleanupContainer = await bridge.initContainer({
    onSafeAreaChange: (sa) => safeAreas.push(sa),
  });

  assert.deepEqual(modeCalls, [{ orientation: 'portrait', immersive: true }]);
  assert.deepEqual(safeAreas, [{ top: 44, right: 0, bottom: 34, left: 0 }]);

  containerListener({ safeArea: { top: 48, right: 0, bottom: 20, left: 0 } });
  assert.equal(safeAreas.length, 2);
  assert.deepEqual(safeAreas[1], { top: 48, right: 0, bottom: 20, left: 0 });

  cleanupContainer();
  assert.equal(containerUnsubscribed, true);
  containerListener({ safeArea: { top: 99, right: 0, bottom: 0, left: 0 } });
  assert.equal(safeAreas.length, 2);

  let closed = false;
  const cleanupClose = await bridge.onPageClose(() => {
    closed = true;
  });
  pageCloseListener();
  assert.equal(closed, true);
  cleanupClose();
  assert.equal(pageCloseUnsubscribed, true);

  // Share support is cached after first check
  assert.equal(await bridge.checkShareSupport(), true);
  assert.equal(await bridge.checkShareSupport(), true);
  assert.equal(isSupportCalls.filter((a) => a === 'share').length, 1);

  const shareRes = await bridge.shareResult({ score: 3600, wave: 8, rankLabel: '戏法明星' });
  assert.deepEqual(shareRes, { ok: true });
  assert.equal(shareCalls.length, 1);
  assert.equal(shareCalls[0].path, 'index.html');
  assert.match(shareCalls[0].title, /3600/);
  assert.match(shareCalls[0].desc, /第8波/);
});

test('getLeaderboard returns preview status when rank list fails on /toy/preview/ path', async () => {
  const bridge = createToyBridge({
    isHost: true,
    loc: { pathname: '/toy/preview/author_demo/index.html', hostname: 'www.bilibilitoy.com' },
    toy: {
      async getRankList() {
        throw { type: 'http_error', code: 307058, message: 'not found' };
      },
    },
  });

  const res = await bridge.getLeaderboard({ period: 'all' });
  assert.equal(res.ok, false);
  assert.equal(res.status, 'preview');
});
