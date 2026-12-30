export const WAVE_DURATION_MS = 18000;
export const FINAL_SPRINT_MS = 5000;
export const GOLD_BLITZ_THORN_SCALE = 0.6;

function resolveSkillChargeTarget(wave) {
  if (wave <= 2) return 8;
  if (wave <= 4) return 7;
  if (wave <= 7) return 6;
  if (wave <= 10) return 5;
  return 4;
}

const THEME_META = {
  'armor-rush': { label: '铁盔突袭', shortLabel: '铁盔' },
  'gold-blitz': { label: '金星狂欢', shortLabel: '金星' },
  standard: { label: '', shortLabel: '' },
};

const WAVE_CONFIG_CACHE = new Map();

function roundChance(value) {
  return Math.round(value * 1000) / 1000;
}

export function getWaveConfig(wave) {
  const safeWave = Number.isFinite(wave) ? Math.max(1, Math.floor(wave)) : 1;
  const cached = WAVE_CONFIG_CACHE.get(safeWave);
  if (cached) return cached;

  const step = safeWave - 1;

  const theme = safeWave % 6 === 3
    ? 'armor-rush'
    : (safeWave % 6 === 0 ? 'gold-blitz' : 'standard');
  const { label: themeLabel, shortLabel: themeShortLabel } = THEME_META[theme];

  let spawnIntervalMs = Math.max(200, 620 - step * 36);
  const maxConcurrent = Math.min(16, 6 + Math.ceil(step * 0.9));
  const bubbleLifetimeMs = Math.max(1250, 2000 - step * 65);
  const goldenLifetimeMs = Math.max(1000, 1400 - step * 35);
  const thornLifetimeMs = Math.min(bubbleLifetimeMs, Math.max(900, 1850 - step * 80));
  const maxActiveThorns = Math.min(4, 1 + Math.floor((safeWave + 1) / 4));
  const skillChargeTarget = resolveSkillChargeTarget(safeWave);
  const maxActiveSkills = safeWave <= 3 ? 1 : (safeWave <= 7 ? 2 : 3);
  const baseSkillBurstCount = safeWave <= 7 ? 1 : 2;
  let armorChance = roundChance(Math.min(0.26, 0.12 + step * 0.015));
  let goldenChance = roundChance(Math.min(0.16, 0.10 + step * 0.005));
  let thornChance = roundChance(Math.min(0.30, 0.10 + step * 0.018));
  let skillChance = roundChance(Math.min(0.14, 0.07 + step * 0.005));
  const targetPops = Math.min(54, 12 + step * 3);

  if (theme === 'armor-rush') {
    armorChance = roundChance(Math.min(0.38, armorChance + 0.12));
  } else if (theme === 'gold-blitz') {
    goldenChance = roundChance(Math.min(0.30, goldenChance + 0.12));
    thornChance = roundChance(thornChance * GOLD_BLITZ_THORN_SCALE);
    skillChance = roundChance(Math.min(0.17, skillChance + 0.03));
    spawnIntervalMs = Math.max(200, Math.round(spawnIntervalMs * 0.90));
  }

  const config = Object.freeze({
    wave: safeWave,
    theme,
    themeLabel,
    themeShortLabel,
    targetPops,
    spawnIntervalMs,
    maxConcurrent,
    bubbleLifetimeMs,
    goldenLifetimeMs,
    thornLifetimeMs,
    maxActiveThorns,
    skillChargeTarget,
    maxActiveSkills,
    baseSkillBurstCount,
    armorChance,
    goldenChance,
    thornChance,
    skillChance,
  });
  WAVE_CONFIG_CACHE.set(safeWave, config);
  return config;
}
