import {
  BOARD_COLS,
  BOARD_ROWS,
  clampedRoll,
  createEmptySlots,
  createSeededRandom,
} from './level.js';
import { buildPatternPlacements } from './patterns.js';
import { BOARD_SKILL_IDS, BOARD_SKILLS, getSkill, TIMED_SKILL_IDS } from './skills.js';
import { FINAL_SPRINT_MS, getWaveConfig, WAVE_DURATION_MS } from './waves.js';

export { FINAL_SPRINT_MS, WAVE_DURATION_MS };

export const MAX_HEARTS = 3;
export const MAX_SHIELDS = 1;
export const MAX_GUARD_PER_WAVE = 1;
export const QUICK_POP_WINDOW_MS = 420;
export const MISTAKE_DEBOUNCE_MS = 350;
export const THORN_SAFE_COOLDOWN_MS = 650;
export const THORN_ARMING_MS = 200;
export const WAVE_TRANSITION_SAFE_MS = 500;
const THORN_PRD_STEP = 0.18;
export const BASE_POINTS = 10;
export const COMBO_BONUS_CAP = 15;
export const WAVE_CLEAR_BONUS = 60;
export const WAVE_TIME_BONUS_PER_SEC = 15;
export const FREE_HEAL_MAX_WAVE = 6;
export const COMBO_DECAY_WINDOW_MS = 1600;
export const SKILL_COMBO_GUARANTEE = 8;
export const SKILL_CHARGE_BASE = 1;
export const SKILL_CHARGE_QUICK_BONUS = 1;
export const SKILL_CHARGE_GOLDEN_BONUS = 1;
export const SKILL_CHARGE_SPRINT_BONUS = 1;
export const SKILL_EXPIRE_CHARGE_REFUND = 2;
export const MIN_SKILL_LIFETIME_MS = 1400;
export const SKILL_EXPIRE_PITY_REFUND = 4;
export const RUSH_SCORE_MULTIPLIER = 1.5;
export const VORTEX_CROWD_THRESHOLD = 3;
export const VORTEX_CROWD_MULTIPLIER = 1.5;
export const VORTEX_BASE_MULTIPLIER = 1.25;
export const VORTEX_ENCORE_COUNT = 2;
export const MAGNET_REFILL_TARGET = 4;
export const MAGNET_INSTANT_SPAWNS = 2;
export const CANNON_CROSS_MULTIPLIER = 1.25;
export const CANNON_DETONATION_MULTIPLIER = 2.0;
export const CANNON_REFILL_TARGET = 5;
export const CANNON_INSTANT_SPAWNS = 2;
export const MAX_BUFF_RESTACKS = 1;
export const OFFENSIVE_EMPTY_REFILL_MS = 100;

const ARMOR_EXTEND_MS = 650;
const INITIAL_BUBBLE_COUNT = 3;
const SPRINT_GOLDEN_BONUS = 0.10;
const MIN_SPAWN_INTERVAL_MS = 200;
const EPSILON_MS = 1e-6;

export const RANKS = Object.freeze([
  Object.freeze({ id: 'king', label: '百老汇王者', minScore: 60000 }),
  Object.freeze({ id: 'diamond', label: '钻石大师', minScore: 42000 }),
  Object.freeze({ id: 'platinum', label: '铂金台柱', minScore: 24000 }),
  Object.freeze({ id: 'gold', label: '黄金名角', minScore: 12000 }),
  Object.freeze({ id: 'silver', label: '白银号手', minScore: 4000 }),
  Object.freeze({ id: 'bronze', label: '青铜戏票', minScore: 0 }),
]);

const BUFF_KEYS = Object.freeze(['freezeMs', 'magnetMs', 'rushMs', 'cannonMs']);

export function getRankForScore(score) {
  const safeScore = Number.isFinite(score) ? score : 0;
  return RANKS.find((entry) => safeScore >= entry.minScore) ?? RANKS[RANKS.length - 1];
}

export function getComboMultiplier(combo) {
  if (combo >= 50) return 2.0;
  if (combo >= 25) return 1.5;
  if (combo >= 10) return 1.25;
  return 1.0;
}

export function pointsForCombo(combo) {
  return Math.round(
    (BASE_POINTS + Math.min(Math.max(0, combo - 1), COMBO_BONUS_CAP))
    * getComboMultiplier(combo),
  );
}

function createInitialBuffs() {
  return {
    freezeMs: 0,
    magnetMs: 0,
    rushMs: 0,
    cannonMs: 0,
  };
}

function resetSlot(slot) {
  slot.active = false;
  slot.kind = 'empty';
  slot.armor = 0;
  slot.elapsedMs = 0;
  slot.durationMs = 0;
}

function activateSlot(slot, kind, durationMs, armor = 0) {
  slot.active = true;
  slot.kind = kind;
  slot.armor = armor;
  slot.elapsedMs = 0;
  slot.durationMs = durationMs;
}

function decayBuffMs(remainingMs, step) {
  const next = remainingMs - step;
  return next <= EPSILON_MS ? 0 : next;
}

function isGoodKind(kind) {
  return kind === 'bubble' || kind === 'armor' || kind === 'golden';
}

function isSkillKind(kind) {
  return getSkill(kind) !== null;
}

function magnetKindPriority(kind) {
  if (kind === 'golden') return 3;
  if (kind === 'armor') return 2;
  return 1;
}

function activateRefillBuffSkill(session, ctx, skillId, refillTarget, maxSpawns) {
  session.extendBuff(skillId);
  let goodCount = 0;
  for (const other of session.slots) {
    if (other.active && isGoodKind(other.kind)) goodCount += 1;
  }
  const needed = Math.min(maxSpawns, Math.max(0, refillTarget - goodCount));
  const bubbleLifetimeMs = getWaveConfig(session.wave).bubbleLifetimeMs;
  for (let i = 0; i < needed; i += 1) {
    session.spawnInEmptySlot('bubble', bubbleLifetimeMs, 0, ctx.originIndex);
  }
  for (const other of session.slots) {
    if (other.active && isGoodKind(other.kind)) ctx.affectedIndices.push(other.index);
  }
  session.spawnTimerMs = Math.min(
    session.spawnTimerMs,
    session.getEffectiveSpawnIntervalMs(),
  );
  session.score += ctx.scaledBase;
  session.lastScoreDelta = ctx.scaledBase;
}

