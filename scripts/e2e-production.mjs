import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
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
  MAGNET_INSTANT_SPAWNS,
  MAGNET_REFILL_TARGET,
  MAX_BUFF_RESTACKS,
  MAX_GUARD_PER_WAVE,
  MAX_HEARTS,
  MAX_SHIELDS,
  MIN_SKILL_LIFETIME_MS,
  OFFENSIVE_EMPTY_REFILL_MS,
  QUICK_POP_WINDOW_MS,
  RANKS,
  RUSH_SCORE_MULTIPLIER,
  SKILL_COMBO_GUARANTEE,
  SKILL_EXPIRE_PITY_REFUND,
  THORN_ARMING_MS,
  VORTEX_BASE_MULTIPLIER,
  VORTEX_CROWD_MULTIPLIER,
  VORTEX_CROWD_THRESHOLD,
  VORTEX_ENCORE_COUNT,
  WAVE_CLEAR_BONUS,
  WAVE_DURATION_MS,
  WAVE_TIME_BONUS_PER_SEC,
  WAVE_TRANSITION_SAFE_MS,
  getRankForScore,
  pointsForCombo,
} from '../src/game/core/GameSession.js';
import { BOARD_COLS, BOARD_ROWS, createSeededRandom } from '../src/game/core/level.js';
import { SPAWN_PATTERN_IDS } from '../src/game/core/patterns.js';
import { BOARD_SKILLS, BOARD_SKILL_IDS, TIMED_SKILL_IDS } from '../src/game/core/skills.js';
import { FINAL_SPRINT_MS as WAVES_SPRINT_MS, WAVE_DURATION_MS as WAVES_DURATION_MS, getWaveConfig } from '../src/game/core/waves.js';
import {
  BOARD_CENTER_Y,
  BOARD_FRAME_HEIGHT,
  BOARD_FRAME_WIDTH,
  BOARD_PLAY_HEIGHT,
  BOARD_PLAY_WIDTH,
  COMBAT_TEXT_Y,
  HEIGHT,
  WIDTH,
} from '../src/game/render/renderCatalog.js';

const BASE_URL = process.env.GAME_URL || 'http://127.0.0.1:4174';
const BROWSER_NAME = process.env.BROWSER || 'chromium';
const browserType = { chromium, firefox, webkit }[BROWSER_NAME];
if (!browserType) throw new Error(`Unsupported BROWSER=${BROWSER_NAME}`);

const OUTPUT_DIR = fileURLToPath(new URL(`../output/e2e/${BROWSER_NAME}/`, import.meta.url));
await mkdir(OUTPUT_DIR, { recursive: true });

const MOBILE_VIEWPORT = { width: 390, height: 844 };
const RESPONSIVE_VIEWPORTS = [
  { width: 320, height: 568, label: '320×568', file: '06-responsive-320x568.png' },
  { width: 1280, height: 800, label: '1280×800', file: '07-desktop-1280x800.png' },
];

const TOTAL_SLOTS = BOARD_ROWS * BOARD_COLS;
const BUBBLE_CELL_WIDTH = BOARD_PLAY_WIDTH / BOARD_COLS;
const BUBBLE_CELL_HEIGHT = BOARD_PLAY_HEIGHT / BOARD_ROWS;
const BUBBLE_FIRST_X = WIDTH / 2 - BOARD_PLAY_WIDTH / 2 + BUBBLE_CELL_WIDTH / 2;
const BUBBLE_FIRST_Y = BOARD_CENTER_Y - BOARD_PLAY_HEIGHT / 2 + BUBBLE_CELL_HEIGHT / 2;
const BOARD_FRAME_TOP = BOARD_CENTER_Y - BOARD_FRAME_HEIGHT / 2;
const BOARD_PLAY_BOTTOM = BOARD_CENTER_Y + BOARD_PLAY_HEIGHT / 2;
const EXPECTED_CANVAS_LABEL = '戏羊羊游戏区：点击冒出的目标，躲开炸弹羊，点击奇物释放绝招';
const GOOD_KINDS = new Set(['bubble', 'armor', 'golden']);

const FORBIDDEN_SELECTORS = [
  '#menu-screen',
  '#start-game',
  '#menu-settings',
  '#pause-button',
  '#pause-modal',
  '#settings-modal',
  '#reward-modal',
  '#victory-modal',
  '#bestiary-modal',
  '#enemy-status',
  '#item-dock',
  '#target-bubbles',
  '#energy-meter',
  '#coin-value',
  '.coin-card',
  '#run-card',
  '#buff-bar',
  '#skill-legend',
];

assertCoreRegistryInvariants();

const browser = await browserType.launch({ headless: true });
const context = await browser.newContext({
  viewport: MOBILE_VIEWPORT,
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
  locale: 'zh-CN',
});
const page = await context.newPage();
const errors = [];
attachPageFailureGates(page, errors);
await stubToySdk(page);
await attachTelemetryInitScript(page);

try {
  await runMainFlow(page);
  await runSkillsAndWavesFlow(page);
  assert.deepEqual(errors, [], `主流程控制台、网络与页面异常应为 0:\n${errors.join('\n')}`);
  await runReducedMotionFlow();
  console.log(
    `Production ${BROWSER_NAME} flow passed: 戏羊羊 STAGE LAMBS (stage-lambs) dynamic 4x6 (24-hole), 18s instant wave clear + time bonus, pointerdown instant tap, 4 spawn patterns, 6 skills (freeze-clock-pause/vortex-honest-encore/magnet-refill-chain/rush-1.5x/guard-thorn-shield/cannon-cross-detonate), #shield-badge, shield blocks thorn only, #wave-quota + #wave-progress-fill, conditional #active-buffs, empty-miss, quota/thorn gameover, 8-combo skill guarantee, 5s final sprint, themed waves, responsive layouts, reduced motion.`,
  );
} finally {
  await browser.close();
}

