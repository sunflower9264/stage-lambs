import assert from 'node:assert/strict';
import test from 'node:test';
import { BEST_SCORE_KEY, GameController, STATE_TICK_MS } from './GameController.js';
import { WAVE_CLEAR_BONUS, WAVE_DURATION_MS, WAVE_TIME_BONUS_PER_SEC } from './GameSession.js';

const fixedRandom = () => 0;

function installGlobal(name, value) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  return {
    restore() {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    },
  };
}

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
  };
}

function placeSlot(controller, index, kind, durationMs = 2000) {
  Object.assign(controller.session.slots[index], {
    active: true,
    kind,
    armor: kind === 'armor' ? 1 : 0,
    elapsedMs: 0,
    durationMs,
  });
}

test('GameController 持久化 bestScore 与 bestWave，追踪 isNewBest 且达标即刻过波', () => {
  const storage = createMemoryStorage({
    [BEST_SCORE_KEY]: JSON.stringify({ bestScore: 20, bestWave: 1 }),
  });
  const ls = installGlobal('localStorage', storage);

  try {
    const controller = new GameController(fixedRandom);
    assert.equal(BEST_SCORE_KEY, 'stage-lambs-best');

    const updates = [];
    const unsubscribe = controller.subscribe((u) => updates.push(u));
    assert.equal(updates.length, 1);
    assert.equal(updates[0].snapshot.phase, 'idle');
    assert.equal(updates[0].snapshot.bestScore, 20);
    assert.equal(updates[0].snapshot.bestWave, 1);
    assert.equal(updates[0].snapshot.isNewBest, false);

    controller.start();
    assert.equal(controller.getSnapshot().rows, 6);
    assert.equal(controller.getSnapshot().cols, 4);
    assert.equal(controller.getSnapshot().slots.length, 24);
    assert.equal(controller.getSnapshot().activeIndices.length, 3);
    const first = controller.getSnapshot().activeIndices[0];
    controller.select(first); // quick-pop = 15
    assert.equal(controller.getSnapshot().score, 15);
    assert.equal(controller.getSnapshot().bestScore, 20);
    assert.equal(controller.getSnapshot().isNewBest, false);

    const second = controller.getSnapshot().activeIndices[0];
    controller.select(second); // quick-pop combo 2 = 17, total = 32
    assert.equal(controller.getSnapshot().score, 32);
    assert.equal(controller.getSnapshot().bestScore, 32);
    assert.equal(controller.getSnapshot().isNewBest, true);

    // Immediate wave clear on final quota pop resets pendingTimeMs and updates bestWave
    controller.tick(60);
    assert.equal(controller.pendingTimeMs, 60);
    controller.session.wavePopped = 11;
    const third = controller.getSnapshot().activeIndices[0];
    controller.select(third); // quick-pop combo 3 = 18 + clear bonus (60 + 18 * 15 = 330)
    const expectedTotal = 32 + 18 + WAVE_CLEAR_BONUS + 18 * WAVE_TIME_BONUS_PER_SEC;
    assert.equal(controller.pendingTimeMs, 0);
    assert.equal(controller.getSnapshot().wave, 2);
    assert.equal(controller.getSnapshot().bestWave, 2);
    assert.equal(controller.getSnapshot().score, expectedTotal);

    const persisted = JSON.parse(storage.getItem(BEST_SCORE_KEY));
    assert.equal(persisted.bestScore, expectedTotal);
    assert.equal(persisted.bestWave, 2);

    // Restart resets isNewBest while keeping bestScore/bestWave
    controller.restart();
    assert.equal(controller.getSnapshot().score, 0);
    assert.equal(controller.getSnapshot().bestScore, expectedTotal);
    assert.equal(controller.getSnapshot().bestWave, 2);
    assert.equal(controller.getSnapshot().isNewBest, false);

    unsubscribe();
    const count = updates.length;
    controller.select(controller.getSnapshot().activeIndices[0]);
    assert.equal(updates.length, count);
  } finally {
    ls.restore();
  }
});

test('localStorage 异常时优雅降级', () => {
  const ls = installGlobal('localStorage', {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('quota');
    },
  });

  try {
    const controller = new GameController(fixedRandom);
    assert.doesNotThrow(() => controller.start());
    const idx = controller.getSnapshot().activeIndices[0];
    assert.doesNotThrow(() => controller.select(idx));
    assert.equal(controller.getSnapshot().bestScore, 15);
    assert.equal(controller.getSnapshot().isNewBest, true);
  } finally {
    ls.restore();
  }
});