const SKILL_HANDLERS = Object.freeze({
  'skill-freeze'(session, ctx) {
    session.extendBuff('skill-freeze');
    for (const other of session.slots) {
      if (!other.active) continue;
      if (other.kind === 'thorn') {
        resetSlot(other);
        ctx.clearedIndices.push(other.index);
        ctx.affectedIndices.push(other.index);
      } else {
        ctx.affectedIndices.push(other.index);
      }
    }
    session.score += ctx.scaledBase;
    session.lastScoreDelta = ctx.scaledBase;
  },

  'skill-vortex'(session, ctx) {
    const goodTargets = [];
    for (const other of session.slots) {
      if (!other.active) continue;
      if (other.kind === 'thorn') {
        resetSlot(other);
        ctx.clearedIndices.push(other.index);
        ctx.affectedIndices.push(other.index);
      } else if (isGoodKind(other.kind)) {
        goodTargets.push(other);
      }
    }
    goodTargets.sort((a, b) => (
      magnetKindPriority(b.kind) - magnetKindPriority(a.kind)
      || a.index - b.index
    ));
    const crowdMult = goodTargets.length >= VORTEX_CROWD_THRESHOLD
      ? VORTEX_CROWD_MULTIPLIER
      : VORTEX_BASE_MULTIPLIER;
    const devouredGoodIndices = [];
    let devouredScore = 0;
    for (const target of goodTargets) {
      const targetIndex = target.index;
      devouredScore += session.popTargetSlot(target, crowdMult, ctx.rushMult);
      ctx.clearedIndices.push(targetIndex);
      ctx.affectedIndices.push(targetIndex);
      devouredGoodIndices.push(targetIndex);
    }
    const gained = ctx.scaledBase + devouredScore;
    session.score += gained;
    session.lastScoreDelta = gained;

    session.tryAdvanceClearedWave(true);
    ctx.waveHandled = true;

    const waveConfig = getWaveConfig(session.wave);
    const excludeSet = new Set([ctx.originIndex, ...ctx.clearedIndices]);
    const encoreIndices = [];
    for (let i = 0; i < VORTEX_ENCORE_COUNT; i += 1) {
      const isGolden = i === 0 && goodTargets.length <= 1;
      const spawnedIndex = session.spawnInEmptySlot(
        isGolden ? 'golden' : 'bubble',
        isGolden ? waveConfig.goldenLifetimeMs : waveConfig.bubbleLifetimeMs,
        0,
        excludeSet,
      );
      if (spawnedIndex !== null) {
        encoreIndices.push(spawnedIndex);
      }
    }
    session.spawnTimerMs = Math.min(session.spawnTimerMs, 150);
    ctx.extraMeta.devouredGoodIndices = devouredGoodIndices;
    ctx.extraMeta.encoreIndices = encoreIndices;
  },

  'skill-magnet'(session, ctx) {
    activateRefillBuffSkill(
      session,
      ctx,
      'skill-magnet',
      MAGNET_REFILL_TARGET,
      MAGNET_INSTANT_SPAWNS,
    );
  },

  'skill-rush'(session, ctx) {
    session.extendBuff('skill-rush');
    session.spawnTimerMs = Math.min(
      session.spawnTimerMs,
      session.getEffectiveSpawnIntervalMs(),
    );
    const rushBase = Math.round(
      ctx.skill.baseScore * getComboMultiplier(session.combo) * RUSH_SCORE_MULTIPLIER,
    );
    session.score += rushBase;
    session.lastScoreDelta = rushBase;
  },

  'skill-guard'(session, ctx) {
    let bonus = ctx.scaledBase;
    if (session.hearts < MAX_HEARTS) {
      session.hearts += 1;
      session.lastGuardOutcome = 'heal';
    } else if (session.shields < MAX_SHIELDS) {
      session.shields += 1;
      session.lastGuardOutcome = 'shield';
    } else {
      bonus = Math.round(pointsForCombo(session.combo) * 3 * ctx.rushMult);
      session.lastGuardOutcome = 'overflow';
    }
    session.score += bonus;
    session.lastScoreDelta = bonus;
  },

  'skill-cannon'(session, ctx) {
    activateRefillBuffSkill(
      session,
      ctx,
      'skill-cannon',
      CANNON_REFILL_TARGET,
      CANNON_INSTANT_SPAWNS,
    );
  },
});

export class GameSession {
  phase = 'idle';
  gameOverReason = null;
  wave = 1;
  waveRemainingMs = WAVE_DURATION_MS;
  wavePopped = 0;
  waveDamaged = false;
  waveGuardSpawns = 0;
  hearts = MAX_HEARTS;
  shields = 0;
  score = 0;
  combo = 0;
  maxCombo = 0;
  skillCharge = 0;
  comboIdleMs = 0;
  poppedCount = 0;
  quickPopCount = 0;
  skillsTriggered = 0;
  activeBuffs = createInitialBuffs();
  buffExtendBudgets = createInitialBuffs();
  buffRestacks = createInitialBuffs();
  slots = createEmptySlots();
  slotMistakeCooldowns = new Array(BOARD_ROWS * BOARD_COLS).fill(0);
  slotThornSafeCooldowns = new Array(BOARD_ROWS * BOARD_COLS).fill(0);
  thornCooldownSpawns = 0;
  thornEligibleMisses = 0;
  waveSafeMs = 0;
  spawnTimerMs = getWaveConfig(1).spawnIntervalMs;
  spawnCount = 0;
  lastSelectedIndex = null;
  lastClearedIndices = [];
  lastScoreDelta = 0;
  lastSkillTriggered = null;
  lastWaveHealed = false;
  lastQuickPop = false;
  lastExpiredIndices = [];
  lastMagnetChain = null;
  lastCannonBlast = null;
  lastQuotaFailed = false;
  lastGuardOutcome = null;
  lastShieldBlocked = null;
  lastWaveCleared = null;
  lastSpawnPattern = null;
  lastBuffExtendMs = 0;
  lastSkillBurst = null;

  constructor(random = createSeededRandom()) {
    this.random = random;
  }

  get comboSinceSkill() {
    return this.skillCharge;
  }

  set comboSinceSkill(value) {
    this.skillCharge = value;
  }