function assertCoreRegistryInvariants() {
  assert.equal(BOARD_ROWS, 6, '棋盘行数应为 6');
  assert.equal(BOARD_COLS, 4, '棋盘列数应为 4');
  assert.equal(TOTAL_SLOTS, 24, '棋盘孔位总数应为 24');
  assert.equal(HEIGHT, 1460, '逻辑画布高度 HEIGHT 应为 1460');
  assert.equal(BOARD_CENTER_Y, 778, 'BOARD_CENTER_Y 应为 778');
  assert.equal(BOARD_FRAME_WIDTH, 668, 'BOARD_FRAME_WIDTH 应为 668');
  assert.equal(BOARD_FRAME_HEIGHT, 936, 'BOARD_FRAME_HEIGHT 应为 936');
  assert.equal(BOARD_PLAY_WIDTH, 528, 'BOARD_PLAY_WIDTH 应为 528');
  assert.equal(BOARD_PLAY_HEIGHT, 792, 'BOARD_PLAY_HEIGHT 应为 792');
  assert.equal(COMBAT_TEXT_Y, 266, 'COMBAT_TEXT_Y 应为 266');
  assert.equal(WAVE_DURATION_MS, WAVES_DURATION_MS, 'waves.js 与 GameSession.js 波次时长应一致');
  assert.equal(FINAL_SPRINT_MS, WAVES_SPRINT_MS, 'waves.js 与 GameSession.js 冲刺时长应一致');
  assert.equal(WAVE_DURATION_MS, 18000, '每波时长应为 18000ms');
  assert.equal(FINAL_SPRINT_MS, 5000, '末尾冲刺时长应为 5000ms');
  assert.equal(COMBO_BONUS_CAP, 15, 'COMBO_BONUS_CAP 应为 15');
  assert.equal(COMBO_DECAY_WINDOW_MS, 1600, 'COMBO_DECAY_WINDOW_MS 应为 1600');
  assert.equal(WAVE_CLEAR_BONUS, 60, 'WAVE_CLEAR_BONUS 应为 60');
  assert.equal(WAVE_TIME_BONUS_PER_SEC, 15, 'WAVE_TIME_BONUS_PER_SEC 应为 15');
  assert.equal(FREE_HEAL_MAX_WAVE, 6, 'FREE_HEAL_MAX_WAVE 应为 6');
  assert.equal(MAX_HEARTS, 3, '初始与上限爱心应为 3');
  assert.equal(MAX_SHIELDS, 1, '护心护盾上限应为 1');
  assert.equal(MAX_GUARD_PER_WAVE, 1, '每波护心泡上限应为 1');
  assert.equal(MAX_BUFF_RESTACKS, 1, '单轮计时 Buff 同类叠加次数上限 MAX_BUFF_RESTACKS 应为 1');
  assert.equal(OFFENSIVE_EMPTY_REFILL_MS, 100, '进攻型 Buff 清空盘面快速补刷上限 OFFENSIVE_EMPTY_REFILL_MS 应为 100ms');
  assert.equal(SKILL_COMBO_GUARANTEE, 8, '保底刷技能连击阈值应为 8');
  assert.equal(MIN_SKILL_LIFETIME_MS, 1400, '奇物在场停留时长下限应为 1400ms');
  assert.equal(SKILL_EXPIRE_PITY_REFUND, 4, '奇物自然过期保底返还应为 4');
  assert.equal(THORN_ARMING_MS, 200, '炸弹羊探头未武装期 THORN_ARMING_MS 应为 200ms');
  assert.equal(WAVE_TRANSITION_SAFE_MS, 500, '过波无雷安全过渡 WAVE_TRANSITION_SAFE_MS 应为 500ms');
  assert.equal(RUSH_SCORE_MULTIPLIER, 1.5, '黄金号角得分倍率应为 1.5');
  assert.equal(VORTEX_CROWD_THRESHOLD, 3, '秘法戏帽群体倍率人数阈值应为 3');
  assert.equal(VORTEX_CROWD_MULTIPLIER, 1.5, '秘法戏帽群体倍率应为 1.5');
  assert.equal(VORTEX_BASE_MULTIPLIER, 1.25, '秘法戏帽基础倍率应为 1.25');
  assert.equal(VORTEX_ENCORE_COUNT, 2, '秘法戏帽压轴补刷数应为 2');
  assert.equal(MAGNET_REFILL_TARGET, 4, '雷音磁铁稀疏补刷保底好目标数应为 4');
  assert.equal(MAGNET_INSTANT_SPAWNS, 2, '雷音磁铁单次最多即时补刷数应为 2');
  assert.equal(CANNON_CROSS_MULTIPLIER, 1.25, '舞台礼炮十字爆破得分倍率应为 1.25');
  assert.equal(CANNON_DETONATION_MULTIPLIER, 2.0, '舞台礼炮九宫殉爆得分倍率应为 2.0');
  assert.equal(CANNON_REFILL_TARGET, 5, '舞台礼炮稀疏补刷保底好目标数应为 5');
  assert.equal(CANNON_INSTANT_SPAWNS, 2, '舞台礼炮单次最多即时补刷数应为 2');
  assert.deepEqual(
    SPAWN_PATTERN_IDS,
    ['row-trio', 'diag-twin', 'thorn-guard', 'corner-pair'],
    '应精确注册 4 种空间阵型（row-trio/diag-twin/thorn-guard/corner-pair）',
  );
  assert.deepEqual(
    BOARD_SKILL_IDS,
    ['skill-freeze', 'skill-vortex', 'skill-magnet', 'skill-rush', 'skill-guard', 'skill-cannon'],
    '应精确注册 6 种盘面技能泡（freeze/vortex/magnet/rush/guard/cannon）',
  );
  assert.deepEqual(
    TIMED_SKILL_IDS,
    ['skill-freeze', 'skill-magnet', 'skill-rush', 'skill-cannon'],
    'TIMED_SKILL_IDS 应精确包含 4 种计时奇物（freeze/magnet/rush/cannon）',
  );
  assert.equal(BOARD_SKILLS['skill-freeze'].durationMs, 5000, '寒霜沙漏持续时间应为 5000ms');
  assert.equal(BOARD_SKILLS['skill-freeze'].maxDurationMs, 8500, '寒霜沙漏叠加时长上限应为 8500ms');
  assert.equal(BOARD_SKILLS['skill-freeze'].hitExtendMs, 0, '寒霜沙漏不应支持击破续时');
  assert.equal(BOARD_SKILLS['skill-freeze'].maxHitExtendMs, 0, '寒霜沙漏续时上限应为 0');
  assert.equal(BOARD_SKILLS['skill-freeze'].blocksThorns, true, '寒霜沙漏 blocksThorns 应为 true');
  assert.equal(BOARD_SKILLS['skill-vortex'].shortLabel, '戏帽', '秘法戏帽短标应为 戏帽');
  assert.equal(BOARD_SKILLS['skill-vortex'].accent, '#9b66f2', '秘法戏帽主题色应为 #9b66f2');
  assert.equal(BOARD_SKILLS['skill-vortex'].durationMs, 0, '秘法戏帽持续时间应为 0');
  assert.equal(BOARD_SKILLS['skill-vortex'].maxDurationMs, 0, '秘法戏帽叠加时长上限应为 0');
  assert.equal(BOARD_SKILLS['skill-vortex'].hitExtendMs, 0, '秘法戏帽续时应为 0');
  assert.equal(BOARD_SKILLS['skill-vortex'].maxHitExtendMs, 0, '秘法戏帽续时上限应为 0');
  assert.equal(BOARD_SKILLS['skill-vortex'].blocksThorns, false, '秘法戏帽 blocksThorns 应为 false');
  assert.equal(BOARD_SKILLS['skill-magnet'].accent, '#ff6fa5', '雷音磁铁主题色应为 #ff6fa5');
  assert.equal(BOARD_SKILLS['skill-magnet'].durationMs, 6500, '雷音磁铁持续时间应为 6500ms');
  assert.equal(BOARD_SKILLS['skill-magnet'].maxDurationMs, 11000, '雷音磁铁叠加时长上限应为 11000ms');
  assert.equal(BOARD_SKILLS['skill-magnet'].hitExtendMs, 150, '雷音磁铁单次击破续时应为 150ms');
  assert.equal(BOARD_SKILLS['skill-magnet'].maxHitExtendMs, 2500, '雷音磁铁击破续时上限应为 2500ms');
  assert.equal(BOARD_SKILLS['skill-magnet'].blocksThorns, false, '雷音磁铁 blocksThorns 应为 false');
  assert.equal(BOARD_SKILLS['skill-rush'].durationMs, 6500, '黄金号角持续时间应为 6500ms');
  assert.equal(BOARD_SKILLS['skill-rush'].maxDurationMs, 11000, '黄金号角叠加时长上限应为 11000ms');
  assert.equal(BOARD_SKILLS['skill-rush'].hitExtendMs, 150, '黄金号角单次击破续时应为 150ms');
  assert.equal(BOARD_SKILLS['skill-rush'].maxHitExtendMs, 2500, '黄金号角击破续时上限应为 2500ms');
  assert.equal(BOARD_SKILLS['skill-rush'].blocksThorns, true, '黄金号角 blocksThorns 应为 true');
  assert.equal(BOARD_SKILLS['skill-guard'].shortLabel, '护符', '翡翠护符短标应为 护符');
  assert.equal(BOARD_SKILLS['skill-guard'].accent, '#27c993', '翡翠护符主题色应为 #27c993');
  assert.equal(BOARD_SKILLS['skill-guard'].icon, 'sprites/skill-guard', '翡翠护符图标键应为 sprites/skill-guard');
  assert.equal(BOARD_SKILLS['skill-guard'].durationMs, 0, '翡翠护符持续时间应为 0');
  assert.equal(BOARD_SKILLS['skill-guard'].maxDurationMs, 0, '翡翠护符叠加时长上限应为 0');
  assert.equal(BOARD_SKILLS['skill-guard'].hitExtendMs, 0, '翡翠护符续时应为 0');
  assert.equal(BOARD_SKILLS['skill-guard'].maxHitExtendMs, 0, '翡翠护符续时上限应为 0');
  assert.equal(BOARD_SKILLS['skill-guard'].blocksThorns, false, '翡翠护符 blocksThorns 应为 false');
  assert.equal(BOARD_SKILLS['skill-cannon'].shortLabel, '礼炮', '舞台礼炮短标应为 礼炮');
  assert.equal(BOARD_SKILLS['skill-cannon'].accent, '#ff6b35', '舞台礼炮主题色应为 #ff6b35');
  assert.equal(BOARD_SKILLS['skill-cannon'].icon, 'sprites/skill-cannon', '舞台礼炮图标键应为 sprites/skill-cannon');
  assert.equal(BOARD_SKILLS['skill-cannon'].durationMs, 6000, '舞台礼炮持续时间应为 6000ms');
  assert.equal(BOARD_SKILLS['skill-cannon'].maxDurationMs, 10000, '舞台礼炮叠加时长上限应为 10000ms');
  assert.equal(BOARD_SKILLS['skill-cannon'].hitExtendMs, 150, '舞台礼炮单次击破续时应为 150ms');
  assert.equal(BOARD_SKILLS['skill-cannon'].maxHitExtendMs, 2500, '舞台礼炮击破续时上限应为 2500ms');
  assert.equal(BOARD_SKILLS['skill-cannon'].blocksThorns, false, '舞台礼炮 blocksThorns 应为 false');
  assert.equal(BOARD_SKILLS['skill-freeze'].description, '冻住波次与目标计时，清空炸弹羊', '寒霜沙漏 description 应匹配契约');
  assert.equal(BOARD_SKILLS['skill-vortex'].description, '清雷收割全盘目标，溢出结转下波', '秘法戏帽 description 应匹配契约');
  assert.equal(BOARD_SKILLS['skill-magnet'].description, '命中与破盔电弧连爆，击破续时', '雷音磁铁 description 应匹配契约');
  assert.equal(BOARD_SKILLS['skill-rush'].description, '1.5× 得分、无新雷保连、击破续时', '黄金号角 description 应匹配契约');
  assert.equal(BOARD_SKILLS['skill-guard'].description, '回 1 心或加 1 盾，防 1 次炸弹', '翡翠护符 description 应匹配契约');
  assert.equal(BOARD_SKILLS['skill-cannon'].description, '十字爆破扫雷殉爆，击破续时', '舞台礼炮 description 应匹配契约');
  const w1 = getWaveConfig(1);
  assert.equal(w1.spawnIntervalMs, 620, '第 1 波 spawnIntervalMs 应为 620');
  assert.equal(w1.maxConcurrent, 6, '第 1 波 maxConcurrent 应为 6');
  assert.equal(w1.targetPops, 12, '第 1 波 targetPops 应为 12');
  assert.equal(w1.theme, 'standard', '第 1 波应为 standard');
  const w3 = getWaveConfig(3);
  assert.equal(w3.theme, 'armor-rush', '第 3 波应为 armor-rush');
  assert.equal(w3.themeLabel, '铁盔突袭', '第 3 波主题名应为 铁盔突袭');
  assert.ok(w3.armorChance <= 0.38, '第 3 波铁盔突袭 armorChance 不应高于 0.38');
  const w6 = getWaveConfig(6);
  assert.equal(w6.theme, 'gold-blitz', '第 6 波应为 gold-blitz');
  assert.equal(w6.themeLabel, '金星狂欢', '第 6 波主题名应为 金星狂欢');
  assert.ok(w6.goldenChance <= 0.30, '第 6 波黄金快闪 goldenChance 不应高于 0.30');
  const wHigh = getWaveConfig(40);
  assert.ok(wHigh.spawnIntervalMs >= 200, '高波次 spawnIntervalMs 不应低于 200');
  assert.ok(wHigh.maxConcurrent <= 16, '高波次 maxConcurrent 不应高于 16');
  assert.ok(wHigh.bubbleLifetimeMs >= 1250, '高波次 bubbleLifetimeMs 不应低于 1250');
  assert.ok(wHigh.goldenLifetimeMs >= 1000, '高波次 goldenLifetimeMs 不应低于 1000');
  assert.ok(wHigh.thornLifetimeMs >= 900, '高波次 thornLifetimeMs 不应低于 900');
  assert.ok(wHigh.thornChance <= 0.30, '高波次 thornChance 不应高于 0.30');
  assert.equal(wHigh.targetPops, 54, '高波次 targetPops 应封顶为 54');
  assert.equal(RANKS.length, 6, '应定义 6 档段位称号');
  assert.equal(getRankForScore(60000).id, 'king', '60000 分应为王者段位');
  assert.equal(getRankForScore(42000).id, 'diamond', '42000 分应为钻石大师');
  assert.equal(getRankForScore(24000).id, 'platinum', '24000 分应为铂金台柱');
  assert.equal(getRankForScore(12000).id, 'gold', '12000 分应为黄金名角');
  assert.equal(getRankForScore(4000).id, 'silver', '4000 分应为白银号手');
  assert.equal(getRankForScore(0).id, 'bronze', '0 分应为青铜戏票');
  assert.equal(pointsForCombo(1), BASE_POINTS, '1 连击得分应等于 BASE_POINTS');
  assert.equal(pointsForCombo(99), Math.round((BASE_POINTS + COMBO_BONUS_CAP) * 2), '高连击得分应受 COMBO_BONUS_CAP 与 2x 分段倍率封顶');
}

function attachPageFailureGates(targetPage, errorList) {
  targetPage.on('pageerror', (error) => errorList.push(`pageerror: ${error.message}`));
  targetPage.on('console', (message) => {
    const type = message.type();
    const text = message.text();
    if (type === 'error') {
      errorList.push(`console.error: ${text}`);
    } else if ((type === 'warning' || type === 'warn') && /Unable to (preload|load)/.test(text)) {
      errorList.push(`console.warn: ${text}`);
    }
  });
  targetPage.on('requestfailed', (request) => {
    errorList.push(`requestfailed: ${request.method()} ${request.url()} (${request.failure()?.errorText ?? 'unknown'})`);
  });
  targetPage.on('response', (response) => {
    if (response.status() >= 400) {
      errorList.push(`http ${response.status()}: ${response.url()}`);
    }
  });
}

async function stubToySdk(targetPage) {
  await targetPage.route('https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: '',
    });
  });
}

async function attachTelemetryInitScript(targetPage) {
  await targetPage.addInitScript(() => {
    window.__audioStarts = [];
    window.__vibrations = [];
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: (pattern) => {
        window.__vibrations.push(pattern);
        return true;
      },
    });
    const audioPrototype = window.AudioBufferSourceNode?.prototype;
    if (audioPrototype?.start) {
      const original = audioPrototype.start;
      audioPrototype.start = function (...args) {
        if (!this.loop) {
          window.__audioStarts.push(this.buffer ? Number(this.buffer.duration.toFixed(2)) : 0);
        }
        return original.apply(this, args);
      };
    }
  });
}

function findSeedWithSkill(
  skillId,
  { requireArmorAndThorn = false, requireThorn = false, requireFullHearts = false, maxSteps = 40 } = {},
) {
  for (let i = 1; i <= 5000; i += 1) {
    const seed = Math.imul(i, 2654435761) >>> 0;
    if (seed === 0) continue;
    const session = new GameSession(createSeededRandom(seed));
    let { snapshot } = session.start();
    for (let step = 0; step < maxSteps && snapshot.phase === 'playing'; step += 1) {
      const hit = snapshot.slots.find((slot) => slot.active && slot.kind === skillId);
      if (hit && (!requireFullHearts || snapshot.hearts === MAX_HEARTS)) {
        if (requireArmorAndThorn) {
          const hasArmor = snapshot.slots.some((s) => s.active && s.kind === 'armor' && s.armor > 0);
          const hasThorn = snapshot.slots.some((s) => s.active && s.kind === 'thorn');
          if (hasArmor && hasThorn) return { seed, step };
        } else if (requireThorn) {
          const hasThorn = snapshot.slots.some((s) => s.active && s.kind === 'thorn');
          if (hasThorn) return { seed, step };
        } else {
          return { seed, step };
        }
      }
      ({ snapshot } = session.advanceTime(420));
    }
  }
  throw new Error(`找不到包含技能 ${skillId}（requireArmorAndThorn=${requireArmorAndThorn}, requireThorn=${requireThorn}）的 seed`);
}

