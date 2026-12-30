export const CLOUD_RECORD_KEY = 'stage_lambs_best';
export const RANK_BOARD_ID = 1;
export const MAX_TOY_RANK_SCORE = 16777215;
export const TOY_RATE_LIMIT_CODE = 307044;
export const RANK_REFRESH_COOLDOWN_MS = 5000;

const MAX_SCORE_NOTE_LENGTH = 200;
const VALID_PERIODS = new Set(['all', 'week', 'month', 'day']);
const BILI_UA_PATTERN = /BiliApp|BiliHarmony/i;
const BILI_HOST_PATTERN = /(^|\.)bilibili\.com$/i;
const TOY_PREVIEW_PATH_PATTERN = /^\/toy\/preview(?:\/|$)/;

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function truncateCodePoints(text, maxLength) {
  const chars = Array.from(String(text));
  if (chars.length <= maxLength) return chars.join('');
  return chars.slice(0, maxLength).join('');
}

function toNonNegativeInt(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return Math.floor(numeric);
}

function extractSafeArea(state) {
  const sa = state?.safeArea;
  if (!sa || typeof sa !== 'object') return null;
  return {
    top: Math.max(0, Number(sa.top) || 0),
    right: Math.max(0, Number(sa.right) || 0),
    bottom: Math.max(0, Number(sa.bottom) || 0),
    left: Math.max(0, Number(sa.left) || 0),
  };
}

export function isToyHostEnvironment(
  win = globalThis.window,
  nav = win?.navigator ?? globalThis.navigator,
  loc = win?.location ?? globalThis.location,
) {
  if (!win || typeof win !== 'object') return false;

  if (win.__TOY_META__) return true;

  try {
    if (win.self !== win.top) return true;
  } catch {
    return true;
  }

  const ua = typeof nav?.userAgent === 'string' ? nav.userAgent : '';
  if (BILI_UA_PATTERN.test(ua)) return true;

  const hostname = typeof loc?.hostname === 'string' ? loc.hostname : '';
  if (BILI_HOST_PATTERN.test(hostname)) return true;

  return false;
}

export function isToyPreviewEnvironment(
  loc = globalThis.window?.location ?? globalThis.location,
) {
  const pathname = typeof loc?.pathname === 'string' ? loc.pathname : '';
  return TOY_PREVIEW_PATH_PATTERN.test(pathname);
}

export function isRateLimitError(error) {
  if (!error || typeof error !== 'object') return false;
  return Number(error.code) === TOY_RATE_LIMIT_CODE;
}

export function clampRankScore(score) {
  const numeric = Number(score);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return Math.min(MAX_TOY_RANK_SCORE, Math.floor(numeric));
}

export function formatScoreNote({ wave, rankLabel } = {}) {
  const safeWave = toNonNegativeInt(wave);
  const label = typeof rankLabel === 'string' ? rankLabel.trim() : '';

  let note = '';
  if (safeWave > 0 && label) {
    note = `第${safeWave}波 · ${label}`;
  } else if (safeWave > 0) {
    note = `第${safeWave}波`;
  } else if (label) {
    note = label;
  }

  return truncateCodePoints(note, MAX_SCORE_NOTE_LENGTH);
}

export function parseCloudRecord(raw) {
  if (raw == null || raw === '') return null;

  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const hasScore = parsed.bestScore !== undefined && Number.isFinite(Number(parsed.bestScore));
  const hasWave = parsed.bestWave !== undefined && Number.isFinite(Number(parsed.bestWave));
  if (!hasScore && !hasWave) return null;

  return {
    bestScore: hasScore ? toNonNegativeInt(parsed.bestScore) : 0,
    bestWave: hasWave ? toNonNegativeInt(parsed.bestWave) : 0,
  };
}