  getEffectiveSkillBurstCount(config = getWaveConfig(this.wave)) {
    let count = config.baseSkillBurstCount;
    const isSprint = this.waveRemainingMs <= FINAL_SPRINT_MS;
    if (
      config.wave >= 5
      && config.wave <= 7
      && (config.theme === 'gold-blitz' || isSprint || this.combo >= 25)
    ) {
      count = Math.max(count, 2);
    } else if (
      config.wave >= 8
      && config.wave <= 10
      && (isSprint || this.combo >= 50)
    ) {
      count = Math.max(count, 3);
    } else if (
      config.wave >= 11
      && (isSprint || this.combo >= 25)
    ) {
      count = Math.max(count, 3);
    }
    return Math.min(config.maxActiveSkills, Math.max(1, count));
  }

  computeSkillChargeGain({ quickPop = false, wasGolden = false } = {}) {
    return SKILL_CHARGE_BASE
      + (quickPop ? SKILL_CHARGE_QUICK_BONUS : 0)
      + (wasGolden ? SKILL_CHARGE_GOLDEN_BONUS : 0)
      + (this.waveRemainingMs <= FINAL_SPRINT_MS ? SKILL_CHARGE_SPRINT_BONUS : 0);
  }

  getEffectiveSpawnIntervalMs(
    isRush = this.activeBuffs.rushMs > 0,
    isSprint = this.waveRemainingMs <= FINAL_SPRINT_MS,
    isMagnet = this.activeBuffs.magnetMs > 0,
    isCannon = this.activeBuffs.cannonMs > 0,
  ) {
    const config = getWaveConfig(this.wave);
    let interval = config.spawnIntervalMs;
    if (isRush) {
      interval = Math.round(interval * 0.65);
    } else if (isCannon) {
      interval = Math.round(interval * 0.78);
    } else if (isMagnet) {
      interval = Math.round(interval * 0.80);
    }
    if (isSprint) {
      interval = Math.round(interval * 0.75);
    }
    return Math.max(MIN_SPAWN_INTERVAL_MS, interval);
  }

  getEffectiveMaxConcurrent(
    isRush = this.activeBuffs.rushMs > 0,
    isMagnet = this.activeBuffs.magnetMs > 0,
    isCannon = this.activeBuffs.cannonMs > 0,
  ) {
    const config = getWaveConfig(this.wave);
    if (isRush || isMagnet || isCannon) {
      return Math.min(18, config.maxConcurrent + 2);
    }
    return config.maxConcurrent;
  }

  extendBuff(skillId) {
    const skill = BOARD_SKILLS[skillId];
    if (!skill || !skill.buffKey) return;
    if (this.activeBuffs[skill.buffKey] > 0) {
      this.buffRestacks[skill.buffKey] += 1;
    }
    this.activeBuffs[skill.buffKey] = Math.min(
      skill.maxDurationMs,
      this.activeBuffs[skill.buffKey] + skill.durationMs,
    );
    this.buffExtendBudgets[skill.buffKey] = skill.maxHitExtendMs;
  }

  applyHitExtension() {
    let totalGranted = 0;
    for (const skillId of TIMED_SKILL_IDS) {
      const skill = BOARD_SKILLS[skillId];
      if (!skill.buffKey || skill.hitExtendMs <= 0 || skill.maxHitExtendMs <= 0) continue;
      const current = this.activeBuffs[skill.buffKey];
      const budget = this.buffExtendBudgets[skill.buffKey];
      if (current <= 0 || budget <= 0) continue;
      const grant = Math.min(
        skill.hitExtendMs,
        budget,
        Math.max(0, skill.maxDurationMs - current),
      );
      if (grant <= 0) continue;
      this.activeBuffs[skill.buffKey] = current + grant;
      this.buffExtendBudgets[skill.buffKey] = budget - grant;
      totalGranted += grant;
    }
    this.lastBuffExtendMs = totalGranted;
    return totalGranted;
  }

  hasTappableTarget() {
    return this.slots.some((slot) => slot.active && slot.kind !== 'thorn');
  }

  refillIfOffensiveBoardEmpty() {
    if (this.phase !== 'playing') return;
    const hasOffensiveBuff = this.activeBuffs.rushMs > 0
      || this.activeBuffs.cannonMs > 0
      || this.activeBuffs.magnetMs > 0;
    if (!hasOffensiveBuff || this.hasTappableTarget()) return;
    this.spawnTimerMs = Math.min(this.spawnTimerMs, OFFENSIVE_EMPTY_REFILL_MS);
  }

  getNextTimerRemainingMs() {
    if (this.phase !== 'playing') return Infinity;
    let min = Infinity;
    if (this.activeBuffs.freezeMs <= 0) {
      min = Math.min(min, Math.max(0, this.waveRemainingMs));
      if (this.waveRemainingMs > FINAL_SPRINT_MS) {
        min = Math.min(min, this.waveRemainingMs - FINAL_SPRINT_MS);
      }
      for (const slot of this.slots) {
        if (!slot.active) continue;
        min = Math.min(min, Math.max(0, slot.durationMs - slot.elapsedMs));
      }
      if (this.combo > 0 && this.activeBuffs.rushMs <= 0 && this.hasTappableTarget()) {
        min = Math.min(min, Math.max(0, COMBO_DECAY_WINDOW_MS - this.comboIdleMs));
      }
    }
    if (this.spawnTimerMs > 0) {
      min = Math.min(min, this.spawnTimerMs);
    }
    if (this.waveSafeMs > 0) {
      min = Math.min(min, this.waveSafeMs);
    }
    for (const key of BUFF_KEYS) {
      if (this.activeBuffs[key] > 0) {
        min = Math.min(min, this.activeBuffs[key]);
      }
    }
    return min;
  }

  resetLastEvent() {
    this.lastSelectedIndex = null;
    this.lastClearedIndices = [];
    this.lastScoreDelta = 0;
    this.lastSkillTriggered = null;
    this.lastWaveHealed = false;
    this.lastQuickPop = false;
    this.lastExpiredIndices = [];
    this.lastMagnetChain = null;
    this.lastCannonBlast = null;
    this.lastQuotaFailed = false;
    this.lastGuardOutcome = null;
    this.lastShieldBlocked = null;
    this.lastWaveCleared = null;
    this.lastSpawnPattern = null;
    this.lastBuffExtendMs = 0;
    this.lastSkillBurst = null;
  }