function findSeedWithStackedSkills(firstSkillId, secondSkillId, { maxFirstSteps = 40, maxSecondSteps = 8, stepMs = 350 } = {}) {
  for (let i = 1; i <= 8000; i += 1) {
    const seed = Math.imul(i, 2654435761) >>> 0;
    if (seed === 0) continue;
    const session = new GameSession(createSeededRandom(seed));
    let { snapshot } = session.start();
    let firstStep = -1;
    for (let step = 0; step < maxFirstSteps && snapshot.phase === 'playing'; step += 1) {
      const firstSlot = snapshot.slots.find((slot) => slot.active && slot.kind === firstSkillId);
      if (firstSlot) {
        firstStep = step;
        ({ snapshot } = session.select(firstSlot.index));
        break;
      }
      ({ snapshot } = session.advanceTime(420));
    }
    if (firstStep < 0) continue;
    for (let step = 0; step < maxSecondSteps && snapshot.phase === 'playing'; step += 1) {
      const firstStillActive = (
        (firstSkillId === 'skill-freeze' && snapshot.activeBuffs.freezeMs > 500)
        || (firstSkillId === 'skill-magnet' && snapshot.activeBuffs.magnetMs > 500)
        || (firstSkillId === 'skill-rush' && snapshot.activeBuffs.rushMs > 500)
        || (firstSkillId === 'skill-cannon' && snapshot.activeBuffs.cannonMs > 500)
      );
      if (!firstStillActive) break;
      const secondSlot = snapshot.slots.find((slot) => slot.active && slot.kind === secondSkillId);
      if (secondSlot) {
        return { seed, firstStep, secondStep: step, stepMs };
      }
      ({ snapshot } = session.advanceTime(stepMs));
    }
  }
  throw new Error(`找不到可叠加触发 ${firstSkillId} + ${secondSkillId} 的 seed`);
}

function findSeedForThornGameOver({ maxSteps = 38 } = {}) {
  for (let i = 1; i <= 5000; i += 1) {
    const seed = Math.imul(i, 2654435761) >>> 0;
    if (seed === 0) continue;
    const session = new GameSession(createSeededRandom(seed));
    let { snapshot } = session.start();
    let steps = 0;
    while (snapshot.phase === 'playing' && steps < maxSteps) {
      const thorn = snapshot.slots.find((slot) => slot.active && slot.kind === 'thorn' && slot.elapsedMs >= THORN_ARMING_MS);
      if (thorn) {
        ({ snapshot } = session.select(thorn.index));
      } else {
        ({ snapshot } = session.advanceTime(420));
        steps += 1;
      }
    }
    if (snapshot.phase === 'gameover' && snapshot.gameOverReason === 'thorn') {
      return { seed };
    }
  }
  throw new Error('找不到能在单波内由刺泡致败的 seed');
}

async function runMainFlow(targetPage) {
  let state = await openGame(targetPage, 2654435761);
  assertInitialState(state);
  await assertNoLegacyChrome(targetPage, '进入游戏后');
  await assertContractGlobals(targetPage);
  await assertCanvasAccessibility(targetPage);
  await assertAntiLongPress(targetPage);
  await assertActiveBuffsHidden(targetPage, '初始状态');

  await assertGameOverModalHidden(targetPage, '初始状态');
  await assertHudSync(targetPage, '初始状态');
  await assertResponsiveLayout(targetPage, MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height, '390×844 初始');
  await screenshot(targetPage, '00-initial-playing.png');

  // === Real pointer precision tap on an initial good bubble (instant on pointerdown) ===
  state = await readState(targetPage);
  const firstGood = state.slots.find((slot) => slot.active && GOOD_KINDS.has(slot.kind));
  assert.ok(firstGood, '初始盘面应至少有 1 颗可戳好泡');
  const audioBeforeTap = await targetPage.evaluate(() => window.__audioStarts.length);
  const afterFirstDown = await dispatchCanvasPointerAt(targetPage, slotLogicalPoint(firstGood), 'pointerdown', 11);
  assert.equal(afterFirstDown.lastSelectedIndex, firstGood.index, 'pointerdown 应在抬手前即时选中目标好泡');
  assert.ok(afterFirstDown.score > 0, 'pointerdown 应在抬手前即时结算得分');
  await dispatchCanvasPointerAt(targetPage, slotLogicalPoint(firstGood), 'pointerup', 11);
  await targetPage.waitForTimeout(45);
  state = await readState(targetPage);
  assert.equal(state.score, afterFirstDown.score, 'pointerup 不应重复触发计分或报错');
  const audioAfterTap = await targetPage.evaluate(() => window.__audioStarts.length);
  assert.ok(audioAfterTap > audioBeforeTap, '音频：首次点击好泡应触发音效');
  const legacyHintCount = await targetPage.locator('#play-hint').count();
  assert.equal(legacyHintCount, 0, '底部提示 #play-hint 应已彻底移除');
  await assertHudSync(targetPage, '首次点击好泡后');

  // === Verify drag/drift does NOT swipe-pop another bubble ===
  await targetPage.evaluate(() => window.advanceTime(600));
  state = await readState(targetPage);
  const activeGoodList = state.slots.filter((s) => s.active && GOOD_KINDS.has(s.kind));
  if (activeGoodList.length >= 2) {
    const [fromSlot, toSlot] = activeGoodList;
    const heartsBeforeDrag = state.hearts;
    const afterDown = await dispatchCanvasPointerAt(targetPage, slotLogicalPoint(fromSlot), 'pointerdown', 22);
    assert.equal(afterDown.lastSelectedIndex, fromSlot.index, '精准点击契约：pointerdown 应即时选中 fromSlot');
    await dispatchCanvasPointerAt(targetPage, slotLogicalPoint(toSlot), 'pointermove', 22);
    await targetPage.waitForTimeout(20);
    await dispatchCanvasPointerAt(targetPage, slotLogicalPoint(toSlot), 'pointerup', 22);
    await targetPage.waitForTimeout(60);
    const afterDrag = await readState(targetPage);
    assert.equal(afterDrag.score, afterDown.score, '精准点击契约：滑动经过目标泡泡不应触发滑消加分');
    assert.equal(afterDrag.hearts, heartsBeforeDrag, '精准点击契约：滑动经过目标泡泡不应扣心');
    assert.notEqual(afterDrag.lastSelectedIndex, toSlot.index, '精准点击契约：toSlot 不应被滑动选中或击破');
    state = afterDrag;
  }

  // === Empty-hole tap: fair combo-break only (empty-miss), NO heart loss ===
  const emptySlot = state.slots.find((s) => !s.active && s.kind === 'empty');
  assert.ok(emptySlot, '空洞误触前置：盘面应至少有 1 个空洞');
  const heartsBeforeEmpty = state.hearts;
  await targetPage.evaluate((idx) => window.selectBubble(idx), emptySlot.index);
  state = await readState(targetPage);
  assert.equal(state.hearts, heartsBeforeEmpty, '空洞误触（empty-miss）不应扣心');
  assert.equal(state.combo, 0, '空洞误触应中断连击');
  await assertHudSync(targetPage, '空洞断连后');

  // === Wave quota miss loses 1 heart; 3 missed quotas trigger gameover ('quota') ===
  await targetPage.evaluate((ms) => window.advanceTime(ms), state.waveRemainingMs + 20);
  state = await readState(targetPage);
  assert.equal(state.hearts, MAX_HEARTS - 1, '未达标波次结束应扣 1 颗爱心');
  assert.equal(state.wave, 2, '扣心后若仍有爱心应进入第 2 波');

  // Check final sprint state when waveRemainingMs <= FINAL_SPRINT_MS
  const timeToSprint = Math.max(0, state.waveRemainingMs - FINAL_SPRINT_MS + 100);
  await targetPage.evaluate((ms) => window.advanceTime(ms), timeToSprint);
  state = await readState(targetPage);
  assert.equal(state.isFinalSprint, true, '末尾 5s 内 isFinalSprint 应为 true');

  // Drain remaining hearts via quota miss -> gameover ('quota')
  while (state.phase === 'playing') {
    await targetPage.evaluate((ms) => window.advanceTime(ms), state.waveRemainingMs + 20);
    state = await readState(targetPage);
  }
  assert.equal(state.phase, 'gameover', '配额耗尽爱心应进入 gameover');
  assert.equal(state.gameOverReason, 'quota', '配额致败原因应为 quota');
  await assertGameOverModalVisible(targetPage, state, '本波未达标！', '未达标结算弹窗');
  await screenshot(targetPage, '05-gameover-modal.png');

  // === Restart via #restart-button preserves bestScore & bestWave ===
  const savedBestScore = state.bestScore;
  const savedBestWave = state.bestWave;
  assert.ok(savedBestScore > 0, '结算后 bestScore 应 > 0');
  await targetPage.locator('#restart-button').click();
  await targetPage.waitForFunction(
    () => {
      const s = JSON.parse(window.render_game_to_text());
      return s.phase === 'playing' && s.score === 0 && s.hearts === s.maxHearts && s.shields === 0 && s.wave === 1;
    },
    null,
    { timeout: 2500 },
  );
  state = await readState(targetPage);
  assert.equal(state.waveRemainingMs, WAVE_DURATION_MS, `重开后 waveRemainingMs 应为 ${WAVE_DURATION_MS}`);
  assert.equal(state.bestScore, savedBestScore, '重开后应保留 bestScore');
  assert.equal(state.bestWave, savedBestWave, '重开后应保留 bestWave');
  assert.equal(state.gameOverReason, null, '重开后 gameOverReason 应清空');
  assert.deepEqual(state.activeBuffs, { freezeMs: 0, magnetMs: 0, rushMs: 0, cannonMs: 0 }, '重开后 activeBuffs 应归零');
  await assertGameOverModalHidden(targetPage, '重开后');

  // === Responsive layout checks across 320x568 and 1280x800 ===
  for (const vp of RESPONSIVE_VIEWPORTS) {
    await targetPage.setViewportSize({ width: vp.width, height: vp.height });
    await waitForCanvasFit(targetPage, vp.width, vp.height);
    await assertResponsiveLayout(targetPage, vp.width, vp.height, vp.label);
    await assertHudSync(targetPage, `${vp.label} 响应式`);
    await screenshot(targetPage, vp.file);
  }
  await targetPage.setViewportSize(MOBILE_VIEWPORT);
  await waitForCanvasFit(targetPage, MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height);
}

