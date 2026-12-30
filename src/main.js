import { resolveAssetUrl } from './assetUrl.js';
import { AudioEngine } from './game/audio/AudioEngine.js';
import { GameController } from './game/core/GameController.js';
import { createSeededRandom } from './game/core/level.js';
import { applyCinemaPresetToShell, resolveCinemaPreset } from './game/render/cinemaFilter.js';
import { GameScene } from './game/render/GameScene.js';
import { createToyBridge } from './platform/toyBridge.js';
import { AppUI } from './ui/AppUI.js';

const seed = Number(new URLSearchParams(window.location.search).get('seed'));
const cinemaPreset = resolveCinemaPreset(window.location.search);
const shellElement = requireElement('game-shell');
applyCinemaPresetToShell(shellElement, cinemaPreset);

const toyBridge = createToyBridge();
const controller = new GameController(
  Number.isFinite(seed) && seed > 0 ? createSeededRandom(seed) : undefined,
  {
    onRecordsPersist: (record) => {
      void toyBridge.saveCloudRecord(record);
    },
  },
);
const appUI = new AppUI(controller, requireElement('ui-layer'), {
  onLoadLeaderboard: (opts) => toyBridge.getLeaderboard(opts),
  onShareResult: (payload) => toyBridge.shareResult(payload),
});

controller.subscribe(({ snapshot, effect }) => {
  if (effect === 'game-over' && snapshot.score > 0) {
    void toyBridge.submitScore({
      score: snapshot.score,
      wave: snapshot.wave,
      rankLabel: snapshot.rank?.label ?? '',
    });
  }
});

const GAME_RESOURCES = [
  'art/bg/stage-bg.webp',
  'art/ui/board-frame.webp',
  'art/ui/slot-hole.webp',
  'art/ui/hud-wave-panel.webp',
  'art/ui/hud-score-panel.webp',
  'art/ui/charge-bar-frame.webp',
  'art/ui/start-panel.webp',
  'art/ui/toast-banner.webp',
  'art/ui/modal-panel.webp',
  'art/ui/btn-primary.webp',
  'art/ui/btn-primary-pressed.webp',
  'art/ui/heart-full.webp',
  'art/ui/heart-empty.webp',
  'art/ui/shield-badge.webp',
  'art/ui/loading-crest.webp',
  'art/ui/rank-badges.webp',
  'art/sprites/target-sheep-idle.webp',
  'art/sprites/target-sheep-action.webp',
  'art/sprites/golden-sheep-idle.webp',
  'art/sprites/armor-sheep-intact.webp',
  'art/sprites/armor-sheep-cracked.webp',
  'art/sprites/hazard-bomb-sheep-idle.webp',
  'art/sprites/skill-freeze.webp',
  'art/sprites/skill-vortex.webp',
  'art/sprites/skill-magnet.webp',
  'art/sprites/skill-rush.webp',
  'art/sprites/skill-guard.webp',
  'art/sprites/skill-cannon.webp',
  'audio/tap.wav',
  'audio/correct-pop-1.wav',
  'audio/correct-pop-2.wav',
  'audio/correct-pop-3.wav',
  'audio/wrong-wobble.wav',
  'audio/bomb-boom.wav',
  'audio/level-up.wav',
  'audio/frenzy-start.wav',
  'audio/counter-parry.wav',
  'audio/monster-attack.wav',
  'audio/shield-crack.wav',
  'audio/item-vortex.wav',
  'audio/item-freeze.wav',
  'audio/item-rainbow.wav',
  'audio/item-cannon.wav',
  'audio/gimmick-crit.wav',
];

const DEFERRED_RESOURCES = [
  'audio/stage-lambs-bgm.wav',
];

const images = new Map();
const audio = new AudioEngine();
audio.prepare();
let scene = null;

const preventDefault = (event) => event.preventDefault();
document.addEventListener('contextmenu', preventDefault);
document.addEventListener('selectstart', preventDefault);
document.addEventListener('dragstart', preventDefault);
const unlockAudio = () => audio.unlock();
window.addEventListener('pointerdown', unlockAudio, { capture: true });
window.addEventListener('touchend', unlockAudio, { capture: true });
window.addEventListener('click', unlockAudio, { capture: true });
window.addEventListener('keydown', unlockAudio, { capture: true });

void bootGame();
void initToyPlatform();

async function loadResource(resource) {
  const url = resolveAssetUrl(resource);
  if (resource.startsWith('audio/')) {
    const response = await fetch(url, { cache: 'force-cache' });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    audio.storeBuffer(audioKeyFor(resource), await response.arrayBuffer());
    return;
  }
  const image = await loadImage(url);
  if (isCanvasImageResource(resource)) {
    images.set(imageKeyFor(resource), image);
  }
}

function applyToySafeArea(safeArea) {
  if (!safeArea) return;
  shellElement.style.setProperty('--toy-safe-top', `${safeArea.top}px`);
  shellElement.style.setProperty('--toy-safe-right', `${safeArea.right}px`);
  shellElement.style.setProperty('--toy-safe-bottom', `${safeArea.bottom}px`);
  shellElement.style.setProperty('--toy-safe-left', `${safeArea.left}px`);
}

async function initToyPlatform() {
  if (!toyBridge.isAvailable()) return;

  void toyBridge.initContainer({ onSafeAreaChange: applyToySafeArea });
  void toyBridge.onPageClose(() => {
    audio.stopMusic();
    controller.flushStoredRecords();
  });

  const shareSupported = await toyBridge.checkShareSupport();
  appUI.setShareAvailable(shareSupported);

  const cloudRecord = await toyBridge.loadCloudRecord();
  if (cloudRecord) {
    controller.mergeExternalRecords(cloudRecord);
  }
  const current = controller.getSnapshot();
  if (
    current.bestScore > (cloudRecord?.bestScore ?? 0)
    || current.bestWave > (cloudRecord?.bestWave ?? 0)
  ) {
    void toyBridge.saveCloudRecord({
      bestScore: current.bestScore,
      bestWave: current.bestWave,
    });
  }
}