test('正反馈、过波与技能触发震动；empty-miss、quota-miss、hurt、game-over 与 reducedMotion 不震动', () => {
  const calls = [];
  const nav = installGlobal('navigator', {
    vibrate: (pattern) => {
      calls.push(pattern);
      return true;
    },
  });

  try {
    const controller = new GameController(fixedRandom);
    controller.start();
    const startCount = calls.length;

    const goodIdx = controller.getSnapshot().activeIndices[0];
    controller.select(goodIdx);
    assert.ok(calls.length > startCount);

    // Clearing a wave via select() prioritizes wave-up vibration pattern
    const beforeClear = calls.length;
    controller.session.wavePopped = 11;
    const clearIdx = controller.getSnapshot().activeIndices[0];
    controller.select(clearIdx);
    assert.equal(calls.length, beforeClear + 1);
    assert.deepEqual(calls[calls.length - 1], [16, 12, 24]);

    // skill-magnet vibrates
    const beforeMagnet = calls.length;
    placeSlot(controller, 18, 'skill-magnet');
    controller.select(18);
    assert.equal(calls.length, beforeMagnet + 1);

    // skill-cannon vibrates with dedicated pattern
    const beforeCannon = calls.length;
    placeSlot(controller, 22, 'skill-cannon');
    controller.select(22);
    assert.equal(calls.length, beforeCannon + 1);
    assert.deepEqual(calls[calls.length - 1], [14, 8, 18]);

    // skill-guard and shield-block vibrate
    const beforeGuard = calls.length;
    placeSlot(controller, 16, 'skill-guard');
    controller.select(16);
    assert.equal(calls.length, beforeGuard + 1);
    assert.equal(controller.getSnapshot().shields, 1);

    placeSlot(controller, 15, 'thorn', 1850);
    controller.session.slots[15].elapsedMs = 200;
    controller.select(15);
    assert.equal(calls.length, beforeGuard + 2);
    assert.equal(controller.getSnapshot().shields, 0);

    // empty-miss must NOT vibrate
    const afterPositive = calls.length;
    const emptyIdx = controller.getSnapshot().slots.find((s) => !s.active).index;
    controller.select(emptyIdx);
    assert.equal(calls.length, afterPositive);

    // quota-miss must NOT vibrate
    controller.tick(WAVE_DURATION_MS, true);
    assert.equal(controller.getSnapshot().hearts, 2);
    assert.equal(calls.length, afterPositive);

    // hurt (thorn) must NOT vibrate
    placeSlot(controller, 17, 'thorn', 1850);
    controller.session.slots[17].elapsedMs = 200;
    controller.select(17);
    assert.equal(controller.getSnapshot().hearts, 1);
    assert.equal(calls.length, afterPositive);

    // game-over (quota) must NOT vibrate
    controller.tick(WAVE_DURATION_MS, true);
    assert.equal(controller.getSnapshot().phase, 'gameover');
    assert.equal(controller.getSnapshot().gameOverReason, 'quota');
    assert.equal(calls.length, afterPositive);

    // Reduced motion suppresses all vibration
    const win = installGlobal('window', {
      matchMedia: (query) => ({
        matches: query.includes('prefers-reduced-motion'),
      }),
    });
    try {
      controller.restart();
      const idx = controller.getSnapshot().activeIndices[0];
      controller.select(idx);
      assert.equal(calls.length, afterPositive);
    } finally {
      win.restore();
    }
  } finally {
    nav.restore();
  }
});

test('tick 节流与精确边界 flush（含 FINAL_SPRINT_MS 与 skill-magnet）', () => {
  const controller = new GameController(fixedRandom);
  const events = [];
  controller.subscribe((u) => events.push(u));
  controller.start();
  events.length = 0;

  controller.tick(STATE_TICK_MS - 1);
  assert.equal(events.length, 0);

  controller.tick(1);
  assert.equal(events.length, 1);
  assert.equal(events[0].snapshot.waveRemainingMs, WAVE_DURATION_MS - STATE_TICK_MS);

  const activeIdx = controller.session.getActiveIndices()[0];
  controller.session.slots[activeIdx].elapsedMs = controller.session.slots[activeIdx].durationMs - 25;
  controller.session.spawnTimerMs = 500;
  events.length = 0;

  controller.tick(25);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].snapshot.lastExpiredIndices, [activeIdx]);

  controller.session.spawnTimerMs = 500;
  const beforeRemaining = controller.session.waveRemainingMs;
  events.length = 0;
  controller.tick(50);
  const popIdx = controller.session.getActiveIndices()[0];
  controller.select(popIdx);
  controller.tick(50);
  assert.equal(controller.session.waveRemainingMs, beforeRemaining - 100);

  controller.tick(60);
  placeSlot(controller, 19, 'skill-magnet');
  controller.select(19);
  assert.equal(controller.pendingTimeMs, 0);
  assert.equal(controller.getSnapshot().activeBuffs.magnetMs, 6500);

  controller.tick(60);
  placeSlot(controller, 23, 'skill-cannon');
  controller.select(23);
  assert.equal(controller.pendingTimeMs, 0);
  assert.equal(controller.getSnapshot().activeBuffs.cannonMs, 6000);
});