async function runSkillsAndWavesFlow(targetPage) {
  // === 1) skill-freeze: clears active thorns, pauses wave clock, sets .is-frozen & shows #active-buffs pill ===
  const freezeCase = findSeedWithSkill('skill-freeze', { requireThorn: true });
  await openGame(targetPage, freezeCase.seed);
  let state = await stepToSkillOrKind(targetPage, freezeCase.step, 'skill-freeze');
  const freezeSlot = state.slots.find((s) => s.active && s.kind === 'skill-freeze');
  assert.ok(freezeSlot, '应出现冰霜泡 skill-freeze');
  assert.equal(state.slots.some((s) => s.active && s.kind === 'thorn'), true, '触发寒霜沙漏前应存在在场炸弹羊');
  await targetPage.evaluate((idx) => window.selectBubble(idx), freezeSlot.index);
  state = await readState(targetPage);
  assert.equal(state.activeBuffs.freezeMs, BOARD_SKILLS['skill-freeze'].durationMs, '冰霜泡应开启 5000ms freezeMs');
  assert.equal(state.lastSkillTriggered?.id, 'skill-freeze', 'lastSkillTriggered.id 应为 skill-freeze');
  assert.equal(state.slots.some((s) => s.active && s.kind === 'thorn'), false, '寒霜沙漏应清空全部在场炸弹羊');
  const frozenClasses = await targetPage.evaluate(() => ({
    waveCard: document.querySelector('#wave-card')?.classList.contains('is-frozen') === true,
    timerValue: document.querySelector('#timer-value')?.classList.contains('is-frozen') === true,
  }));
  assert.equal(frozenClasses.waveCard, true, '寒霜沙漏生效时 #wave-card 应带 .is-frozen');
  assert.equal(frozenClasses.timerValue, true, '寒霜沙漏生效时 #timer-value 应带 .is-frozen');
  const remainingAtFreeze = state.waveRemainingMs;
  await targetPage.evaluate(() => window.advanceTime(1000));
  state = await readState(targetPage);
  assert.equal(state.waveRemainingMs, remainingAtFreeze, '寒霜沙漏生效期间推进时间不应扣减 waveRemainingMs');
  assert.ok(state.activeBuffs.freezeMs > 0, '推进 1000ms 后 freezeMs 应仍大于 0');
  await assertActiveBuffPillVisible(targetPage, 'skill-freeze', '冰霜泡生效时');
  await screenshot(targetPage, '02-skill-freeze.png');
  const goodDuringFreeze = state.slots.find((s) => s.active && GOOD_KINDS.has(s.kind));
  assert.ok(goodDuringFreeze, '寒霜沙漏生效期间应存在可点击好目标以验证不续时');
  state = await targetPage.evaluate((idx) => {
    window.selectBubble(idx);
    return JSON.parse(window.render_game_to_text());
  }, goodDuringFreeze.index);
  assert.equal(state.lastBuffExtendMs, 0, '寒霜沙漏生效期间命中好目标不应触发击破续时（lastBuffExtendMs 应为 0）');

  // === 2) skill-vortex: shreds thorns, honest real-target harvest + Stage Encore spawns ===
  const vortexCase = findSeedWithSkill('skill-vortex', { requireArmorAndThorn: true });
  await openGame(targetPage, vortexCase.seed);
  state = await stepToSkillOrKind(targetPage, vortexCase.step, 'skill-vortex');
  const vortexSlot = state.slots.find((s) => s.active && s.kind === 'skill-vortex');
  assert.ok(vortexSlot, '应出现旋涡泡 skill-vortex');
  const heartsBeforeVortex = state.hearts;
  const poppedBeforeVortex = state.wavePopped;
  const goodCountBeforeVortex = state.slots.filter((s) => s.active && GOOD_KINDS.has(s.kind)).length;
  await targetPage.evaluate((idx) => window.selectBubble(idx), vortexSlot.index);
  state = await readState(targetPage);
  assert.equal(state.hearts, heartsBeforeVortex, '旋涡泡粉碎刺泡不应扣心');
  assert.equal(state.slots.some((s) => s.active && s.kind === 'thorn'), false, '旋涡泡应粉碎全部刺泡');
  const devouredCount = state.lastSkillTriggered?.devouredGoodIndices?.length ?? 0;
  assert.equal(
    devouredCount,
    goodCountBeforeVortex,
    `旋涡泡应仅真实收割在场好目标（预期 ${goodCountBeforeVortex}，实际 ${devouredCount}）`,
  );
  const encoreIndices = state.lastSkillTriggered?.encoreIndices ?? [];
  assert.equal(
    encoreIndices.length,
    VORTEX_ENCORE_COUNT,
    `旋涡泡应压轴补刷 ${VORTEX_ENCORE_COUNT} 个可见目标，实际 ${encoreIndices.length}`,
  );
  assert.ok(
    encoreIndices.every((idx) => state.slots[idx]?.active && GOOD_KINDS.has(state.slots[idx].kind)),
    '旋涡泡压轴补刷的 encoreIndices 应在盘面上处于活跃好目标状态',
  );
  assert.ok(
    state.wavePopped >= poppedBeforeVortex + 1 + devouredCount || state.lastWaveCleared !== null,
    '旋涡泡应全盘吞噬全部好泡（含装甲）并计入 wavePopped',
  );
  assert.equal(state.lastSkillTriggered?.id, 'skill-vortex', 'lastSkillTriggered.id 应为 skill-vortex');

  // === 3) skill-magnet: 6.5s buff + sparse board refill + curved chain arc + hit-extension ===
  const magnetCase = findSeedWithSkill('skill-magnet');
  await openGame(targetPage, magnetCase.seed);
  state = await stepToSkillOrKind(targetPage, magnetCase.step, 'skill-magnet');
  const magnetSlot = state.slots.find((s) => s.active && s.kind === 'skill-magnet');
  assert.ok(magnetSlot, '应出现磁吸泡 skill-magnet');
  const goodBeforeMagnet = state.slots.filter((s) => s.active && GOOD_KINDS.has(s.kind)).length;
  await targetPage.evaluate((idx) => window.selectBubble(idx), magnetSlot.index);
  state = await readState(targetPage);
  assert.equal(state.activeBuffs.magnetMs, BOARD_SKILLS['skill-magnet'].durationMs, '磁吸泡应开启 6500ms magnetMs');
  assert.equal(state.lastSkillTriggered?.id, 'skill-magnet', 'lastSkillTriggered.id 应为 skill-magnet');
  const expectedMagnetRefill = Math.min(
    MAGNET_INSTANT_SPAWNS,
    Math.max(0, MAGNET_REFILL_TARGET - goodBeforeMagnet),
  );
  const goodAfterMagnet = state.slots.filter((s) => s.active && GOOD_KINDS.has(s.kind)).length;
  assert.ok(
    goodAfterMagnet >= goodBeforeMagnet + expectedMagnetRefill,
    `雷音磁铁触发后稀疏盘面应即时补刷至少 ${expectedMagnetRefill} 个好目标（原 ${goodBeforeMagnet}，现 ${goodAfterMagnet}）`,
  );
  await assertActiveBuffPillVisible(targetPage, 'skill-magnet', '磁吸泡生效时');

  for (let i = 0; i < 6 && state.slots.filter((s) => s.active && GOOD_KINDS.has(s.kind)).length < 2; i += 1) {
    await targetPage.evaluate(() => window.advanceTime(350));
    state = await readState(targetPage);
  }
  const activeGoodForMagnet = state.slots.filter((s) => s.active && GOOD_KINDS.has(s.kind));
  assert.ok(activeGoodForMagnet.length >= 2, '磁吸生效期间应至少有 2 个可点击好目标以验证连爆与击破续时');
  const chainOrigin = activeGoodForMagnet[0];
  const wasIntactArmor = chainOrigin.kind === 'armor' && chainOrigin.armor > 0;
  const poppedBefore = state.poppedCount;
  state = await targetPage.evaluate((idx) => {
    window.selectBubble(idx);
    return JSON.parse(window.render_game_to_text());
  }, chainOrigin.index);
  assert.ok(state.lastMagnetChain, '磁吸生效期间命中好目标（含完整铁盔）应触发电弧连锁');
  assert.equal(state.lastMagnetChain.fromIndex, chainOrigin.index, '磁吸连锁起点应为命中孔位');
  assert.ok(
    state.lastBuffExtendMs >= BOARD_SKILLS['skill-magnet'].hitExtendMs,
    `雷音磁铁生效期间手动命中好目标应触发击破续时（>= ${BOARD_SKILLS['skill-magnet'].hitExtendMs}ms），实际 ${state.lastBuffExtendMs}`,
  );
  assert.ok(
    state.poppedCount >= poppedBefore + (wasIntactArmor ? 1 : 2),
    '磁吸连锁应按目标类型正确计入击破数',
  );
  await screenshot(targetPage, '03-skill-magnet.png');

  // === 4) skill-rush: 6.5s 1.5x score fever window, shows #active-buffs pill ===
  const rushCase = findSeedWithSkill('skill-rush');
  await openGame(targetPage, rushCase.seed);
  state = await stepToSkillOrKind(targetPage, rushCase.step, 'skill-rush');
  const rushSlot = state.slots.find((s) => s.active && s.kind === 'skill-rush');
  assert.ok(rushSlot, '应出现泡泡雨 skill-rush');
  await targetPage.evaluate((idx) => window.selectBubble(idx), rushSlot.index);
  state = await readState(targetPage);
  assert.equal(state.activeBuffs.rushMs, BOARD_SKILLS['skill-rush'].durationMs, '泡泡雨应开启 6500ms rushMs');
  assert.equal(state.lastSkillTriggered?.id, 'skill-rush', 'lastSkillTriggered.id 应为 skill-rush');
  await assertActiveBuffPillVisible(targetPage, 'skill-rush', '泡泡雨生效时');
  await screenshot(targetPage, '04-skill-rush.png');

  // === 4a) skill-rush 8-combo pity spawns a non-blocksThorns offensive skill & stacks cleanly ===
  const rushPityCheck = await targetPage.evaluate((pityThreshold) => {
    const goodKinds = new Set(['bubble', 'armor', 'golden']);
    let snap = JSON.parse(window.render_game_to_text());
    let spawnedSkillSlot = null;
    let waitAfterPity = 0;
    let burstTriggered = false;
    for (let step = 0; step < 50 && snap.phase === 'playing' && snap.activeBuffs.rushMs > 0; step += 1) {
      if (snap.lastSkillBurst?.count > 0) burstTriggered = true;
      const skillSlot = snap.slots.find((s) => s.active && s.kind.startsWith('skill-'));
      if (skillSlot) {
        spawnedSkillSlot = skillSlot;
        break;
      }
      const good = snap.slots.find((s) => s.active && goodKinds.has(s.kind));
      if (snap.skillCharge < (snap.skillChargeTarget ?? pityThreshold)) {
        if (good) {
          window.selectBubble(good.index);
        } else {
          window.advanceTime(250);
        }
      } else {
        waitAfterPity += 1;
        if (waitAfterPity % 3 === 0 && good) {
          window.selectBubble(good.index);
        } else {
          window.advanceTime(250);
        }
      }
      snap = JSON.parse(window.render_game_to_text());
    }
    if (!spawnedSkillSlot) {
      return {
        spawnedSkillKind: null,
        rushMsBeforeStack: snap.activeBuffs.rushMs,
        burstTriggered,
        afterStack: null,
      };
    }
    const rushMsBeforeStack = snap.activeBuffs.rushMs;
    window.selectBubble(spawnedSkillSlot.index);
    const afterStack = JSON.parse(window.render_game_to_text());
    return {
      spawnedSkillKind: spawnedSkillSlot.kind,
      rushMsBeforeStack,
      burstTriggered,
      afterStack,
    };
  }, SKILL_COMBO_GUARANTEE);
  assert.ok(
    rushPityCheck.spawnedSkillKind,
    `黄金号角生效期间蓄满能量应刷出盘面奇物（burstTriggered=${rushPityCheck.burstTriggered}, rushMs=${rushPityCheck.rushMsBeforeStack}）`,
  );
  assert.ok(rushPityCheck.rushMsBeforeStack > 0, '蓄能奇物刷出时黄金号角应仍处于生效状态');
  assert.equal(
    rushPityCheck.burstTriggered,
    true,
    '黄金号角期间奇物应由蓄能满槽即时齐发触发',
  );
  const spawnedSkillMeta = BOARD_SKILLS[rushPityCheck.spawnedSkillKind];
  assert.ok(spawnedSkillMeta, `黄金号角期间刷出的奇物应已注册：${rushPityCheck.spawnedSkillKind}`);
  assert.equal(
    spawnedSkillMeta.blocksThorns,
    false,
    `黄金号角期间保底刷出的奇物 blocksThorns 应为 false，实际 ${rushPityCheck.spawnedSkillKind}`,
  );
  assert.notEqual(rushPityCheck.spawnedSkillKind, 'skill-rush', '黄金号角期间不应刷出 skill-rush');
  assert.notEqual(rushPityCheck.spawnedSkillKind, 'skill-freeze', '黄金号角期间不应刷出 skill-freeze');
  assert.equal(
    rushPityCheck.afterStack.lastSkillTriggered?.id,
    rushPityCheck.spawnedSkillKind,
    '点击黄金号角期间保底刷出的奇物应成功触发',
  );
  assert.ok(rushPityCheck.afterStack.activeBuffs.rushMs > 0, '触发叠加奇物后黄金号角 rushMs 应仍 > 0');
  if (TIMED_SKILL_IDS.includes(rushPityCheck.spawnedSkillKind)) {
    assert.ok(
      rushPityCheck.afterStack.activeBuffs[spawnedSkillMeta.buffKey] > 0,
      `黄金号角期间触发计时奇物 ${rushPityCheck.spawnedSkillKind} 应与 rushMs 同时生效`,
    );
  }

  // === 4b) stacked timed skills: skill-freeze + skill-magnet overlap ===
  const stackCase = findSeedWithStackedSkills('skill-freeze', 'skill-magnet');
  await openGame(targetPage, stackCase.seed);
  state = await stepToSkillOrKind(targetPage, stackCase.firstStep, 'skill-freeze');
  const stackFirstSlot = state.slots.find((s) => s.active && s.kind === 'skill-freeze');
  assert.ok(stackFirstSlot, '叠加测试：应先出现冰霜泡 skill-freeze');
  await targetPage.evaluate((idx) => window.selectBubble(idx), stackFirstSlot.index);
  state = await readState(targetPage);
  for (let i = 0; i < stackCase.secondStep + 2 && !state.slots.some((s) => s.active && s.kind === 'skill-magnet'); i += 1) {
    await targetPage.evaluate((ms) => window.advanceTime(ms), stackCase.stepMs);
    state = await readState(targetPage);
  }
  const stackSecondSlot = state.slots.find((s) => s.active && s.kind === 'skill-magnet');
  assert.ok(stackSecondSlot, '叠加测试：冰霜生效期间应出现磁吸泡 skill-magnet');
  assert.ok(state.activeBuffs.freezeMs > 0, '叠加测试：触发磁吸前冰霜应仍生效');
  await targetPage.evaluate((idx) => window.selectBubble(idx), stackSecondSlot.index);
  state = await readState(targetPage);
  assert.ok(state.activeBuffs.freezeMs > 0 && state.activeBuffs.magnetMs > 0, '叠加测试：冰霜与磁吸应同时生效');
  await assertStackedSkillPanel(targetPage, 'skill-magnet', 'skill-freeze', '双技能叠加时');
  await targetPage.setViewportSize({ width: 320, height: 568 });
  await waitForCanvasFit(targetPage, 320, 568);
  await assertResponsiveLayout(targetPage, 320, 568, '320×568 双技能叠加');
  await assertActiveBuffPillVisible(targetPage, 'skill-magnet', '320×568 双技能叠加');
  await targetPage.setViewportSize(MOBILE_VIEWPORT);
  await waitForCanvasFit(targetPage, MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height);

  // === 4c) skill-cannon: 6.0s cross blast & 3x3 bomb detonation ===
  const cannonCase = findSeedWithSkill('skill-cannon');
  await openGame(targetPage, cannonCase.seed);
  state = await stepToSkillOrKind(targetPage, cannonCase.step, 'skill-cannon');
  const cannonSlot = state.slots.find((s) => s.active && s.kind === 'skill-cannon');
  assert.ok(cannonSlot, '应出现舞台礼炮 skill-cannon');
  const goodBeforeCannon = state.slots.filter((s) => s.active && GOOD_KINDS.has(s.kind)).length;
  await targetPage.evaluate((idx) => window.selectBubble(idx), cannonSlot.index);
  state = await readState(targetPage);
  assert.equal(state.activeBuffs.cannonMs, BOARD_SKILLS['skill-cannon'].durationMs, '舞台礼炮应开启 6000ms cannonMs');
  assert.equal(state.lastSkillTriggered?.id, 'skill-cannon', 'lastSkillTriggered.id 应为 skill-cannon');
  const expectedCannonRefill = Math.min(
    CANNON_INSTANT_SPAWNS,
    Math.max(0, CANNON_REFILL_TARGET - goodBeforeCannon),
  );
  const goodAfterCannon = state.slots.filter((s) => s.active && GOOD_KINDS.has(s.kind)).length;
  assert.ok(
    goodAfterCannon >= goodBeforeCannon + expectedCannonRefill,
    `舞台礼炮触发后稀疏盘面应即时补刷至少 ${expectedCannonRefill} 个好目标（原 ${goodBeforeCannon}，现 ${goodAfterCannon}）`,
  );
  await assertActiveBuffPillVisible(targetPage, 'skill-cannon', '舞台礼炮生效时');

  for (let i = 0; i < 6 && state.activeBuffs.cannonMs > 500; i += 1) {
    const aligned = state.slots.find(
      (s) => s.active && GOOD_KINDS.has(s.kind) && state.slots.some(
        (other) => other.active
          && other.index !== s.index
          && (GOOD_KINDS.has(other.kind) || other.kind === 'thorn')
          && (other.row === s.row || other.col === s.col),
      ),
    );
    if (aligned) break;
    await targetPage.evaluate(() => window.advanceTime(350));
    state = await readState(targetPage);
  }
  const activeGoodForCannon = state.slots.filter((s) => s.active && GOOD_KINDS.has(s.kind));
  assert.ok(activeGoodForCannon.length >= 1, '舞台礼炮生效期间应至少有 1 个可点击好目标以验证爆破与击破续时');
  const alignedOrigin = activeGoodForCannon.find((s) => state.slots.some(
    (other) => other.active
      && other.index !== s.index
      && (GOOD_KINDS.has(other.kind) || other.kind === 'thorn')
      && (other.row === s.row || other.col === s.col),
  ));
  const cannonOrigin = alignedOrigin ?? activeGoodForCannon[0];
  state = await targetPage.evaluate((idx) => {
    window.selectBubble(idx);
    return JSON.parse(window.render_game_to_text());
  }, cannonOrigin.index);
  assert.ok(
    state.lastBuffExtendMs >= BOARD_SKILLS['skill-cannon'].hitExtendMs,
    `舞台礼炮生效期间手动命中好目标应触发击破续时（>= ${BOARD_SKILLS['skill-cannon'].hitExtendMs}ms），实际 ${state.lastBuffExtendMs}`,
  );
  if (alignedOrigin) {
    assert.ok(state.lastCannonBlast, '舞台礼炮生效期间命中同行/同列存在目标的好泡应触发 lastCannonBlast');
    assert.equal(state.lastCannonBlast.originIndex, cannonOrigin.index, '舞台礼炮十字爆破起点应为命中孔位');
    assert.ok(
      state.lastCannonBlast.crossIndices.length + state.lastCannonBlast.detonatedThornIndices.length >= 1,
      '舞台礼炮十字爆破应至少清除 1 个同行/同列目标或炸弹羊',
    );
  }
  await screenshot(targetPage, '04c-skill-cannon.png');

  // === 5) skill-guard: grants shield when full hearts, shows #shield-badge, blocks thorn hit ONLY (not quota miss) ===
  const guardCase = findSeedWithSkill('skill-guard', { maxSteps: 40, requireFullHearts: true });
  await openGame(targetPage, guardCase.seed);
  state = await stepToSkillOrKind(targetPage, guardCase.step, 'skill-guard');
  const guardSlot = state.slots.find((s) => s.active && s.kind === 'skill-guard');
  assert.ok(guardSlot, '应出现护心泡 skill-guard');
  await targetPage.evaluate((idx) => window.selectBubble(idx), guardSlot.index);
  state = await readState(targetPage);
  assert.equal(state.lastGuardOutcome, 'shield', '满心无盾时戳护心泡应获得护盾');
  assert.equal(state.shields, 1, '护盾应为 1');
  const shieldVisible = await targetPage.locator('#shield-badge').isVisible();
  assert.equal(shieldVisible, true, '持有护盾时 #shield-badge 应可见');
  await screenshot(targetPage, '04b-skill-guard-shield.png');

  // 5a) Shield blocks a thorn hit while preserving hearts and combo
  let thornForShield = state.slots.find((s) => s.active && s.kind === 'thorn' && s.elapsedMs >= THORN_ARMING_MS);
  for (let i = 0; i < 30 && !thornForShield && state.phase === 'playing'; i += 1) {
    // Keep combo alive if possible, or just advance to spawn a thorn while ensuring a good target exists
    await targetPage.evaluate(() => window.advanceTime(420));
    state = await readState(targetPage);
    thornForShield = state.slots.find((s) => s.active && s.kind === 'thorn' && s.elapsedMs >= THORN_ARMING_MS);
  }
  assert.ok(thornForShield, '持有护盾期间应能刷出已武装的炸弹羊用于验证护盾挡雷');
  const goodBeforeThorn = state.slots.find((s) => s.active && GOOD_KINDS.has(s.kind));
  if (state.combo === 0 && goodBeforeThorn) {
    await targetPage.evaluate((idx) => window.selectBubble(idx), goodBeforeThorn.index);
    state = await readState(targetPage);
    thornForShield = state.slots.find((s) => s.active && s.kind === 'thorn' && s.elapsedMs >= THORN_ARMING_MS);
  }
  const comboBeforeThorn = state.combo;
  const heartsBeforeThorn = state.hearts;
  assert.ok(comboBeforeThorn >= 1, '挡雷验证前连击应 >= 1 以验证保连击');
  await targetPage.evaluate((idx) => window.selectBubble(idx), thornForShield.index);
  state = await readState(targetPage);
  assert.equal(state.shields, 0, '护盾抵挡炸弹羊后应归零');
  assert.equal(state.hearts, heartsBeforeThorn, '护盾抵挡炸弹羊后应保持爱心不变');
  assert.equal(state.combo, comboBeforeThorn, '护盾抵挡炸弹羊后应保留连击不断连');
  assert.equal(state.lastShieldBlocked, 'thorn', 'lastShieldBlocked 应为 thorn');

  // 5b) Quota timeout is NOT blocked by shield (loses 1 heart even when shields === 1)
  await openGame(targetPage, guardCase.seed);
  state = await stepToSkillOrKind(targetPage, guardCase.step, 'skill-guard');
  const guardSlot2 = state.slots.find((s) => s.active && s.kind === 'skill-guard');
  assert.ok(guardSlot2, '二次验证：应出现护心泡 skill-guard');
  await targetPage.evaluate((idx) => window.selectBubble(idx), guardSlot2.index);
  state = await readState(targetPage);
  assert.equal(state.shields, 1, '二次验证：持有护盾应为 1');
  await targetPage.evaluate((ms) => window.advanceTime(ms), state.waveRemainingMs + 20);
  state = await readState(targetPage);
  assert.equal(state.shields, 1, '超时未达标不应消耗护盾（护盾仅防炸弹）');
  assert.equal(state.hearts, MAX_HEARTS - 1, '持有护盾时超时未达标仍应扣 1 颗爱心');
  assert.equal(state.lastQuotaFailed, true, '超时未达标应写入 lastQuotaFailed = true');
  assert.equal(state.lastShieldBlocked, null, '超时未达标不应触发护盾抵挡');
  assert.equal(state.wave, 2, '超时未达标扣心后应进入第 2 波');

  // === 6) Hit quota to pass Wave 1 -> verify INSTANT wave clear & time bonus ===
  await openGame(targetPage, 2654435761);
  state = await readState(targetPage);
  let stateBeforeClearTap = null;
  let guard = 0;
  while (state.wave === 1 && guard < 80) {
    guard += 1;
    const good = state.slots.find((s) => s.active && GOOD_KINDS.has(s.kind));
    if (good) {
      stateBeforeClearTap = state;
      await targetPage.evaluate((idx) => window.selectBubble(idx), good.index);
    } else {
      await targetPage.evaluate(() => window.advanceTime(350));
    }
    state = await readState(targetPage);
  }
  assert.equal(state.wave, 2, '达标当次点击应立刻推进至第 2 波（无需等待倒计时归零）');
  assert.ok(state.lastWaveCleared, '达标即刻过波后应写入 lastWaveCleared');
  assert.equal(state.lastWaveCleared.clearedWave, 1, 'lastWaveCleared.clearedWave 应为 1');
  assert.equal(state.lastWaveCleared.nextWave, 2, 'lastWaveCleared.nextWave 应为 2');
  assert.ok(state.lastWaveCleared.remainingMs > 0, '即刻过波时应保留正剩余时间');
  assert.ok(state.lastWaveCleared.timeBonus > 0, '即刻过波应发放速通 timeBonus > 0');
  assert.equal(
    state.lastWaveCleared.timeBonus,
    Math.ceil(state.lastWaveCleared.remainingMs / 1000) * WAVE_TIME_BONUS_PER_SEC,
    'timeBonus 应等于 ceil(remainingMs/1000) * WAVE_TIME_BONUS_PER_SEC',
  );
  assert.equal(
    state.lastWaveCleared.bonus,
    WAVE_CLEAR_BONUS + state.lastWaveCleared.timeBonus,
    `lastWaveCleared.bonus 应等于 ${WAVE_CLEAR_BONUS} + timeBonus`,
  );
  assert.equal(state.waveRemainingMs, WAVE_DURATION_MS, '进入第 2 波后倒计时应重置为 WAVE_DURATION_MS');
  assert.ok(
    stateBeforeClearTap && state.score >= stateBeforeClearTap.score + WAVE_CLEAR_BONUS + state.lastWaveCleared.timeBonus,
    `达标过波应立即奖励 ${WAVE_CLEAR_BONUS} + timeBonus 分`,
  );

  // Verify #level-toast sits cleanly between .hud-top-row and board top, clears #combo-burst, and has no duplicate top-center combatText across viewports
  for (const vp of [MOBILE_VIEWPORT, { width: 320, height: 568 }, { width: 1280, height: 800 }]) {
    await targetPage.setViewportSize(vp);
    await waitForCanvasFit(targetPage, vp.width, vp.height);
    await assertTopNoticeClearance(targetPage, `${vp.width}×${vp.height} 过波横幅`);
  }
  await targetPage.setViewportSize(MOBILE_VIEWPORT);
  await waitForCanvasFit(targetPage, MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height);

  // === 6b) Natural good-target expiry preserves combo (within idle decay window), while empty-miss resets combo ===
  await openGame(targetPage, 2654435761);
  const expiryCheck = await targetPage.evaluate((decayWindowMs) => {
    const goodKinds = new Set(['bubble', 'armor', 'golden']);
    let snap = JSON.parse(window.render_game_to_text());
    let expiringSlot = null;
    let tapSlot = null;
    for (let step = 0; step < 12; step += 1) {
      const goods = snap.slots
        .filter((s) => s.active && goodKinds.has(s.kind))
        .sort((a, b) => (a.durationMs - a.elapsedMs) - (b.durationMs - b.elapsedMs));
      const candidate = goods.find((s) => {
        const rem = s.durationMs - s.elapsedMs;
        return rem >= 200 && rem <= 1000;
      });
      const other = candidate ? goods.find((s) => s.index !== candidate.index) : null;
      if (candidate && other) {
        expiringSlot = candidate;
        tapSlot = other;
        break;
      }
      window.advanceTime(200);
      snap = JSON.parse(window.render_game_to_text());
    }
    if (!expiringSlot || !tapSlot) return null;
    window.selectBubble(tapSlot.index);
    const afterTap = JSON.parse(window.render_game_to_text());
    const tracked = afterTap.slots[expiringSlot.index];
    const waitMs = Math.ceil(tracked.durationMs - tracked.elapsedMs) + 40;
    if (!tracked.active || waitMs <= 0 || waitMs >= decayWindowMs - 100) {
      return { afterTap, waitMs, invalidWindow: true };
    }
    window.advanceTime(waitMs);
    const afterExpiry = JSON.parse(window.render_game_to_text());
    const emptySlot = afterExpiry.slots.find((s) => !s.active && s.kind === 'empty');
    let afterEmptyMiss = null;
    if (emptySlot) {
      window.selectBubble(emptySlot.index);
      afterEmptyMiss = JSON.parse(window.render_game_to_text());
    }
    return {
      expiringIndex: expiringSlot.index,
      waitMs,
      afterTap,
      afterExpiry,
      afterEmptyMiss,
    };
  }, COMBO_DECAY_WINDOW_MS);
  assert.ok(expiryCheck && !expiryCheck.invalidWindow, '应能在闲置衰减窗口内定位待过期好目标并验证自然下沉保连击');
  assert.ok(expiryCheck.afterTap.combo >= 1, '自然过期验证前点击好目标应建立连击');
  assert.ok(
    expiryCheck.afterExpiry.lastExpiredIndices.includes(expiryCheck.expiringIndex),
    '好目标自然超时下沉应写入 lastExpiredIndices',
  );
  assert.equal(
    expiryCheck.afterExpiry.combo,
    expiryCheck.afterTap.combo,
    '好目标自然超时下沉不应重置 combo',
  );
  assert.equal(
    expiryCheck.afterExpiry.comboSinceSkill,
    expiryCheck.afterTap.comboSinceSkill,
    '好目标自然超时下沉不应重置 comboSinceSkill',
  );
  assert.ok(expiryCheck.afterEmptyMiss, '自然过期验证后应存在空洞以验证 empty-miss 断连');
  assert.equal(expiryCheck.afterEmptyMiss.combo, 0, '空洞误触仍应重置 combo 为 0');

  // === 7) Thorn hits -> gameover ('thorn') ===
  const thornCase = findSeedForThornGameOver();
  await openGame(targetPage, thornCase.seed);
  await targetPage.evaluate(() => window.advanceTime(0));
  state = await readState(targetPage);
  let thornGuard = 0;
  while (state.phase === 'playing' && thornGuard < 80) {
    thornGuard += 1;
    const thorn = state.slots.find((s) => s.active && s.kind === 'thorn' && s.elapsedMs >= THORN_ARMING_MS);
    if (thorn) {
      await targetPage.evaluate((idx) => window.selectBubble(idx), thorn.index);
    } else {
      await targetPage.evaluate(() => window.advanceTime(420));
    }
    state = await readState(targetPage);
  }
  assert.equal(state.phase, 'gameover', '刺泡耗尽爱心应进入 gameover');
  assert.equal(state.gameOverReason, 'thorn', '刺泡致败原因应为 thorn');
  await assertGameOverModalVisible(targetPage, state, '点中炸弹羊！', '炸弹结算弹窗');
}

