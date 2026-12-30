import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BASE_POINTS,
  CANNON_CROSS_MULTIPLIER,
  CANNON_DETONATION_MULTIPLIER,
  CANNON_INSTANT_SPAWNS,
  CANNON_REFILL_TARGET,
  COMBO_BONUS_CAP,
  COMBO_DECAY_WINDOW_MS,
  FINAL_SPRINT_MS,
  FREE_HEAL_MAX_WAVE,
  GameSession,
  getComboMultiplier,
  getRankForScore,
  MAGNET_INSTANT_SPAWNS,
  MAGNET_REFILL_TARGET,
  MAX_BUFF_RESTACKS,
  MAX_GUARD_PER_WAVE,
  MAX_HEARTS,
  MAX_SHIELDS,
  MIN_SKILL_LIFETIME_MS,
  MISTAKE_DEBOUNCE_MS,
  OFFENSIVE_EMPTY_REFILL_MS,
  THORN_ARMING_MS,
  THORN_SAFE_COOLDOWN_MS,
  WAVE_TRANSITION_SAFE_MS,
  pointsForCombo,
  QUICK_POP_WINDOW_MS,
  RANKS,
  RUSH_SCORE_MULTIPLIER,
  SKILL_CHARGE_BASE,
  SKILL_CHARGE_GOLDEN_BONUS,
  SKILL_CHARGE_QUICK_BONUS,
  SKILL_CHARGE_SPRINT_BONUS,
  SKILL_COMBO_GUARANTEE,
  SKILL_EXPIRE_CHARGE_REFUND,
  SKILL_EXPIRE_PITY_REFUND,
  VORTEX_BASE_MULTIPLIER,
  VORTEX_CROWD_MULTIPLIER,
  VORTEX_CROWD_THRESHOLD,
  VORTEX_ENCORE_COUNT,
  WAVE_CLEAR_BONUS,
  WAVE_DURATION_MS,
  WAVE_TIME_BONUS_PER_SEC,
} from './GameSession.js';
import { BOARD_COLS, BOARD_ROWS, createEmptySlots, createSeededRandom } from './level.js';
import { buildPatternPlacements, SPAWN_PATTERN_IDS } from './patterns.js';
import {
  BOARD_SKILL_IDS,
  BOARD_SKILLS,
  getSkill,
  TIMED_BUFF_FALLBACK_ORDER,
  TIMED_SKILL_IDS,
} from './skills.js';
import {
  resolveChargeMeterState,
  resolveGameOverGap,
  resolveSkillPanelState,
} from '../../ui/AppUI.js';
import { getWaveConfig, GOLD_BLITZ_THORN_SCALE } from './waves.js';

function setSlot(session, index, overrides) {
  const slot = session.slots[index];
  Object.assign(slot, {
    active: true,
    kind: 'bubble',
    armor: 0,
    elapsedMs: 0,
    durationMs: 2000,
    ...overrides,
  });
  return slot;
}

function clearAllSlots(session) {
  for (const slot of session.slots) {
    slot.active = false;
    slot.kind = 'empty';
    slot.armor = 0;
    slot.elapsedMs = 0;
    slot.durationMs = 0;
  }
}

test('skills.js 注册表契约完整（6 技能：含舞台礼炮、护心泡与吞噬旋涡）', () => {
  assert.deepEqual(BOARD_SKILL_IDS, [
    'skill-freeze',
    'skill-vortex',
    'skill-magnet',
    'skill-rush',
    'skill-guard',
    'skill-cannon',
  ]);
  assert.deepEqual(BOARD_SKILLS['skill-freeze'], {
    id: 'skill-freeze',
    name: '寒霜沙漏',
    shortLabel: '寒霜',
    icon: 'sprites/skill-freeze',
    accent: '#4ea8de',
    buffKey: 'freezeMs',
    durationMs: 5000,
    maxDurationMs: 8500,
    hitExtendMs: 0,
    maxHitExtendMs: 0,
    baseScore: 25,
    fallbackOrder: 3,
    blocksThorns: true,
    toastText: '寒霜沙漏！冻停计时清雷',
    description: '冻住波次与目标计时，清空炸弹羊',
  });
  assert.deepEqual(BOARD_SKILLS['skill-vortex'], {
    id: 'skill-vortex',
    name: '秘法戏帽',
    shortLabel: '戏帽',
    icon: 'sprites/skill-vortex',
    accent: '#9b66f2',
    buffKey: null,
    durationMs: 0,
    maxDurationMs: 0,
    hitExtendMs: 0,
    maxHitExtendMs: 0,
    baseScore: 30,
    fallbackOrder: -1,
    blocksThorns: false,
    toastText: '秘法戏帽！清雷收割',
    description: '清雷收割全盘目标，溢出结转下波',
  });
  assert.deepEqual(BOARD_SKILLS['skill-magnet'], {
    id: 'skill-magnet',
    name: '雷音磁铁',
    shortLabel: '磁铁',
    icon: 'sprites/skill-magnet',
    accent: '#ff6fa5',
    buffKey: 'magnetMs',
    durationMs: 6500,
    maxDurationMs: 11000,
    hitExtendMs: 150,
    maxHitExtendMs: 2500,
    baseScore: 25,
    fallbackOrder: 2,
    blocksThorns: false,
    toastText: '雷音磁铁！电弧连爆',
    description: '命中与破盔电弧连爆，击破续时',
  });
  assert.deepEqual(BOARD_SKILLS['skill-rush'], {
    id: 'skill-rush',
    name: '黄金号角',
    shortLabel: '号角',
    icon: 'sprites/skill-rush',
    accent: '#f5b700',
    buffKey: 'rushMs',
    durationMs: 6500,
    maxDurationMs: 11000,
    hitExtendMs: 150,
    maxHitExtendMs: 2500,
    baseScore: 25,
    fallbackOrder: 0,
    blocksThorns: true,
    toastText: '黄金号角！1.5× 狂欢',
    description: '1.5× 得分、无新雷保连、击破续时',
  });
  assert.deepEqual(BOARD_SKILLS['skill-guard'], {
    id: 'skill-guard',
    name: '翡翠护符',
    shortLabel: '护符',
    icon: 'sprites/skill-guard',
    accent: '#27c993',
    buffKey: null,
    durationMs: 0,
    maxDurationMs: 0,
    hitExtendMs: 0,
    maxHitExtendMs: 0,
    baseScore: 25,
    fallbackOrder: -1,
    blocksThorns: false,
    toastText: '翡翠护符！',
    description: '回 1 心或加 1 盾，防 1 次炸弹',
  });
  assert.deepEqual(BOARD_SKILLS['skill-cannon'], {
    id: 'skill-cannon',
    name: '舞台礼炮',
    shortLabel: '礼炮',
    icon: 'sprites/skill-cannon',
    accent: '#ff6b35',
    buffKey: 'cannonMs',
    durationMs: 6000,
    maxDurationMs: 10000,
    hitExtendMs: 150,
    maxHitExtendMs: 2500,
    baseScore: 25,
    fallbackOrder: 1,
    blocksThorns: false,
    toastText: '舞台礼炮！十字爆破引雷',
    description: '十字爆破扫雷殉爆，击破续时',
  });
  assert.deepEqual(TIMED_SKILL_IDS, ['skill-freeze', 'skill-magnet', 'skill-rush', 'skill-cannon']);
  assert.deepEqual(TIMED_BUFF_FALLBACK_ORDER, ['skill-rush', 'skill-cannon', 'skill-magnet', 'skill-freeze']);
  assert.equal(getSkill('skill-magnet')?.name, '雷音磁铁');
  assert.equal(getSkill('skill-guard')?.name, '翡翠护符');
  assert.equal(getSkill('skill-cannon')?.name, '舞台礼炮');
  assert.equal(getSkill('unknown'), null);
  assert.equal(getSkill('toString'), null);
});

test('waves.js 18s 波次、递增配额、主题波次与后期上限符合 stage-lambs 契约', () => {
  assert.equal(WAVE_DURATION_MS, 18000);
  assert.equal(FINAL_SPRINT_MS, 5000);

  const w1 = getWaveConfig(1);
  assert.deepEqual(w1, {
    wave: 1,
    theme: 'standard',
    themeLabel: '',
    themeShortLabel: '',
    targetPops: 12,
    spawnIntervalMs: 620,
    maxConcurrent: 6,
    bubbleLifetimeMs: 2000,
    goldenLifetimeMs: 1400,
    thornLifetimeMs: 1850,
    maxActiveThorns: 1,
    skillChargeTarget: 8,
    maxActiveSkills: 1,
    baseSkillBurstCount: 1,
    armorChance: 0.12,
    goldenChance: 0.10,
    thornChance: 0.10,
    skillChance: 0.07,
  });

  const w2 = getWaveConfig(2);
  assert.equal(w2.targetPops, 15);
  assert.equal(w2.theme, 'standard');
  assert.equal(w2.spawnIntervalMs, 584);
  assert.equal(w2.maxConcurrent, 7);

  const w3 = getWaveConfig(3);
  assert.equal(w3.theme, 'armor-rush');
  assert.equal(w3.themeLabel, '铁盔突袭');
  assert.equal(w3.themeShortLabel, '铁盔');
  assert.equal(w3.targetPops, 18);
  assert.equal(w3.armorChance, 0.27); // 0.12 + 0.03 + 0.12

  const w6 = getWaveConfig(6);
  assert.equal(w6.theme, 'gold-blitz');
  assert.equal(w6.themeLabel, '金星狂欢');
  assert.equal(w6.themeShortLabel, '金星');
  assert.equal(w6.goldenChance, 0.245); // 0.10 + 0.025 + 0.12
  assert.equal(w6.thornChance, Math.round(Math.min(0.30, 0.10 + 5 * 0.018) * GOLD_BLITZ_THORN_SCALE * 1000) / 1000);
  assert.equal(w6.spawnIntervalMs, Math.max(200, Math.round((620 - 5 * 36) * 0.9)));

  const w12 = getWaveConfig(12);
  assert.equal(w12.maxConcurrent, 16);

  const w13 = getWaveConfig(13);
  assert.equal(w13.bubbleLifetimeMs, 1250);
  assert.equal(w13.goldenLifetimeMs, 1000);
  assert.equal(w13.thornLifetimeMs, 900);

  const w15 = getWaveConfig(15);
  assert.equal(w15.targetPops, 54);
  assert.equal(w15.spawnIntervalMs, 200);
  assert.equal(w15.maxConcurrent, 16);

  const w20 = getWaveConfig(20);
  assert.equal(w20.targetPops, 54);
  assert.equal(w20.spawnIntervalMs, 200);
  assert.equal(w20.maxConcurrent, 16);
  assert.equal(w20.bubbleLifetimeMs, 1250);
  assert.equal(w20.goldenLifetimeMs, 1000);
  assert.equal(w20.thornLifetimeMs, 900);
  assert.equal(w20.maxActiveThorns, 4);
  assert.equal(w20.armorChance, 0.26);
  assert.equal(w20.goldenChance, 0.16);
  assert.equal(w20.thornChance, 0.30);
  assert.equal(w20.skillChance, 0.14);
  assert.equal(w20.skillChargeTarget, 4);
  assert.equal(w20.maxActiveSkills, 3);
  assert.equal(w20.baseSkillBurstCount, 2);
  assert.equal(getWaveConfig(6).skillChance, 0.125); // 0.07 + 5*0.005 + 0.03
  assert.equal(getWaveConfig(18).skillChance, 0.17); // capped at 0.17 on gold-blitz
  assert.ok(w20.armorChance + w20.goldenChance + w20.thornChance + w20.skillChance <= 1);
  assert.ok(getWaveConfig(15).armorChance <= 0.38);
  assert.ok(getWaveConfig(18).goldenChance <= 0.30);
  for (let wave = 1; wave <= 30; wave += 1) {
    const cfg = getWaveConfig(wave);
    assert.ok(
      cfg.thornLifetimeMs <= cfg.bubbleLifetimeMs,
      `wave ${wave} thornLifetimeMs (${cfg.thornLifetimeMs}) should not exceed bubbleLifetimeMs (${cfg.bubbleLifetimeMs})`,
    );
    assert.ok(cfg.maxActiveThorns >= 1 && cfg.maxActiveThorns <= 4);
    assert.ok(
      cfg.armorChance + cfg.goldenChance + cfg.thornChance + cfg.skillChance <= 1,
      `wave ${wave} total special chances must not exceed 1.0`,
    );
  }
  assert.equal(getWaveConfig(2).skillChargeTarget, 8);
  assert.equal(getWaveConfig(3).skillChargeTarget, 7);
  assert.equal(getWaveConfig(4).skillChargeTarget, 7);
  assert.equal(getWaveConfig(5).skillChargeTarget, 6);
  assert.equal(getWaveConfig(7).skillChargeTarget, 6);
  assert.equal(getWaveConfig(8).skillChargeTarget, 5);
  assert.equal(getWaveConfig(10).skillChargeTarget, 5);
  assert.equal(getWaveConfig(11).skillChargeTarget, 4);
  assert.equal(getWaveConfig(3).maxActiveSkills, 1);
  assert.equal(getWaveConfig(4).maxActiveSkills, 2);
  assert.equal(getWaveConfig(7).maxActiveSkills, 2);
  assert.equal(getWaveConfig(8).maxActiveSkills, 3);
  assert.equal(getWaveConfig(7).baseSkillBurstCount, 1);
  assert.equal(getWaveConfig(8).baseSkillBurstCount, 2);
  assert.equal(getWaveConfig(2).maxActiveThorns, 1);
  assert.equal(getWaveConfig(3).maxActiveThorns, 2);
  assert.equal(getWaveConfig(6).maxActiveThorns, 2);
  assert.equal(getWaveConfig(7).maxActiveThorns, 3);
  assert.equal(getWaveConfig(10).maxActiveThorns, 3);
  assert.equal(getWaveConfig(11).maxActiveThorns, 4);
});