test('防抖空洞二次点击不残留 lastWaveCleared、不重复震动、不清空 pendingTimeMs', () => {
  const calls = [];
  const nav = installGlobal('navigator', {
    vibrate: (pattern) => {
      calls.push(pattern);
      return true;
    },
  });

  try {
    const controller = new GameController(fixedRandom);
    const updates = [];
    controller.subscribe((u) => updates.push(u));
    controller.start();
    calls.length = 0;

    const emptyIdx = controller.getSnapshot().slots.find((s) => !s.active).index;
    controller.select(emptyIdx);
    assert.equal(updates[updates.length - 1].effect, 'empty-miss');
    assert.equal(calls.length, 0);

    controller.session.wavePopped = 11;
    const clearIdx = controller.getSnapshot().activeIndices[0];
    controller.select(clearIdx);
    assert.equal(updates[updates.length - 1].snapshot.lastWaveCleared?.clearedWave, 1);
    assert.equal(calls.length, 1);

    controller.tick(32);
    assert.equal(controller.pendingTimeMs, 32);

    controller.select(emptyIdx);
    const lastUpdate = updates[updates.length - 1];
    assert.equal(lastUpdate.effect, 'none');
    assert.equal(lastUpdate.snapshot.lastWaveCleared, null);
    assert.equal(calls.length, 1);
    assert.equal(controller.pendingTimeMs, 32);
  } finally {
    nav.restore();
  }
});

test('GameController 在 skill-freeze 期间保持波次计时冻停，并在破盔磁吸过波时触发 wave-up 震动', () => {
  const calls = [];
  const nav = installGlobal('navigator', {
    vibrate: (pattern) => {
      calls.push(pattern);
      return true;
    },
  });

  try {
    const controller = new GameController(fixedRandom);
    controller.start();
    calls.length = 0;

    placeSlot(controller, 19, 'skill-freeze');
    controller.select(19);
    const frozenRemaining = controller.getSnapshot().waveRemainingMs;
    controller.tick(1000, true);
    assert.equal(controller.getSnapshot().waveRemainingMs, frozenRemaining);
    assert.equal(controller.getSnapshot().activeBuffs.freezeMs, 4000);

    // Armor-break with active magnet chains to clear wave and emits wave-up vibration
    controller.session.activeBuffs.freezeMs = 0;
    controller.session.activeBuffs.magnetMs = 4000;
    for (const slot of controller.session.slots) {
      slot.active = false;
      slot.kind = 'empty';
      slot.armor = 0;
    }
    controller.session.wavePopped = 11;
    placeSlot(controller, 5, 'armor');
    placeSlot(controller, 6, 'bubble');
    calls.length = 0;

    const updates = [];
    controller.subscribe((u) => updates.push(u));
    controller.select(5);
    const update = updates[updates.length - 1];
    assert.equal(update.effect, 'armor-break');
    assert.equal(update.snapshot.wave, 2);
    assert.equal(update.snapshot.lastWaveCleared?.clearedWave, 1);
    assert.deepEqual(update.snapshot.lastMagnetChain, { fromIndex: 5, toIndex: 6 });
    assert.deepEqual(calls[calls.length - 1], [16, 12, 24]);
  } finally {
    nav.restore();
  }
});

test('击破续时不清空 pendingTimeMs（无时钟漂移），技能激活仍重置 pendingTimeMs', () => {
  const controller = new GameController(fixedRandom);
  controller.start();
  for (const slot of controller.session.slots) {
    slot.active = false;
    slot.kind = 'empty';
    slot.armor = 0;
  }
  controller.session.spawnTimerMs = 5000;

  // Activate skill-rush -> resets pendingTimeMs to 0
  controller.tick(45);
  assert.equal(controller.pendingTimeMs, 45);
  placeSlot(controller, 10, 'skill-rush');
  controller.select(10);
  assert.equal(controller.pendingTimeMs, 0);
  assert.equal(controller.getSnapshot().activeBuffs.rushMs, 6500);

  // Rapid tap with hit-extension must preserve pendingTimeMs and advance waveRemainingMs by full 100ms
  const beforeRemaining = controller.session.waveRemainingMs;
  controller.tick(50);
  assert.equal(controller.pendingTimeMs, 50);
  placeSlot(controller, 11, 'bubble');
  controller.select(11);
  assert.equal(controller.getSnapshot().lastBuffExtendMs, 150);
  assert.equal(controller.getSnapshot().activeBuffs.rushMs, 6650);
  assert.equal(controller.pendingTimeMs, 50);

  controller.tick(50);
  assert.equal(controller.pendingTimeMs, 0);
  assert.equal(controller.session.waveRemainingMs, beforeRemaining - 100);
});