async function runReducedMotionFlow() {
  const rmContext = await browser.newContext({
    viewport: MOBILE_VIEWPORT,
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
    locale: 'zh-CN',
  });
  const rmPage = await rmContext.newPage();
  const rmErrors = [];
  attachPageFailureGates(rmPage, rmErrors);
  await stubToySdk(rmPage);
  await attachTelemetryInitScript(rmPage);

  try {
    await openGame(rmPage, 2654435761);
    const state = await readState(rmPage);
    const good = state.slots.find((s) => s.active && GOOD_KINDS.has(s.kind));
    assert.ok(good, 'reduced-motion：初始应有可戳好泡');
    await rmPage.evaluate((idx) => window.selectBubble(idx), good.index);
    await rmPage.waitForTimeout(60);
    const vibrations = await rmPage.evaluate(() => window.__vibrations);
    assert.deepEqual(vibrations, [], 'reduced-motion 模式下不应触发震动');
    assert.deepEqual(rmErrors, [], `reduced-motion 模式控制台/网络异常应为 0:\n${rmErrors.join('\n')}`);
  } finally {
    await rmContext.close();
  }
}

async function stepToSkillOrKind(targetPage, steps, kind) {
  for (let i = 0; i < steps + 4; i += 1) {
    const snap = await readState(targetPage);
    if (snap.slots.some((s) => s.active && s.kind === kind)) return snap;
    await targetPage.evaluate(() => window.advanceTime(420));
  }
  return readState(targetPage);
}