export function normalizeRankEntry(raw, index = 0) {
  const fallbackRank = Math.max(1, toNonNegativeInt(index) + 1);
  if (!raw || typeof raw !== 'object') {
    return {
      rank: fallbackRank,
      score: 0,
      nickname: '匿名观众',
      avatar: '',
      scoreNote: '',
      isSelf: false,
    };
  }

  const rawRank = Number(raw.rank);
  const rank = Number.isFinite(rawRank) && rawRank > 0 ? Math.floor(rawRank) : fallbackRank;
  const rawName = raw.nickname ?? raw.uname;
  const nickname = typeof rawName === 'string' && rawName.trim() ? rawName.trim() : '匿名观众';
  const rawAvatar = raw.avatar ?? raw.face;
  const avatar = typeof rawAvatar === 'string' ? rawAvatar : '';
  const scoreNote = typeof raw.scoreNote === 'string' ? raw.scoreNote : '';
  const isSelf = Boolean(raw.isSelf || raw.is_self || raw.self);

  return {
    rank,
    score: clampRankScore(raw.score),
    nickname,
    avatar,
    scoreNote,
    isSelf,
  };
}

export async function callWithRateLimitBackoff(
  fn,
  { maxRetries = 2, baseDelayMs = 1500, sleep = defaultSleep } = {},
) {
  const attemptCall = async (attempt) => {
    try {
      const value = await fn();
      return { ok: true, value };
    } catch (error) {
      if (isRateLimitError(error)) {
        if (attempt < maxRetries) {
          const delayMs = baseDelayMs * (2 ** attempt);
          await sleep(delayMs);
          return attemptCall(attempt + 1);
        }
        return { ok: false, rateLimited: true, reason: 'rate_limited', error };
      }
      const reason = error?.type || error?.message || 'error';
      return { ok: false, rateLimited: false, reason, error };
    }
  };

  return attemptCall(0);
}

