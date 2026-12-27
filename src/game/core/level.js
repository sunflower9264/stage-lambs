export const BOARD_ROWS = 6;
export const BOARD_COLS = 4;

export function clampedRoll(random) {
  const value = random();
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), 0.999999) : 0;
}

export function createSeededRandom(seed = Date.now()) {
  let state = seed >>> 0 || 0x9e3779b9;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
}

export function createEmptySlots() {
  const total = BOARD_ROWS * BOARD_COLS;
  return Array.from({ length: total }, (_, index) => ({
    index,
    row: Math.floor(index / BOARD_COLS),
    col: index % BOARD_COLS,
    active: false,
    kind: 'empty',
    armor: 0,
    elapsedMs: 0,
    durationMs: 0,
  }));
}