async function openGame(targetPage, seed) {
  await targetPage.goto(`${BASE_URL}?seed=${seed}`, { waitUntil: 'domcontentloaded' });
  await targetPage.waitForFunction(
    () => {
      const loading = document.querySelector('#loading-screen');
      if (!loading || loading.classList.contains('is-visible')) return false;
      const startOverlay = document.querySelector('#start-overlay');
      if (!startOverlay || !startOverlay.classList.contains('is-visible')) return false;
      if (typeof window.render_game_to_text !== 'function') return false;
      return JSON.parse(window.render_game_to_text()).phase === 'idle';
    },
    null,
    { timeout: 15000, polling: 25 },
  );
  if (!openGame.capturedStartOverlay) {
    openGame.capturedStartOverlay = true;
    await targetPage.waitForTimeout(240);
    await screenshot(targetPage, '00-start-overlay.png');
  }
  await targetPage.locator('#start-button').click();
  const handle = await targetPage.waitForFunction(
    () => {
      const startOverlay = document.querySelector('#start-overlay');
      if (!startOverlay || startOverlay.classList.contains('is-visible')) return null;
      if (typeof window.render_game_to_text !== 'function') return null;
      const s = JSON.parse(window.render_game_to_text());
      return s.phase === 'playing' ? s : null;
    },
    null,
    { timeout: 15000, polling: 25 },
  );
  return handle.jsonValue();
}

async function readState(targetPage) {
  return JSON.parse(await targetPage.evaluate(() => window.render_game_to_text()));
}

async function assertNoLegacyChrome(targetPage, contextLabel) {
  const present = await targetPage.evaluate(
    (selectors) => selectors.filter((selector) => document.querySelector(selector) !== null),
    FORBIDDEN_SELECTORS,
  );
  assert.deepEqual(present, [], `${contextLabel}：不应再存在旧选择器 ${present.join(', ')}`);
}

async function assertContractGlobals(targetPage) {
  const result = await targetPage.evaluate(() => ({
    hasRender: typeof window.render_game_to_text === 'function',
    hasAdvance: typeof window.advanceTime === 'function',
    hasStart: typeof window.startGame === 'function',
    hasRestart: typeof window.restartGame === 'function',
    hasSelect: typeof window.selectBubble === 'function',
    hasUseItem: typeof window.useItem !== 'undefined',
    hasStrikeMonster: typeof window.strikeMonster !== 'undefined',
  }));
  assert.deepEqual(result, {
    hasRender: true,
    hasAdvance: true,
    hasStart: true,
    hasRestart: true,
    hasSelect: true,
    hasUseItem: false,
    hasStrikeMonster: false,
  }, '全局契约：必须且仅暴露 5 个全局入口（render_game_to_text / advanceTime / startGame / restartGame / selectBubble）');
}

async function assertCanvasAccessibility(targetPage) {
  const label = await targetPage.locator('#game-container canvas').getAttribute('aria-label');
  assert.equal(label, EXPECTED_CANVAS_LABEL, 'Canvas aria-label 应匹配契约');
}

async function assertAntiLongPress(targetPage) {
  const styles = await targetPage.locator('#game-container canvas').evaluate((el) => {
    const cs = getComputedStyle(el);
    return { touchAction: cs.touchAction, userSelect: cs.userSelect || cs.webkitUserSelect };
  });
  assert.equal(styles.touchAction, 'none', 'Canvas 应设置 touch-action: none');
  assert.equal(styles.userSelect, 'none', 'Canvas 应设置 user-select: none');
}

async function assertActiveBuffsHidden(targetPage, label) {
  const info = await targetPage.evaluate(() => {
    const el = document.querySelector('#active-buffs');
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      isVisible: el.classList.contains('is-visible'),
      ariaHidden: el.getAttribute('aria-hidden'),
      pointerEvents: cs.pointerEvents,
    };
  });
  assert.ok(info, `${label}：应存在条件式 Buff 容器 #active-buffs`);
  assert.equal(info.isVisible, false, `${label}：#active-buffs 初始不应带 .is-visible`);
  assert.equal(info.ariaHidden, 'true', `${label}：#active-buffs 初始 aria-hidden 应为 true`);
  assert.equal(info.pointerEvents, 'none', `${label}：#active-buffs 应为非交互元素（pointer-events: none）`);
}

async function assertActiveBuffPillVisible(targetPage, skillId, label) {
  const info = await targetPage.evaluate((id) => {
    const toBox = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const bar = document.querySelector('#active-buffs');
    const pill = bar?.querySelector(`.active-buff-pill[data-buff-id="${id}"]`);
    const text = pill?.textContent?.trim() ?? '';
    const shell = toBox(document.querySelector('#game-shell'));
    const canvas = toBox(document.querySelector('canvas'));
    const barRect = toBox(bar);
    const meterRect = toBox(document.querySelector('#charge-meter'));
    if (!bar || !pill) return null;
    return {
      barVisible: bar.classList.contains('is-visible'),
      barAriaHidden: bar.getAttribute('aria-hidden'),
      barPointerEvents: getComputedStyle(bar).pointerEvents,
      pillVisible: pill.classList.contains('is-visible'),
      pillAriaHidden: pill.getAttribute('aria-hidden'),
      text,
      shell,
      canvas,
      barRect,
      meterRect,
    };
  }, skillId);
  assert.ok(info, `${label}：应存在 #active-buffs 及 .active-buff-pill[data-buff-id="${skillId}"]`);
  assert.equal(info.barVisible, true, `${label}：#active-buffs 应带 .is-visible`);
  assert.equal(info.barAriaHidden, 'false', `${label}：#active-buffs aria-hidden 应为 false`);
  assert.equal(info.barPointerEvents, 'none', `${label}：#active-buffs 应保持 pointer-events: none`);
  assert.equal(info.pillVisible, true, `${label}：${skillId} 倒计时胶囊应带 .is-visible`);
  assert.equal(info.pillAriaHidden, 'false', `${label}：${skillId} 倒计时胶囊 aria-hidden 应为 false`);
  assert.match(info.text, /\d+s/, `${label}：${skillId} 倒计时胶囊应包含整秒倒计时，实际 "${info.text}"`);
  if (info.shell && info.canvas && info.barRect && info.barRect.height > 0) {
    const boardBottomPx = info.canvas.top + (BOARD_PLAY_BOTTOM / HEIGHT) * info.canvas.height;
    assert.ok(info.barRect.bottom <= info.shell.bottom + 2, `${label}：#active-buffs 应在壳内`);
    assert.ok(info.barRect.top >= boardBottomPx - 4, `${label}：#active-buffs 不应遮挡棋盘孔位`);
    if (info.meterRect && info.meterRect.height > 0) {
      assert.ok(info.barRect.bottom <= info.meterRect.top + 2, `${label}：#active-buffs 应位于 #charge-meter 正上方且不重叠`);
    }
  }
}