test('patterns.js 支持全部 4 种 4x6 空间阵型与空位不足回退', () => {
  assert.deepEqual(SPAWN_PATTERN_IDS, ['row-trio', 'diag-twin', 'thorn-guard', 'corner-pair']);
  const baseConfig = getWaveConfig(2);
  const empty = createEmptySlots();

  assert.equal(buildPatternPlacements(empty, baseConfig, () => 0, 1), null);
  assert.equal(buildPatternPlacements(empty, baseConfig, () => 0, 0), null);

  // row-trio (roll 0 -> index 0)
  const rowTrio = buildPatternPlacements(empty, baseConfig, () => 0, 3);
  assert.equal(rowTrio.pattern, 'row-trio');
  assert.equal(rowTrio.intervalScale, 1.35);
  assert.equal(rowTrio.placements.length, 3);
  assert.equal(rowTrio.placements[0].kind, 'bubble');
  assert.equal(rowTrio.placements[1].index, rowTrio.placements[0].index + 1);
  assert.equal(rowTrio.placements[2].index, rowTrio.placements[0].index + 2);
  assert.equal(
    Math.floor(rowTrio.placements[0].index / BOARD_COLS),
    Math.floor(rowTrio.placements[2].index / BOARD_COLS),
  );

  // maxNew = 2 skips row-trio and falls through to diag-twin
  const diagFallback = buildPatternPlacements(empty, baseConfig, () => 0, 2);
  assert.equal(diagFallback.pattern, 'diag-twin');
  assert.equal(diagFallback.intervalScale, 1.25);
  assert.equal(diagFallback.placements.length, 2);

  // diag-twin on gold-blitz spawns 2 golden bubbles
  const goldDiag = buildPatternPlacements(empty, getWaveConfig(6), () => 0.3, 2);
  assert.equal(goldDiag.pattern, 'diag-twin');
  assert.deepEqual(goldDiag.placements.map((p) => p.kind), ['golden', 'golden']);
  const [d0, d1] = goldDiag.placements.map((p) => empty[p.index]);
  assert.equal(Math.abs(d0.row - d1.row), 1);
  assert.equal(Math.abs(d0.col - d1.col), 1);

  // thorn-guard spawns 1 golden + 1 orthogonally adjacent thorn
  const thornGuard = buildPatternPlacements(empty, baseConfig, () => 0.55, 2);
  assert.equal(thornGuard.pattern, 'thorn-guard');
  assert.equal(thornGuard.intervalScale, 1.20);
  const kinds = thornGuard.placements.map((p) => p.kind).sort();
  assert.deepEqual(kinds, ['golden', 'thorn']);
  const [g0, g1] = thornGuard.placements.map((p) => empty[p.index]);
  assert.equal(Math.abs(g0.row - g1.row) + Math.abs(g0.col - g1.col), 1);

  // allowThorn: false skips thorn-guard and falls through to corner-pair
  const skippedThorn = buildPatternPlacements(empty, baseConfig, () => 0.55, 2, {
    allowThorn: false,
  });
  assert.equal(skippedThorn.pattern, 'corner-pair');

  // isThornSlotAllowed keeps thorn off excluded slots
  const onlyCornerSafe = buildPatternPlacements(empty, baseConfig, () => 0.55, 2, {
    isThornSlotAllowed: (index) => index === 0,
  });
  assert.equal(onlyCornerSafe.pattern, 'thorn-guard');
  assert.equal(onlyCornerSafe.placements.find((p) => p.kind === 'thorn').index, 0);

  // All thorn slots excluded falls through to next pattern
  const noSafeThornSlot = buildPatternPlacements(empty, baseConfig, () => 0.55, 2, {
    isThornSlotAllowed: () => false,
  });
  assert.equal(noSafeThornSlot.pattern, 'corner-pair');

  // corner-pair center symmetry (standard vs armor-rush)
  const cornerStd = buildPatternPlacements(empty, baseConfig, () => 0.8, 2);
  assert.equal(cornerStd.pattern, 'corner-pair');
  assert.equal(cornerStd.intervalScale, 1.25);
  assert.deepEqual(cornerStd.placements.map((p) => p.kind), ['bubble', 'bubble']);
  assert.equal(
    cornerStd.placements[0].index + cornerStd.placements[1].index,
    BOARD_ROWS * BOARD_COLS - 1,
  );

  const cornerArmor = buildPatternPlacements(empty, getWaveConfig(3), () => 0.8, 2);
  assert.equal(cornerArmor.pattern, 'corner-pair');
  assert.deepEqual(cornerArmor.placements.map((p) => p.kind).sort(), ['armor', 'bubble']);
  const armorPiece = cornerArmor.placements.find((p) => p.kind === 'armor');
  assert.equal(armorPiece.armor, 1);

  // Crowded board with only 1 empty slot returns null
  const crowded = createEmptySlots().map((s, i) => ({ ...s, active: i !== 23 }));
  assert.equal(buildPatternPlacements(crowded, baseConfig, () => 0, 5), null);
});

test('level.js 创建 4x6 (24孔) 空盘面与确定性随机', () => {
  assert.equal(BOARD_ROWS, 6);
  assert.equal(BOARD_COLS, 4);
  const slots = createEmptySlots();
  assert.equal(slots.length, 24);
  assert.deepEqual(slots[0], {
    index: 0,
    row: 0,
    col: 0,
    active: false,
    kind: 'empty',
    armor: 0,
    elapsedMs: 0,
    durationMs: 0,
  });
  assert.deepEqual(slots[23], {
    index: 23,
    row: 5,
    col: 3,
    active: false,
    kind: 'empty',
    armor: 0,
    elapsedMs: 0,
    durationMs: 0,
  });
  const r1 = createSeededRandom(42);
  const r2 = createSeededRandom(42);
  assert.equal(r1(), r2());
  assert.equal(r1(), r2());
});

test('重校准段位、分段连击倍率与加分计算准确', () => {
  assert.deepEqual(RANKS.map((r) => [r.id, r.minScore, r.label]), [
    ['king', 60000, '百老汇王者'],
    ['diamond', 42000, '钻石大师'],
    ['platinum', 24000, '铂金台柱'],
    ['gold', 12000, '黄金名角'],
    ['silver', 4000, '白银号手'],
    ['bronze', 0, '青铜戏票'],
  ]);
  assert.equal(getRankForScore(0).id, 'bronze');
  assert.equal(getRankForScore(3999).id, 'bronze');
  assert.equal(getRankForScore(4000).id, 'silver');
  assert.equal(getRankForScore(12000).id, 'gold');
  assert.equal(getRankForScore(24000).id, 'platinum');
  assert.equal(getRankForScore(42000).id, 'diamond');
  assert.equal(getRankForScore(60000).id, 'king');

  assert.equal(COMBO_BONUS_CAP, 15);
  assert.equal(getComboMultiplier(1), 1.0);
  assert.equal(getComboMultiplier(9), 1.0);
  assert.equal(getComboMultiplier(10), 1.25);
  assert.equal(getComboMultiplier(24), 1.25);
  assert.equal(getComboMultiplier(25), 1.5);
  assert.equal(getComboMultiplier(49), 1.5);
  assert.equal(getComboMultiplier(50), 2.0);

  assert.equal(pointsForCombo(1), BASE_POINTS);
  assert.equal(pointsForCombo(3), BASE_POINTS + 2);
  assert.equal(pointsForCombo(10), Math.round((BASE_POINTS + 9) * 1.25)); // 24
  assert.equal(pointsForCombo(25), Math.round((BASE_POINTS + 15) * 1.5)); // 38
  assert.equal(pointsForCombo(50), Math.round((BASE_POINTS + COMBO_BONUS_CAP) * 2.0)); // 50
});

test('start() 初始化完整快照（含新字段）并生成 3 颗开局可点气泡', () => {
  const session = new GameSession(createSeededRandom(123));
  const { snapshot, effect } = session.start();
  assert.equal(effect, 'start');
  assert.equal(snapshot.phase, 'playing');
  assert.equal(snapshot.gameOverReason, null);
  assert.equal(snapshot.wave, 1);
  assert.equal(snapshot.waveRemainingMs, WAVE_DURATION_MS);
  assert.equal(snapshot.waveDurationMs, WAVE_DURATION_MS);
  assert.equal(snapshot.wavePopped, 0);
  assert.equal(snapshot.waveTarget, 12);
  assert.equal(snapshot.waveTheme, 'standard');
  assert.equal(snapshot.waveThemeLabel, '');
  assert.equal(snapshot.waveThemeShortLabel, '');
  assert.equal(snapshot.isFinalSprint, false);
  assert.equal(snapshot.waveDamaged, false);
  assert.equal(snapshot.hearts, MAX_HEARTS);
  assert.equal(snapshot.maxHearts, MAX_HEARTS);
  assert.equal(snapshot.shields, 0);
  assert.equal(snapshot.maxShields, MAX_SHIELDS);
  assert.equal(snapshot.waveGuardSpawns, 0);
  assert.equal(snapshot.score, 0);
  assert.equal(snapshot.rank.id, 'bronze');
  assert.equal(snapshot.combo, 0);
  assert.equal(snapshot.maxCombo, 0);
  assert.equal(snapshot.comboSinceSkill, 0);
  assert.equal(snapshot.skillCharge, 0);
  assert.equal(snapshot.skillChargeTarget, 8);
  assert.equal(snapshot.maxActiveSkills, 1);
  assert.equal(snapshot.nextSkillBurstCount, 1);
  assert.equal(snapshot.lastSkillBurst, null);
  assert.equal(snapshot.poppedCount, 0);
  assert.equal(snapshot.quickPopCount, 0);
  assert.equal(snapshot.skillsTriggered, 0);
  assert.deepEqual(snapshot.activeBuffs, { freezeMs: 0, magnetMs: 0, rushMs: 0, cannonMs: 0 });
  assert.equal(snapshot.rows, 6);
  assert.equal(snapshot.cols, 4);
  assert.equal(snapshot.slots.length, 24);
  assert.equal(snapshot.activeIndices.length, 3);
  assert.deepEqual(snapshot.lastExpiredIndices, []);
  assert.equal(snapshot.lastWaveHealed, false);
  assert.equal(snapshot.lastSkillTriggered, null);
  assert.equal(snapshot.lastQuickPop, false);
  assert.equal(snapshot.lastMagnetChain, null);
  assert.equal(snapshot.lastCannonBlast, null);
  assert.equal(snapshot.lastQuotaFailed, false);
  assert.equal(snapshot.lastGuardOutcome, null);
  assert.equal(snapshot.lastShieldBlocked, null);
  assert.equal(snapshot.lastWaveCleared, null);
  assert.equal(snapshot.lastSpawnPattern, null);
  assert.equal(snapshot.lastBuffExtendMs, 0);
});

test('点击普通/黄金/快速破泡得分、配额与连击倍率准确', () => {
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);
  setSlot(session, 0, { kind: 'bubble', elapsedMs: 100 }); // quick-pop
  setSlot(session, 1, { kind: 'bubble', elapsedMs: QUICK_POP_WINDOW_MS + 100 }); // normal pop
  setSlot(session, 2, { kind: 'golden', elapsedMs: 200 }); // golden + quick-pop

  const r1 = session.select(0);
  assert.equal(r1.effect, 'quick-pop');
  assert.equal(r1.snapshot.combo, 1);
  assert.equal(r1.snapshot.skillCharge, 2); // base + quick
  assert.equal(r1.snapshot.comboSinceSkill, 2);
  assert.equal(r1.snapshot.wavePopped, 1);
  assert.equal(r1.snapshot.quickPopCount, 1);
  assert.equal(r1.snapshot.lastQuickPop, true);
  assert.equal(r1.snapshot.lastScoreDelta, Math.round(pointsForCombo(1) * 1.5)); // 15

  const r2 = session.select(1);
  assert.equal(r2.effect, 'pop');
  assert.equal(r2.snapshot.combo, 2);
  assert.equal(r2.snapshot.skillCharge, 3); // +1 normal
  assert.equal(r2.snapshot.wavePopped, 2);
  assert.equal(r2.snapshot.quickPopCount, 1);
  assert.equal(r2.snapshot.lastQuickPop, false);
  assert.equal(r2.snapshot.lastScoreDelta, pointsForCombo(2)); // 11

  const r3 = session.select(2);
  assert.equal(r3.effect, 'quick-pop');
  assert.equal(r3.snapshot.combo, 3);
  assert.equal(r3.snapshot.skillCharge, 6); // +3 quick golden
  assert.equal(r3.snapshot.comboSinceSkill, 6);
  assert.equal(r3.snapshot.wavePopped, 3);
  assert.equal(r3.snapshot.quickPopCount, 2);
  assert.equal(r3.snapshot.poppedCount, 3);
  assert.equal(r3.snapshot.lastScoreDelta, Math.round(pointsForCombo(3) * 3 * 1.5)); // 54
  assert.equal(r3.snapshot.score, 15 + 11 + 54);
});

test('装甲泡首击破甲涨连击吃快破/双倍倍率，不计配额；次击清除计配额', () => {
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);
  setSlot(session, 5, { kind: 'armor', armor: 1, elapsedMs: 1000, durationMs: 2000 });

  const crack = session.select(5);
  assert.equal(crack.effect, 'armor-break');
  assert.equal(crack.snapshot.slots[5].active, true);
  assert.equal(crack.snapshot.slots[5].kind, 'armor');
  assert.equal(crack.snapshot.slots[5].armor, 0);
  assert.equal(crack.snapshot.slots[5].elapsedMs, 350);
  assert.equal(crack.snapshot.combo, 1);
  assert.equal(crack.snapshot.maxCombo, 1);
  assert.equal(crack.snapshot.comboSinceSkill, 1);
  assert.equal(crack.snapshot.score, pointsForCombo(1));
  assert.equal(crack.snapshot.lastScoreDelta, pointsForCombo(1));
  assert.equal(crack.snapshot.wavePopped, 0);
  assert.equal(crack.snapshot.poppedCount, 0);

  // Quick armor-break with rush active gets 1.5x * RUSH_SCORE_MULTIPLIER
  session.activeBuffs.rushMs = 2000;
  setSlot(session, 6, { kind: 'armor', armor: 1, elapsedMs: 200, durationMs: 2000 });
  const rushCrack = session.select(6);
  assert.equal(rushCrack.effect, 'armor-break');
  assert.equal(session.slots[6].elapsedMs, 0);
  assert.equal(rushCrack.snapshot.combo, 2);
  assert.equal(rushCrack.snapshot.skillCharge, 3); // 1 normal + 2 quick armor-break
  assert.equal(rushCrack.snapshot.comboSinceSkill, 3);
  assert.equal(
    rushCrack.snapshot.lastScoreDelta,
    Math.round(pointsForCombo(2) * 1.5 * RUSH_SCORE_MULTIPLIER),
  );
  assert.equal(rushCrack.snapshot.wavePopped, 0);

  // Second tap pops cracked armor and increments wavePopped/poppedCount
  session.activeBuffs.rushMs = 0;
  const pop = session.select(5);
  assert.equal(pop.effect, 'quick-pop');
  assert.equal(pop.snapshot.slots[5].active, false);
  assert.equal(pop.snapshot.combo, 3);
  assert.equal(pop.snapshot.poppedCount, 1);
  assert.equal(pop.snapshot.wavePopped, 1);
});