test('getSnapshot 无副作用，localStorage 仅在过波/结算/重开时落盘而不逐次点击写入', () => {
  let writeCount = 0;
  const baseStorage = createMemoryStorage({
    [BEST_SCORE_KEY]: JSON.stringify({ bestScore: 10, bestWave: 1 }),
  });
  const ls = installGlobal('localStorage', {
    getItem: (k) => baseStorage.getItem(k),
    setItem: (k, v) => {
      writeCount += 1;
      baseStorage.setItem(k, v);
    },
  });

  try {
    const controller = new GameController(fixedRandom);
    controller.getSnapshot();
    assert.equal(writeCount, 0);

    controller.start();
    const first = controller.getSnapshot().activeIndices[0];
    controller.select(first); // score 15 > bestScore 10
    assert.equal(controller.getSnapshot().bestScore, 15);
    assert.equal(controller.getSnapshot().isNewBest, true);
    assert.equal(writeCount, 0); // no synchronous write on every pop

    // Restart flushes dirty PB before resetting run
    controller.restart();
    assert.equal(writeCount, 1);
    assert.equal(JSON.parse(baseStorage.getItem(BEST_SCORE_KEY)).bestScore, 15);
  } finally {
    ls.restore();
  }
});

test('GameController 快照同步蓄能仪字段与满蓄齐发事件且在下次交互清零 lastSkillBurst', () => {
  const controller = new GameController(fixedRandom);
  controller.start();
  const initial = controller.getSnapshot();
  assert.equal(initial.skillCharge, 0);
  assert.equal(initial.skillChargeTarget, 8);
  assert.equal(initial.maxActiveSkills, 1);
  assert.equal(initial.nextSkillBurstCount, 1);
  assert.equal(initial.lastSkillBurst, null);

  // Trigger an immediate burst on wave 8 (target = 5, baseSkillBurstCount = 2)
  controller.session.wave = 8;
  controller.session.skillCharge = 4;
  for (const slot of controller.session.slots) {
    slot.active = false;
    slot.kind = 'empty';
    slot.armor = 0;
  }
  placeSlot(controller, 5, 'bubble');
  controller.session.slots[5].elapsedMs = 600; // +1 charge -> 5 -> burst!
  controller.select(5);
  const burstSnap = controller.getSnapshot();
  assert.equal(burstSnap.skillCharge, 0);
  assert.equal(burstSnap.skillChargeTarget, 5);
  assert.equal(burstSnap.maxActiveSkills, 3);
  assert.equal(burstSnap.lastSkillBurst?.count, 2);
  assert.equal(burstSnap.lastSkillBurst?.indices.length, 2);

  // Subsequent tick clears transient lastSkillBurst
  controller.tick(STATE_TICK_MS, true);
  assert.equal(controller.getSnapshot().lastSkillBurst, null);
});

test('mergeExternalRecords 按最大值合并外部云存档并触发 onRecordsPersist 检查点回调', () => {
  const storage = createMemoryStorage({
    [BEST_SCORE_KEY]: JSON.stringify({ bestScore: 100, bestWave: 2 }),
  });
  const ls = installGlobal('localStorage', storage);
  const persistedEvents = [];

  try {
    const controller = new GameController(fixedRandom, {
      onRecordsPersist: (record) => persistedEvents.push(record),
    });
    const updates = [];
    controller.subscribe((u) => updates.push(u));
    updates.length = 0;

    // Lower external record is ignored
    assert.equal(controller.mergeExternalRecords({ bestScore: 50, bestWave: 1 }), false);
    assert.equal(updates.length, 0);

    // Higher external record merges without marking idle run as isNewBest
    assert.equal(controller.mergeExternalRecords({ bestScore: 500, bestWave: 4 }), true);
    assert.equal(controller.getSnapshot().bestScore, 500);
    assert.equal(controller.getSnapshot().bestWave, 4);
    assert.equal(controller.getSnapshot().isNewBest, false);
    assert.equal(updates.length, 1);
    assert.equal(JSON.parse(storage.getItem(BEST_SCORE_KEY)).bestScore, 500);

    // Single pop does not call onRecordsPersist; restart checkpoint flushes once
    controller.start();
    controller.session.score = 600;
    const first = controller.getSnapshot().activeIndices[0];
    controller.select(first);
    assert.equal(persistedEvents.length, 0);

    controller.restart();
    assert.equal(persistedEvents.length, 1);
    assert.equal(persistedEvents[0].bestScore, controller.getSnapshot().bestScore);
    assert.equal(persistedEvents[0].bestWave, 4);
  } finally {
    ls.restore();
  }
});