async function assertStackedSkillPanel(targetPage, primarySkillId, secondarySkillId, label) {
  const info = await targetPage.evaluate(
    ({ primaryId, secondaryId }) => {
      const bar = document.querySelector('#active-buffs');
      const primaryPill = bar?.querySelector(`.active-buff-pill[data-buff-id="${primaryId}"]`);
      const secondaryPill = bar?.querySelector(`.active-buff-pill[data-buff-id="${secondaryId}"]`);
      const shell = document.querySelector('#game-shell')?.getBoundingClientRect();
      const canvas = document.querySelector('canvas')?.getBoundingClientRect();
      const barRect = bar?.getBoundingClientRect();
      const meterRect = document.querySelector('#charge-meter')?.getBoundingClientRect();
      if (!bar || !primaryPill || !secondaryPill) return null;
      return {
        barVisible: bar.classList.contains('is-visible'),
        barAriaHidden: bar.getAttribute('aria-hidden'),
        barPointerEvents: getComputedStyle(bar).pointerEvents,
        primaryVisible: primaryPill.classList.contains('is-visible'),
        primaryText: primaryPill.textContent?.trim() ?? '',
        secondaryVisible: secondaryPill.classList.contains('is-visible'),
        secondaryText: secondaryPill.textContent?.trim() ?? '',
        shell: shell ? { left: shell.left, right: shell.right, top: shell.top, bottom: shell.bottom } : null,
        canvas: canvas ? { top: canvas.top, height: canvas.height } : null,
        barRect: barRect ? { left: barRect.left, right: barRect.right, top: barRect.top, bottom: barRect.bottom, width: barRect.width, height: barRect.height } : null,
        meterRect: meterRect ? { top: meterRect.top, bottom: meterRect.bottom, height: meterRect.height } : null,
      };
    },
    { primaryId: primarySkillId, secondaryId: secondarySkillId },
  );
  assert.ok(info, `${label}：应同时存在 ${primarySkillId} 与 ${secondarySkillId} 倒计时胶囊`);
  assert.equal(info.barVisible, true, `${label}：#active-buffs 应带 .is-visible`);
  assert.equal(info.barAriaHidden, 'false', `${label}：#active-buffs aria-hidden 应为 false`);
  assert.equal(info.barPointerEvents, 'none', `${label}：#active-buffs 应保持 pointer-events: none`);
  assert.equal(info.primaryVisible, true, `${label}：${primarySkillId} 胶囊应可见`);
  assert.match(info.primaryText, /\d+s/, `${label}：${primarySkillId} 胶囊应包含整秒倒计时，实际 "${info.primaryText}"`);
  assert.equal(info.secondaryVisible, true, `${label}：${secondarySkillId} 胶囊应可见`);
  assert.match(info.secondaryText, /\d+s/, `${label}：${secondarySkillId} 胶囊应包含整秒倒计时，实际 "${info.secondaryText}"`);
  if (info.shell && info.canvas && info.barRect && info.barRect.height > 0) {
    const boardBottomPx = info.canvas.top + (BOARD_PLAY_BOTTOM / HEIGHT) * info.canvas.height;
    assert.ok(info.barRect.bottom <= info.shell.bottom + 2, `${label}：#active-buffs 应在壳内`);
    assert.ok(info.barRect.top >= boardBottomPx - 4, `${label}：#active-buffs 不应遮挡棋盘孔位`);
    if (info.meterRect && info.meterRect.height > 0) {
      assert.ok(info.barRect.bottom <= info.meterRect.top + 2, `${label}：并发胶囊排应位于 #charge-meter 正上方`);
    }
  }
}

function assertInitialState(state) {
  assert.equal(state.phase, 'playing', '加载完成后应直接进入 playing');
  assert.equal(state.gameOverReason, null, '初始 gameOverReason 应为 null');
  assert.equal(state.wave, 1, '初始 wave 应为 1');
  assert.equal(state.wavePopped, 0, '初始 wavePopped 应为 0');
  assert.equal(state.waveTarget, 12, '初始 waveTarget 应为 12');
  assert.ok(
    state.waveRemainingMs <= WAVE_DURATION_MS && state.waveRemainingMs >= WAVE_DURATION_MS - 1500,
    `初始 waveRemainingMs 应在 [${WAVE_DURATION_MS - 1500}, ${WAVE_DURATION_MS}] 内，实际 ${state.waveRemainingMs}`,
  );
  assert.equal(state.hearts, MAX_HEARTS, `初始 hearts 应为 ${MAX_HEARTS}`);
  assert.equal(state.maxHearts, MAX_HEARTS, `maxHearts 应为 ${MAX_HEARTS}`);
  assert.equal(state.shields, 0, '初始 shields 应为 0');
  assert.equal(state.maxShields, MAX_SHIELDS, `maxShields 应为 ${MAX_SHIELDS}`);
  assert.equal(state.score, 0, '初始 score 应为 0');
  assert.equal(state.combo, 0, '初始 combo 应为 0');
  assert.equal(state.isFinalSprint, false, '初始 isFinalSprint 应为 false');
  assert.equal(state.slots.length, TOTAL_SLOTS, `盘面应包含 ${TOTAL_SLOTS} 个孔位（4×6）`);
  assert.equal(state.activeIndices.length, 3, '开局应立即冒出 3 颗好泡');
  assert.ok(state.activeIndices.every((idx) => GOOD_KINDS.has(state.slots[idx].kind)), '开局 3 颗泡泡应均为好泡');
  assert.deepEqual(state.activeBuffs, { freezeMs: 0, magnetMs: 0, rushMs: 0, cannonMs: 0 }, '初始 activeBuffs 应含 freeze/magnet/rush/cannon');
  assert.equal('coins' in state, false, '快照不应包含旧字段 coins');
  assert.equal('energy' in state, false, '快照不应包含旧字段 energy');
  assert.equal('monster' in state, false, '快照不应包含旧字段 monster');
  assert.ok(QUICK_POP_WINDOW_MS === 420, 'QUICK_POP_WINDOW_MS 应为 420');
}

async function assertHudSync(targetPage, label) {
  const { state, hud, waveCardRect, waveChildren } = await targetPage.evaluate(() => {
    const toBox = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const card = document.querySelector('#wave-card');
    const children = ['#wave-value', '#timer-value', '#hearts-display', '#wave-quota']
      .map((selector) => {
        const el = document.querySelector(selector);
        const box = toBox(el);
        return box && box.width > 0 && box.height > 0 ? { selector, ...box } : null;
      })
      .filter(Boolean);
    return {
      state: JSON.parse(window.render_game_to_text()),
      hud: {
        wave: document.querySelector('#wave-value')?.textContent?.trim(),
        timer: document.querySelector('#timer-value')?.textContent?.trim(),
        quota: document.querySelector('#wave-quota')?.textContent?.trim(),
        hasShieldBadge: Boolean(document.querySelector('#shield-badge')),
        hasProgressFill: Boolean(document.querySelector('#wave-progress-fill')),
        score: document.querySelector('#score-value')?.textContent?.trim(),
        best: document.querySelector('#best-value')?.textContent?.trim(),
        heartsLost: document.querySelectorAll('#hearts-display .is-lost').length,
      },
      waveCardRect: toBox(card),
      waveChildren: children,
    };
  });
  assert.match(hud.wave ?? '', new RegExp(`第\\s*${state.wave}\\s*波`), `${label}：#wave-value 应匹配 wave`);
  assert.equal(hud.timer, `${Math.ceil(state.waveRemainingMs / 1000)}s`, `${label}：#timer-value 应匹配整秒倒计时`);
  assert.ok(hud.quota && hud.quota.includes(`${state.wavePopped}/${state.waveTarget}`), `${label}：#wave-quota 应匹配配额，实际 "${hud.quota}"`);
  assert.equal(hud.hasShieldBadge, true, `${label}：#wave-card 应包含 #shield-badge`);
  assert.equal(hud.hasProgressFill, true, `${label}：#wave-card 应包含 #wave-progress-fill`);
  assert.equal(hud.score, String(state.score), `${label}：#score-value 应匹配 score`);
  assert.equal(hud.best, `最佳 ${state.bestScore}`, `${label}：#best-value 应匹配 bestScore`);
  assert.equal(hud.heartsLost, state.maxHearts - state.hearts, `${label}：#hearts-display 失效爱心数应匹配`);
  assert.ok(waveCardRect && waveCardRect.width > 0 && waveCardRect.height > 0, `${label}：#wave-card 应有有效边界框`);
  assert.equal(waveChildren.length, 4, `${label}：#wave-card 应有 4 个可见子元素`);
  for (const child of waveChildren) {
    assert.ok(
      child.left >= waveCardRect.left + waveCardRect.width * 0.145,
      `${label}：${child.selector} 左侧超出 #wave-card 安全区 (leftRatio=${((child.left - waveCardRect.left) / waveCardRect.width).toFixed(3)}, need>=0.145)`,
    );
    assert.ok(
      child.right <= waveCardRect.right - waveCardRect.width * 0.145,
      `${label}：${child.selector} 右侧超出 #wave-card 安全区 (rightInsetRatio=${((waveCardRect.right - child.right) / waveCardRect.width).toFixed(3)}, need>=0.145)`,
    );
    assert.ok(
      child.top >= waveCardRect.top + waveCardRect.height * 0.215,
      `${label}：${child.selector} 顶部超出 #wave-card 安全区 (topRatio=${((child.top - waveCardRect.top) / waveCardRect.height).toFixed(3)}, need>=0.215)`,
    );
    assert.ok(
      child.bottom <= waveCardRect.bottom - waveCardRect.height * 0.195,
      `${label}：${child.selector} 底部超出 #wave-card 安全区 (bottomInsetRatio=${((waveCardRect.bottom - child.bottom) / waveCardRect.height).toFixed(3)}, need>=0.195)`,
    );
  }
}

async function assertGameOverModalHidden(targetPage, label) {
  const hidden = await targetPage.locator('#gameover-modal').evaluate(
    (el) => !el.classList.contains('is-visible') && el.getAttribute('aria-hidden') === 'true',
  );
  assert.equal(hidden, true, `${label}：#gameover-modal 应保持隐藏`);
}