test('空洞仅断连不扣心 (empty-miss)，刺泡扣心直至 gameover (thorn)', () => {
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);
  setSlot(session, 3, { kind: 'bubble', elapsedMs: 600 });
  session.select(3);
  assert.equal(session.combo, 1);
  assert.equal(session.skillCharge, 1);

  session.skillCharge = 5;
  const m1 = session.select(0);
  assert.equal(m1.effect, 'empty-miss');
  assert.equal(m1.snapshot.hearts, MAX_HEARTS);
  assert.equal(m1.snapshot.combo, 0);
  assert.equal(m1.snapshot.skillCharge, 2); // Math.floor(5 / 2)
  assert.equal(m1.snapshot.comboSinceSkill, 2);
  assert.equal(m1.snapshot.waveDamaged, false);
  assert.equal(m1.snapshot.lastSelectedIndex, 0);

  const m1Repeat = session.select(0);
  assert.equal(m1Repeat.effect, 'none');

  session.advanceTime(MISTAKE_DEBOUNCE_MS);
  const m2 = session.select(0);
  assert.equal(m2.effect, 'empty-miss');
  assert.equal(m2.snapshot.hearts, MAX_HEARTS);
  assert.equal(m2.snapshot.phase, 'playing');

  clearAllSlots(session);
  session.combo = 5;
  session.comboSinceSkill = 5;
  setSlot(session, 4, { kind: 'thorn', elapsedMs: THORN_ARMING_MS });
  setSlot(session, 5, { kind: 'thorn', elapsedMs: THORN_ARMING_MS });
  setSlot(session, 6, { kind: 'thorn', elapsedMs: THORN_ARMING_MS });
  const t1 = session.select(4);
  assert.equal(t1.effect, 'hurt');
  assert.equal(t1.snapshot.combo, 0);
  assert.equal(t1.snapshot.comboSinceSkill, 0);
  assert.equal(t1.snapshot.waveDamaged, true);
  assert.equal(session.slots[4].active, false);
  assert.equal(session.select(5).effect, 'hurt');
  const end = session.select(6);
  assert.equal(end.effect, 'game-over');
  assert.equal(end.snapshot.gameOverReason, 'thorn');
});

test('自然过期不重置连击与保底，闲置节奏衰减在 1600ms 仅断连并在空盘/寒霜/号角期间暂停', () => {
  assert.equal(COMBO_DECAY_WINDOW_MS, 1600);
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);
  session.spawnTimerMs = 10000;
  setSlot(session, 0, { kind: 'bubble', elapsedMs: 0, durationMs: 500 });
  setSlot(session, 1, { kind: 'armor', armor: 1, elapsedMs: 0, durationMs: 500 });
  setSlot(session, 2, { kind: 'golden', elapsedMs: 0, durationMs: 500 });
  setSlot(session, 3, { kind: 'thorn', elapsedMs: 0, durationMs: 300 });
  setSlot(session, 4, { kind: 'skill-freeze', elapsedMs: 0, durationMs: 300 });
  session.combo = 6;
  session.comboSinceSkill = 6;

  // Thorn and skill expiry do not populate lastExpiredIndices; skill keeps >= half charge untouched
  const t1 = session.advanceTime(350);
  assert.equal(t1.snapshot.slots[3].active, false);
  assert.equal(t1.snapshot.slots[4].active, false);
  assert.equal(t1.snapshot.combo, 6);
  assert.equal(t1.snapshot.skillCharge, 6);
  assert.deepEqual(t1.snapshot.lastExpiredIndices, []);

  // When skillCharge < floor(target / 2), natural skill expiry refunds +SKILL_EXPIRE_CHARGE_REFUND
  setSlot(session, 12, { kind: 'skill-freeze', elapsedMs: 0, durationMs: 100 });
  session.skillCharge = 1;
  session.advanceTime(100);
  assert.equal(session.slots[12].active, false);
  assert.equal(session.skillCharge, 1 + SKILL_EXPIRE_CHARGE_REFUND);

  // Natural expiry of bubble, armor, golden populates lastExpiredIndices without resetting combo or comboSinceSkill
  session.comboSinceSkill = 6;
  const t2 = session.advanceTime(200);
  assert.equal(t2.snapshot.slots[0].active, false);
  assert.equal(t2.snapshot.slots[1].active, false);
  assert.equal(t2.snapshot.slots[2].active, false);
  assert.deepEqual(t2.snapshot.lastExpiredIndices, [0, 1, 2]);
  assert.equal(t2.snapshot.combo, 6);
  assert.equal(t2.snapshot.comboSinceSkill, 6);

  // Empty board (or thorn-only board) pauses idle combo decay indefinitely
  setSlot(session, 5, { kind: 'thorn', elapsedMs: 0, durationMs: 5000 });
  session.advanceTime(3000);
  assert.equal(session.combo, 6);
  assert.equal(session.comboSinceSkill, 6);

  // With a tappable target present, idle decay breaks combo at COMBO_DECAY_WINDOW_MS (1600ms) while preserving comboSinceSkill
  clearAllSlots(session);
  session.combo = 7;
  session.comboSinceSkill = 5;
  session.comboIdleMs = 0;
  setSlot(session, 6, { kind: 'bubble', elapsedMs: 0, durationMs: 5000 });
  session.advanceTime(COMBO_DECAY_WINDOW_MS - 1);
  assert.equal(session.combo, 7);
  session.advanceTime(1);
  assert.equal(session.combo, 0);
  assert.equal(session.comboSinceSkill, 5);

  // Valid hit resets comboIdleMs so active tapping never triggers idle decay
  session.combo = 4;
  session.comboIdleMs = 0;
  setSlot(session, 7, { kind: 'bubble', elapsedMs: 0, durationMs: 5000 });
  session.advanceTime(1200);
  assert.equal(session.combo, 4);
  session.select(7);
  assert.equal(session.combo, 5);
  session.advanceTime(1200);
  assert.equal(session.combo, 5);

  // skill-freeze pauses idle combo decay
  session.spawnTimerMs = 10000;
  session.combo = 5;
  session.comboIdleMs = 0;
  session.activeBuffs.freezeMs = 3000;
  session.advanceTime(2500);
  assert.equal(session.combo, 5);

  // skill-rush pauses idle combo decay
  session.spawnTimerMs = 10000;
  session.activeBuffs.freezeMs = 0;
  session.activeBuffs.rushMs = 3000;
  session.comboIdleMs = 0;
  session.advanceTime(2500);
  assert.equal(session.combo, 5);
  assert.equal(session.comboSinceSkill, 6);
});

test('skill-freeze 冻停波次与目标计时、清空现存棘刺、允许非雷阵型且可延时上限 8500ms', () => {
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);
  session.wave = 2;
  session.waveRemainingMs = 12000;
  session.spawnCount = 5;
  session.spawnTimerMs = 100;
  setSlot(session, 0, { kind: 'skill-freeze' });
  setSlot(session, 1, { kind: 'bubble', elapsedMs: 500, durationMs: 1000 });
  setSlot(session, 2, { kind: 'thorn', elapsedMs: 200, durationMs: 1850 });

  const r = session.select(0);
  assert.equal(r.effect, 'skill-freeze');
  assert.equal(r.snapshot.activeBuffs.freezeMs, 5000);
  assert.equal(r.snapshot.score, BOARD_SKILLS['skill-freeze'].baseScore);
  assert.equal(r.snapshot.skillsTriggered, 1);
  assert.equal(r.snapshot.wavePopped, 1);
  assert.equal(r.snapshot.slots[2].active, false);
  assert.deepEqual(r.snapshot.lastSkillTriggered.clearedIndices, [2]);
  assert.deepEqual(r.snapshot.lastClearedIndices, [0, 2]);
  assert.equal(r.snapshot.lastSkillTriggered.id, 'skill-freeze');

  // Non-thorn patterns stay enabled during freeze
  const duringFreeze = session.advanceTime(100);
  assert.equal(duringFreeze.snapshot.lastSpawnPattern, 'row-trio');
  assert.equal(duringFreeze.snapshot.waveRemainingMs, 12000);

  // Advance remaining 4900ms of freeze: wave clock & slot timers stay paused, no thorns spawn
  session.advanceTime(4900);
  assert.equal(session.waveRemainingMs, 12000);
  assert.equal(session.slots[1].active, true);
  assert.equal(session.slots[1].elapsedMs, 500);
  assert.equal(session.activeBuffs.freezeMs, 0);
  for (const slot of session.slots) {
    assert.notEqual(slot.kind, 'thorn');
  }

  // After freeze ends, wave clock and slot lifetimes resume
  const after = session.advanceTime(500);
  assert.equal(after.snapshot.waveRemainingMs, 11500);
  assert.equal(after.snapshot.slots[1].active, false);
  assert.deepEqual(after.snapshot.lastExpiredIndices, [1]);

  // Triggering freeze while already frozen extends duration up to 8500ms cap
  session.activeBuffs.freezeMs = 5000;
  setSlot(session, 10, { kind: 'skill-freeze' });
  const ext = session.select(10);
  assert.equal(ext.snapshot.activeBuffs.freezeMs, BOARD_SKILLS['skill-freeze'].maxDurationMs);
});

test('skill-vortex 仅吞噬真实目标、按数量应用倍率、溢波结转并压轴补刷 2 只可见目标', () => {
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);
  session.spawnTimerMs = 600;
  setSlot(session, 0, { kind: 'skill-vortex' });
  setSlot(session, 1, { kind: 'thorn' });
  setSlot(session, 2, { kind: 'armor', armor: 1, elapsedMs: 1000, durationMs: 2000 });
  setSlot(session, 3, { kind: 'bubble', elapsedMs: 1200, durationMs: 2000 });
  setSlot(session, 4, { kind: 'golden', elapsedMs: 800, durationMs: 1400 });
  setSlot(session, 5, { kind: 'skill-freeze' }); // other skill bubble stays untouched

  // 3 real good targets (>= VORTEX_CROWD_THRESHOLD) -> 1.5x crowd multiplier + 2 plain bubble Encore
  const r = session.select(0);
  assert.equal(r.effect, 'skill-vortex');
  assert.equal(r.snapshot.hearts, MAX_HEARTS);
  assert.equal(r.snapshot.slots[1].active, false);
  assert.equal(r.snapshot.slots[2].active, false);
  assert.equal(r.snapshot.slots[3].active, false);
  assert.equal(r.snapshot.slots[4].active, false);
  assert.equal(r.snapshot.slots[5].active, true);
  assert.deepEqual(r.snapshot.lastSkillTriggered.devouredGoodIndices, [4, 2, 3]);
  assert.equal(r.snapshot.lastSkillTriggered.encoreIndices.length, VORTEX_ENCORE_COUNT);
  for (const idx of r.snapshot.lastSkillTriggered.encoreIndices) {
    assert.equal(r.snapshot.slots[idx].active, true);
    assert.equal(r.snapshot.slots[idx].kind, 'bubble');
  }
  assert.equal(r.snapshot.combo, 4); // origin + 3 real good targets
  assert.equal(r.snapshot.poppedCount, 4);
  assert.equal(r.snapshot.wavePopped, 4);
  const expectedCrowdScore = BOARD_SKILLS['skill-vortex'].baseScore
    + Math.round(pointsForCombo(2) * 3 * VORTEX_CROWD_MULTIPLIER)
    + Math.round(pointsForCombo(3) * VORTEX_CROWD_MULTIPLIER)
    + Math.round(pointsForCombo(4) * VORTEX_CROWD_MULTIPLIER);
  assert.equal(r.snapshot.lastScoreDelta, expectedCrowdScore);
  assert.ok(session.spawnTimerMs <= 150);

  // Sparse board (<= 1 real good target) -> 1.25x base multiplier + 1 golden + 1 bubble Encore
  clearAllSlots(session);
  session.combo = 0;
  session.wavePopped = 0;
  session.spawnTimerMs = 500;
  setSlot(session, 0, { kind: 'skill-vortex' });
  setSlot(session, 1, { kind: 'thorn' });
  setSlot(session, 2, { kind: 'bubble' });
  const sparse = session.select(0);
  assert.equal(sparse.effect, 'skill-vortex');
  assert.deepEqual(sparse.snapshot.lastSkillTriggered.devouredGoodIndices, [2]);
  assert.equal(sparse.snapshot.lastSkillTriggered.clearedIndices[0], 1); // thorn cleared first
  assert.equal(sparse.snapshot.lastSkillTriggered.encoreIndices.length, VORTEX_ENCORE_COUNT);
  const encoreKinds = sparse.snapshot.lastSkillTriggered.encoreIndices.map(
    (idx) => sparse.snapshot.slots[idx].kind,
  );
  assert.deepEqual(encoreKinds, ['golden', 'bubble']);
  const expectedSparseScore = BOARD_SKILLS['skill-vortex'].baseScore
    + Math.round(pointsForCombo(2) * VORTEX_BASE_MULTIPLIER);
  assert.equal(sparse.snapshot.lastScoreDelta, expectedSparseScore);
  assert.ok(session.spawnTimerMs <= 150);

  // Wave-clear carryover: excess pops carry into next wave (capped at nextTarget - 1)
  clearAllSlots(session);
  session.wave = 1;
  session.wavePopped = getWaveConfig(1).targetPops - 1; // 11 / 12
  session.waveRemainingMs = 8000;
  setSlot(session, 0, { kind: 'skill-vortex' });
  setSlot(session, 1, { kind: 'bubble' });
  setSlot(session, 2, { kind: 'bubble' });
  setSlot(session, 3, { kind: 'bubble' }); // total +4 -> 15 -> overflow = 3
  const carry = session.select(0);
  assert.equal(carry.snapshot.wave, 2);
  assert.equal(carry.snapshot.wavePopped, 3);
  assert.equal(carry.snapshot.lastWaveCleared.carryoverPops, 3);
  assert.equal(carry.snapshot.lastSkillTriggered.encoreIndices.length, VORTEX_ENCORE_COUNT);
  assert.equal(VORTEX_CROWD_THRESHOLD, 3);
});