function isCanvasImageResource(resource) {
  return resource.startsWith('art/bg/')
    || resource.startsWith('art/sprites/')
    || resource === 'art/ui/board-frame.webp'
    || resource === 'art/ui/slot-hole.webp';
}

async function bootGame() {
  let completed = 0;
  await Promise.all(GAME_RESOURCES.map(async (resource) => {
    try {
      await loadResource(resource);
    } catch (error) {
      console.warn(`Unable to preload ${resource}`, error);
    } finally {
      completed += 1;
      appUI.setLoadingProgress(completed / GAME_RESOURCES.length);
    }
  }));

  scene = new GameScene(controller, {
    container: requireElement('game-container'),
    images,
    audio,
    cinemaPreset,
  });
  appUI.completeLoading();
  void loadDeferredResources();
}

async function loadDeferredResources() {
  await Promise.all(DEFERRED_RESOURCES.map(async (resource) => {
    try {
      await loadResource(resource);
    } catch (error) {
      console.warn(`Unable to load ${resource}`, error);
    }
  }));
}

function loadImage(resource) {
  const image = new Image();
  if (typeof image.decode === 'function') {
    image.src = resource;
    return image.decode().then(() => image);
  }
  return new Promise((resolve, reject) => {
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Image failed to load: ${resource}`));
    image.src = resource;
  });
}

function imageKeyFor(resource) {
  return resource.split('/').pop().replace(/\.[^.]+$/, '');
}

function audioKeyFor(resource) {
  if (resource === 'audio/stage-lambs-bgm.wav') return 'bgm';
  return resource.split('/').pop().replace(/\.wav$/, '');
}

window.render_game_to_text = () => {
  const snapshot = controller.getSnapshot();
  return JSON.stringify({
    coordinateSystem: 'slot indices are row-major 4x6 (6 rows x 4 cols), origin at top-left; x increases right, y increases down',
    phase: snapshot.phase,
    gameOverReason: snapshot.gameOverReason,
    wave: snapshot.wave,
    waveRemainingMs: snapshot.waveRemainingMs,
    waveDurationMs: snapshot.waveDurationMs,
    waveDamaged: snapshot.waveDamaged,
    wavePopped: snapshot.wavePopped,
    waveTarget: snapshot.waveTarget,
    waveTheme: snapshot.waveTheme,
    waveThemeLabel: snapshot.waveThemeLabel,
    waveThemeShortLabel: snapshot.waveThemeShortLabel,
    isFinalSprint: snapshot.isFinalSprint,
    hearts: snapshot.hearts,
    maxHearts: snapshot.maxHearts,
    shields: snapshot.shields,
    maxShields: snapshot.maxShields,
    score: snapshot.score,
    bestScore: snapshot.bestScore,
    bestWave: snapshot.bestWave,
    isNewBest: snapshot.isNewBest,
    rank: snapshot.rank,
    combo: snapshot.combo,
    maxCombo: snapshot.maxCombo,
    comboSinceSkill: snapshot.comboSinceSkill,
    skillCharge: snapshot.skillCharge,
    skillChargeTarget: snapshot.skillChargeTarget,
    maxActiveSkills: snapshot.maxActiveSkills,
    nextSkillBurstCount: snapshot.nextSkillBurstCount,
    lastSkillBurst: snapshot.lastSkillBurst,
    poppedCount: snapshot.poppedCount,
    quickPopCount: snapshot.quickPopCount,
    skillsTriggered: snapshot.skillsTriggered,
    activeBuffs: snapshot.activeBuffs,
    rows: snapshot.rows,
    cols: snapshot.cols,
    slots: snapshot.slots,
    activeIndices: snapshot.activeIndices,
    lastSelectedIndex: snapshot.lastSelectedIndex,
    lastClearedIndices: snapshot.lastClearedIndices,
    lastScoreDelta: snapshot.lastScoreDelta,
    lastSkillTriggered: snapshot.lastSkillTriggered,
    lastGuardOutcome: snapshot.lastGuardOutcome,
    lastShieldBlocked: snapshot.lastShieldBlocked,
    lastMagnetChain: snapshot.lastMagnetChain,
    lastCannonBlast: snapshot.lastCannonBlast,
    lastWaveHealed: snapshot.lastWaveHealed,
    lastQuotaFailed: snapshot.lastQuotaFailed,
    lastQuickPop: snapshot.lastQuickPop,
    lastExpiredIndices: snapshot.lastExpiredIndices,
    lastWaveCleared: snapshot.lastWaveCleared,
    lastSpawnPattern: snapshot.lastSpawnPattern,
    lastBuffExtendMs: snapshot.lastBuffExtendMs,
    feedback: scene ? scene.getFeedbackState() : null,
  });
};

window.advanceTime = (milliseconds) => {
  scene?.setManualTime(true);
  controller.tick(Math.max(0, milliseconds), true);
};
window.startGame = () => controller.start();
window.restartGame = () => controller.restart();
window.selectBubble = (index) => controller.select(index);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    controller.flushStoredRecords();
  }
  if (scene) {
    scene.syncAudio();
    return;
  }
  if (document.hidden) audio.stopMusic();
});

window.addEventListener('pagehide', () => {
  controller.flushStoredRecords();
  audio.stopMusic();
});

function requireElement(id) {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element;
}