async function assertGameOverModalVisible(targetPage, state, expectedReason, label) {
  const modal = await targetPage.evaluate(() => {
    const toBox = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    return {
      visible: document.querySelector('#gameover-modal')?.classList.contains('is-visible') === true,
      ariaHidden: document.querySelector('#gameover-modal')?.getAttribute('aria-hidden'),
      reason: document.querySelector('#gameover-reason')?.textContent?.trim(),
      rankText: document.querySelector('#gameover-rank')?.textContent?.trim(),
      rankId: document.querySelector('#gameover-rank')?.getAttribute('data-rank-id'),
      score: document.querySelector('#gameover-score')?.textContent?.trim(),
      best: document.querySelector('#gameover-best')?.textContent?.trim(),
      wave: document.querySelector('#gameover-wave')?.textContent?.trim(),
      maxCombo: document.querySelector('#gameover-max-combo')?.textContent?.trim(),
      popped: document.querySelector('#gameover-popped')?.textContent?.trim(),
      restartText: document.querySelector('#restart-button')?.textContent?.trim(),
      cardRect: toBox(document.querySelector('.gameover-card')),
      headerRect: toBox(document.querySelector('.gameover-header')),
      restartRect: toBox(document.querySelector('#restart-button')),
    };
  });
  const expectedRank = getRankForScore(state.score);
  assert.equal(modal.visible, true, `${label}：应显示 #gameover-modal`);
  assert.equal(modal.ariaHidden, 'false', `${label}：aria-hidden 应为 false`);
  assert.equal(modal.reason, expectedReason, `${label}：原因文案应为 ${expectedReason}`);
  assert.equal(modal.rankId, expectedRank.id, `${label}：段位 data-rank-id 应匹配`);
  assert.equal(modal.rankText, expectedRank.label, `${label}：段位文案应匹配`);
  assert.equal(modal.score, String(state.score), `${label}：结算分数应匹配`);
  assert.equal(modal.best, String(state.bestScore), `${label}：最佳分数应匹配`);
  assert.equal(modal.wave, String(state.wave), `${label}：最高波次应匹配`);
  assert.equal(modal.maxCombo, String(state.maxCombo), `${label}：最大连击应匹配`);
  assert.match(modal.popped ?? '', new RegExp(`击破\\s*${state.poppedCount}.*技能\\s*${state.skillsTriggered}`), `${label}：#gameover-popped 应显示击破与技能统计`);
  assert.equal(modal.restartText, '再来一局', `${label}：重开按钮文案应为 再来一局`);
  assert.ok(modal.cardRect && modal.headerRect && modal.restartRect, `${label}：结算弹窗缺少 .gameover-card / .gameover-header / #restart-button 边界框`);
  assert.ok(
    modal.headerRect.top >= modal.cardRect.top + modal.cardRect.height * 0.165,
    `${label}：.gameover-header 顶部超出 modal-panel 安全区 (topRatio=${((modal.headerRect.top - modal.cardRect.top) / modal.cardRect.height).toFixed(3)}, need>=0.165)`,
  );
  assert.ok(
    modal.restartRect.bottom <= modal.cardRect.bottom - modal.cardRect.height * 0.07,
    `${label}：#restart-button 底部超出 modal-panel 安全区 (bottomInsetRatio=${((modal.cardRect.bottom - modal.restartRect.bottom) / modal.cardRect.height).toFixed(3)}, need>=0.070)`,
  );
}

async function assertTopNoticeClearance(targetPage, label) {
  const metrics = await targetPage.evaluate(() => {
    const toBox = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const toastEl = document.querySelector('#level-toast');
    const comboEl = document.querySelector('#combo-burst');
    return {
      canvas: toBox(document.querySelector('canvas')),
      hudRow: toBox(document.querySelector('.hud-top-row')),
      toast: toBox(toastEl),
      toastActive: toastEl?.classList.contains('is-active') === true,
      toastText: toastEl?.textContent?.trim() ?? '',
      combo: toBox(comboEl),
      comboVisible: comboEl?.classList.contains('is-visible') === true,
      combatText: JSON.parse(window.render_game_to_text()).feedback?.combatText ?? null,
    };
  });
  assert.ok(metrics.canvas && metrics.hudRow && metrics.toast, `${label}：缺少 canvas / .hud-top-row / #level-toast`);
  assert.equal(metrics.toastActive, true, `${label}：#level-toast 应处于激活状态`);
  assert.ok(metrics.toastText.length > 0, `${label}：#level-toast 文案不应为空`);
  const boardFrameTopPx = metrics.canvas.top + (BOARD_FRAME_TOP / HEIGHT) * metrics.canvas.height;
  assert.ok(
    metrics.toast.top >= metrics.hudRow.bottom - 1,
    `${label}：#level-toast 不应遮挡顶部 HUD (toastTop=${metrics.toast.top.toFixed(1)}, hudBottom=${metrics.hudRow.bottom.toFixed(1)})`,
  );
  assert.ok(
    metrics.toast.bottom <= boardFrameTopPx + 2,
    `${label}：#level-toast 不应压入棋盘顶框 (toastBottom=${metrics.toast.bottom.toFixed(1)}, boardFrameTop=${boardFrameTopPx.toFixed(1)})`,
  );
  if (metrics.comboVisible && metrics.combo) {
    assert.ok(
      metrics.toast.right <= metrics.combo.left + 1,
      `${label}：#level-toast 不应与右侧 #combo-burst 重叠 (toastRight=${metrics.toast.right.toFixed(1)}, comboLeft=${metrics.combo.left.toFixed(1)})`,
    );
  }
  if (metrics.combatText?.visible) {
    assert.ok(
      metrics.combatText.message === '极速！' || metrics.combatText.message === '破盔！' || metrics.combatText.message === '殉爆！',
      `${label}：顶部走廊不应再渲染重复 Canvas 提示，实际 "${metrics.combatText.message}"`,
    );
    assert.ok(
      metrics.combatText.anchorY >= BOARD_FRAME_TOP,
      `${label}：局部浮字应位于棋盘内 (anchorY=${metrics.combatText.anchorY}, need>=${BOARD_FRAME_TOP})`,
    );
  }
}

async function waitForCanvasFit(targetPage, width, height) {
  try {
    await targetPage.waitForFunction(
      ({ expectedWidth, expectedHeight, expectedAspect }) => {
        if (window.innerWidth !== expectedWidth || window.innerHeight !== expectedHeight) return false;
        const shell = document.querySelector('#game-shell')?.getBoundingClientRect();
        const container = document.querySelector('#game-container')?.getBoundingClientRect();
        const canvas = document.querySelector('canvas')?.getBoundingClientRect();
        if (!shell || !container || !canvas || shell.width <= 0 || shell.height <= 0 || container.width <= 0 || container.height <= 0 || canvas.width <= 0 || canvas.height <= 0) {
          return false;
        }
        const aspect = canvas.width / canvas.height;
        const fitsLimitingAxis = (
          Math.abs(canvas.width - container.width) <= 3
          || Math.abs(canvas.height - container.height) <= 3
        );
        return (
          shell.width <= expectedWidth + 2
          && shell.height <= expectedHeight + 2
          && canvas.left >= shell.left - 2
          && canvas.right <= shell.right + 2
          && canvas.top >= shell.top - 2
          && canvas.bottom <= shell.bottom + 2
          && fitsLimitingAxis
          && Math.abs(aspect - expectedAspect) < 0.05
        );
      },
      { expectedWidth: width, expectedHeight: height, expectedAspect: WIDTH / HEIGHT },
      { timeout: 8000 },
    );
  } catch (error) {
    const diag = await targetPage.evaluate(() => ({
      inner: [window.innerWidth, window.innerHeight],
      shell: document.querySelector('#game-shell')?.getBoundingClientRect(),
      container: document.querySelector('#game-container')?.getBoundingClientRect(),
      canvas: document.querySelector('canvas')?.getBoundingClientRect(),
    })).catch(() => null);
    throw new Error(`waitForCanvasFit(${width}x${height}) timed out: ${JSON.stringify(diag)}`, { cause: error });
  }
}

async function assertResponsiveLayout(targetPage, width, height, label) {
  const layout = await targetPage.evaluate(() => {
    const shell = document.querySelector('#game-shell')?.getBoundingClientRect();
    const hud = document.querySelector('#hud')?.getBoundingClientRect();
    const buffs = document.querySelector('#active-buffs')?.getBoundingClientRect();
    const buffsVisible = document.querySelector('#active-buffs')?.classList.contains('is-visible') === true;
    const meter = document.querySelector('#charge-meter')?.getBoundingClientRect();
    const meterVisible = document.querySelector('#charge-meter')?.classList.contains('is-visible') === true;
    const canvas = document.querySelector('canvas')?.getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      shell: shell ? { left: shell.left, right: shell.right, top: shell.top, bottom: shell.bottom, width: shell.width, height: shell.height } : null,
      hud: hud ? { left: hud.left, right: hud.right, top: hud.top, bottom: hud.bottom, height: hud.height } : null,
      buffs: buffs ? { left: buffs.left, right: buffs.right, top: buffs.top, bottom: buffs.bottom, width: buffs.width, height: buffs.height } : null,
      buffsVisible,
      meter: meter ? { left: meter.left, right: meter.right, top: meter.top, bottom: meter.bottom, width: meter.width, height: meter.height } : null,
      meterVisible,
      canvas: canvas ? { left: canvas.left, right: canvas.right, top: canvas.top, bottom: canvas.bottom, width: canvas.width, height: canvas.height } : null,
    };
  });
  assert.ok(layout.overflowX <= 1, `${label} (${width}x${height})：不应出现横向滚动条，overflowX=${layout.overflowX}`);
  assert.ok(layout.shell && layout.hud && layout.buffs && layout.meter && layout.canvas, `${label}：缺少 #game-shell / #hud / #active-buffs / #charge-meter / canvas`);
  assert.ok(layout.hud.bottom < layout.shell.bottom, `${label}：#hud 应位于视口内`);
  const boardTopPx = layout.canvas.top + (BOARD_FRAME_TOP / HEIGHT) * layout.canvas.height;
  const boardBottomPx = layout.canvas.top + (BOARD_PLAY_BOTTOM / HEIGHT) * layout.canvas.height;
  assert.ok(layout.hud.bottom <= boardTopPx + 18, `${label}：#hud 不应遮挡棋盘顶边 (hudBottom=${layout.hud.bottom.toFixed(1)}, boardTop=${boardTopPx.toFixed(1)})`);
  assert.ok(
    boardBottomPx <= layout.shell.bottom + 2,
    `${label}：棋盘底边应在壳内 (boardBottom=${boardBottomPx.toFixed(1)}, shellBottom=${layout.shell.bottom.toFixed(1)}, canvas=${JSON.stringify(layout.canvas)})`,
  );
  if (layout.meterVisible && layout.meter.height > 0) {
    assert.ok(layout.meter.left >= layout.shell.left - 2 && layout.meter.right <= layout.shell.right + 2, `${label}：#charge-meter 应在壳水平范围内`);
    assert.ok(layout.shell.bottom - layout.meter.bottom >= 6, `${label}：#charge-meter 应保留底边距不贴底 (gap=${(layout.shell.bottom - layout.meter.bottom).toFixed(1)})`);
    assert.ok(layout.meter.top >= boardBottomPx - 4, `${label}：#charge-meter 不应遮挡棋盘孔位 (meterTop=${layout.meter.top.toFixed(1)}, boardPlayBottom=${boardBottomPx.toFixed(1)})`);
  }
  if (layout.buffsVisible && layout.buffs.height > 0) {
    assert.ok(layout.buffs.left >= layout.shell.left - 2 && layout.buffs.right <= layout.shell.right + 2, `${label}：#active-buffs 应在壳水平范围内`);
    assert.ok(layout.buffs.bottom <= layout.shell.bottom + 2, `${label}：#active-buffs 应在壳内`);
    assert.ok(layout.buffs.top >= boardBottomPx - 4, `${label}：#active-buffs 不应遮挡棋盘孔位 (buffsTop=${layout.buffs.top.toFixed(1)}, boardPlayBottom=${boardBottomPx.toFixed(1)})`);
  }
}

function slotLogicalPoint(slot) {
  return {
    x: BUBBLE_FIRST_X + slot.col * BUBBLE_CELL_WIDTH,
    y: BUBBLE_FIRST_Y + slot.row * BUBBLE_CELL_HEIGHT,
  };
}

async function getCanvasBox(targetPage, label) {
  const box = await targetPage.locator('#game-container canvas').boundingBox();
  assert.ok(box && box.width > 0 && box.height > 0, `${label}：Canvas 应有有效边界框`);
  return box;
}

function logicalToClientPoint(box, point) {
  return {
    x: box.x + (point.x / WIDTH) * box.width,
    y: box.y + (point.y / HEIGHT) * box.height,
  };
}

async function dispatchCanvasPointerAt(targetPage, logicalPoint, type, pointerId) {
  const box = await getCanvasBox(targetPage, type);
  const pt = logicalToClientPoint(box, logicalPoint);
  return targetPage.evaluate(
    ({ x, y, eventType, id }) => {
      const canvas = document.querySelector('canvas');
      canvas.dispatchEvent(new PointerEvent(eventType, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        pointerId: id,
        pointerType: 'touch',
        isPrimary: true,
        button: 0,
        buttons: eventType === 'pointerup' ? 0 : 1,
      }));
      return JSON.parse(window.render_game_to_text());
    },
    { x: pt.x, y: pt.y, eventType: type, id: pointerId },
  );
}

async function screenshot(targetPage, filename) {
  await targetPage.screenshot({ path: join(OUTPUT_DIR, filename) });
}