test('skill-guard 回血/护盾/满溢三档结算、护盾仅防炸弹不免配额超时', () => {
  const session = new GameSession(() => 0);
  session.start();

  clearAllSlots(session);
  session.hearts = 2;
  setSlot(session, 0, { kind: 'skill-guard' });
  const heal = session.select(0);
  assert.equal(heal.effect, 'skill-guard');
  assert.equal(heal.snapshot.hearts, 3);
  assert.equal(heal.snapshot.shields, 0);
  assert.equal(heal.snapshot.lastGuardOutcome, 'heal');
  assert.equal(heal.snapshot.lastScoreDelta, BOARD_SKILLS['skill-guard'].baseScore);
  assert.equal(heal.snapshot.wavePopped, 1);

  setSlot(session, 1, { kind: 'skill-guard' });
  const shield = session.select(1);
  assert.equal(shield.snapshot.shields, 1);
  assert.equal(shield.snapshot.lastGuardOutcome, 'shield');
  assert.equal(shield.snapshot.lastScoreDelta, BOARD_SKILLS['skill-guard'].baseScore);

  // Fallback overflow (if already on board when topped off) scales with combo * 3
  setSlot(session, 2, { kind: 'skill-guard' });
  const overflow = session.select(2);
  assert.equal(overflow.snapshot.shields, MAX_SHIELDS);
  assert.equal(overflow.snapshot.lastGuardOutcome, 'overflow');
  assert.equal(overflow.snapshot.lastScoreDelta, Math.round(pointsForCombo(3) * 3));

  // Thorn hit intercepted by shield
  session.combo = 6;
  session.comboSinceSkill = 5;
  session.waveDamaged = false;
  setSlot(session, 3, { kind: 'thorn', elapsedMs: THORN_ARMING_MS });
  const blockedThorn = session.select(3);
  assert.equal(blockedThorn.effect, 'shield-block');
  assert.equal(blockedThorn.snapshot.lastShieldBlocked, 'thorn');
  assert.equal(blockedThorn.snapshot.hearts, 3);
  assert.equal(blockedThorn.snapshot.shields, 0);
  assert.equal(blockedThorn.snapshot.combo, 6);
  assert.equal(blockedThorn.snapshot.comboSinceSkill, 5);
  assert.equal(blockedThorn.snapshot.waveDamaged, false);

  // Missed wave quota is NOT intercepted by shield: deducts 1 heart and resets combo
  session.shields = 1;
  session.hearts = 2;
  session.combo = 6;
  session.comboSinceSkill = 5;
  session.wavePopped = 0;
  session.waveGuardSpawns = 1;
  const scoreBefore = session.score;
  const missedQuota = session.advanceTime(WAVE_DURATION_MS);
  assert.equal(missedQuota.effect, 'quota-miss');
  assert.equal(missedQuota.snapshot.lastShieldBlocked, null);
  assert.equal(missedQuota.snapshot.lastQuotaFailed, true);
  assert.equal(missedQuota.snapshot.shields, 1);
  assert.equal(missedQuota.snapshot.hearts, 1);
  assert.equal(missedQuota.snapshot.combo, 0);
  assert.equal(missedQuota.snapshot.comboSinceSkill, 0);
  assert.equal(missedQuota.snapshot.wave, 2);
  assert.equal(missedQuota.snapshot.wavePopped, 0);
  assert.equal(missedQuota.snapshot.waveGuardSpawns, 0);
  assert.equal(missedQuota.snapshot.score, scoreBefore);
});

test('skill-guard 满心满盾不出池、每波限刷 1 次且波次 >= 10 收紧权重', () => {
  const session = new GameSession(() => 0.76);
  session.start();
  clearAllSlots(session);
  assert.equal(MAX_GUARD_PER_WAVE, 1);
  // Full hearts + 0 shields -> guard still allowed
  assert.equal(session.pickSkillId(), 'skill-guard');

  // Full hearts + full shields -> guard excluded completely
  session.shields = MAX_SHIELDS;
  assert.notEqual(session.pickSkillId(), 'skill-guard');
  session.shields = 0;

  session.comboSinceSkill = SKILL_COMBO_GUARANTEE;
  session.spawnNextBubble();
  assert.equal(session.waveGuardSpawns, 1);
  assert.ok(session.slots.some((s) => s.active && s.kind === 'skill-guard'));
  assert.notEqual(session.pickSkillId(), 'skill-guard');

  const sampleShare = (wave, hearts, shields) => {
    let seed = 1337;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x1_0000_0000;
    };
    const s = new GameSession(rng);
    s.start();
    clearAllSlots(s);
    s.wave = wave;
    s.hearts = hearts;
    s.shields = shields;
    let count = 0;
    for (let i = 0; i < 1000; i += 1) {
      if (s.pickSkillId() === 'skill-guard') count += 1;
    }
    return count;
  };
  assert.equal(sampleShare(1, MAX_HEARTS, MAX_SHIELDS), 0);
  assert.ok(sampleShare(1, 1, 0) > sampleShare(1, MAX_HEARTS, 0));
  assert.ok(sampleShare(1, 1, 0) > sampleShare(10, 1, 0));
});

test('skill-magnet 激活补刷空盘、加速刷泡、支持破盔连爆、连爆不叠保底且可延时上限 11000ms', () => {
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);
  setSlot(session, 5, { kind: 'skill-magnet' });
  setSlot(session, 6, { kind: 'bubble' });
  setSlot(session, 2, { kind: 'golden' });
  setSlot(session, 10, { kind: 'armor', armor: 1 });
  setSlot(session, 7, { kind: 'thorn' });
  setSlot(session, 1, { kind: 'skill-freeze' });
  // 3 good targets on board (< MAGNET_REFILL_TARGET = 4) -> refills 1 bubble (<= MAGNET_INSTANT_SPAWNS = 2)

  const act = session.select(5);
  assert.equal(act.effect, 'skill-magnet');
  assert.equal(act.snapshot.activeBuffs.magnetMs, 6500);
  assert.equal(act.snapshot.score, BOARD_SKILLS['skill-magnet'].baseScore);
  assert.equal(act.snapshot.skillsTriggered, 1);
  assert.equal(act.snapshot.wavePopped, 1);
  assert.equal(act.snapshot.comboSinceSkill, 0);
  assert.equal(
    act.snapshot.slots.filter((s) => s.active && (s.kind === 'bubble' || s.kind === 'golden' || s.kind === 'armor')).length,
    MAGNET_REFILL_TARGET,
  );
  assert.equal(
    session.getEffectiveSpawnIntervalMs(false, false, true),
    Math.max(200, Math.round(getWaveConfig(1).spawnIntervalMs * 0.80)),
  );
  assert.equal(session.getEffectiveMaxConcurrent(false, true), getWaveConfig(1).maxConcurrent + 2);

  // Normal pop chains nearest good target, does NOT double-increment comboSinceSkill
  const c1 = session.select(6);
  assert.equal(c1.effect, 'quick-pop');
  assert.deepEqual(c1.snapshot.lastMagnetChain, { fromIndex: 6, toIndex: 2 });
  assert.deepEqual(c1.snapshot.lastClearedIndices, [6, 2]);
  assert.equal(c1.snapshot.slots[2].active, false);
  assert.equal(c1.snapshot.slots[10].active, true);
  assert.equal(c1.snapshot.slots[7].active, true);
  assert.equal(c1.snapshot.slots[1].active, true);
  assert.equal(c1.snapshot.combo, 3);
  assert.equal(c1.snapshot.skillCharge, 2); // only primary quick-pop increments charge (+2), magnet chain adds 0
  assert.equal(c1.snapshot.comboSinceSkill, 2);
  assert.equal(c1.snapshot.poppedCount, 3);
  assert.equal(c1.snapshot.wavePopped, 3);
  const expectedC1 = Math.round(pointsForCombo(2) * 1.5) + Math.round(pointsForCombo(3) * 3);
  assert.equal(c1.snapshot.lastScoreDelta, expectedC1);

  // Intact armor first hit ALSO chains nearest other good target without self-chaining
  clearAllSlots(session);
  session.wavePopped = getWaveConfig(1).targetPops - 1; // 11 / 12
  setSlot(session, 10, { kind: 'armor', armor: 1, elapsedMs: 600 });
  setSlot(session, 11, { kind: 'bubble', elapsedMs: 600 });
  const armorChain = session.select(10);
  assert.equal(armorChain.effect, 'armor-break');
  assert.equal(armorChain.snapshot.slots[10].active, true);
  assert.equal(armorChain.snapshot.slots[10].armor, 0);
  assert.equal(armorChain.snapshot.slots[11].active, false);
  assert.deepEqual(armorChain.snapshot.lastMagnetChain, { fromIndex: 10, toIndex: 11 });
  assert.deepEqual(armorChain.snapshot.lastClearedIndices, [11]);
  assert.equal(armorChain.snapshot.wave, 2); // chained pop cleared wave 1!
  assert.equal(armorChain.snapshot.lastWaveCleared.clearedWave, 1);

  // Empty board refills up to MAGNET_INSTANT_SPAWNS (2) bubbles and extends buff to cap 11000ms
  clearAllSlots(session);
  session.activeBuffs.magnetMs = 6000;
  setSlot(session, 0, { kind: 'skill-magnet' });
  const ext = session.select(0);
  assert.equal(ext.snapshot.activeBuffs.magnetMs, BOARD_SKILLS['skill-magnet'].maxDurationMs);
  assert.equal(ext.snapshot.slots.filter((s) => s.active && s.kind === 'bubble').length, MAGNET_INSTANT_SPAWNS);

  session.advanceTime(11000);
  assert.equal(session.activeBuffs.magnetMs, 0);
});

test('skill-rush 1.5× 得分、0.65× 间隔、不清现存棘刺不瞬刷金泡、不刷新棘刺且可延时上限 11000ms', () => {
  const session = new GameSession(() => 0.12);
  session.start();
  clearAllSlots(session);
  setSlot(session, 0, { kind: 'skill-rush' });
  setSlot(session, 1, { kind: 'thorn' });
  setSlot(session, 2, { kind: 'golden', elapsedMs: 100 });

  const r = session.select(0);
  assert.equal(r.effect, 'skill-rush');
  assert.equal(r.snapshot.activeBuffs.rushMs, 6500);
  assert.equal(
    r.snapshot.score,
    Math.round(BOARD_SKILLS['skill-rush'].baseScore * RUSH_SCORE_MULTIPLIER),
  );
  // Existing thorn stays untouched and no free instant goldens are spawned
  assert.equal(r.snapshot.slots[1].active, true);
  assert.equal(r.snapshot.slots[1].kind, 'thorn');
  assert.equal(r.snapshot.slots.filter((s) => s.active && s.kind === 'golden').length, 1);

  const gPop = session.select(2);
  assert.equal(
    gPop.snapshot.lastScoreDelta,
    Math.round(pointsForCombo(2) * 3 * 1.5 * RUSH_SCORE_MULTIPLIER),
  );

  // During rush, no NEW thorns spawn
  session.slots[1].active = false;
  session.slots[1].kind = 'empty';
  session.advanceTime(2500);
  const active = session.slots.filter((s) => s.active);
  assert.ok(active.length >= 2);
  for (const s of active) {
    assert.ok(s.kind === 'bubble' || s.kind === 'golden');
  }

  // Triggering rush again extends duration up to 11000ms cap
  session.activeBuffs.rushMs = 6000;
  setSlot(session, 18, { kind: 'skill-rush' });
  const ext = session.select(18);
  assert.equal(ext.snapshot.activeBuffs.rushMs, BOARD_SKILLS['skill-rush'].maxDurationMs);
});

test('动态蓄能满格齐发、同屏上限门控、最短寿命 1400ms、过期低槽返还与点奇物保蓄能', () => {
  const session = new GameSession(() => 0.99);
  session.start();
  clearAllSlots(session);
  session.wave = 1; // target = 8, maxActiveSkills = 1, baseSkillBurstCount = 1
  session.skillCharge = 8;
  session.spawnTimerMs = 100;

  // Deferred release via spawnNextBubble consumes 1 target (8 -> 0) and spawns 1 skill
  session.advanceTime(100);
  const spawnedSkill = session.slots.find((s) => s.active && BOARD_SKILL_IDS.includes(s.kind));
  assert.ok(spawnedSkill, 'expected guaranteed skill bubble spawn');
  assert.equal(spawnedSkill.durationMs, getWaveConfig(1).bubbleLifetimeMs);
  assert.equal(session.skillCharge, 0);

  // While at maxActiveSkills (1 on wave 1), neither full charge nor random roll spawns a second skill
  session.skillCharge = 8;
  session.spawnNextBubble(false, false, false, false);
  const activeSkills = session.slots.filter((s) => s.active && BOARD_SKILL_IDS.includes(s.kind));
  assert.equal(activeSkills.length, 1);
  assert.equal(session.skillCharge, 8); // stays full & ready until slot opens

  // Wave 20: min skill lifetime is 1400ms, baseSkillBurstCount = 2, overflow capped at target - 1 (3)
  clearAllSlots(session);
  session.wave = 20; // target = 4, maxActiveSkills = 3, baseSkillBurstCount = 2, bubbleLifetimeMs = 1250
  session.skillCharge = 8;
  session.spawnTimerMs = 100;
  session.advanceTime(100);
  const w20Skills = session.slots.filter((s) => s.active && BOARD_SKILL_IDS.includes(s.kind));
  assert.equal(w20Skills.length, 2);
  for (const s of w20Skills) {
    assert.equal(s.durationMs, MIN_SKILL_LIFETIME_MS);
  }
  assert.equal(session.skillCharge, 3); // 8 - 4 = 4, clamped to target - 1 = 3

  // Natural expiry when charge < floor(target / 2) refunds +SKILL_EXPIRE_CHARGE_REFUND (capped at target - 1)
  clearAllSlots(session);
  session.wave = 20; // target = 4, half = 2
  session.skillCharge = 1;
  setSlot(session, 4, { kind: 'skill-freeze', elapsedMs: 0, durationMs: MIN_SKILL_LIFETIME_MS });
  session.spawnTimerMs = 10000;
  session.advanceTime(MIN_SKILL_LIFETIME_MS);
  assert.equal(session.slots[4].active, false);
  assert.equal(session.skillCharge, 3); // min(3, 1 + 2)

  // Clicking a skill preserves skillCharge (charge is consumed on burst spawn, not click)
  session.skillCharge = 3;
  setSlot(session, 3, { kind: 'skill-freeze' });
  session.select(3);
  assert.equal(session.skillCharge, 3);
  assert.equal(SKILL_COMBO_GUARANTEE, 8);
  assert.equal(SKILL_EXPIRE_PITY_REFUND, 4);
});

test('第 2 波起每 5 次刷泡触发空间阵型并放宽下一次冷却', () => {
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);
  session.wave = 2;
  session.spawnCount = 5;
  session.comboSinceSkill = 0;
  session.spawnTimerMs = 100;

  const update = session.advanceTime(100);
  assert.equal(update.snapshot.lastSpawnPattern, 'row-trio');
  const active = update.snapshot.slots.filter((s) => s.active);
  assert.equal(active.length, 3);
  assert.equal(session.spawnCount, 6);
  assert.equal(
    session.spawnTimerMs,
    Math.max(200, Math.round(getWaveConfig(2).spawnIntervalMs * 1.35)),
  );
});

test('最后 5 秒冲刺加快刷泡且下限为 200ms', () => {
  const session = new GameSession(() => 0);
  session.start();
  assert.equal(session.getSnapshot().isFinalSprint, false);

  session.spawnTimerMs = 10000;
  session.advanceTime(WAVE_DURATION_MS - FINAL_SPRINT_MS);
  assert.equal(session.waveRemainingMs, FINAL_SPRINT_MS);
  assert.equal(session.getSnapshot().isFinalSprint, true);
  assert.equal(
    session.getEffectiveSpawnIntervalMs(false, true, false),
    Math.max(200, Math.round(getWaveConfig(1).spawnIntervalMs * 0.75)),
  );
  assert.equal(
    session.getEffectiveSpawnIntervalMs(false, true, true),
    Math.max(200, Math.round(Math.round(getWaveConfig(1).spawnIntervalMs * 0.80) * 0.75)),
  );
  assert.equal(
    session.getEffectiveSpawnIntervalMs(true, true, false),
    Math.max(200, Math.round(Math.round(getWaveConfig(1).spawnIntervalMs * 0.65) * 0.75)),
  );
});