  start() {
    this.phase = 'playing';
    this.gameOverReason = null;
    this.wave = 1;
    this.waveRemainingMs = WAVE_DURATION_MS;
    this.wavePopped = 0;
    this.waveDamaged = false;
    this.waveGuardSpawns = 0;
    this.hearts = MAX_HEARTS;
    this.shields = 0;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.skillCharge = 0;
    this.comboIdleMs = 0;
    this.poppedCount = 0;
    this.quickPopCount = 0;
    this.skillsTriggered = 0;
    this.activeBuffs = createInitialBuffs();
    this.buffExtendBudgets = createInitialBuffs();
    this.buffRestacks = createInitialBuffs();
    this.slots = createEmptySlots();
    this.slotMistakeCooldowns = new Array(BOARD_ROWS * BOARD_COLS).fill(0);
    this.slotThornSafeCooldowns = new Array(BOARD_ROWS * BOARD_COLS).fill(0);
    this.thornCooldownSpawns = 0;
    this.thornEligibleMisses = 0;
    this.waveSafeMs = 0;
    const config = getWaveConfig(1);
    this.spawnTimerMs = config.spawnIntervalMs;
    this.spawnCount = 0;
    this.resetLastEvent();

    for (let i = 0; i < INITIAL_BUBBLE_COUNT; i += 1) {
      this.spawnInEmptySlot('bubble', config.bubbleLifetimeMs, 0);
    }

    return this.update('start');
  }

  restart() {
    return this.start();
  }

  getActiveIndices() {
    const indices = [];
    for (const slot of this.slots) {
      if (slot.active) indices.push(slot.index);
    }
    return indices;
  }

  spawnInEmptySlot(kind, durationMs, armor = 0, exclude = null) {
    const empty = [];
    const fallback = [];
    for (const slot of this.slots) {
      if (slot.active) continue;
      const excluded = exclude instanceof Set
        ? exclude.has(slot.index)
        : slot.index === exclude;
      (excluded ? fallback : empty).push(slot.index);
    }
    const pool = empty.length > 0 ? empty : fallback;
    if (pool.length === 0) return null;
    const choice = pool[Math.floor(clampedRoll(this.random) * pool.length)];
    activateSlot(this.slots[choice], kind, durationMs, armor);
    return choice;
  }

  getGuardWeight() {
    if (this.wave >= 10) {
      if (this.hearts <= 1) return 0.9;
      if (this.hearts === 2) return 0.5;
      return 0.2;
    }
    if (this.hearts <= 1) return 1.5;
    if (this.hearts === 2) return 1.0;
    return 0.65;
  }

  pickSkillId(excludeIds = null) {
    const guardAllowed = !(this.hearts >= MAX_HEARTS && this.shields >= MAX_SHIELDS)
      && this.waveGuardSpawns < MAX_GUARD_PER_WAVE;
    const guardWeight = guardAllowed ? this.getGuardWeight() : 0;
    const isRush = this.activeBuffs.rushMs > 0;

    const legalIds = BOARD_SKILL_IDS.filter((id) => {
      if (id === 'skill-guard' && !guardAllowed) return false;
      const skill = BOARD_SKILLS[id];
      if (isRush && skill.blocksThorns) return false;
      if (
        skill.buffKey
        && this.activeBuffs[skill.buffKey] > 0
        && this.buffRestacks[skill.buffKey] >= MAX_BUFF_RESTACKS
      ) {
        return false;
      }
      return true;
    });

    const dedupedIds = excludeIds && excludeIds.size > 0
      ? legalIds.filter((id) => !excludeIds.has(id))
      : legalIds;
    const poolIds = dedupedIds.length > 0 ? dedupedIds : legalIds;
    const candidates = poolIds.map((id) => ({
      id,
      weight: id === 'skill-guard' ? guardWeight : 1.0,
    }));

    const totalWeight = candidates.reduce((sum, entry) => sum + entry.weight, 0);
    let cursor = clampedRoll(this.random) * totalWeight;
    for (const entry of candidates) {
      cursor -= entry.weight;
      if (cursor < 0) return entry.id;
    }
    return candidates[candidates.length - 1].id;
  }

  tryTriggerSkillChargeBurst(originIndex = null) {
    if (this.phase !== 'playing') return false;
    const config = getWaveConfig(this.wave);
    if (this.skillCharge < config.skillChargeTarget) return false;

    let activeSkillCount = 0;
    const activeSkillIds = new Set();
    for (const slot of this.slots) {
      if (slot.active && isSkillKind(slot.kind)) {
        activeSkillCount += 1;
        activeSkillIds.add(slot.kind);
      }
    }

    const available = config.maxActiveSkills - activeSkillCount;
    if (available <= 0) {
      this.skillCharge = config.skillChargeTarget;
      return false;
    }

    const toSpawn = Math.min(available, this.getEffectiveSkillBurstCount(config));
    const skillLifetimeMs = Math.max(MIN_SKILL_LIFETIME_MS, config.bubbleLifetimeMs);
    const excludeSlots = new Set();
    if (originIndex !== null && originIndex !== undefined) {
      excludeSlots.add(originIndex);
    }

    const spawnedIndices = [];
    for (let i = 0; i < toSpawn; i += 1) {
      const skillId = this.pickSkillId(activeSkillIds);
      const spawnedIndex = this.spawnInEmptySlot(skillId, skillLifetimeMs, 0, excludeSlots);
      if (spawnedIndex === null) break;
      spawnedIndices.push(spawnedIndex);
      excludeSlots.add(spawnedIndex);
      activeSkillIds.add(skillId);
      if (skillId === 'skill-guard') this.waveGuardSpawns += 1;
    }

    if (spawnedIndices.length === 0) {
      this.skillCharge = config.skillChargeTarget;
      return false;
    }

    this.lastSkillBurst = { count: spawnedIndices.length, indices: spawnedIndices };
    this.skillCharge = Math.min(
      config.skillChargeTarget - 1,
      Math.max(0, this.skillCharge - config.skillChargeTarget),
    );
    return true;
  }