export function createToyBridge(options = {}) {
  const {
    toy = globalThis.window?.toy ?? null,
    isHost,
    win,
    nav,
    loc,
    sleep = defaultSleep,
    now = () => Date.now(),
    backoffBaseMs = 1500,
    maxRetries = 2,
  } = options;

  const backoffOptions = { maxRetries, baseDelayMs: backoffBaseMs, sleep };

  const resolveHost = () => {
    if (typeof isHost === 'boolean') return isHost;
    if (typeof isHost === 'function') return Boolean(isHost());
    return isToyHostEnvironment(win, nav, loc);
  };

  const isAvailable = () => Boolean(resolveHost() && toy && typeof toy === 'object');

  let lastSyncedBestScore = 0;
  let lastSyncedBestWave = 0;
  let cloudSaveInFlight = false;
  let inFlightRecord = null;
  let pendingRecord = null;
  let pendingResolvers = [];

  let lastSubmittedScore = 0;
  const leaderboardCache = new Map();
  let cachedShareSupport = null;

  const safeIsSupport = async (ability) => {
    if (!isAvailable() || typeof toy.isSupport !== 'function') return false;
    try {
      return Boolean(await toy.isSupport(ability));
    } catch {
      return false;
    }
  };

  const loadCloudRecord = async () => {
    if (!isAvailable() || typeof toy.getCloudStorage !== 'function') return null;

    const result = await callWithRateLimitBackoff(
      () => toy.getCloudStorage([CLOUD_RECORD_KEY]),
      backoffOptions,
    );
    if (!result.ok) return null;

    const parsed = parseCloudRecord(result.value?.[CLOUD_RECORD_KEY]);
    if (parsed) {
      lastSyncedBestScore = Math.max(lastSyncedBestScore, parsed.bestScore);
      lastSyncedBestWave = Math.max(lastSyncedBestWave, parsed.bestWave);
    }
    return parsed;
  };

  const flushCloudRecord = async (record) => {
    cloudSaveInFlight = true;
    inFlightRecord = record;

    const payload = { [CLOUD_RECORD_KEY]: JSON.stringify(record) };
    const result = await callWithRateLimitBackoff(
      () => toy.setCloudStorage(payload),
      backoffOptions,
    );

    if (result.ok) {
      lastSyncedBestScore = Math.max(lastSyncedBestScore, record.bestScore);
      lastSyncedBestWave = Math.max(lastSyncedBestWave, record.bestWave);
    }

    inFlightRecord = null;

    const outcome = result.ok
      ? { ok: true }
      : { ok: false, rateLimited: Boolean(result.rateLimited), error: result.error };

    if (pendingRecord) {
      const next = pendingRecord;
      const resolvers = pendingResolvers;
      pendingRecord = null;
      pendingResolvers = [];

      if (next.bestScore <= lastSyncedBestScore && next.bestWave <= lastSyncedBestWave) {
        cloudSaveInFlight = false;
        resolvers.forEach((resolve) => resolve({ ok: true, skipped: true }));
      } else {
        flushCloudRecord(next).then((nextOutcome) => {
          resolvers.forEach((resolve) => resolve(nextOutcome));
        });
      }
    } else {
      cloudSaveInFlight = false;
    }

    return outcome;
  };

  const saveCloudRecord = async ({ bestScore = 0, bestWave = 0 } = {}) => {
    if (!isAvailable() || typeof toy.setCloudStorage !== 'function') {
      return { ok: false, skipped: true };
    }

    const nextScore = toNonNegativeInt(bestScore);
    const nextWave = toNonNegativeInt(bestWave);

    if (nextScore <= lastSyncedBestScore && nextWave <= lastSyncedBestWave) {
      return { ok: true, skipped: true };
    }

    const candidate = {
      bestScore: Math.max(lastSyncedBestScore, nextScore),
      bestWave: Math.max(lastSyncedBestWave, nextWave),
    };

    if (cloudSaveInFlight) {
      const baselineScore = Math.max(inFlightRecord?.bestScore ?? 0, pendingRecord?.bestScore ?? 0);
      const baselineWave = Math.max(inFlightRecord?.bestWave ?? 0, pendingRecord?.bestWave ?? 0);
      if (candidate.bestScore <= baselineScore && candidate.bestWave <= baselineWave) {
        return { ok: true, skipped: true };
      }

      pendingRecord = {
        bestScore: Math.max(pendingRecord?.bestScore ?? 0, candidate.bestScore),
        bestWave: Math.max(pendingRecord?.bestWave ?? 0, candidate.bestWave),
      };

      return new Promise((resolve) => {
        pendingResolvers.push(resolve);
      });
    }

    return flushCloudRecord(candidate);
  };

  const submitScore = async ({ score = 0, wave, rankLabel } = {}) => {
    if (!isAvailable() || typeof toy.submitScore !== 'function') {
      return { ok: false, skipped: true };
    }

    const clampedScore = clampRankScore(score);
    if (clampedScore <= 0 || clampedScore <= lastSubmittedScore) {
      return { ok: true, skipped: true };
    }

    const scoreNote = formatScoreNote({ wave, rankLabel });
    const result = await callWithRateLimitBackoff(
      () => toy.submitScore({ board: RANK_BOARD_ID, score: clampedScore, scoreNote }),
      backoffOptions,
    );

    if (result.ok) {
      lastSubmittedScore = Math.max(lastSubmittedScore, clampedScore);
      return { ok: true, score: clampedScore, scoreNote };
    }

    return { ok: false, rateLimited: Boolean(result.rateLimited), error: result.error };
  };

  const getLeaderboard = async ({ period = 'all', forceRefresh = false } = {}) => {
    const safePeriod = VALID_PERIODS.has(period) ? period : 'all';

    if (!isAvailable() || typeof toy.getRankList !== 'function') {
      return {
        ok: false,
        status: 'unavailable',
        list: [],
        myRank: null,
        fromCache: false,
      };
    }

    const cached = leaderboardCache.get(safePeriod);
    if (cached) {
      if (!forceRefresh) {
        return {
          ok: true,
          status: 'ready',
          list: cached.list,
          myRank: cached.myRank,
          fromCache: true,
        };
      }

      const elapsed = now() - cached.fetchedAt;
      if (elapsed < RANK_REFRESH_COOLDOWN_MS) {
        return {
          ok: true,
          status: 'ready',
          list: cached.list,
          myRank: cached.myRank,
          fromCache: true,
          cooldownRemainingMs: Math.max(0, RANK_REFRESH_COOLDOWN_MS - elapsed),
        };
      }
    }

    const listResult = await callWithRateLimitBackoff(
      () => toy.getRankList({
        board: RANK_BOARD_ID,
        period: safePeriod,
        limit: 20,
        withScoreNote: true,
      }),
      backoffOptions,
    );

    if (!listResult.ok) {
      const status = listResult.rateLimited
        ? 'rate_limited'
        : isToyPreviewEnvironment(loc ?? win?.location)
          ? 'preview'
          : 'error';
      return {
        ok: false,
        status,
        list: cached?.list ?? [],
        myRank: cached?.myRank ?? null,
        fromCache: false,
      };
    }

    const rawItems = Array.isArray(listResult.value)
      ? listResult.value
      : (Array.isArray(listResult.value?.list) ? listResult.value.list : []);
    const list = rawItems.map((item, idx) => normalizeRankEntry(item, idx));

    let myRank = null;
    if (typeof toy.getMyRank === 'function') {
      const myResult = await callWithRateLimitBackoff(
        () => toy.getMyRank({
          board: RANK_BOARD_ID,
          period: safePeriod,
          withScoreNote: true,
        }),
        backoffOptions,
      );

      if (myResult.ok && myResult.value && typeof myResult.value === 'object') {
        const rawMyRank = Number(myResult.value.rank);
        if (Number.isFinite(rawMyRank) && rawMyRank > 0) {
          myRank = {
            ...normalizeRankEntry(myResult.value, rawMyRank - 1),
            isSelf: true,
          };
        }
      }
    }

    leaderboardCache.set(safePeriod, { list, myRank, fetchedAt: now() });

    return {
      ok: true,
      status: 'ready',
      list,
      myRank,
      fromCache: false,
    };
  };

  const initContainer = async ({ onSafeAreaChange } = {}) => {
    if (!isAvailable()) return () => {};

    let disposed = false;
    let unsubscribe = null;

    if (typeof toy.setContainerMode === 'function' && await safeIsSupport('setContainerMode')) {
      try {
        await toy.setContainerMode({ orientation: 'portrait', immersive: true });
      } catch {
        // Container mode failure should not block gameplay
      }
    }

    if (!disposed && typeof toy.getContainerState === 'function' && await safeIsSupport('getContainerState')) {
      try {
        const state = await toy.getContainerState();
        const safeArea = extractSafeArea(state);
        if (!disposed && safeArea && typeof onSafeAreaChange === 'function') {
          onSafeAreaChange(safeArea, state);
        }
      } catch {
        // Ignore initial safe-area read failure
      }
    }

    if (!disposed && typeof toy.onContainerChange === 'function' && await safeIsSupport('onContainerChange')) {
      try {
        const unsub = toy.onContainerChange((state) => {
          if (disposed) return;
          const safeArea = extractSafeArea(state);
          if (safeArea && typeof onSafeAreaChange === 'function') {
            onSafeAreaChange(safeArea, state);
          }
        });
        if (typeof unsub === 'function') {
          unsubscribe = unsub;
        }
      } catch {
        // Ignore container change listener failure
      }
    }

    return () => {
      disposed = true;
      if (typeof unsubscribe === 'function') {
        try {
          unsubscribe();
        } catch {
          // Ignore unsubscribe errors
        }
        unsubscribe = null;
      }
    };
  };

  const onPageClose = async (handler) => {
    if (!isAvailable() || typeof handler !== 'function' || typeof toy.onPageClose !== 'function') {
      return () => {};
    }
    if (!(await safeIsSupport('onPageClose'))) {
      return () => {};
    }
    try {
      const unsub = toy.onPageClose(handler);
      return typeof unsub === 'function' ? unsub : () => {};
    } catch {
      return () => {};
    }
  };

  const checkShareSupport = async () => {
    if (!isAvailable() || typeof toy.share !== 'function') return false;
    if (cachedShareSupport !== null) return cachedShareSupport;
    cachedShareSupport = await safeIsSupport('share');
    return cachedShareSupport;
  };

  const shareResult = async ({ score = 0, wave = 1, rankLabel = '' } = {}) => {
    if (!(await checkShareSupport())) {
      return { ok: false, skipped: true };
    }

    const safeScore = clampRankScore(score);
    const safeWave = Math.max(1, toNonNegativeInt(wave));
    const label = typeof rankLabel === 'string' ? rankLabel.trim() : '';
    const title = label ? `戏羊羊 · ${safeScore}分 (${label})` : `戏羊羊 · ${safeScore}分`;
    const desc = `我在《戏羊羊》闯到第${safeWave}波，拿下${safeScore}分！来挑战戏羊羊戏法箱吧！`;

    try {
      await toy.share({ path: 'index.html', title, desc });
      return { ok: true };
    } catch (error) {
      return { ok: false, error };
    }
  };

  return {
    isAvailable,
    loadCloudRecord,
    saveCloudRecord,
    submitScore,
    getLeaderboard,
    initContainer,
    onPageClose,
    checkShareSupport,
    shareResult,
  };
}