test('达标当击立刻过波、清场刺泡、折算时间奖励并限制免费回血上限波次', () => {
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);

  // Set up wave 1 one pop away from clearing with remainingMs = 10500ms
  session.waveRemainingMs = 10500;
  session.wavePopped = getWaveConfig(1).targetPops - 1;
  session.hearts = 2;
  session.waveDamaged = false;
  session.activeBuffs.freezeMs = 2000;
  setSlot(session, 0, { kind: 'bubble', elapsedMs: 100 });
  setSlot(session, 1, { kind: 'thorn' });
  setSlot(session, 2, { kind: 'golden' });
  setSlot(session, 3, { kind: 'skill-magnet' });

  const cleared = session.select(0);
  assert.equal(cleared.effect, 'quick-pop'); // preserves primary pop effect
  assert.equal(cleared.snapshot.wave, 2);
  assert.equal(cleared.snapshot.wavePopped, 0);
  assert.equal(cleared.snapshot.waveRemainingMs, WAVE_DURATION_MS);
  assert.equal(cleared.snapshot.waveDamaged, false);
  assert.equal(cleared.snapshot.waveGuardSpawns, 0);
  assert.equal(cleared.snapshot.hearts, 3);
  assert.equal(cleared.snapshot.lastWaveHealed, true);
  assert.equal(cleared.snapshot.activeBuffs.freezeMs, 2000); // buffs preserved
  assert.equal(cleared.snapshot.slots[1].active, false); // thorn cleared
  assert.equal(cleared.snapshot.slots[2].active, true); // golden kept
  assert.equal(cleared.snapshot.slots[3].active, true); // skill kept

  const expectedTimeBonus = Math.ceil(10500 / 1000) * WAVE_TIME_BONUS_PER_SEC; // 11 * 15 = 165
  const expectedBonus = WAVE_CLEAR_BONUS + expectedTimeBonus; // 225
  assert.deepEqual(cleared.snapshot.lastWaveCleared, {
    clearedWave: 1,
    nextWave: 2,
    bonus: expectedBonus,
    timeBonus: expectedTimeBonus,
    remainingMs: 10500,
    healed: true,
    carryoverPops: 0,
  });
  assert.equal(cleared.snapshot.lastScoreDelta, Math.round(pointsForCombo(1) * 1.5) + expectedBonus);

  // Wave 7 undamaged clear must NOT auto-heal (> FREE_HEAL_MAX_WAVE)
  assert.equal(FREE_HEAL_MAX_WAVE, 6);
  clearAllSlots(session);
  session.wave = FREE_HEAL_MAX_WAVE + 1;
  session.wavePopped = getWaveConfig(session.wave).targetPops - 1;
  session.waveRemainingMs = 5000;
  session.hearts = 2;
  session.waveDamaged = false;
  setSlot(session, 4, { kind: 'bubble', elapsedMs: 600 });
  const w8 = session.select(4);
  assert.equal(w8.snapshot.wave, FREE_HEAL_MAX_WAVE + 2);
  assert.equal(w8.snapshot.hearts, 2);
  assert.equal(w8.snapshot.lastWaveHealed, false);
  assert.equal(w8.snapshot.lastWaveCleared.healed, false);

  // Skill trigger meeting quota also advances wave immediately
  clearAllSlots(session);
  session.wave = 2;
  session.wavePopped = getWaveConfig(2).targetPops - 1;
  session.waveRemainingMs = 4000;
  setSlot(session, 5, { kind: 'skill-freeze' });
  const skillClear = session.select(5);
  assert.equal(skillClear.effect, 'skill-freeze');
  assert.equal(skillClear.snapshot.wave, 3);
  assert.equal(skillClear.snapshot.waveTheme, 'armor-rush');
  assert.equal(skillClear.snapshot.lastWaveCleared.clearedWave, 2);
});

test('超时必然判定未达标扣心直至 gameover (quota)', () => {
  const session = new GameSession(() => 0);
  session.start();

  session.combo = 4;
  session.comboSinceSkill = 4;
  const miss1 = session.advanceTime(WAVE_DURATION_MS);
  assert.equal(miss1.effect, 'quota-miss');
  assert.equal(miss1.snapshot.lastQuotaFailed, true);
  assert.equal(miss1.snapshot.lastWaveCleared, null);
  assert.equal(miss1.snapshot.hearts, 2);
  assert.equal(miss1.snapshot.combo, 0);
  assert.equal(miss1.snapshot.comboSinceSkill, 0);
  assert.equal(miss1.snapshot.wave, 2);
  assert.equal(miss1.snapshot.wavePopped, 0);
  assert.equal(miss1.snapshot.score, 0);

  assert.equal(session.advanceTime(WAVE_DURATION_MS).effect, 'quota-miss');
  assert.equal(session.hearts, 1);
  const end = session.advanceTime(WAVE_DURATION_MS);
  assert.equal(end.effect, 'game-over');
  assert.equal(end.snapshot.phase, 'gameover');
  assert.equal(end.snapshot.hearts, 0);
  assert.equal(end.snapshot.gameOverReason, 'quota');
});

test('resolveSkillPanelState 覆盖隐藏、无活跃隐藏、单/多计时胶囊排序与回退优先级', () => {
  const noBuffs = { freezeMs: 0, magnetMs: 0, rushMs: 0, cannonMs: 0 };

  // (a) Hidden when !canShow or no active timed buffs
  assert.deepEqual(resolveSkillPanelState({
    canShow: false,
    activeBuffs: { freezeMs: 2000, magnetMs: 0, rushMs: 0, cannonMs: 0 },
  }), {
    visible: false,
    pills: [],
  });

  assert.deepEqual(resolveSkillPanelState({
    canShow: true,
    activeBuffs: noBuffs,
  }), {
    visible: false,
    pills: [],
  });

  // (b) Single timed skill returns 1 compact pill with rounded-up sec
  assert.deepEqual(resolveSkillPanelState({
    canShow: true,
    activeBuffs: { freezeMs: 2100, magnetMs: 0, rushMs: 0, cannonMs: 0 },
    triggerOrder: ['skill-freeze'],
  }), {
    visible: true,
    pills: [
      {
        id: 'skill-freeze',
        shortLabel: BOARD_SKILLS['skill-freeze'].shortLabel,
        sec: 3,
        icon: BOARD_SKILLS['skill-freeze'].icon,
      },
    ],
  });

  // (c) Multiple stacked timed skills respect triggerOrder
  const stacked = resolveSkillPanelState({
    canShow: true,
    activeBuffs: { freezeMs: 1200, magnetMs: 2400, rushMs: 3500, cannonMs: 0 },
    triggerOrder: ['skill-freeze', 'skill-rush', 'skill-magnet'],
  });
  assert.equal(stacked.visible, true);
  assert.deepEqual(stacked.pills.map((p) => [p.id, p.sec]), [
    ['skill-freeze', 2],
    ['skill-rush', 4],
    ['skill-magnet', 3],
  ]);

  // (d) Fallback priority order when triggerOrder is omitted: rush > cannon > magnet > freeze
  const fallbackOrder = resolveSkillPanelState({
    canShow: true,
    activeBuffs: { freezeMs: 1200, magnetMs: 2400, rushMs: 3500, cannonMs: 2800 },
  });
  assert.equal(fallbackOrder.visible, true);
  assert.deepEqual(fallbackOrder.pills.map((p) => p.id), [
    'skill-rush',
    'skill-cannon',
    'skill-magnet',
    'skill-freeze',
  ]);
});

test('主题波末尾冲刺刷泡概率不溢出 >= 1.0：普通泡保底可刷且不挤占装甲泡概率', () => {
  for (const wave of [12, 15, 18]) {
    const config = getWaveConfig(wave);
    const rng = createSeededRandom(2025 + wave);
    const session = new GameSession(rng);
    session.start();
    session.wave = wave;
    session.waveRemainingMs = FINAL_SPRINT_MS;

    const counts = { bubble: 0, armor: 0, golden: 0, thorn: 0, skill: 0 };
    const trials = 4000;
    for (let i = 0; i < trials; i += 1) {
      clearAllSlots(session);
      session.spawnCount = 1;
      session.comboSinceSkill = 0;
      session.waveGuardSpawns = 0;
      session.spawnNextBubble(false, false, true);
      const spawned = session.slots.find((s) => s.active);
      assert.ok(spawned, `wave ${wave} sprint should spawn a bubble`);
      if (BOARD_SKILL_IDS.includes(spawned.kind)) counts.skill += 1;
      else counts[spawned.kind] += 1;
    }

    assert.ok(counts.bubble > 0, `wave ${wave} sprint must still spawn plain bubbles`);
    const armorRate = counts.armor / trials;
    assert.ok(
      Math.abs(armorRate - config.armorChance) < 0.02,
      `wave ${wave} sprint armor rate ${armorRate} should match ${config.armorChance}`,
    );

    // Deterministic boundary checks: upper tail spawns plain bubble, armor upper edge stays unclipped
    const spawnWithRoll = (roll) => {
      let step = 0;
      const fixed = new GameSession(() => (step++ === 0 ? roll : 0));
      fixed.start();
      clearAllSlots(fixed);
      fixed.wave = wave;
      fixed.waveRemainingMs = FINAL_SPRINT_MS;
      fixed.spawnCount = 1;
      step = 0;
      fixed.spawnNextBubble(false, false, true);
      return fixed.slots.find((s) => s.active).kind;
    };
    assert.equal(spawnWithRoll(0.99), 'bubble');
    const armorEnd = config.skillChance + config.thornChance + config.goldenChance + config.armorChance;
    assert.equal(spawnWithRoll(armorEnd - 0.001), 'armor');
  }

  // Non-sprint sum <= 0.92 waves stay capped at <= 0.92 during sprint
  for (const wave of [1, 3, 6, 9, 40]) {
    let step = 0;
    const fixed = new GameSession(() => (step++ === 0 ? 0.925 : 0));
    fixed.start();
    clearAllSlots(fixed);
    fixed.wave = wave;
    fixed.waveRemainingMs = FINAL_SPRINT_MS;
    fixed.spawnCount = 1;
    step = 0;
    fixed.spawnNextBubble(false, false, true);
    assert.equal(fixed.slots.find((s) => s.active).kind, 'bubble');
  }
});

test('炸弹导演约束：同屏上限、防连刷、无好羊不刷雷、刚点孔位保护与 PRD 补偿', () => {
  // 1. Empty board (0 good targets) routes thorn roll to plain bubble
  {
    const cfg = getWaveConfig(10);
    let step = 0;
    const session = new GameSession(() => (step++ === 0 ? cfg.skillChance + 0.01 : 0));
    session.start();
    clearAllSlots(session);
    session.wave = 10;
    session.spawnCount = 1;
    step = 0;
    session.spawnNextBubble(false, false, false);
    assert.equal(session.slots.find((s) => s.active).kind, 'bubble');
  }

  // 2. Concurrent thorn cap and anti-streak cooldown block consecutive thorns
  {
    const cfg = getWaveConfig(1); // maxActiveThorns = 1
    const thornRoll = cfg.skillChance + 0.01;
    let step = 0;
    const session = new GameSession(() => (step++ % 2 === 0 ? thornRoll : 0));
    session.start();
    clearAllSlots(session);
    setSlot(session, 0, { kind: 'bubble' });
    session.spawnCount = 1;

    // First eligible thorn roll spawns a thorn
    step = 0;
    session.spawnNextBubble(false, false, false);
    const activeThornsAfterFirst = session.slots.filter((s) => s.active && s.kind === 'thorn');
    assert.equal(activeThornsAfterFirst.length, 1);

    // Even if that thorn is cleared immediately, cooldown prevents back-to-back thorn spawn
    activeThornsAfterFirst[0].elapsedMs = THORN_ARMING_MS;
    session.select(activeThornsAfterFirst[0].index);
    step = 0;
    session.spawnNextBubble(false, false, false);
    assert.equal(session.slots.filter((s) => s.active && s.kind === 'thorn').length, 0);

    // After 1 non-thorn spawn, cooldown expires and another thorn can spawn up to maxActiveThorns
    step = 0;
    session.spawnNextBubble(false, false, false);
    assert.equal(session.slots.filter((s) => s.active && s.kind === 'thorn').length, 1);

    // Wait 1 spawn (still at cap = 1): even forcing thornRoll must stay <= maxActiveThorns
    session.thornCooldownSpawns = 0;
    step = 0;
    session.spawnNextBubble(false, false, false);
    assert.equal(session.slots.filter((s) => s.active && s.kind === 'thorn').length, 1);
  }

  // 3. Just-tapped slot stays excluded from thorn spawns during THORN_SAFE_COOLDOWN_MS
  {
    const cfg = getWaveConfig(5);
    const thornRoll = cfg.skillChance + 0.01;
    const session = new GameSession(() => thornRoll);
    session.start();
    clearAllSlots(session);
    session.wave = 5;
    session.spawnCount = 1;
    setSlot(session, 0, { kind: 'bubble' });
    setSlot(session, 1, { kind: 'bubble' });
    // Pop slot 0 so it enters THORN_SAFE_COOLDOWN_MS
    session.select(0);
    assert.equal(session.slotThornSafeCooldowns[0], THORN_SAFE_COOLDOWN_MS);

    // 3a. When only slot 23 is outside safe cooldown, thorn must choose slot 23
    for (let i = 2; i < 23; i += 1) {
      session.slotThornSafeCooldowns[i] = THORN_SAFE_COOLDOWN_MS;
    }
    session.spawnNextBubble(false, false, false);
    assert.equal(session.slots[23].kind, 'thorn', 'thorn must avoid cooled-down holes and pick the safe one');

    // 3b. When every empty hole is in safe cooldown, thorn roll falls back to plain bubble
    session.slots[23].elapsedMs = THORN_ARMING_MS;
    session.select(23);
    session.thornCooldownSpawns = 0;
    session.slotThornSafeCooldowns.fill(THORN_SAFE_COOLDOWN_MS);
    session.spawnNextBubble(false, false, false);
    assert.equal(session.slots.filter((s) => s.active && s.kind === 'thorn').length, 0);
    assert.equal(session.slots.filter((s) => s.active && s.kind === 'bubble').length, 2);

    // 3c. Once safe cooldown expires, thorn can spawn again
    session.advanceTime(THORN_SAFE_COOLDOWN_MS);
    clearAllSlots(session);
    setSlot(session, 1, { kind: 'bubble' });
    session.thornCooldownSpawns = 0;
    session.spawnNextBubble(false, false, false);
    assert.equal(session.slots.filter((s) => s.active && s.kind === 'thorn').length, 1);
  }

  // 4. High-pressure PRD accumulator ramps eligible thornChance after misses without clipping armor
  {
    const cfg = getWaveConfig(10);
    const boostedRoll = cfg.skillChance + cfg.thornChance + 0.02;
    const session = new GameSession(() => boostedRoll);
    session.start();
    clearAllSlots(session);
    session.wave = 10;
    session.spawnCount = 1;
    setSlot(session, 0, { kind: 'bubble' });

    // With 0 misses, boostedRoll lands in golden/armor range (not thorn)
    session.spawnNextBubble(false, false, false);
    assert.equal(session.slots.filter((s) => s.active && s.kind === 'thorn').length, 0);
    assert.equal(session.thornEligibleMisses, 1);

    // After enough eligible misses, the same roll converts to thorn and resets misses
    session.spawnNextBubble(false, false, false);
    assert.equal(session.slots.filter((s) => s.active && s.kind === 'thorn').length, 1);
    assert.equal(session.thornEligibleMisses, 0);
  }

  // 5. thorn-guard pattern also respects maxActiveThorns and cooldown
  {
    const cfg = getWaveConfig(3); // maxActiveThorns = 2
    const session = new GameSession(() => 0.55);
    session.start();
    clearAllSlots(session);
    session.wave = 3;
    session.spawnCount = 5;
    setSlot(session, 0, { kind: 'thorn' });
    setSlot(session, 1, { kind: 'thorn' });
    session.spawnNextBubble(false, false, false);
    assert.notEqual(session.lastSpawnPattern, 'thorn-guard');
    assert.equal(session.slots.filter((s) => s.active && s.kind === 'thorn').length, cfg.maxActiveThorns);
  }
});