  spawnNextBubble(
    isFrozen = this.activeBuffs.freezeMs > 0,
    isRush = this.activeBuffs.rushMs > 0,
    isSprint = this.waveRemainingMs <= FINAL_SPRINT_MS,
    isMagnet = this.activeBuffs.magnetMs > 0,
    isCannon = this.activeBuffs.cannonMs > 0,
  ) {
    let activeCount = 0;
    let activeThorns = 0;
    let activeGood = 0;
    let activeSkillCount = 0;
    const activeSkillIds = new Set();
    for (const slot of this.slots) {
      if (!slot.active) continue;
      activeCount += 1;
      if (slot.kind === 'thorn') activeThorns += 1;
      else if (isGoodKind(slot.kind)) activeGood += 1;
      else if (isSkillKind(slot.kind)) {
        activeSkillCount += 1;
        activeSkillIds.add(slot.kind);
      }
    }
    const config = getWaveConfig(this.wave);
    if (
      activeCount < BOARD_ROWS * BOARD_COLS
      && this.skillCharge >= config.skillChargeTarget
      && activeSkillCount < config.maxActiveSkills
    ) {
      if (this.tryTriggerSkillChargeBurst()) {
        this.spawnCount += 1;
        if (this.thornCooldownSpawns > 0) this.thornCooldownSpawns -= 1;
      }
      return 1;
    }

    const maxConcurrent = this.getEffectiveMaxConcurrent(isRush, isMagnet, isCannon);
    if (activeCount >= maxConcurrent) return 1;
    const skillLifetimeMs = Math.max(MIN_SKILL_LIFETIME_MS, config.bubbleLifetimeMs);

    if (isRush) {
      const goldenCutoff = Math.min(0.36, config.goldenChance + 0.08) + (isSprint ? SPRINT_GOLDEN_BONUS : 0);
      const isGolden = clampedRoll(this.random) < goldenCutoff;
      const spawned = this.spawnInEmptySlot(
        isGolden ? 'golden' : 'bubble',
        isGolden ? config.goldenLifetimeMs : config.bubbleLifetimeMs,
        0,
      );
      if (spawned !== null) {
        this.spawnCount += 1;
        if (this.thornCooldownSpawns > 0) this.thornCooldownSpawns -= 1;
      }
      return 1;
    }

    const maxNew = maxConcurrent - activeCount;
    if (this.wave >= 2 && this.spawnCount % 5 === 0 && maxNew >= 2) {
      const patternResult = buildPatternPlacements(this.slots, config, this.random, maxNew, {
        allowThorn: !isFrozen && this.waveSafeMs <= 0 && activeThorns < config.maxActiveThorns && this.thornCooldownSpawns === 0,
        isThornSlotAllowed: (index) => this.slotThornSafeCooldowns[index] <= 0,
      });
      if (patternResult) {
        for (const placement of patternResult.placements) {
          activateSlot(
            this.slots[placement.index],
            placement.kind,
            placement.durationMs,
            placement.armor,
          );
        }
        this.spawnCount += 1;
        if (patternResult.pattern === 'thorn-guard') {
          this.thornCooldownSpawns = 1;
          this.thornEligibleMisses = 0;
        } else if (this.thornCooldownSpawns > 0) {
          this.thornCooldownSpawns -= 1;
        }
        this.lastSpawnPattern = patternResult.pattern;
        return patternResult.intervalScale;
      }
    }

    const canSpawnThorn = !isFrozen
      && this.waveSafeMs <= 0
      && activeThorns < config.maxActiveThorns
      && activeGood > 0
      && this.thornCooldownSpawns === 0;
    const roll = clampedRoll(this.random);
    const skillChance = activeSkillCount >= config.maxActiveSkills ? 0 : config.skillChance;
    const maxThorn = Math.max(
      config.thornChance,
      0.92 - skillChance - config.armorChance - config.goldenChance,
    );
    const thornChance = canSpawnThorn
      ? Math.min(maxThorn, config.thornChance * (1 + this.thornEligibleMisses * THORN_PRD_STEP))
      : (isFrozen ? 0 : config.thornChance);
    const maxGolden = Math.max(
      config.goldenChance,
      0.92 - skillChance - thornChance - config.armorChance,
    );
    const goldenChance = isSprint
      ? Math.min(config.goldenChance + SPRINT_GOLDEN_BONUS, maxGolden)
      : config.goldenChance;

    let spawned = null;
    let spawnedThorn = false;
    if (roll < skillChance) {
      const skillId = this.pickSkillId(activeSkillIds);
      spawned = this.spawnInEmptySlot(skillId, skillLifetimeMs, 0);
      if (spawned !== null && skillId === 'skill-guard') this.waveGuardSpawns += 1;
    } else if (roll < skillChance + thornChance) {
      const safeExcluded = canSpawnThorn ? this.getThornExcludedIndices() : null;
      if (canSpawnThorn && safeExcluded.size < BOARD_ROWS * BOARD_COLS - activeCount) {
        spawned = this.spawnInEmptySlot('thorn', config.thornLifetimeMs, 0, safeExcluded);
        spawnedThorn = spawned !== null;
      } else {
        spawned = this.spawnInEmptySlot('bubble', config.bubbleLifetimeMs, 0);
      }
    } else if (roll < skillChance + thornChance + goldenChance) {
      spawned = this.spawnInEmptySlot('golden', config.goldenLifetimeMs, 0);
    } else if (roll < skillChance + thornChance + goldenChance + config.armorChance) {
      spawned = this.spawnInEmptySlot('armor', config.bubbleLifetimeMs, 1);
    } else {
      spawned = this.spawnInEmptySlot('bubble', config.bubbleLifetimeMs, 0);
    }
    if (spawned !== null) {
      this.spawnCount += 1;
      if (spawnedThorn) {
        this.thornCooldownSpawns = 1;
        this.thornEligibleMisses = 0;
      } else {
        if (this.thornCooldownSpawns > 0) this.thornCooldownSpawns -= 1;
        if (canSpawnThorn) this.thornEligibleMisses += 1;
      }
    }
    return 1;
  }

  getThornExcludedIndices() {
    const excluded = new Set();
    for (let i = 0; i < this.slotThornSafeCooldowns.length; i += 1) {
      if (!this.slots[i].active && this.slotThornSafeCooldowns[i] > 0) {
        excluded.add(i);
      }
    }
    return excluded;
  }

  advanceToNextWave() {
    this.wave += 1;
    this.wavePopped = 0;
    this.waveGuardSpawns = 0;
    this.thornCooldownSpawns = 0;
    this.thornEligibleMisses = 0;
    this.waveSafeMs = WAVE_TRANSITION_SAFE_MS;
    this.waveRemainingMs = WAVE_DURATION_MS;
    this.waveDamaged = false;
  }

  resolveWaveTimeout() {
    this.lastQuotaFailed = true;
    this.hearts = Math.max(0, this.hearts - 1);
    this.combo = 0;
    this.skillCharge = 0;
    this.comboIdleMs = 0;
    if (this.hearts === 0) {
      this.phase = 'gameover';
      this.gameOverReason = 'quota';
      return 'game-over';
    }
    this.advanceToNextWave();
    return 'quota-miss';
  }

