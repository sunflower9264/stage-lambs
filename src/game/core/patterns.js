import { BOARD_COLS, BOARD_ROWS, clampedRoll } from './level.js';

export const SPAWN_PATTERN_IDS = Object.freeze([
  'row-trio',
  'diag-twin',
  'thorn-guard',
  'corner-pair',
]);

function pick(list, random) {
  return list[Math.floor(clampedRoll(random) * list.length)];
}

function indexOf(row, col) {
  return row * BOARD_COLS + col;
}

function isEmpty(slots, row, col) {
  return !slots[indexOf(row, col)].active;
}

function buildRowTrio(slots, config, random, maxNew) {
  if (maxNew < 3) return null;
  const candidates = [];
  for (let row = 0; row < BOARD_ROWS; row += 1) {
    for (let col = 0; col <= BOARD_COLS - 3; col += 1) {
      if (isEmpty(slots, row, col) && isEmpty(slots, row, col + 1) && isEmpty(slots, row, col + 2)) {
        candidates.push([indexOf(row, col), indexOf(row, col + 1), indexOf(row, col + 2)]);
      }
    }
  }
  if (candidates.length === 0) return null;
  const trio = pick(candidates, random);
  return {
    pattern: 'row-trio',
    intervalScale: 1.35,
    placements: trio.map((index) => ({
      index,
      kind: 'bubble',
      durationMs: config.bubbleLifetimeMs,
      armor: 0,
    })),
  };
}

function buildDiagTwin(slots, config, random) {
  const candidates = [];
  for (let row = 0; row < BOARD_ROWS - 1; row += 1) {
    for (let col = 0; col < BOARD_COLS; col += 1) {
      if (!isEmpty(slots, row, col)) continue;
      if (col + 1 < BOARD_COLS && isEmpty(slots, row + 1, col + 1)) {
        candidates.push([indexOf(row, col), indexOf(row + 1, col + 1)]);
      }
      if (col - 1 >= 0 && isEmpty(slots, row + 1, col - 1)) {
        candidates.push([indexOf(row, col), indexOf(row + 1, col - 1)]);
      }
    }
  }
  if (candidates.length === 0) return null;
  const [first, second] = pick(candidates, random);
  const swap = clampedRoll(random) < 0.5;
  const goldenIdx = swap ? second : first;
  const otherIdx = swap ? first : second;
  const doubleGolden = config.theme === 'gold-blitz';
  return {
    pattern: 'diag-twin',
    intervalScale: 1.25,
    placements: [
      {
        index: goldenIdx,
        kind: 'golden',
        durationMs: config.goldenLifetimeMs,
        armor: 0,
      },
      {
        index: otherIdx,
        kind: doubleGolden ? 'golden' : 'bubble',
        durationMs: doubleGolden ? config.goldenLifetimeMs : config.bubbleLifetimeMs,
        armor: 0,
      },
    ],
  };
}

function buildThornGuard(slots, config, random, _maxNew, options = {}) {
  const isThornSlotAllowed = typeof options.isThornSlotAllowed === 'function'
    ? options.isThornSlotAllowed
    : () => true;
  const candidates = [];
  for (let row = 0; row < BOARD_ROWS; row += 1) {
    for (let col = 0; col < BOARD_COLS; col += 1) {
      if (!isEmpty(slots, row, col)) continue;
      const a = indexOf(row, col);
      if (col + 1 < BOARD_COLS && isEmpty(slots, row, col + 1)) {
        const b = indexOf(row, col + 1);
        if (isThornSlotAllowed(b)) candidates.push([a, b]);
        if (isThornSlotAllowed(a)) candidates.push([b, a]);
      }
      if (row + 1 < BOARD_ROWS && isEmpty(slots, row + 1, col)) {
        const b = indexOf(row + 1, col);
        if (isThornSlotAllowed(b)) candidates.push([a, b]);
        if (isThornSlotAllowed(a)) candidates.push([b, a]);
      }
    }
  }
  if (candidates.length === 0) return null;
  const [goldenIndex, thornIndex] = pick(candidates, random);
  return {
    pattern: 'thorn-guard',
    intervalScale: 1.20,
    placements: [
      {
        index: goldenIndex,
        kind: 'golden',
        durationMs: config.goldenLifetimeMs,
        armor: 0,
      },
      {
        index: thornIndex,
        kind: 'thorn',
        durationMs: config.thornLifetimeMs,
        armor: 0,
      },
    ],
  };
}

function buildCornerPair(slots, config, random) {
  const total = BOARD_ROWS * BOARD_COLS;
  const candidates = [];
  for (let index = 0; index < total / 2; index += 1) {
    const mirror = total - 1 - index;
    if (!slots[index].active && !slots[mirror].active) {
      candidates.push([index, mirror]);
    }
  }
  if (candidates.length === 0) return null;
  const [first, second] = pick(candidates, random);
  const swap = clampedRoll(random) < 0.5;
  const isArmorRush = config.theme === 'armor-rush';
  return {
    pattern: 'corner-pair',
    intervalScale: 1.25,
    placements: [
      {
        index: swap ? second : first,
        kind: isArmorRush ? 'armor' : 'bubble',
        durationMs: config.bubbleLifetimeMs,
        armor: isArmorRush ? 1 : 0,
      },
      {
        index: swap ? first : second,
        kind: 'bubble',
        durationMs: config.bubbleLifetimeMs,
        armor: 0,
      },
    ],
  };
}

const PATTERN_BUILDERS = {
  'row-trio': buildRowTrio,
  'diag-twin': buildDiagTwin,
  'thorn-guard': buildThornGuard,
  'corner-pair': buildCornerPair,
};

export function buildPatternPlacements(slots, config, random, maxNew, options = {}) {
  if (!Array.isArray(slots) || slots.length < BOARD_ROWS * BOARD_COLS || !Number.isFinite(maxNew) || maxNew < 2) {
    return null;
  }
  const start = Math.floor(clampedRoll(random) * SPAWN_PATTERN_IDS.length);
  for (let offset = 0; offset < SPAWN_PATTERN_IDS.length; offset += 1) {
    const id = SPAWN_PATTERN_IDS[(start + offset) % SPAWN_PATTERN_IDS.length];
    if (id === 'thorn-guard' && options.allowThorn === false) continue;
    const result = PATTERN_BUILDERS[id](slots, config, random, maxNew, options);
    if (result) return result;
  }
  return null;
}