test('skill-cannon 激活补刷、0.78× 间隔、同屏 +2 上限 18 与延时上限 10000ms', () => {
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);
  setSlot(session, 5, { kind: 'skill-cannon' });
  setSlot(session, 0, { kind: 'bubble' });
  setSlot(session, 1, { kind: 'golden' });
  setSlot(session, 2, { kind: 'armor', armor: 1 });
  setSlot(session, 3, { kind: 'bubble' });
  // 4 good targets (< CANNON_REFILL_TARGET = 5) -> refills 1 bubble

  const act = session.select(5);
  assert.equal(act.effect, 'skill-cannon');
  assert.equal(act.snapshot.activeBuffs.cannonMs, 6000);
  assert.equal(act.snapshot.score, BOARD_SKILLS['skill-cannon'].baseScore);
  assert.equal(act.snapshot.skillsTriggered, 1);
  assert.equal(act.snapshot.wavePopped, 1);
  assert.equal(act.snapshot.comboSinceSkill, 0);
  assert.equal(
    act.snapshot.slots.filter((s) => s.active && (s.kind === 'bubble' || s.kind === 'golden' || s.kind === 'armor')).length,
    CANNON_REFILL_TARGET,
  );
  assert.equal(
    session.getEffectiveSpawnIntervalMs(false, false, false, true),
    Math.max(200, Math.round(getWaveConfig(1).spawnIntervalMs * 0.78)),
  );
  assert.equal(
    session.getEffectiveSpawnIntervalMs(false, false, true, true),
    Math.max(200, Math.round(getWaveConfig(1).spawnIntervalMs * 0.78)),
  );
  assert.equal(
    session.getEffectiveSpawnIntervalMs(true, false, false, true),
    Math.max(200, Math.round(getWaveConfig(1).spawnIntervalMs * 0.65)),
  );
  assert.equal(session.getEffectiveMaxConcurrent(false, false, true), getWaveConfig(1).maxConcurrent + 2);
  session.wave = 15; // maxConcurrent = 16 -> +2 capped at 18
  assert.equal(session.getEffectiveMaxConcurrent(false, false, true), 18);

  // Empty board refills up to CANNON_INSTANT_SPAWNS (2) and extends cannonMs to 10000ms cap
  clearAllSlots(session);
  session.wave = 1;
  session.activeBuffs.cannonMs = 6000;
  setSlot(session, 0, { kind: 'skill-cannon' });
  const ext = session.select(0);
  assert.equal(ext.snapshot.activeBuffs.cannonMs, BOARD_SKILLS['skill-cannon'].maxDurationMs);
  assert.equal(
    ext.snapshot.slots.filter((s) => s.active && s.kind === 'bubble').length,
    CANNON_INSTANT_SPAWNS,
  );

  session.advanceTime(10000);
  assert.equal(session.activeBuffs.cannonMs, 0);
});

test('skill-cannon 十字爆破（同行+同列穿透铁盔、忽略奇物、不叠保底）与破盔首击触发', () => {
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);
  session.activeBuffs.cannonMs = 3500;

  // Origin at (1, 1) -> index 5
  // Same row (row 1): index 4 (bubble), index 7 (armor, armor=1)
  // Same col (col 1): index 1 (golden), index 21 (skill-freeze -> untouched)
  // Off-cross: index 10 (bubble -> untouched)
  setSlot(session, 5, { kind: 'bubble', elapsedMs: 600 });
  setSlot(session, 4, { kind: 'bubble', elapsedMs: 600 });
  setSlot(session, 7, { kind: 'armor', armor: 1, elapsedMs: 600 });
  setSlot(session, 1, { kind: 'golden', elapsedMs: 600 });
  setSlot(session, 21, { kind: 'skill-freeze', elapsedMs: 600 });
  setSlot(session, 10, { kind: 'bubble', elapsedMs: 600 });

  const r = session.select(5);
  assert.equal(r.effect, 'pop');
  assert.equal(r.snapshot.slots[5].active, false);
  assert.equal(r.snapshot.slots[1].active, false);
  assert.equal(r.snapshot.slots[4].active, false);
  assert.equal(r.snapshot.slots[7].active, false);
  assert.equal(r.snapshot.slots[21].active, true);
  assert.equal(r.snapshot.slots[10].active, true);
  assert.deepEqual(r.snapshot.lastCannonBlast, {
    originIndex: 5,
    crossIndices: [1, 4, 7],
    detonatedThornIndices: [],
    chainIndices: [],
  });
  assert.deepEqual(r.snapshot.lastClearedIndices, [5, 1, 4, 7]);
  assert.equal(r.snapshot.combo, 4);
  assert.equal(r.snapshot.comboSinceSkill, 1); // only primary hit increments pity
  assert.equal(r.snapshot.poppedCount, 4);
  assert.equal(r.snapshot.wavePopped, 4);

  const expectedScore = pointsForCombo(1)
    + Math.round(pointsForCombo(2) * 3 * CANNON_CROSS_MULTIPLIER)
    + Math.round(pointsForCombo(3) * CANNON_CROSS_MULTIPLIER)
    + Math.round(pointsForCombo(4) * CANNON_CROSS_MULTIPLIER);
  assert.equal(r.snapshot.lastScoreDelta, expectedScore);

  // Intact armor first hit ALSO triggers Cannon cross blast and can clear the wave
  clearAllSlots(session);
  session.wavePopped = getWaveConfig(1).targetPops - 1; // 11 / 12
  setSlot(session, 9, { kind: 'armor', armor: 1, elapsedMs: 600 }); // (2, 1)
  setSlot(session, 11, { kind: 'bubble', elapsedMs: 600 }); // (2, 3) same row
  const armorBlast = session.select(9);
  assert.equal(armorBlast.effect, 'armor-break');
  assert.equal(armorBlast.snapshot.slots[9].active, true);
  assert.equal(armorBlast.snapshot.slots[9].armor, 0);
  assert.equal(armorBlast.snapshot.slots[11].active, false);
  assert.deepEqual(armorBlast.snapshot.lastCannonBlast, {
    originIndex: 9,
    crossIndices: [11],
    detonatedThornIndices: [],
    chainIndices: [],
  });
  assert.equal(armorBlast.snapshot.wave, 2);
  assert.equal(armorBlast.snapshot.lastWaveCleared.clearedWave, 1);
});

test('skill-cannon 扫雷无伤九宫殉爆（2.0× 倍率、穿透铁盔、护奇物）及与雷音磁铁叠加顺序', () => {
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);
  session.activeBuffs.cannonMs = 3500;
  session.activeBuffs.magnetMs = 4000;

  // Origin at (0, 0) -> index 0 (bubble)
  // Same row (row 0): index 2 -> thorn at (0, 2)
  // 3x3 around thorn (0, 2): rows 0..1, cols 1..3
  //   (1, 1) = index 5 (golden) -> chain 2.0x * 3
  //   (1, 2) = index 6 (armor, armor=1) -> chain 2.0x (pierced)
  //   (1, 3) = index 7 (thorn) -> harmlessly cleared
  //   (0, 3) = index 3 (skill-rush) -> untouched
  // Outside cross & 3x3:
  //   (5, 3) = index 23 (bubble) -> sniped by Magnet AFTER Cannon finishes!
  setSlot(session, 0, { kind: 'bubble', elapsedMs: 600 });
  setSlot(session, 2, { kind: 'thorn', elapsedMs: 600 });
  setSlot(session, 5, { kind: 'golden', elapsedMs: 600 });
  setSlot(session, 6, { kind: 'armor', armor: 1, elapsedMs: 600 });
  setSlot(session, 7, { kind: 'thorn', elapsedMs: 600 });
  setSlot(session, 3, { kind: 'skill-rush', elapsedMs: 600 });
  setSlot(session, 23, { kind: 'bubble', elapsedMs: 600 });

  const r = session.select(0);
  assert.equal(r.effect, 'pop');
  assert.equal(r.snapshot.hearts, MAX_HEARTS);
  assert.equal(r.snapshot.waveDamaged, false);
  assert.equal(r.snapshot.slots[2].active, false);
  assert.equal(r.snapshot.slots[5].active, false);
  assert.equal(r.snapshot.slots[6].active, false);
  assert.equal(r.snapshot.slots[7].active, false);
  assert.equal(r.snapshot.slots[3].active, true);
  assert.equal(r.snapshot.slots[23].active, false);

  assert.deepEqual(r.snapshot.lastCannonBlast, {
    originIndex: 0,
    crossIndices: [],
    detonatedThornIndices: [2],
    chainIndices: [5, 6],
  });
  assert.deepEqual(r.snapshot.lastMagnetChain, { fromIndex: 0, toIndex: 23 });
  assert.deepEqual(r.snapshot.lastClearedIndices, [0, 2, 5, 6, 7, 23]);
  assert.equal(r.snapshot.combo, 4); // origin + 5 + 6 + magnet(23)
  assert.equal(r.snapshot.comboSinceSkill, 1);
  assert.equal(r.snapshot.poppedCount, 4);
  assert.equal(r.snapshot.wavePopped, 4);

  const expectedScore = pointsForCombo(1)
    + Math.round(pointsForCombo(2) * 3 * CANNON_DETONATION_MULTIPLIER)
    + Math.round(pointsForCombo(3) * CANNON_DETONATION_MULTIPLIER)
    + pointsForCombo(4);
  assert.equal(r.snapshot.lastScoreDelta, expectedScore);
});

test('击破续时：进攻型计时 Buff 单击 +150ms、上限 +2500ms/maxDurationMs，寒霜与 AOE/连爆/技能触发不续时，重触发补满预算且过期清零', () => {
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);

  // 1. Freeze never extends on manual hit
  setSlot(session, 0, { kind: 'skill-freeze' });
  const fAct = session.select(0);
  assert.equal(fAct.snapshot.activeBuffs.freezeMs, 5000);
  assert.equal(fAct.snapshot.lastBuffExtendMs, 0);
  setSlot(session, 1, { kind: 'bubble' });
  const fHit = session.select(1);
  assert.equal(fHit.snapshot.activeBuffs.freezeMs, 5000);
  assert.equal(fHit.snapshot.lastBuffExtendMs, 0);

  // 2. Manual pop and intact armor-break extend active offensive buffs by +150ms each,
  //    while Cannon cross/detonation & Magnet chain kills do NOT grant extra extensions
  clearAllSlots(session);
  session.activeBuffs.freezeMs = 0;
  setSlot(session, 0, { kind: 'skill-cannon' });
  setSlot(session, 1, { kind: 'skill-magnet' });
  setSlot(session, 2, { kind: 'skill-rush' });
  assert.equal(session.select(0).snapshot.lastBuffExtendMs, 0);
  assert.equal(session.select(1).snapshot.lastBuffExtendMs, 0);
  assert.equal(session.select(2).snapshot.lastBuffExtendMs, 0);

  // Place origin armor + cross bubble + cross thorn + 3x3 neighbor + distant magnet target
  clearAllSlots(session);
  setSlot(session, 0, { kind: 'armor', armor: 1 }); // (0, 0)
  setSlot(session, 1, { kind: 'bubble' }); // (0, 1) cross
  setSlot(session, 2, { kind: 'thorn' }); // (0, 2) cross -> 3x3 detonation
  setSlot(session, 6, { kind: 'bubble' }); // (1, 2) 3x3 neighbor
  setSlot(session, 23, { kind: 'bubble' }); // (5, 3) magnet chain
  const armorHit = session.select(0);
  assert.equal(armorHit.effect, 'armor-break');
  assert.equal(armorHit.snapshot.lastBuffExtendMs, 450); // 150 * 3 active offensive buffs only
  assert.equal(armorHit.snapshot.activeBuffs.cannonMs, 6150);
  assert.equal(armorHit.snapshot.activeBuffs.magnetMs, 6650);
  assert.equal(armorHit.snapshot.activeBuffs.rushMs, 6650);

  // 3. Per-trigger budget cap (+2500ms): 16 * 150 = 2400, 17th grants 100, 18th grants 0
  clearAllSlots(session);
  session.start();
  clearAllSlots(session);
  setSlot(session, 0, { kind: 'skill-rush' });
  session.select(0);
  assert.equal(session.activeBuffs.rushMs, 6500);
  for (let i = 0; i < 16; i += 1) {
    setSlot(session, 1, { kind: 'bubble' });
    const res = session.select(1);
    assert.equal(res.snapshot.lastBuffExtendMs, 150);
  }
  assert.equal(session.activeBuffs.rushMs, 6500 + 2400); // 8900
  setSlot(session, 1, { kind: 'bubble' });
  const seventeenth = session.select(1);
  assert.equal(seventeenth.snapshot.lastBuffExtendMs, 100);
  assert.equal(seventeenth.snapshot.activeBuffs.rushMs, 9000);
  setSlot(session, 1, { kind: 'bubble' });
  const eighteenth = session.select(1);
  assert.equal(eighteenth.snapshot.lastBuffExtendMs, 0);
  assert.equal(eighteenth.snapshot.activeBuffs.rushMs, 9000);

  // 4. Re-triggering the same skill refills budget while respecting maxDurationMs ceiling
  session.activeBuffs.rushMs = 10900;
  setSlot(session, 2, { kind: 'skill-rush' });
  const retriggered = session.select(2);
  assert.equal(retriggered.snapshot.activeBuffs.rushMs, BOARD_SKILLS['skill-rush'].maxDurationMs); // 11000
  assert.equal(session.buffExtendBudgets.rushMs, BOARD_SKILLS['skill-rush'].maxHitExtendMs); // 2500
  // At ceiling (11000), manual hit grants 0ms and does not burn budget
  setSlot(session, 3, { kind: 'bubble' });
  const atCap = session.select(3);
  assert.equal(atCap.snapshot.lastBuffExtendMs, 0);
  assert.equal(session.buffExtendBudgets.rushMs, BOARD_SKILLS['skill-rush'].maxHitExtendMs);
  // After 100ms decay (10900), manual hit grants only the 100ms room under maxDurationMs
  session.advanceTime(100);
  setSlot(session, 3, { kind: 'bubble' });
  const partialCap = session.select(3);
  assert.equal(partialCap.snapshot.lastBuffExtendMs, 100);
  assert.equal(partialCap.snapshot.activeBuffs.rushMs, BOARD_SKILLS['skill-rush'].maxDurationMs);

  // 5. Buff expiration zeroes leftover budget
  session.advanceTime(BOARD_SKILLS['skill-rush'].maxDurationMs);
  assert.equal(session.activeBuffs.rushMs, 0);
  assert.equal(session.buffExtendBudgets.rushMs, 0);
});