  tryAdvanceClearedWave(allowCarryover = false) {
    const waveConfig = getWaveConfig(this.wave);
    if (this.wavePopped < waveConfig.targetPops) return false;

    const clearedWave = this.wave;
    const remainingMs = this.waveRemainingMs;
    const timeBonus = Math.ceil(remainingMs / 1000) * WAVE_TIME_BONUS_PER_SEC;
    const bonus = WAVE_CLEAR_BONUS + timeBonus;
    this.score += bonus;
    this.lastScoreDelta += bonus;

    let healed = false;
    if (!this.waveDamaged && this.hearts < MAX_HEARTS && clearedWave <= FREE_HEAL_MAX_WAVE) {
      this.hearts += 1;
      this.lastWaveHealed = true;
      healed = true;
    }

    for (const other of this.slots) {
      if (other.active && other.kind === 'thorn') {
        resetSlot(other);
      }
    }

    const nextConfig = getWaveConfig(this.wave + 1);
    const carryoverPops = allowCarryover
      ? Math.min(
          Math.max(0, this.wavePopped - waveConfig.targetPops),
          Math.max(0, nextConfig.targetPops - 1),
        )
      : 0;

    this.advanceToNextWave();
    this.wavePopped = carryoverPops;
    this.lastWaveCleared = {
      clearedWave,
      nextWave: this.wave,
      bonus,
      timeBonus,
      remainingMs,
      healed,
      carryoverPops,
    };
    return true;
  }

  applyDamage(reason, index) {
    this.hearts = Math.max(0, this.hearts - 1);
    this.combo = 0;
    this.skillCharge = 0;
    this.comboIdleMs = 0;
    this.waveDamaged = true;
    if (this.hearts === 0) {
      this.phase = 'gameover';
      this.gameOverReason = reason;
      return this.update('game-over', index);
    }
    return this.update('hurt', index);
  }

  findMagnetTarget(originRow, originCol, excludeIndex = -1) {
    let best = null;
    let bestDistSq = Infinity;
    let bestPriority = -1;

    for (const other of this.slots) {
      if (!other.active || !isGoodKind(other.kind) || other.index === excludeIndex) continue;
      const dr = other.row - originRow;
      const dc = other.col - originCol;
      const distSq = dr * dr + dc * dc;
      const priority = magnetKindPriority(other.kind);

      if (
        distSq < bestDistSq
        || (distSq === bestDistSq && priority > bestPriority)
        || (distSq === bestDistSq && priority === bestPriority && other.index < best.index)
      ) {
        best = other;
        bestDistSq = distSq;
        bestPriority = priority;
      }
    }

    return best;
  }

  popTargetSlot(slot, multiplier, rushMult) {
    const wasGolden = slot.kind === 'golden';
    resetSlot(slot);
    this.combo += 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.poppedCount += 1;
    this.wavePopped += 1;
    return Math.round(pointsForCombo(this.combo) * (wasGolden ? 3 : 1) * multiplier * rushMult);
  }

