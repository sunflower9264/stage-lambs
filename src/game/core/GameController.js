import { GameSession } from './GameSession.js';

export const STATE_TICK_MS = 100;
export const BEST_SCORE_KEY = 'stage-lambs-best';

const VIBRATION_PATTERNS = {
  pop: 8,
  'quick-pop': 10,
  'armor-break': [10, 8],
  'skill-freeze': [10, 12],
  'skill-vortex': [12, 8, 18],
  'skill-magnet': [10, 8, 14],
  'skill-rush': [16, 10, 20],
  'skill-guard': [12, 10, 18],
  'skill-cannon': [14, 8, 18],
  'shield-block': [14, 8, 12],
  'wave-up': [16, 12, 24],
};

function nonNegInt(value) {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function readStoredRecords() {
  try {
    const raw = globalThis.localStorage?.getItem(BEST_SCORE_KEY);
    if (!raw) return { bestScore: 0, bestWave: 0 };
    const parsed = JSON.parse(raw);
    if (typeof parsed === 'number') {
      return { bestScore: nonNegInt(parsed), bestWave: 0 };
    }
    if (parsed && typeof parsed === 'object') {
      return {
        bestScore: nonNegInt(parsed.bestScore),
        bestWave: nonNegInt(parsed.bestWave),
      };
    }
  } catch {
  }
  return { bestScore: 0, bestWave: 0 };
}

function writeStoredRecords(bestScore, bestWave) {
  try {
    globalThis.localStorage?.setItem(
      BEST_SCORE_KEY,
      JSON.stringify({ bestScore, bestWave }),
    );
  } catch {
  }
}

export class GameController {
  listeners = new Set();
  pendingTimeMs = 0;
  bestScore = 0;
  bestWave = 0;
  runBaselineBestScore = 0;
  isNewBest = false;
  recordsDirty = false;
  cachedMatchMediaFn = null;
  reducedMotionQuery = null;

  constructor(random, options = {}) {
    this.session = new GameSession(random);
    this.onRecordsPersist = typeof options?.onRecordsPersist === 'function'
      ? options.onRecordsPersist
      : null;
    const stored = readStoredRecords();
    this.bestScore = stored.bestScore;
    this.bestWave = stored.bestWave;
    this.runBaselineBestScore = stored.bestScore;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    listener({ snapshot: this.getSnapshot(), effect: 'none' });
    return () => this.listeners.delete(listener);
  }

  start() {
    this.flushStoredRecords();
    this.pendingTimeMs = 0;
    this.runBaselineBestScore = this.bestScore;
    this.isNewBest = false;
    this.commit(this.session.start());
  }

  restart() {
    this.start();
  }

  select(index) {
    const prevPhase = this.session.phase;
    const update = this.session.select(index);
    if (
      update.effect !== 'none'
      && (
        this.session.phase !== prevPhase
        || update.snapshot.lastSkillTriggered !== null
        || update.snapshot.lastWaveCleared !== null
      )
    ) {
      this.pendingTimeMs = 0;
    }
    this.commit(update);
  }

  tick(milliseconds, flush = false) {
    const delta = Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : 0;
    const nextExpiry = this.session.getNextTimerRemainingMs();
    if (!Number.isFinite(nextExpiry)) {
      this.pendingTimeMs = 0;
      if (flush) this.commit(this.session.advanceTime(delta));
      return;
    }
    this.pendingTimeMs += delta;
    const timerExpiring = this.pendingTimeMs >= nextExpiry;
    if (!flush && this.pendingTimeMs < STATE_TICK_MS && !timerExpiring) return;
    const elapsed = this.pendingTimeMs;
    this.pendingTimeMs = 0;
    this.commit(this.session.advanceTime(elapsed));
  }

  flushStoredRecords() {
    if (!this.recordsDirty) return;
    writeStoredRecords(this.bestScore, this.bestWave);
    this.recordsDirty = false;
    try {
      this.onRecordsPersist?.({ bestScore: this.bestScore, bestWave: this.bestWave });
    } catch {
    }
  }

  mergeExternalRecords({ bestScore = 0, bestWave = 0 } = {}) {
    const nextBestScore = Math.max(this.bestScore, nonNegInt(bestScore));
    const nextBestWave = Math.max(this.bestWave, nonNegInt(bestWave));
    if (nextBestScore === this.bestScore && nextBestWave === this.bestWave) return false;
    this.bestScore = nextBestScore;
    this.bestWave = nextBestWave;
    if (this.session.phase === 'idle') {
      this.runBaselineBestScore = this.bestScore;
      this.isNewBest = false;
    }
    writeStoredRecords(this.bestScore, this.bestWave);
    const enriched = { snapshot: this.getSnapshot(), effect: 'none' };
    for (const listener of this.listeners) listener(enriched);
    return true;
  }

  syncBestRecords(snapshot) {
    if (snapshot.score > this.bestScore) {
      this.bestScore = snapshot.score;
      this.recordsDirty = true;
    }
    if (snapshot.score > this.runBaselineBestScore) {
      this.isNewBest = true;
    }
    if (snapshot.wave > this.bestWave) {
      this.bestWave = snapshot.wave;
      this.recordsDirty = true;
    }
    if (this.recordsDirty && (snapshot.lastWaveCleared !== null || snapshot.phase === 'gameover')) {
      this.flushStoredRecords();
    }
  }

  attachRecords(snapshot) {
    return {
      ...snapshot,
      bestScore: this.bestScore,
      bestWave: this.bestWave,
      isNewBest: this.isNewBest,
    };
  }

  getSnapshot() {
    return this.attachRecords(this.session.getSnapshot());
  }

  commit(update) {
    this.syncBestRecords(update.snapshot);
    const enriched = {
      ...update,
      snapshot: this.attachRecords(update.snapshot),
    };
    if (enriched.effect !== 'none') {
      const vibrationPattern = enriched.snapshot.lastWaveCleared
        ? VIBRATION_PATTERNS['wave-up']
        : VIBRATION_PATTERNS[enriched.effect];
      if (vibrationPattern !== undefined && !this.prefersReducedMotion()) {
        this.vibrate(vibrationPattern);
      }
    }
    for (const listener of this.listeners) listener(enriched);
  }

  prefersReducedMotion() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    if (this.cachedMatchMediaFn !== window.matchMedia) {
      this.cachedMatchMediaFn = window.matchMedia;
      this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    }
    return Boolean(this.reducedMotionQuery?.matches);
  }

  vibrate(pattern) {
    try {
      if (typeof globalThis.navigator?.vibrate === 'function') {
        globalThis.navigator.vibrate(pattern);
      }
    } catch {
    }
  }
}