test('黄金号角期间 8 连击保底刷非 blocksThorns 奇物、仍不刷炸弹/铁盔/随机奇物', () => {
  const rng = createSeededRandom(2026);
  const session = new GameSession(rng);
  session.start();
  clearAllSlots(session);
  session.wave = 5;
  session.activeBuffs.rushMs = 6500;
  session.shields = MAX_SHIELDS; // full hearts + full shields -> excludes skill-guard

  // 1. Pity spawn during Rush picks only non-blocksThorns skills (never skill-rush or skill-freeze)
  const seenFull = new Set();
  for (let i = 0; i < 200; i += 1) {
    clearAllSlots(session);
    session.comboSinceSkill = SKILL_COMBO_GUARANTEE;
    session.spawnNextBubble();
    const active = session.slots.filter((s) => s.active);
    assert.equal(active.length, 1);
    const kind = active[0].kind;
    assert.ok(BOARD_SKILL_IDS.includes(kind), `expected skill during Rush pity, got ${kind}`);
    assert.equal(BOARD_SKILLS[kind].blocksThorns, false);
    assert.notEqual(kind, 'skill-rush');
    assert.notEqual(kind, 'skill-freeze');
    seenFull.add(kind);
  }
  assert.deepEqual([...seenFull].sort(), ['skill-cannon', 'skill-magnet', 'skill-vortex']);

  // 2. When injured during Rush, skill-guard is also eligible on 8-combo pity
  session.hearts = 2;
  session.shields = 0;
  let sawGuard = false;
  for (let i = 0; i < 200; i += 1) {
    clearAllSlots(session);
    session.waveGuardSpawns = 0;
    session.comboSinceSkill = SKILL_COMBO_GUARANTEE;
    session.spawnNextBubble();
    const spawned = session.slots.find((s) => s.active);
    assert.equal(BOARD_SKILLS[spawned.kind].blocksThorns, false);
    if (spawned.kind === 'skill-guard') sawGuard = true;
  }
  assert.ok(sawGuard, 'injured Rush pity should include skill-guard');

  // 3. Below charge target (or when board is at maxActiveSkills), Rush spawns only golden/bubble
  const w5Config = getWaveConfig(5);
  clearAllSlots(session);
  session.skillCharge = w5Config.skillChargeTarget - 1;
  for (let i = 0; i < 100; i += 1) {
    clearAllSlots(session);
    session.spawnCount = 5; // would trigger pattern outside Rush
    session.spawnNextBubble();
    const active = session.slots.filter((s) => s.active);
    assert.equal(active.length, 1);
    assert.ok(active[0].kind === 'bubble' || active[0].kind === 'golden');
  }
  clearAllSlots(session);
  session.skillCharge = w5Config.skillChargeTarget;
  setSlot(session, 0, { kind: 'skill-cannon' });
  setSlot(session, 1, { kind: 'skill-magnet' }); // wave 5 maxActiveSkills = 2
  session.spawnNextBubble();
  const nonOrigin = session.slots.filter((s) => s.active && s.index !== 0 && s.index !== 1);
  assert.equal(nonOrigin.length, 1);
  assert.ok(nonOrigin[0].kind === 'bubble' || nonOrigin[0].kind === 'golden');
});

test('黄金号角 + 舞台礼炮 + 雷音磁铁三技能叠加计分与击破续时正确', () => {
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);

  setSlot(session, 0, { kind: 'skill-rush' });
  setSlot(session, 1, { kind: 'skill-cannon' });
  setSlot(session, 2, { kind: 'skill-magnet' });
  session.select(0);
  session.select(1);
  session.select(2);
  assert.equal(session.activeBuffs.rushMs, 6500);
  assert.equal(session.activeBuffs.cannonMs, 6000);
  assert.equal(session.activeBuffs.magnetMs, 6500);

  clearAllSlots(session);
  session.combo = 0;
  // Origin (0,0)=0 bubble; cross (0,2)=2 golden; distant (5,3)=23 bubble (magnet chain)
  setSlot(session, 0, { kind: 'bubble', elapsedMs: 600 });
  setSlot(session, 2, { kind: 'golden', elapsedMs: 600 });
  setSlot(session, 23, { kind: 'bubble', elapsedMs: 600 });

  const hit = session.select(0);
  assert.equal(hit.effect, 'pop');
  assert.deepEqual(hit.snapshot.lastCannonBlast, {
    originIndex: 0,
    crossIndices: [2],
    detonatedThornIndices: [],
    chainIndices: [],
  });
  assert.deepEqual(hit.snapshot.lastMagnetChain, { fromIndex: 0, toIndex: 23 });
  assert.equal(hit.snapshot.lastBuffExtendMs, 450);
  assert.equal(hit.snapshot.activeBuffs.rushMs, 6650);
  assert.equal(hit.snapshot.activeBuffs.cannonMs, 6150);
  assert.equal(hit.snapshot.activeBuffs.magnetMs, 6650);

  const expectedScore = Math.round(pointsForCombo(1) * RUSH_SCORE_MULTIPLIER)
    + Math.round(pointsForCombo(2) * 3 * CANNON_CROSS_MULTIPLIER * RUSH_SCORE_MULTIPLIER)
    + Math.round(pointsForCombo(3) * RUSH_SCORE_MULTIPLIER);
  assert.equal(hit.snapshot.lastScoreDelta, expectedScore);
});

test('MAX_BUFF_RESTACKS = 1 允许单次续叠后出池、过期归零后回池且候选池永不为空', () => {
  assert.equal(MAX_BUFF_RESTACKS, 1);
  const session = new GameSession(createSeededRandom(9001));
  session.start();
  clearAllSlots(session);

  // First trigger: restacks = 0 (still eligible for 1 restack)
  setSlot(session, 0, { kind: 'skill-cannon' });
  session.select(0);
  assert.equal(session.activeBuffs.cannonMs, 6000);
  assert.equal(session.buffRestacks.cannonMs, 0);

  // Second trigger while active: restacks = 1, capped at maxDurationMs
  setSlot(session, 1, { kind: 'skill-cannon' });
  session.select(1);
  assert.equal(session.activeBuffs.cannonMs, BOARD_SKILLS['skill-cannon'].maxDurationMs);
  assert.equal(session.buffRestacks.cannonMs, MAX_BUFF_RESTACKS);

  // While restack-capped and active, pickSkillId() excludes skill-cannon
  for (let i = 0; i < 150; i += 1) {
    assert.notEqual(session.pickSkillId(), 'skill-cannon');
  }

  // Once cannonMs decays to 0, buffRestacks resets and skill-cannon re-enters pickSkillId()
  session.advanceTime(BOARD_SKILLS['skill-cannon'].maxDurationMs);
  assert.equal(session.activeBuffs.cannonMs, 0);
  assert.equal(session.buffRestacks.cannonMs, 0);
  let sawCannonAgain = false;
  for (let i = 0; i < 150; i += 1) {
    if (session.pickSkillId() === 'skill-cannon') {
      sawCannonAgain = true;
      break;
    }
  }
  assert.ok(sawCannonAgain, 'skill-cannon should re-enter pool after expiring');

  // Even when every timed buff is active & restack-capped and guard is disallowed, pool stays non-empty (skill-vortex)
  session.hearts = MAX_HEARTS;
  session.shields = MAX_SHIELDS;
  for (const id of TIMED_SKILL_IDS) {
    const key = BOARD_SKILLS[id].buffKey;
    session.activeBuffs[key] = 3000;
    session.buffRestacks[key] = MAX_BUFF_RESTACKS;
  }
  for (let i = 0; i < 20; i += 1) {
    assert.equal(session.pickSkillId(), 'skill-vortex');
  }
});

test('OFFENSIVE_EMPTY_REFILL_MS = 100 仅在进攻 Buff 清空可点目标时压短刷泡间隔', () => {
  assert.equal(OFFENSIVE_EMPTY_REFILL_MS, 100);
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);

  // 1. Offensive AOE hit empties all tappable targets (even if a thorn remains) -> clamps spawnTimerMs to 100ms
  session.activeBuffs.cannonMs = 4000;
  session.spawnTimerMs = 550;
  setSlot(session, 0, { kind: 'bubble', elapsedMs: 600 });
  setSlot(session, 1, { kind: 'bubble', elapsedMs: 600 }); // cleared by cannon cross
  setSlot(session, 23, { kind: 'thorn', elapsedMs: 600 }); // non-tappable
  session.select(0);
  assert.equal(session.hasTappableTarget(), false);
  assert.equal(session.spawnTimerMs, OFFENSIVE_EMPTY_REFILL_MS);

  // 2. Does not increase spawnTimerMs if already shorter than OFFENSIVE_EMPTY_REFILL_MS
  clearAllSlots(session);
  session.activeBuffs.magnetMs = 4000;
  session.activeBuffs.cannonMs = 0;
  session.spawnTimerMs = 40;
  setSlot(session, 0, { kind: 'bubble', elapsedMs: 600 });
  session.select(0);
  assert.equal(session.spawnTimerMs, 40);

  // 3. Does NOT clamp when tappable targets remain
  clearAllSlots(session);
  session.activeBuffs.rushMs = 4000;
  session.activeBuffs.magnetMs = 0;
  session.spawnTimerMs = 500;
  setSlot(session, 0, { kind: 'bubble', elapsedMs: 600 });
  setSlot(session, 5, { kind: 'bubble', elapsedMs: 600 });
  session.select(0);
  assert.equal(session.hasTappableTarget(), true);
  assert.equal(session.spawnTimerMs, 500);

  // 4. Does NOT clamp when no offensive buff is active (including freeze-only)
  clearAllSlots(session);
  session.activeBuffs.rushMs = 0;
  session.activeBuffs.freezeMs = 4000;
  session.spawnTimerMs = 500;
  setSlot(session, 0, { kind: 'bubble', elapsedMs: 600 });
  session.select(0);
  assert.equal(session.hasTappableTarget(), false);
  assert.equal(session.spawnTimerMs, 500);
});

test('P0-1: 波次超时与刷泡同帧触发时先结算超时，gameover 不刷残泡且新波不漏计护符上限', () => {
  // Case A: timeout -> gameover must not spawn a new target on the gameover frame
  const s1 = new GameSession(() => 0);
  s1.start();
  clearAllSlots(s1);
  s1.hearts = 1;
  s1.waveRemainingMs = 200;
  s1.spawnTimerMs = 200;
  const end = s1.advanceTime(200);
  assert.equal(end.effect, 'game-over');
  assert.equal(end.snapshot.phase, 'gameover');
  assert.equal(end.snapshot.activeIndices.length, 0);

  // Case B: timeout -> next wave with guaranteed skill-guard must count waveGuardSpawns in the NEW wave
  const s2 = new GameSession(() => 0.99); // high roll picks last candidate; force only skill-guard/vortex
  s2.start();
  clearAllSlots(s2);
  s2.hearts = 2; // after timeout -> 1 heart (still playing, wave 2)
  s2.waveRemainingMs = 200;
  s2.spawnTimerMs = 200;
  s2.comboSinceSkill = SKILL_COMBO_GUARANTEE;
  const next = s2.advanceTime(200);
  assert.equal(next.effect, 'quota-miss');
  assert.equal(next.snapshot.wave, 2);
  // comboSinceSkill was reset by resolveWaveTimeout(), so no skill-guard leaked into wave 2
  assert.equal(next.snapshot.waveGuardSpawns, 0);
  assert.equal(
    next.snapshot.slots.some((slot) => slot.active && slot.kind === 'skill-guard'),
    false,
  );
});

test('P0-2: advanceTime 边界同时到期时，新刷目标与下次刷泡间隔采用步后实时状态', () => {
  // Rush expires at exact same timestamp as spawnTimerMs -> next spawn uses post-rush interval
  const s1 = new GameSession(() => 0);
  s1.start();
  clearAllSlots(s1);
  s1.activeBuffs.rushMs = 200;
  s1.spawnTimerMs = 200;
  s1.waveRemainingMs = 12000;
  s1.advanceTime(200);
  assert.equal(s1.activeBuffs.rushMs, 0);
  assert.equal(s1.spawnTimerMs, getWaveConfig(1).spawnIntervalMs);

  // Entering FINAL_SPRINT_MS at exact same timestamp as spawnTimerMs -> next interval uses sprint 0.75x
  const s2 = new GameSession(() => 0);
  s2.start();
  clearAllSlots(s2);
  s2.waveRemainingMs = FINAL_SPRINT_MS + 200;
  s2.spawnTimerMs = 200;
  s2.advanceTime(200);
  assert.equal(s2.waveRemainingMs, FINAL_SPRINT_MS);
  assert.equal(
    s2.spawnTimerMs,
    Math.max(200, Math.round(getWaveConfig(1).spawnIntervalMs * 0.75)),
  );
});

test('P0-3: triggerSkill 清空盘面可点目标且处于进攻 Buff 时立即钳制 spawnTimerMs <= OFFENSIVE_EMPTY_REFILL_MS', () => {
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);
  session.spawnTimerMs = 600;
  setSlot(session, 0, { kind: 'skill-rush' });
  session.select(0);
  assert.equal(session.activeBuffs.rushMs, BOARD_SKILLS['skill-rush'].durationMs);
  assert.equal(session.hasTappableTarget(), false);
  assert.equal(session.spawnTimerMs, OFFENSIVE_EMPTY_REFILL_MS);

  // Also when triggering skill-guard as the last tappable target while cannon is active
  clearAllSlots(session);
  session.activeBuffs.rushMs = 0;
  session.activeBuffs.cannonMs = 4000;
  session.spawnTimerMs = 500;
  setSlot(session, 3, { kind: 'skill-guard' });
  session.select(3);
  assert.equal(session.hasTappableTarget(), false);
  assert.equal(session.spawnTimerMs, OFFENSIVE_EMPTY_REFILL_MS);
});