  tryTriggerCannonBlast(originIndex, originRow, originCol, rushMult) {
    if (this.activeBuffs.cannonMs <= 0) return 0;
    let blastScore = 0;
    const crossIndices = [];
    const detonatedThornIndices = [];
    const chainIndices = [];

    for (const other of this.slots) {
      if (!other.active || other.index === originIndex) continue;
      if (other.row !== originRow && other.col !== originCol) continue;
      if (isSkillKind(other.kind)) continue;
      if (isGoodKind(other.kind)) {
        const targetIndex = other.index;
        blastScore += this.popTargetSlot(other, CANNON_CROSS_MULTIPLIER, rushMult);
        crossIndices.push(targetIndex);
        this.lastClearedIndices.push(targetIndex);
      } else if (other.kind === 'thorn') {
        const thornIndex = other.index;
        resetSlot(other);
        detonatedThornIndices.push(thornIndex);
        this.lastClearedIndices.push(thornIndex);
      }
    }

    for (const thornIndex of detonatedThornIndices) {
      const thornRow = Math.floor(thornIndex / BOARD_COLS);
      const thornCol = thornIndex % BOARD_COLS;
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          const nr = thornRow + dr;
          const nc = thornCol + dc;
          if (nr < 0 || nr >= BOARD_ROWS || nc < 0 || nc >= BOARD_COLS) continue;
          const nIdx = nr * BOARD_COLS + nc;
          if (nIdx === originIndex) continue;
          const neighbor = this.slots[nIdx];
          if (!neighbor.active || isSkillKind(neighbor.kind)) continue;
          if (isGoodKind(neighbor.kind)) {
            blastScore += this.popTargetSlot(neighbor, CANNON_DETONATION_MULTIPLIER, rushMult);
            chainIndices.push(nIdx);
            this.lastClearedIndices.push(nIdx);
          } else if (neighbor.kind === 'thorn') {
            resetSlot(neighbor);
            this.lastClearedIndices.push(nIdx);
          }
        }
      }
    }

    if (crossIndices.length > 0 || detonatedThornIndices.length > 0) {
      this.lastCannonBlast = {
        originIndex,
        crossIndices,
        detonatedThornIndices,
        chainIndices,
      };
    }
    return blastScore;
  }

  tryTriggerMagnetChain(originIndex, originRow, originCol, rushMult) {
    if (this.activeBuffs.magnetMs <= 0) return 0;
    const target = this.findMagnetTarget(originRow, originCol, originIndex);
    if (!target) return 0;
    const targetIndex = target.index;
    const chainScore = this.popTargetSlot(target, 1, rushMult);
    this.lastClearedIndices.push(targetIndex);
    this.lastMagnetChain = { fromIndex: originIndex, toIndex: targetIndex };
    return chainScore;
  }

  select(index) {
    this.resetLastEvent();
    if (this.phase !== 'playing') return this.update('none');
    if (!Number.isInteger(index) || index < 0 || index >= this.slots.length) {
      return this.update('none');
    }

    const slot = this.slots[index];

    if (!slot.active) {
      if (this.slotMistakeCooldowns[index] > 0) return this.update('none');
      this.slotMistakeCooldowns[index] = MISTAKE_DEBOUNCE_MS;
      this.slotThornSafeCooldowns[index] = THORN_SAFE_COOLDOWN_MS;
      this.lastSelectedIndex = index;
      this.combo = 0;
      this.skillCharge = Math.floor(this.skillCharge / 2);
      this.comboIdleMs = 0;
      return this.update('empty-miss', index);
    }

    if (slot.kind === 'thorn') {
      if (slot.elapsedMs < THORN_ARMING_MS) {
        return this.update('none');
      }
      resetSlot(slot);
      this.slotThornSafeCooldowns[index] = THORN_SAFE_COOLDOWN_MS;
      this.lastSelectedIndex = index;
      this.lastClearedIndices = [index];
      if (this.shields > 0) {
        this.shields -= 1;
        this.comboIdleMs = 0;
        this.lastShieldBlocked = 'thorn';
        return this.update('shield-block', index);
      }
      return this.applyDamage('thorn', index);
    }

    if (slot.kind === 'armor' && slot.armor > 0) {
      this.lastSelectedIndex = index;
      this.slotThornSafeCooldowns[index] = THORN_SAFE_COOLDOWN_MS;
      const quickPop = slot.elapsedMs <= QUICK_POP_WINDOW_MS;
      const rushMult = this.activeBuffs.rushMs > 0 ? RUSH_SCORE_MULTIPLIER : 1;
      slot.armor = 0;
      slot.elapsedMs = Math.max(0, slot.elapsedMs - ARMOR_EXTEND_MS);
      this.combo += 1;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.skillCharge += this.computeSkillChargeGain({ quickPop, wasGolden: false });
      this.comboIdleMs = 0;
      this.applyHitExtension();
      let gained = Math.round(pointsForCombo(this.combo) * (quickPop ? 1.5 : 1) * rushMult);
      const cannonGained = this.tryTriggerCannonBlast(index, slot.row, slot.col, rushMult);
      const chainGained = this.tryTriggerMagnetChain(index, slot.row, slot.col, rushMult);
      gained += cannonGained + chainGained;
      this.score += gained;
      this.lastScoreDelta = gained;
      if (this.lastClearedIndices.length > 0) {
        this.tryAdvanceClearedWave(false);
      }
      this.tryTriggerSkillChargeBurst(index);
      this.refillIfOffensiveBoardEmpty();
      return this.update('armor-break', index);
    }

    if (isSkillKind(slot.kind)) {
      return this.triggerSkill(slot);
    }

    const originRow = slot.row;
    const originCol = slot.col;
    const wasGolden = slot.kind === 'golden';
    const quickPop = slot.elapsedMs <= QUICK_POP_WINDOW_MS;
    resetSlot(slot);
    this.slotThornSafeCooldowns[index] = THORN_SAFE_COOLDOWN_MS;
    this.lastSelectedIndex = index;
    this.lastClearedIndices = [index];
    this.combo += 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.skillCharge += this.computeSkillChargeGain({ quickPop, wasGolden });
    this.comboIdleMs = 0;
    this.applyHitExtension();
    this.poppedCount += 1;
    this.wavePopped += 1;
    if (quickPop) this.quickPopCount += 1;
    this.lastQuickPop = quickPop;

    const rushMult = this.activeBuffs.rushMs > 0 ? RUSH_SCORE_MULTIPLIER : 1;
    const goldenMult = wasGolden ? 3 : 1;
    const quickMult = quickPop ? 1.5 : 1;
    let gained = Math.round(pointsForCombo(this.combo) * goldenMult * quickMult * rushMult);
    gained += this.tryTriggerCannonBlast(index, originRow, originCol, rushMult);
    gained += this.tryTriggerMagnetChain(index, originRow, originCol, rushMult);

    this.score += gained;
    this.lastScoreDelta = gained;
    this.tryAdvanceClearedWave(false);
    this.tryTriggerSkillChargeBurst(index);
    this.refillIfOffensiveBoardEmpty();

    return this.update(quickPop ? 'quick-pop' : 'pop', index);
  }

  triggerSkill(slot) {
    const skill = BOARD_SKILLS[slot.kind];
    const originIndex = slot.index;
    const originRow = slot.row;
    const originCol = slot.col;

    resetSlot(slot);
    this.slotThornSafeCooldowns[originIndex] = THORN_SAFE_COOLDOWN_MS;
    this.lastSelectedIndex = originIndex;
    this.combo += 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.comboIdleMs = 0;
    this.poppedCount += 1;
    this.wavePopped += 1;
    this.skillsTriggered += 1;

    const rushMult = this.activeBuffs.rushMs > 0 ? RUSH_SCORE_MULTIPLIER : 1;
    const scaledBase = Math.round(skill.baseScore * getComboMultiplier(this.combo) * rushMult);
    const ctx = {
      skill,
      originIndex,
      rushMult,
      scaledBase,
      affectedIndices: [],
      clearedIndices: [],
      extraMeta: {},
      waveHandled: false,
    };

    SKILL_HANDLERS[skill.id](this, ctx);

    this.lastClearedIndices = [originIndex, ...ctx.clearedIndices];
    this.lastSkillTriggered = {
      id: skill.id,
      name: skill.name,
      icon: skill.icon,
      row: originRow,
      col: originCol,
      affectedIndices: ctx.affectedIndices,
      clearedIndices: ctx.clearedIndices,
      ...ctx.extraMeta,
    };
    if (!ctx.waveHandled) {
      this.tryAdvanceClearedWave(false);
    }
    this.skillCharge = Math.min(this.skillCharge, getWaveConfig(this.wave).skillChargeTarget);
    this.refillIfOffensiveBoardEmpty();

    return this.update(skill.id, originIndex);
  }

  advanceTime(milliseconds) {
    if (this.phase !== 'playing') {
      return this.update('none');
    }

    const elapsed = Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : 0;
    if (elapsed <= 0) return this.update('none');

    this.resetLastEvent();
    let remaining = elapsed;
    let emittedEffect = 'none';

    while (remaining > EPSILON_MS && this.phase === 'playing') {
      const nextBoundary = this.getNextTimerRemainingMs();
      const step = Math.min(remaining, Math.max(EPSILON_MS, nextBoundary));
      const frozenDuringStep = this.activeBuffs.freezeMs > 0;
      const rushDuringStep = this.activeBuffs.rushMs > 0;
      const hasTappableDuringStep = this.hasTappableTarget();

      if (!frozenDuringStep) {
        this.waveRemainingMs = Math.max(0, this.waveRemainingMs - step);
      }
      for (const key of BUFF_KEYS) {
        this.activeBuffs[key] = decayBuffMs(this.activeBuffs[key], step);
        if (this.activeBuffs[key] <= 0) {
          this.buffExtendBudgets[key] = 0;
          this.buffRestacks[key] = 0;
        }
      }
      this.spawnTimerMs = Math.max(0, this.spawnTimerMs - step);
      if (this.waveSafeMs > 0) {
        this.waveSafeMs = Math.max(0, this.waveSafeMs - step);
      }

      if (this.combo > 0 && !frozenDuringStep && !rushDuringStep && hasTappableDuringStep) {
        this.comboIdleMs += step;
        if (this.comboIdleMs >= COMBO_DECAY_WINDOW_MS - EPSILON_MS) {
          this.combo = 0;
          this.comboIdleMs = 0;
        }
      }

      for (let i = 0; i < this.slotMistakeCooldowns.length; i += 1) {
        if (this.slotMistakeCooldowns[i] > 0) {
          this.slotMistakeCooldowns[i] = Math.max(0, this.slotMistakeCooldowns[i] - step);
        }
        if (this.slotThornSafeCooldowns[i] > 0) {
          this.slotThornSafeCooldowns[i] = Math.max(0, this.slotThornSafeCooldowns[i] - step);
        }
      }

      if (!frozenDuringStep) {
        for (const slot of this.slots) {
          if (!slot.active) continue;
          slot.elapsedMs += step;
          if (slot.elapsedMs + EPSILON_MS < slot.durationMs) continue;
          const expiredKind = slot.kind;
          const expiredIndex = slot.index;
          resetSlot(slot);
          if (isSkillKind(expiredKind)) {
            const config = getWaveConfig(this.wave);
            if (this.skillCharge > 0 && this.skillCharge < Math.floor(config.skillChargeTarget / 2)) {
              this.skillCharge = Math.min(
                config.skillChargeTarget - 1,
                this.skillCharge + SKILL_EXPIRE_CHARGE_REFUND,
              );
            }
            continue;
          }
          if (!isGoodKind(expiredKind)) continue;
          this.lastExpiredIndices.push(expiredIndex);
        }
      }

      if (!frozenDuringStep && this.waveRemainingMs <= EPSILON_MS) {
        emittedEffect = this.resolveWaveTimeout();
      }

      if (this.phase === 'playing' && this.spawnTimerMs <= EPSILON_MS) {
        const nextInterval = this.getEffectiveSpawnIntervalMs();
        const intervalScale = this.spawnNextBubble();
        this.spawnTimerMs = Math.max(MIN_SPAWN_INTERVAL_MS, Math.round(nextInterval * intervalScale));
      }

      remaining -= step;
    }

    return this.update(emittedEffect);
  }

  getSnapshot() {
    const config = getWaveConfig(this.wave);
    return {
      phase: this.phase,
      gameOverReason: this.gameOverReason,
      wave: this.wave,
      waveRemainingMs: this.waveRemainingMs,
      waveDurationMs: WAVE_DURATION_MS,
      wavePopped: this.wavePopped,
      waveTarget: config.targetPops,
      waveTheme: config.theme,
      waveThemeLabel: config.themeLabel,
      waveThemeShortLabel: config.themeShortLabel,
      waveDamaged: this.waveDamaged,
      waveGuardSpawns: this.waveGuardSpawns,
      isFinalSprint: this.phase === 'playing' && this.waveRemainingMs <= FINAL_SPRINT_MS,
      hearts: this.hearts,
      maxHearts: MAX_HEARTS,
      shields: this.shields,
      maxShields: MAX_SHIELDS,
      score: this.score,
      rank: getRankForScore(this.score),
      combo: this.combo,
      maxCombo: this.maxCombo,
      comboSinceSkill: this.skillCharge,
      skillCharge: this.skillCharge,
      skillChargeTarget: config.skillChargeTarget,
      maxActiveSkills: config.maxActiveSkills,
      nextSkillBurstCount: this.getEffectiveSkillBurstCount(config),
      poppedCount: this.poppedCount,
      quickPopCount: this.quickPopCount,
      skillsTriggered: this.skillsTriggered,
      activeBuffs: {
        freezeMs: this.activeBuffs.freezeMs,
        magnetMs: this.activeBuffs.magnetMs,
        rushMs: this.activeBuffs.rushMs,
        cannonMs: this.activeBuffs.cannonMs,
      },
      rows: BOARD_ROWS,
      cols: BOARD_COLS,
      slots: this.slots.map((slot) => ({ ...slot })),
      activeIndices: this.getActiveIndices(),
      lastSelectedIndex: this.lastSelectedIndex,
      lastClearedIndices: [...this.lastClearedIndices],
      lastScoreDelta: this.lastScoreDelta,
      lastSkillTriggered: this.lastSkillTriggered
        ? {
            ...this.lastSkillTriggered,
            affectedIndices: [...this.lastSkillTriggered.affectedIndices],
            clearedIndices: [...this.lastSkillTriggered.clearedIndices],
            ...(this.lastSkillTriggered.devouredGoodIndices
              ? { devouredGoodIndices: [...this.lastSkillTriggered.devouredGoodIndices] }
              : {}),
            ...(this.lastSkillTriggered.encoreIndices
              ? { encoreIndices: [...this.lastSkillTriggered.encoreIndices] }
              : {}),
          }
        : null,
      lastWaveHealed: this.lastWaveHealed,
      lastQuickPop: this.lastQuickPop,
      lastExpiredIndices: [...this.lastExpiredIndices],
      lastMagnetChain: this.lastMagnetChain ? { ...this.lastMagnetChain } : null,
      lastCannonBlast: this.lastCannonBlast
        ? {
            originIndex: this.lastCannonBlast.originIndex,
            crossIndices: [...this.lastCannonBlast.crossIndices],
            detonatedThornIndices: [...this.lastCannonBlast.detonatedThornIndices],
            chainIndices: [...this.lastCannonBlast.chainIndices],
          }
        : null,
      lastQuotaFailed: this.lastQuotaFailed,
      lastGuardOutcome: this.lastGuardOutcome,
      lastShieldBlocked: this.lastShieldBlocked,
      lastWaveCleared: this.lastWaveCleared ? { ...this.lastWaveCleared } : null,
      lastSpawnPattern: this.lastSpawnPattern,
      lastBuffExtendMs: this.lastBuffExtendMs,
      lastSkillBurst: this.lastSkillBurst
        ? {
            count: this.lastSkillBurst.count,
            indices: [...this.lastSkillBurst.indices],
          }
        : null,
    };
  }

  update(effect = 'none', effectIndex) {
    return { snapshot: this.getSnapshot(), effect, effectIndex };
  }
}