test('炸弹羊 200ms 探头未武装期不扣血不耗盾不断连，满 200ms 后正常致命', () => {
  assert.equal(THORN_ARMING_MS, 200);
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);
  session.combo = 5;
  session.shields = 1;
  setSlot(session, 7, { kind: 'thorn', elapsedMs: 120, durationMs: 1850 });

  const early = session.select(7);
  assert.equal(early.effect, 'none');
  assert.equal(early.snapshot.hearts, MAX_HEARTS);
  assert.equal(early.snapshot.shields, 1);
  assert.equal(early.snapshot.combo, 5);
  assert.equal(session.slots[7].active, true);

  session.advanceTime(80);
  const armed = session.select(7);
  assert.equal(armed.effect, 'shield-block');
  assert.equal(armed.snapshot.shields, 0);
});

test('过波后 500ms 无雷安全过渡（WAVE_TRANSITION_SAFE_MS），结束后恢复正常刷雷', () => {
  assert.equal(WAVE_TRANSITION_SAFE_MS, 500);
  const cfg2 = getWaveConfig(2);
  const thornRoll = cfg2.skillChance + 0.01;
  const session = new GameSession(() => thornRoll);
  session.start();
  clearAllSlots(session);
  session.wavePopped = getWaveConfig(1).targetPops - 1;
  setSlot(session, 0, { kind: 'bubble' });
  setSlot(session, 1, { kind: 'bubble' });
  session.select(0);
  assert.equal(session.wave, 2);
  assert.equal(session.waveSafeMs, WAVE_TRANSITION_SAFE_MS);

  // During 500ms transition, forced thorn roll routes to bubble instead of thorn
  session.spawnCount = 1;
  session.spawnNextBubble(false, false, false);
  assert.equal(session.slots.some((s) => s.active && s.kind === 'thorn'), false);

  // After 500ms elapses, thorn spawns resume normally
  session.advanceTime(WAVE_TRANSITION_SAFE_MS);
  assert.equal(session.waveSafeMs, 0);
  session.spawnCount = 1;
  session.spawnNextBubble(false, false, false);
  assert.equal(session.slots.some((s) => s.active && s.kind === 'thorn'), true);
});

test('resolveGameOverGap 与 resolveSkillPanelState 奇物充能文案准确', () => {
  const quotaGap = resolveGameOverGap({
    gameOverReason: 'quota',
    wave: 5,
    wavePopped: 22,
    waveTarget: 24,
    score: 5200,
    bestScore: 9000,
  });
  assert.equal(quotaGap.tone, 'quota');
  assert.equal(quotaGap.label, '第 5 波 22/24 · 只差 2 只过波');
  assert.ok(quotaGap.ratio > 0.9 && quotaGap.ratio < 1);

  const bestGap = resolveGameOverGap({
    gameOverReason: 'thorn',
    score: 9400,
    bestScore: 10000,
    isNewBest: false,
    rank: getRankForScore(9400),
  });
  assert.equal(bestGap.tone, 'best');
  assert.equal(bestGap.label, '距历史最佳还差 600 分（已达 94%）');

  const rankGap = resolveGameOverGap({
    gameOverReason: 'thorn',
    score: 11500,
    bestScore: 11500,
    isNewBest: true,
    rank: getRankForScore(11500),
  });
  assert.equal(rankGap.tone, 'rank');
  assert.equal(rankGap.label, '新纪录！距「黄金名角」还差 500 分');

  const kingGap = resolveGameOverGap({
    gameOverReason: 'thorn',
    score: 65000,
    bestScore: 65000,
    isNewBest: true,
    rank: getRankForScore(65000),
  });
  assert.equal(kingGap.tone, 'king');
  assert.equal(kingGap.ratio, 1);

  const meterIdle = resolveChargeMeterState({
    phase: 'idle',
    skillCharge: 0,
    skillChargeTarget: 8,
    nextSkillBurstCount: 1,
  });
  assert.equal(meterIdle.visible, false);

  const meterMid = resolveChargeMeterState({
    phase: 'playing',
    skillCharge: 4,
    skillChargeTarget: 6,
    nextSkillBurstCount: 2,
  });
  assert.deepEqual(meterMid, {
    visible: true,
    charge: 4,
    target: 6,
    ratio: 4 / 6,
    ready: false,
    label: '4/6',
    burstCount: 2,
    burstTag: '×2 齐发',
  });

  const meterReady = resolveChargeMeterState({
    phase: 'playing',
    skillCharge: 4,
    skillChargeTarget: 4,
    nextSkillBurstCount: 3,
  });
  assert.equal(meterReady.ready, true);
  assert.equal(meterReady.ratio, 1);
  assert.equal(meterReady.label, '满蓄待发');
  assert.equal(meterReady.burstTag, '×3 齐发');
});

test('动作加权蓄能：普通+1、极速+2、金毛+2、极速金毛+3、冲刺额外+1，AOE与点奇物不加蓄能', () => {
  assert.equal(SKILL_CHARGE_BASE, 1);
  assert.equal(SKILL_CHARGE_QUICK_BONUS, 1);
  assert.equal(SKILL_CHARGE_GOLDEN_BONUS, 1);
  assert.equal(SKILL_CHARGE_SPRINT_BONUS, 1);

  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);
  session.wave = 1; // target = 8
  session.waveRemainingMs = 12000;

  assert.equal(session.computeSkillChargeGain({ quickPop: false, wasGolden: false }), 1);
  assert.equal(session.computeSkillChargeGain({ quickPop: true, wasGolden: false }), 2);
  assert.equal(session.computeSkillChargeGain({ quickPop: false, wasGolden: true }), 2);
  assert.equal(session.computeSkillChargeGain({ quickPop: true, wasGolden: true }), 3);

  session.waveRemainingMs = FINAL_SPRINT_MS;
  assert.equal(session.computeSkillChargeGain({ quickPop: false, wasGolden: false }), 2);
  assert.equal(session.computeSkillChargeGain({ quickPop: true, wasGolden: true }), 4);

  // Manual normal golden during sprint adds +3 (1 base + 1 golden + 1 sprint)
  setSlot(session, 0, { kind: 'golden', elapsedMs: QUICK_POP_WINDOW_MS + 100 });
  session.select(0);
  assert.equal(session.skillCharge, 3);

  // Clicking a skill adds 0 and preserves existing charge
  setSlot(session, 1, { kind: 'skill-vortex', elapsedMs: 100 });
  setSlot(session, 2, { kind: 'bubble', elapsedMs: 100 });
  setSlot(session, 3, { kind: 'golden', elapsedMs: 100 });
  session.select(1);
  assert.equal(session.skillCharge, 3);

  // Cannon cross + magnet chain auto-pops add 0 extra charge beyond the manual hit (+2 normal sprint)
  clearAllSlots(session);
  session.activeBuffs.cannonMs = 4000;
  session.activeBuffs.magnetMs = 4000;
  setSlot(session, 0, { kind: 'bubble', elapsedMs: QUICK_POP_WINDOW_MS + 100 }); // +2 (base + sprint)
  setSlot(session, 1, { kind: 'golden', elapsedMs: 100 }); // cross pop -> 0 charge
  setSlot(session, 23, { kind: 'golden', elapsedMs: 100 }); // magnet chain -> 0 charge
  session.select(0);
  assert.equal(session.skillCharge, 5);
});

test('满蓄当击多奇物齐发、动态齐发档位、同屏种类去重、溢出封顶与满位待发', () => {
  const session = new GameSession(createSeededRandom(777));
  session.start();
  clearAllSlots(session);

  // Verify getEffectiveSkillBurstCount across wave tiers & states
  session.wave = 4;
  session.waveRemainingMs = 12000;
  session.combo = 50;
  assert.equal(session.getEffectiveSkillBurstCount(), 1);

  session.wave = 5;
  session.combo = 10;
  assert.equal(session.getEffectiveSkillBurstCount(), 1);
  session.combo = 25;
  assert.equal(session.getEffectiveSkillBurstCount(), 2);
  session.combo = 0;
  session.waveRemainingMs = FINAL_SPRINT_MS;
  assert.equal(session.getEffectiveSkillBurstCount(), 2);
  session.wave = 6; // gold-blitz
  session.waveRemainingMs = 12000;
  assert.equal(session.getEffectiveSkillBurstCount(), 2);

  session.wave = 8;
  session.combo = 25;
  assert.equal(session.getEffectiveSkillBurstCount(), 2);
  session.combo = 50;
  assert.equal(session.getEffectiveSkillBurstCount(), 3);
  session.combo = 0;
  session.waveRemainingMs = FINAL_SPRINT_MS;
  assert.equal(session.getEffectiveSkillBurstCount(), 3);

  session.wave = 11;
  session.waveRemainingMs = 12000;
  session.combo = 10;
  assert.equal(session.getEffectiveSkillBurstCount(), 2);
  session.combo = 25;
  assert.equal(session.getEffectiveSkillBurstCount(), 3);

  // Immediate 3-prop burst on wave 11 with combo >= 25: spawns 3 distinct skills, avoids origin, caps overflow
  clearAllSlots(session);
  session.wave = 11; // target = 4, maxActiveSkills = 3
  session.combo = 25;
  session.waveRemainingMs = FINAL_SPRINT_MS; // quick golden sprint -> +4 charge
  session.skillCharge = 3; // 3 + 4 = 7 -> burst consumes 4 -> overflow 3 (clamped to target - 1 = 3)
  setSlot(session, 5, { kind: 'golden', elapsedMs: 100 });
  const burstRes = session.select(5);
  assert.equal(burstRes.effect, 'quick-pop');
  assert.equal(burstRes.snapshot.lastSkillBurst?.count, 3);
  assert.equal(burstRes.snapshot.lastSkillBurst?.indices.length, 3);
  assert.equal(burstRes.snapshot.lastSkillBurst.indices.includes(5), false);
  const spawnedKinds = burstRes.snapshot.lastSkillBurst.indices.map((i) => burstRes.snapshot.slots[i].kind);
  assert.equal(new Set(spawnedKinds).size, 3, 'burst skills should deduplicate species on board');
  assert.equal(burstRes.snapshot.skillCharge, 3); // 7 - 4 = 3 <= target - 1 (3)

  // Board already at maxActiveSkills (3): hitting another target clamps skillCharge at target (4) & defers burst
  setSlot(session, 6, { kind: 'bubble', elapsedMs: 100 }); // 3 + 3 = 6 >= 4, but 0 skill slots available
  const deferred = session.select(6);
  assert.equal(deferred.snapshot.lastSkillBurst, null);
  assert.equal(deferred.snapshot.skillCharge, 4); // stays full & ready

  // Clicking one active skill opens 1 slot while preserving full charge (4); next spawnNextBubble releases 1 skill
  const firstSkillIdx = burstRes.snapshot.lastSkillBurst.indices[0];
  session.select(firstSkillIdx);
  assert.equal(session.skillCharge, 4);
  const remainingSkillKinds = new Set(
    session.slots.filter((s) => s.active && BOARD_SKILL_IDS.includes(s.kind)).map((s) => s.kind),
  );
  assert.equal(remainingSkillKinds.size, 2);
  session.spawnNextBubble();
  const afterReleaseSkills = session.slots.filter((s) => s.active && BOARD_SKILL_IDS.includes(s.kind));
  assert.equal(afterReleaseSkills.length, 3);
  assert.equal(new Set(afterReleaseSkills.map((s) => s.kind)).size, 3);
  assert.equal(session.skillCharge, 0);
});

test('蓄能惩罚与保护：空洞折半、炸弹/超时清零、点奇物保留、闲置断连保留', () => {
  const session = new GameSession(() => 0);
  session.start();
  clearAllSlots(session);
  session.wave = 1; // target = 8

  // empty-miss halves charge
  session.skillCharge = 7;
  session.combo = 5;
  const miss1 = session.select(0);
  assert.equal(miss1.effect, 'empty-miss');
  assert.equal(miss1.snapshot.combo, 0);
  assert.equal(miss1.snapshot.skillCharge, 3);

  session.advanceTime(MISTAKE_DEBOUNCE_MS);
  const miss2 = session.select(0);
  assert.equal(miss2.snapshot.skillCharge, 1);

  // hurt zeroes charge
  session.skillCharge = 6;
  setSlot(session, 2, { kind: 'thorn', elapsedMs: THORN_ARMING_MS });
  const hurt = session.select(2);
  assert.equal(hurt.effect, 'hurt');
  assert.equal(hurt.snapshot.skillCharge, 0);

  // quota-miss zeroes charge
  session.skillCharge = 5;
  const quota = session.advanceTime(WAVE_DURATION_MS);
  assert.equal(quota.effect, 'quota-miss');
  assert.equal(quota.snapshot.skillCharge, 0);
});

test('回归：拥挤盘面不饿死满蓄奇物、过波点奇物钳制溢出蓄能、零进度结算缺口比为 0', () => {
  // 1) activeCount >= maxConcurrent (with empty slots still available) must still release deferred full-charge burst
  const crowded = new GameSession(() => 0);
  crowded.start();
  clearAllSlots(crowded);
  crowded.wave = 1; // maxConcurrent = 6, skillChargeTarget = 8, maxActiveSkills = 1
  for (let i = 0; i < 6; i += 1) {
    setSlot(crowded, i, { kind: 'bubble' });
  }
  crowded.skillCharge = 8;
  crowded.spawnTimerMs = 100;
  const burstUpdate = crowded.advanceTime(100);
  assert.equal(burstUpdate.snapshot.lastSkillBurst?.count, 1);
  assert.equal(burstUpdate.snapshot.skillCharge, 0);
  assert.equal(
    burstUpdate.snapshot.slots.filter((s) => s.active && BOARD_SKILL_IDS.includes(s.kind)).length,
    1,
  );

  // 2) triggerSkill clearing wave 2 -> wave 3 clamps skillCharge from 8 down to wave 3 target (7)
  const waveClear = new GameSession(() => 0);
  waveClear.start();
  clearAllSlots(waveClear);
  waveClear.wave = 2; // target = 8
  waveClear.wavePopped = getWaveConfig(2).targetPops - 1;
  waveClear.skillCharge = 8;
  setSlot(waveClear, 5, { kind: 'skill-freeze' });
  const cleared = waveClear.select(5);
  assert.equal(cleared.snapshot.wave, 3);
  assert.equal(cleared.snapshot.skillChargeTarget, 7);
  assert.equal(cleared.snapshot.skillCharge, 7);

  // 3) resolveGameOverGap returns ratio 0 (not misleading 0.04) when progress is 0
  const zeroQuota = resolveGameOverGap({
    gameOverReason: 'quota',
    wave: 1,
    wavePopped: 0,
    waveTarget: 12,
    score: 0,
    bestScore: 0,
  });
  assert.equal(zeroQuota.tone, 'quota');
  assert.equal(zeroQuota.ratio, 0);

  const zeroRank = resolveGameOverGap({
    gameOverReason: 'thorn',
    wave: 1,
    score: 0,
    bestScore: 0,
    isNewBest: false,
    rank: getRankForScore(0),
  });
  assert.equal(zeroRank.tone, 'rank');
  assert.equal(zeroRank.ratio, 0);
});
