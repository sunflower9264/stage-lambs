import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { AudioEngine, MUSIC_MOOD_PRESETS } from '../audio/AudioEngine.js';
import { BoardInput } from './BoardInput.js';
import { BoardView } from './BoardView.js';
import {
  CINEMA_PRESETS,
  DEFAULT_CINEMA_PRESET,
  FILM_FRAME_MS,
  applyCinemaPresetToShell,
  createFilmGrainDataUrl,
  drawCelluloidArtifacts,
  drawSlotContactShadow,
  drawStageOpticalPass,
  getFilmTick,
  resolveCinemaPreset,
} from './cinemaFilter.js';
import {
  CameraEffects,
  DropletEmitter,
  FrameClock,
  SpriteAnimator,
  TimerScheduler,
  TweenManager,
} from './effects.js';
import { COMBO_PENTATONIC_RATES, GameScene } from './GameScene.js';
import {
  BOARD_CENTER_Y, BOARD_FRAME_HEIGHT, BOARD_FRAME_WIDTH,
  BOARD_PLAY_HEIGHT, BOARD_PLAY_WIDTH, CANNON_DROPLET_TINTS, COMBAT_TEXT_Y, GUARD_DROPLET_TINTS,
  HEIGHT, SHEET_ANCHOR_Y, SKILL_ACCENTS, SKILL_EFFECTS, SKILL_ICON_KEYS,
  SKILL_ICON_SIZE_RATIO, SPRITE_MANIFEST, TextureAtlas, VORTEX_DROPLET_TINTS, WIDTH, getSheetAnchorY,
} from './renderCatalog.js';
import {
  CannonActivationView, CannonBlastView, CannonDetonationView, CannonSlotPopView,
  ChainArcView, ComicBurstView, EncoreBeaconView, FrostBurstView,
  MagnetActivationView, ShieldRippleView, SlotSparkPopView, SpotlightBeamView,
  VortexSpiralView,
  clipSlotArch, drawArmorGloss, drawBoardBuffFrame, drawBubbleTimerRing,
  drawCannonActivation, drawCannonBlast, drawCannonDetonation, drawCannonSlotPop,
  drawChainArc, drawEncoreBeacon, drawFrostBurst, drawGoldenAura, drawGuardIcon,
  drawThornArmingSill,
  drawMagnetActivation, drawShieldRipple, drawSkillAccentRing,
  drawSlotExpiryUrgency, drawSlotFrostOverlay, drawSlotSparkPop,
  drawSpotlightBeam, drawThornHazardRing, drawVentHole, drawVortexSpiral,
} from './views.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const PUBLIC_DIR = resolve(ROOT, 'public');
const SRC_DIR = resolve(ROOT, 'src');
const ART_DIR = resolve(PUBLIC_DIR, 'art');
const AUDIO_DIR = resolve(PUBLIC_DIR, 'audio');

const BGM_FILE = 'stage-lambs-bgm.wav';
const BGM_SHA256 = 'be2d1267741d21daaedfaf5f9611d667d813adf4c59a39eb343438d203078b95';

const EXPECTED_WAV_FILES = [
  BGM_FILE,
  'bomb-boom.wav',
  'correct-pop-1.wav',
  'correct-pop-2.wav',
  'correct-pop-3.wav',
  'counter-parry.wav',
  'frenzy-start.wav',
  'gimmick-crit.wav',
  'item-cannon.wav',
  'item-freeze.wav',
  'item-rainbow.wav',
  'item-vortex.wav',
  'level-up.wav',
  'monster-attack.wav',
  'shield-crack.wav',
  'tap.wav',
  'wrong-wobble.wav',
].sort();

const EXPECTED_ART_KEYS = [
  'stage-bg',
  'board-frame',
  'slot-hole',
  'target-sheep-idle',
  'target-sheep-action',
  'golden-sheep-idle',
  'armor-sheep-intact',
  'armor-sheep-cracked',
  'hazard-bomb-sheep-idle',
  'skill-freeze',
  'skill-vortex',
  'skill-magnet',
  'skill-rush',
  'skill-guard',
  'skill-cannon',
];

function withPatchedGlobals(patches, fn) {
  const saved = new Map();
  for (const [key, value] of Object.entries(patches)) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value,
      writable: true,
      configurable: true,
      enumerable: true,
    });
  }
  let result;
  try {
    result = fn();
  } catch (error) {
    restoreGlobals(saved);
    throw error;
  }
  if (result && typeof result.then === 'function') {
    return result.finally(() => restoreGlobals(saved));
  }
  restoreGlobals(saved);
  return result;
}

function restoreGlobals(saved) {
  for (const [key, descriptor] of saved.entries()) {
    if (descriptor === undefined) delete globalThis[key];
    else Object.defineProperty(globalThis, key, descriptor);
  }
}

function walkFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(fullPath));
    else files.push(fullPath);
  }
  return files;
}

function createFake2dContext(counters = {}) {
  return {
    font: '',
    textAlign: '',
    textBaseline: '',
    lineJoin: '',
    lineCap: '',
    lineWidth: 0,
    strokeStyle: '',
    fillStyle: '',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
    measureText(text) {
      return { width: String(text).length * 12 };
    },
    fillText() {
      if (counters.fillText !== undefined) counters.fillText += 1;
    },
    strokeText() {
      if (counters.strokeText !== undefined) counters.strokeText += 1;
    },
    drawImage() {
      if (counters.drawImage !== undefined) counters.drawImage += 1;
    },
    createRadialGradient() {
      return { addColorStop() {} };
    },
    createLinearGradient() {
      return { addColorStop() {} };
    },
    setLineDash() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {
      if (counters.lineTo !== undefined) counters.lineTo += 1;
    },
    arc() {
      if (counters.arc !== undefined) counters.arc += 1;
    },
    arcTo() {},
    ellipse() {},
    bezierCurveTo() {},
    quadraticCurveTo() {},
    fill() {
      if (counters.fill !== undefined) counters.fill += 1;
    },
    stroke() {
      if (counters.stroke !== undefined) counters.stroke += 1;
    },
    save() {},
    restore() {},
    clip() {
      if (counters.clip !== undefined) counters.clip += 1;
    },
    setTransform() {},
    fillRect() {},
    getImageData(_x, _y, w, h) {
      return { data: new Uint8ClampedArray(Math.max(1, w * h * 4)) };
    },
    putImageData() {},
    translate() {},
    scale() {},
    rotate() {},
  };
}

function createFakeDocument(counters = {}) {
  return {
    hidden: false,
    createElement(tag) {
      const attrs = {};
      const el = {
        tagName: tag.toUpperCase(),
        width: 0,
        height: 0,
        style: {},
        attrs,
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k] ?? null; },
        getBoundingClientRect() { return { left: 0, top: 0, width: WIDTH, height: HEIGHT }; },
        addEventListener() {},
        removeEventListener() {},
        appendChild() {},
        remove() {},
        getContext(kind) {
          assert.equal(kind, '2d');
          return createFake2dContext(counters);
        },
      };
      return el;
    },
  };
}

function createEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    dispatch(type, event = {}) {
      for (const listener of Array.from(listeners.get(type) ?? [])) listener(event);
    },
  };
}

function createEmptySnapshot(overrides = {}) {
  const slots = Array.from({ length: 24 }, (_, index) => ({
    index,
    row: Math.floor(index / 4),
    col: index % 4,
    active: false,
    kind: 'empty',
    armor: 0,
    elapsedMs: 0,
    durationMs: 0,
  }));
  return {
    phase: 'playing',
    gameOverReason: null,
    wave: 1,
    waveRemainingMs: 18000,
    waveDurationMs: 18000,
    wavePopped: 0,
    waveTarget: 12,
    waveTheme: 'standard',
    waveThemeLabel: '',
    waveThemeShortLabel: '',
    isFinalSprint: false,
    waveDamaged: false,
    hearts: 3,
    maxHearts: 3,
    shields: 0,
    maxShields: 1,
    waveGuardSpawns: 0,
    score: 0,
    bestScore: 0,
    bestWave: 1,
    isNewBest: false,
    rank: { id: 'bronze', label: '青铜泡泡', minScore: 0 },
    combo: 0,
    maxCombo: 0,
    comboSinceSkill: 0,
    poppedCount: 0,
    quickPopCount: 0,
    skillsTriggered: 0,
    activeBuffs: { freezeMs: 0, magnetMs: 0, rushMs: 0, cannonMs: 0 },
    rows: 6,
    cols: 4,
    slots,
    activeIndices: [],
    lastSelectedIndex: null,
    lastClearedIndices: [],
    lastScoreDelta: 0,
    lastSkillTriggered: null,
    lastCannonBlast: null,
    lastMagnetChain: null,
    lastGuardOutcome: null,
    lastShieldBlocked: null,
    lastWaveHealed: false,
    lastWaveCleared: null,
    lastSpawnPattern: null,
    lastQuotaFailed: false,
    lastQuickPop: false,
    lastExpiredIndices: [],
    ...overrides,
  };
}

function createFakeImages() {
  const map = new Map();
  for (const key of EXPECTED_ART_KEYS) {
    map.set(key, { width: 128, height: 128, naturalWidth: 128, naturalHeight: 128 });
  }
  return map;
}

function createFakeAudio() {
  const events = [];
  return {
    events,
    musicPlaying: false,
    playSfx(key, volume, rate = 1) {
      events.push({ type: 'sfx', key, volume, rate });
    },
    syncMusic(enabled, volume, reset) {
      this.musicPlaying = Boolean(enabled);
      events.push({ type: 'syncMusic', enabled, volume, reset });
    },
    stopMusic() {
      this.musicPlaying = false;
      events.push({ type: 'stopMusic' });
    },
  };
}

function parseResourcesFromMain() {
  const mainSource = readFileSync(resolve(SRC_DIR, 'main.js'), 'utf8');
  const extractArray = (name) => {
    const match = mainSource.match(new RegExp(`const ${name}\\s*=\\s*(\\[[\\s\\S]*?\\]);`));
    assert.ok(match, `${name} array must exist in src/main.js`);
    return vm.runInNewContext(match[1], {});
  };
  return {
    gameResources: Array.from(extractArray('GAME_RESOURCES')),
    deferredResources: Array.from(extractArray('DEFERRED_RESOURCES')),
  };
}

function createFakeSceneForBoard(reducedMotion = false) {
  const tweens = new TweenManager();
  const animator = new SpriteAnimator();
  const timers = new TimerScheduler();
  const dropletEmitter = new DropletEmitter();
  const transientEffects = new Set();
  const scene = {
    atlas: new TextureAtlas(createFakeImages()),
    tweens,
    animator,
    timers,
    dropletEmitter,
    transientEffects,
    reducedMotion,
    needsRender: false,
    audio: createFakeAudio(),
    floatingTexts: [],
    ripples: [],
    spawnFloatingText(cfg) {
      this.floatingTexts.push(cfg);
      return cfg;
    },
    spawnRippleRing(cfg) {
      this.ripples.push(cfg);
      return cfg;
    },
    destroyTransient(target) {
      this.transientEffects.delete(target);
      target?.destroy?.();
    },
  };
  return scene;
}

test('render catalog matches frozen 720x1460 vertical 4x6 board contract, cover crop, and 3-slice frame', () => {
  assert.equal(WIDTH, 720);
  assert.equal(HEIGHT, 1460);
  assert.equal(BOARD_CENTER_Y, 778);
  assert.equal(BOARD_FRAME_WIDTH, 668);
  assert.equal(BOARD_FRAME_HEIGHT, 936);
  assert.equal(BOARD_PLAY_WIDTH, 528);
  assert.equal(BOARD_PLAY_HEIGHT, 792);
  assert.equal(BOARD_PLAY_WIDTH / 4, 132);
  assert.equal(BOARD_PLAY_HEIGHT / 6, 132);
  assert.equal(COMBAT_TEXT_Y, 266);
  assert.ok(Math.abs(getSheetAnchorY('target-sheep-idle') - (224 - 8) / 224) < 0.0001);
  assert.ok(Math.abs(getSheetAnchorY('target-sheep-action') - (224 - 16) / 224) < 0.0001);
  assert.equal(Object.keys(SHEET_ANCHOR_Y).length, 6);

  const counters = { drawImage: 0 };
  const images = new Map([
    ['board-frame', { width: 714, height: 720, naturalWidth: 714, naturalHeight: 720 }],
    ['stage-bg', { width: 720, height: 1280, naturalWidth: 720, naturalHeight: 1280 }],
  ]);
  withPatchedGlobals({ document: createFakeDocument(counters) }, () => {
    const atlas = new TextureAtlas(images);
    const frameA = atlas.getThreeSliceTexture('board-frame', BOARD_FRAME_WIDTH, BOARD_FRAME_HEIGHT, 0.24, 0.24);
    assert.ok(frameA);
    assert.equal(frameA.width, BOARD_FRAME_WIDTH);
    assert.equal(frameA.height, BOARD_FRAME_HEIGHT);
    assert.equal(counters.drawImage, 3, '3-slice stretch must draw top, middle, and bottom slices');
    const frameB = atlas.getThreeSliceTexture('board-frame', BOARD_FRAME_WIDTH, BOARD_FRAME_HEIGHT, 0.24, 0.24);
    assert.equal(frameB, frameA, '3-slice frame must be cached');
    assert.equal(counters.drawImage, 3);

    const coverA = atlas.getCoverTexture('stage-bg', WIDTH, HEIGHT);
    assert.ok(coverA);
    assert.equal(coverA.width, WIDTH);
    assert.equal(coverA.height, HEIGHT);
    assert.equal(counters.drawImage, 4, 'getCoverTexture must draw cover-cropped background once');
    const coverB = atlas.getCoverTexture('stage-bg', WIDTH, HEIGHT);
    assert.equal(coverB, coverA, 'getCoverTexture must cache result');
    assert.equal(counters.drawImage, 4);
  });
});

test('preload manifest matches disk 1:1 with BGM deferred and lean first screen', () => {
  const artFiles = walkFiles(ART_DIR)
    .map((file) => `art/${relative(ART_DIR, file).replace(/\\/g, '/')}`)
    .sort();
  const webpFiles = artFiles.filter((file) => file.endsWith('.webp'));
  const pngFiles = artFiles.filter((file) => file.endsWith('.png'));
  const wavFiles = readdirSync(AUDIO_DIR)
    .filter((file) => file.endsWith('.wav'))
    .sort();

  assert.equal(webpFiles.length, 28, `expected 28 WebPs in public/art, got ${webpFiles.length}`);
  assert.equal(pngFiles.length, 1, `expected 1 PNG in public/art (icon-192.png), got ${pngFiles.length}`);
  assert.deepEqual(wavFiles, EXPECTED_WAV_FILES);

  const bgmPath = resolve(AUDIO_DIR, BGM_FILE);
  const bgmSha = createHash('sha256').update(readFileSync(bgmPath)).digest('hex');
  assert.equal(bgmSha, BGM_SHA256, 'BGM SHA-256 must remain unchanged');

  const { gameResources, deferredResources } = parseResourcesFromMain();
  assert.equal(gameResources.length, 44, 'GAME_RESOURCES must have 28 WebPs + 16 non-BGM WAVs');
  assert.equal(deferredResources.length, 1, 'DEFERRED_RESOURCES must have only the BGM WAV');
  assert.equal(deferredResources[0], `audio/${BGM_FILE}`);

  const gamePaths = gameResources.slice().sort();
  const expectedGamePaths = [
    ...webpFiles,
    ...EXPECTED_WAV_FILES.filter((f) => f !== BGM_FILE).map((f) => `audio/${f}`),
  ].sort();
  assert.deepEqual(gamePaths, expectedGamePaths);

  let firstScreenBytes = 0;
  for (const path of gamePaths) {
    const full = resolve(PUBLIC_DIR, path);
    assert.ok(existsSync(full), `missing preloaded asset: ${path}`);
    firstScreenBytes += statSync(full).size;
  }
  assert.ok(
    firstScreenBytes < 1536 * 1024,
    `first-screen assets should stay under 1.5 MiB (got ${firstScreenBytes} B)`,
  );
});

test('BoardInput triggers immediately on pointerdown, supports multi-finger taps, rejects outside edge, and ignores drag/pointerup', () => {
  withPatchedGlobals({ document: createFakeDocument() }, () => {
    const scene = createFakeSceneForBoard(false);
    const boardView = new BoardView(scene);
    const snapshot = createEmptySnapshot();
    snapshot.slots[0].active = true;
    snapshot.slots[0].kind = 'bubble';
    snapshot.slots[0].durationMs = 2000;
    boardView.build(snapshot);

    const canvas = createEventTarget();
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: WIDTH, height: HEIGHT });
    const win = createEventTarget();
    const selections = [];

    withPatchedGlobals({ window: win }, () => {
      const input = new BoardInput({
        canvas,
        boardView,
        getSnapshot: () => snapshot,
        onSelect: (index) => selections.push(index),
      });
      input.bind();

      const view0 = boardView.getView(0); // active bubble
      const view19 = boardView.getView(19); // bottom-row empty hole!
      const view10 = boardView.getView(10); // middle row slot
      const view11 = boardView.getView(11); // adjacent slot

      // Multi-finger concurrent pointerdown fires immediately on active slot 0 AND bottom-row empty slot 19
      canvas.dispatch('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: view0.restX, clientY: view0.restY });
      canvas.dispatch('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: view19.restX, clientY: view19.restY });
      assert.deepEqual(selections, [0, 19]);
      assert.equal(view0.isPressed, false, 'instant commit cleanly releases pressed visual');
      assert.equal(view19.isPressed, false);

      // pointerup does NOT double-fire
      win.dispatch('pointerup', { pointerId: 1, pointerType: 'touch', clientX: view0.restX, clientY: view0.restY });
      win.dispatch('pointerup', { pointerId: 2, pointerType: 'touch', clientX: view19.restX, clientY: view19.restY });
      assert.deepEqual(selections, [0, 19]);

      // Dragging across another slot does NOT fire onSelect for the other slot
      selections.length = 0;
      canvas.dispatch('pointerdown', { pointerId: 3, pointerType: 'touch', clientX: view10.restX, clientY: view10.restY });
      canvas.dispatch('pointermove', { pointerId: 3, pointerType: 'touch', clientX: view11.restX, clientY: view11.restY });
      win.dispatch('pointerup', { pointerId: 3, pointerType: 'touch', clientX: view11.restX, clientY: view11.restY });
      assert.deepEqual(selections, [10]);

      // 0.56 down hit factor rejects outside edge
      selections.length = 0;
      canvas.dispatch('pointerdown', {
        pointerId: 4,
        pointerType: 'touch',
        clientX: view0.restX + view0.diameter * 0.58,
        clientY: view0.restY,
      });
      assert.deepEqual(selections, []);

      input.unbind();
    });
  });
});

test('BoardView draws 24 vent holes, bottom-sill pop-up/retreat with arch clip, no dead halo, cracked armor, purple vortex devour, skill icons, and magnet ChainArcView', () => {
  const counters = { drawImage: 0, arc: 0, stroke: 0, fill: 0, lineTo: 0, clip: 0 };
  assert.ok(SKILL_EFFECTS.includes('skill-guard'));
  assert.ok(SKILL_EFFECTS.includes('skill-cannon'));
  assert.equal(SKILL_ACCENTS['skill-vortex'].hex, '#9b66f2');
  assert.equal(SKILL_ACCENTS['skill-vortex'].label, '秘法戏帽！');
  assert.equal(SKILL_ACCENTS['skill-magnet'].hex, '#e04f8a');
  assert.equal(SKILL_ACCENTS['skill-guard'].hex, '#27c993');
  assert.equal(SKILL_ACCENTS['skill-cannon'].hex, '#ff6b35');
  assert.equal(SKILL_ACCENTS['skill-cannon'].label, '舞台礼炮！');
  assert.equal(VORTEX_DROPLET_TINTS[0], 0x9b66f2);
  assert.equal(GUARD_DROPLET_TINTS[0], 0x27c993);
  assert.equal(CANNON_DROPLET_TINTS[0], 0xff6b35);

  withPatchedGlobals({ document: createFakeDocument(counters) }, () => {
    const scene = createFakeSceneForBoard(false);
    const boardView = new BoardView(scene);
    assert.equal(boardView.haloTexture, undefined, 'dead haloTexture must be removed');
    const snapshot = createEmptySnapshot();
    boardView.build(snapshot);
    assert.equal(boardView.slotViews.length, 24);
    assert.equal(boardView.cellWidth, 132);
    assert.equal(boardView.cellHeight, 132);

    const ctx = createFake2dContext(counters);
    boardView.drawBubbles(ctx, { get: (img) => img }, snapshot, 0);
    assert.ok(counters.drawImage >= 24 || counters.arc >= 24, 'all 24 stage alcove holes must be drawn even when empty');

    // Empty -> active transitions
    const next = createEmptySnapshot();
    next.slots[1] = { ...next.slots[1], active: true, kind: 'bubble', durationMs: 2000, elapsedMs: 100 };
    next.slots[2] = { ...next.slots[2], active: true, kind: 'armor', armor: 1, durationMs: 2200, elapsedMs: 200 };
    next.slots[3] = { ...next.slots[3], active: true, kind: 'golden', durationMs: 1500, elapsedMs: 1200 };
    next.slots[4] = { ...next.slots[4], active: true, kind: 'thorn', durationMs: 1900, elapsedMs: 100 };
    next.slots[5] = { ...next.slots[5], active: true, kind: 'skill-freeze', durationMs: 2000, elapsedMs: 0 };
    next.slots[6] = { ...next.slots[6], active: true, kind: 'skill-vortex', durationMs: 2000, elapsedMs: 0 };
    next.slots[7] = { ...next.slots[7], active: true, kind: 'skill-magnet', durationMs: 2000, elapsedMs: 0 };
    next.slots[8] = { ...next.slots[8], active: true, kind: 'skill-rush', durationMs: 2000, elapsedMs: 0 };
    next.slots[9] = { ...next.slots[9], active: true, kind: 'skill-guard', durationMs: 2000, elapsedMs: 0 };
    next.slots[10] = { ...next.slots[10], active: true, kind: 'skill-cannon', durationMs: 2000, elapsedMs: 0 };

    boardView.syncSlots(next, { effect: 'none' }, null);

    // Sheet character uses bottom-sill anchor (> 0.9), pops up from submerged sillY + offset to sillY with elastic stretch
    const bubbleView = boardView.getView(1);
    assert.ok(bubbleView.image.anchorY > 0.9, `sheet anchorY must pin bottom waist, got ${bubbleView.image.anchorY}`);
    assert.ok(bubbleView.image.y > bubbleView.sillY, 'pop-up must start submerged below sillY');
    assert.ok(bubbleView.image.scaleX < bubbleView.baseScale && bubbleView.image.scaleY > bubbleView.baseScale, 'pop-up must stretch vertically');
    assert.equal(bubbleView.halo, undefined, 'dead view.halo must not exist');
    assert.equal(bubbleView.haloPulse, undefined, 'dead view.haloPulse must not exist');

    // Advance pop-up tween to rest at sillY
    scene.tweens.update(16);
    scene.tweens.update(260);
    assert.ok(Math.abs(bubbleView.image.y - bubbleView.sillY) < 0.01, 'pop-up must settle at sillY');
    assert.ok(Math.abs(bubbleView.image.scaleX - bubbleView.baseScale) < 0.001);
    assert.ok(Math.abs(bubbleView.image.scaleY - bubbleView.baseScale) < 0.001);

    // Armor switches from armor-sheep-intact (armor > 0) to armor-sheep-cracked (armor === 0) with no dead halo or raster coat
    const armorView = boardView.getView(2);
    assert.equal(armorView.armor, 1);
    assert.equal(armorView.sheetKey, 'armor-sheep-intact');
    assert.equal(armorView.halo, undefined);
    const cracked = createEmptySnapshot({ slots: next.slots.map((s) => ({ ...s })) });
    cracked.slots[2].armor = 0;
    boardView.syncSlots(cracked, { effect: 'armor-break' }, null);
    assert.equal(armorView.armor, 0);
    assert.equal(armorView.sheetKey, 'armor-sheep-cracked');
    assert.equal(armorView.coatSprite?.visible ?? false, false);
    assert.equal(armorView.crackSprite?.visible ?? false, false);

    // Thorn uses hazard-bomb-sheep-idle with no halo
    const thornView = boardView.getView(4);
    assert.equal(thornView.sheetKey, 'hazard-bomb-sheep-idle');
    assert.equal(thornView.halo, undefined);

    // Skill alcoves show centered 1930s skill icon sprites
    for (const [idx, kind] of [[5, 'skill-freeze'], [6, 'skill-vortex'], [7, 'skill-magnet'], [8, 'skill-rush'], [9, 'skill-guard'], [10, 'skill-cannon']]) {
      const sv = boardView.getView(idx);
      assert.equal(sv.iconSprite.visible, true);
      assert.equal(sv.iconSprite.textureKey, kind, `skill ${kind} must bind its raster texture key`);
      assert.equal(sv.halo, undefined);
    }
    counters.clip = 0;
    boardView.drawBubbles(ctx, { get: (img) => img }, next, 120);
    assert.ok(counters.clip > 0, 'drawBubbles must clip active sprites to the trapdoor arch');

    // Expiry retreat sinks downward below sillY with retreat frame (F3) before hiding
    const expired = createEmptySnapshot({
      slots: cracked.slots.map((s) => ({ ...s })),
      lastExpiredIndices: [1],
    });
    expired.slots[1].active = false;
    expired.slots[1].kind = 'empty';
    boardView.syncSlots(expired, { effect: 'none' }, null);
    assert.equal(bubbleView.exiting, true);
    assert.equal(bubbleView.image.textureKey, 'target-sheep-action');
    assert.deepEqual(bubbleView.image.frame, { x: 224, y: 224, w: 224, h: 224 });
    scene.tweens.update(16);
    scene.tweens.update(100);
    assert.ok(bubbleView.image.y > bubbleView.sillY, 'retreat must sink downward below sillY');
    scene.tweens.update(200);
    assert.equal(bubbleView.exiting, false);
    assert.equal(bubbleView.image.visible, false);

    // Draw helpers smoke + coverage (magnet + sprint buff frame, arch clip, urgency, frost, ChainArcView)
    drawVentHole(ctx, bubbleView, 500, false);
    clipSlotArch(ctx, boardView.getView(3));
    drawSlotExpiryUrgency(ctx, boardView.getView(3), 0.6, 500, false);
    drawSlotFrostOverlay(ctx, boardView.getView(3), 500, false);
    drawBubbleTimerRing(ctx, boardView.getView(3), 0.2, false);
    drawBubbleTimerRing(ctx, boardView.getView(3), 0.7, true);
    drawGoldenAura(ctx, boardView.getView(3), 500, false);
    drawThornHazardRing(ctx, thornView, 500, false);
    drawArmorGloss(ctx, armorView, true);
    drawSkillAccentRing(ctx, boardView.getView(5), '#4ea8de', 500, false);
    drawGuardIcon(ctx, 360, 640, 32);
    drawBoardBuffFrame(ctx, { freezeMs: 1200, magnetMs: 3000, rushMs: 2400, shields: 1, isFinalSprint: true, width: WIDTH, boardCenterY: BOARD_CENTER_Y, boardFrameWidth: BOARD_FRAME_WIDTH, boardFrameHeight: BOARD_FRAME_HEIGHT, timeMs: 300 });
    drawVortexSpiral(ctx, new VortexSpiralView(WIDTH / 2, BOARD_CENTER_Y, 240));

    const prevLines = counters.lineTo;
    const arc = new ChainArcView(200, 500, 420, 760);
    arc.progress = 1;
    drawChainArc(ctx, arc);
    assert.ok(counters.lineTo >= prevLines + 10, 'drawChainArc must draw curved bezier arc segments');

    boardView.animateMagnetArc(3, 1);
    const liveArc = [...scene.transientEffects].find((fx) => fx instanceof ChainArcView);
    assert.ok(liveArc);

    // Vortex devour spawns inward ChainArcView suction streaks for each devoured good bubble
    scene.transientEffects.clear();
    boardView.animateVortex([2, 3], [3]);
    assert.ok([...scene.transientEffects].some((fx) => fx instanceof VortexSpiralView));
    assert.ok([...scene.transientEffects].some((fx) => fx instanceof ChainArcView));
  });
});

test('GameScene wires all effects, labels, BGM lifecycle, and clean feedback telemetry', () => {
  const rafQueue = [];
  const doc = createFakeDocument();
  const win = createEventTarget();
  win.innerWidth = WIDTH;
  win.innerHeight = HEIGHT;
  win.devicePixelRatio = 1;
  win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

  withPatchedGlobals({
    document: doc,
    window: win,
    requestAnimationFrame: (cb) => { rafQueue.push(cb); return rafQueue.length; },
    cancelAnimationFrame: () => {},
  }, () => {
    const subscribers = new Set();
    let tickCalls = 0;
    const controller = {
      subscribe(fn) {
        subscribers.add(fn);
        return () => subscribers.delete(fn);
      },
      tick() { tickCalls += 1; },
      select() {},
    };
    const emit = (effect, snapshot, effectIndex) => {
      for (const fn of subscribers) fn({ effect, snapshot, effectIndex });
    };

    const audio = createFakeAudio();
    const container = doc.createElement('div');
    const scene = new GameScene(controller, { container, images: createFakeImages(), audio });

    // Canvas aria-label
    assert.equal(
      scene.canvas.getAttribute('aria-label'),
      '戏羊羊游戏区：点击冒出的目标，躲开炸弹羊，点击奇物释放绝招',
    );

    // Idle: no BGM, no controller.tick
    const idleSnap = createEmptySnapshot({ phase: 'idle' });
    emit('none', idleSnap);
    assert.equal(audio.musicPlaying, false);
    const cb = rafQueue.shift();
    cb?.(16);
    assert.equal(tickCalls, 0);

    // Start: BGM resumes
    const startSnap = createEmptySnapshot();
    startSnap.slots[0] = { ...startSnap.slots[0], active: true, kind: 'bubble', durationMs: 2000 };
    startSnap.slots[1] = { ...startSnap.slots[1], active: true, kind: 'armor', armor: 1, durationMs: 2000 };
    startSnap.slots[2] = { ...startSnap.slots[2], active: true, kind: 'thorn', durationMs: 2000 };
    startSnap.slots[5] = { ...startSnap.slots[5], active: true, kind: 'skill-magnet', durationMs: 2000 };
    emit('start', startSnap);
    assert.equal(audio.musicPlaying, true);

    // Feedback state has no enemy/monster telemetry
    const fb = scene.getFeedbackState();
    assert.equal('enemy' in fb, false);
    assert.equal('vfx' in fb, false);

    // pop
    const afterPop = createEmptySnapshot({
      slots: startSnap.slots.map((s) => ({ ...s })),
      combo: 1,
      score: 10,
      lastSelectedIndex: 0,
      lastClearedIndices: [0],
      lastScoreDelta: 10,
    });
    afterPop.slots[0].active = false;
    afterPop.slots[0].kind = 'empty';
    emit('pop', afterPop, 0);
    assert.ok(scene.recentSfx.some((k) => k.startsWith('correct-pop-')));

    // pop with instant wave-clear overlay preserves pop SFX & droplets while playing level-up without duplicate top combatText
    const boardFrameTop = BOARD_CENTER_Y - BOARD_FRAME_HEIGHT / 2;
    const waveClearSnap = createEmptySnapshot({
      slots: startSnap.slots.map((s) => ({ ...s })),
      wave: 2,
      combo: 3,
      score: 240,
      lastSelectedIndex: 0,
      lastClearedIndices: [0],
      lastScoreDelta: 225,
      lastWaveHealed: true,
      lastWaveCleared: {
        clearedWave: 1,
        nextWave: 2,
        bonus: 210,
        timeBonus: 150,
        remainingMs: 10000,
        healed: true,
      },
    });
    waveClearSnap.slots[0].active = false;
    waveClearSnap.slots[0].kind = 'empty';
    waveClearSnap.slots[2].active = false;
    waveClearSnap.slots[2].kind = 'empty';
    scene.recentSfx = [];
    emit('pop', waveClearSnap, 0);
    assert.ok(scene.recentSfx.some((k) => k.startsWith('correct-pop-')), 'instant wave-clear must preserve pop SFX');
    assert.ok(scene.recentSfx.includes('level-up'), 'instant wave-clear must play level-up SFX');
    assert.equal(scene.getFeedbackState().combatText.visible, false, 'instant wave-clear must not render duplicate top-center combatText');
    assert.equal(scene.getFeedbackState().combatText.message, '');
    assert.equal(scene.boardView.getView(2).image.visible, false, 'silently cleared thorn must hide on instant wave-clear');
    assert.ok(scene.dropletEmitter.getAliveParticleCount() > 0 || scene.tweens.tweens.length > 0, 'pop animation/droplets must be preserved');

    // pop with magnet chain arc
    emit('pop', {
      ...afterPop,
      combo: 2,
      activeBuffs: { freezeMs: 0, magnetMs: 3500, rushMs: 0 },
      lastClearedIndices: [0, 1],
      lastMagnetChain: { fromIndex: 0, toIndex: 1 },
    }, 0);
    assert.ok([...scene.transientEffects].some((fx) => fx instanceof ChainArcView), 'magnet chain must spawn ChainArcView');

    // empty-miss is soft: low-volume wrong-wobble, zero camera shake, no hurt text
    scene.camera.reset();
    scene.lastCombatText = { message: '', y: 0 };
    emit('empty-miss', { ...afterPop, combo: 0, lastSelectedIndex: 9 }, 9);
    assert.equal(scene.camera.shake.running, false);
    assert.equal(scene.getFeedbackState().combatText.message, '');

    // quick-pop renders slot-local callout inside the board (even on row 0)
    emit('quick-pop', { ...afterPop, lastQuickPop: true, lastScoreDelta: 15 }, 0);
    assert.equal(scene.getFeedbackState().combatText.visible, true);
    assert.equal(scene.getFeedbackState().combatText.message, '极速！');
    assert.ok(scene.getFeedbackState().combatText.anchorY >= boardFrameTop, 'quick-pop callout must stay inside board frame');

    // armor-break renders slot-local callout inside the board
    const afterBreak = createEmptySnapshot({ slots: afterPop.slots.map((s) => ({ ...s })), lastSelectedIndex: 1, lastScoreDelta: 10 });
    afterBreak.slots[1].armor = 0;
    emit('armor-break', afterBreak, 1);
    assert.equal(scene.getFeedbackState().combatText.visible, true);
    assert.equal(scene.getFeedbackState().combatText.message, '破盔！');
    assert.ok(scene.getFeedbackState().combatText.anchorY >= boardFrameTop, 'armor-break callout must stay inside board frame');

    // Clear prior slot callout so macro toast events can be verified to leave combatText hidden
    if (scene.combatText) scene.destroyTransient(scene.combatText);

    // skill-freeze
    scene.recentSfx = [];
    emit('skill-freeze', { ...afterBreak, activeBuffs: { freezeMs: 3500, magnetMs: 0, rushMs: 0 }, lastSelectedIndex: 5, lastSkillTriggered: { id: 'skill-freeze', name: '寒霜沙漏', icon: 'sprites/skill-freeze', row: 1, col: 1, affectedIndices: [], clearedIndices: [] } }, 5);
    assert.ok(scene.recentSfx.includes('item-freeze'));
    assert.equal(scene.getFeedbackState().combatText.visible, false);

    // skill-vortex devours good bubbles & clears thorns silently
    const afterVortex = createEmptySnapshot({
      slots: afterBreak.slots.map((s) => ({ ...s })),
      lastSelectedIndex: 6,
      lastSkillTriggered: {
        id: 'skill-vortex', name: '秘法戏帽', icon: 'sprites/skill-vortex', row: 1, col: 2,
        affectedIndices: [2, 1], clearedIndices: [2, 1], devouredGoodIndices: [1],
      },
    });
    afterVortex.slots[2].active = false;
    afterVortex.slots[2].kind = 'empty';
    afterVortex.slots[1].active = false;
    afterVortex.slots[1].kind = 'empty';
    scene.recentSfx = [];
    emit('skill-vortex', afterVortex, 6);
    assert.ok(scene.recentSfx.includes('item-vortex'));
    assert.equal(scene.getFeedbackState().combatText.visible, false);
    assert.equal(scene.boardView.getView(2).image.visible, false, 'vortex must hide purged thorn sprite');

    // skill-guard (heal / shield / overflow)
    scene.recentSfx = [];
    emit('skill-guard', { ...afterVortex, hearts: 3, lastGuardOutcome: 'heal', lastSelectedIndex: 9, lastScoreDelta: 25 }, 9);
    assert.ok(scene.recentSfx.includes('counter-parry'));
    assert.equal(scene.getFeedbackState().combatText.visible, false);
    emit('skill-guard', { ...afterVortex, hearts: 3, shields: 1, lastGuardOutcome: 'shield', lastSelectedIndex: 9, lastScoreDelta: 25 }, 9);
    assert.equal(scene.getFeedbackState().combatText.visible, false);
    emit('skill-guard', { ...afterVortex, hearts: 3, shields: 1, lastGuardOutcome: 'overflow', lastSelectedIndex: 9, lastScoreDelta: 60 }, 9);
    assert.equal(scene.getFeedbackState().combatText.visible, false);

    // shield-block (thorn & quota)
    scene.recentSfx = [];
    emit('shield-block', { ...afterVortex, hearts: 3, shields: 0, lastShieldBlocked: 'thorn', lastSelectedIndex: 2 }, 2);
    assert.equal(scene.getFeedbackState().combatText.visible, false);
    assert.ok(scene.recentSfx.includes('shield-crack'));
    emit('shield-block', { ...afterVortex, hearts: 3, shields: 0, lastShieldBlocked: 'quota', lastQuotaFailed: true }, null);
    assert.equal(scene.getFeedbackState().combatText.visible, false);

    // skill-magnet
    scene.recentSfx = [];
    emit('skill-magnet', {
      ...afterVortex,
      activeBuffs: { freezeMs: 0, magnetMs: 4000, rushMs: 0 },
      lastSelectedIndex: 5,
      lastClearedIndices: [5],
      lastSkillTriggered: { id: 'skill-magnet', name: '雷音磁铁', icon: 'sprites/skill-magnet', row: 1, col: 1, affectedIndices: [], clearedIndices: [] },
    }, 5);
    assert.ok(scene.recentSfx.includes('item-rainbow'));
    assert.equal(scene.getFeedbackState().combatText.visible, false);

    // skill-rush
    scene.recentSfx = [];
    emit('skill-rush', { ...afterVortex, activeBuffs: { freezeMs: 0, magnetMs: 0, rushMs: 4000 }, lastSelectedIndex: 8, lastSkillTriggered: { id: 'skill-rush', name: '黄金号角', icon: 'sprites/skill-rush', row: 2, col: 0, affectedIndices: [], clearedIndices: [] } }, 8);
    assert.ok(scene.recentSfx.includes('frenzy-start'));
    assert.equal(scene.getFeedbackState().combatText.visible, false);

    // Themed instant wave-clear via pop + lastWaveCleared (no-hit heal on wave 3, gold-blitz on wave 6)
    scene.recentSfx = [];
    emit('pop', {
      ...afterVortex,
      wave: 3,
      waveTheme: 'armor-rush',
      waveThemeLabel: '铁盔突袭',
      lastSelectedIndex: 0,
      lastClearedIndices: [0],
      lastWaveHealed: true,
      lastWaveCleared: { clearedWave: 2, nextWave: 3, bonus: 180, timeBonus: 120, remainingMs: 8000, healed: true },
    }, 0);
    assert.ok(scene.recentSfx.includes('level-up'));
    assert.equal(scene.getFeedbackState().combatText.visible, false);

    scene.recentSfx = [];
    emit('pop', {
      ...afterVortex,
      wave: 6,
      waveTheme: 'gold-blitz',
      waveThemeLabel: '金星狂欢',
      lastSelectedIndex: 0,
      lastClearedIndices: [0],
      lastWaveHealed: false,
      lastWaveCleared: { clearedWave: 5, nextWave: 6, bonus: 150, timeBonus: 90, remainingMs: 6000, healed: false },
    }, 0);
    assert.ok(scene.recentSfx.includes('level-up'));
    assert.equal(scene.getFeedbackState().combatText.visible, false);

    // quota-miss
    scene.recentSfx = [];
    emit('quota-miss', { ...afterVortex, hearts: 2, lastQuotaFailed: true });
    assert.equal(scene.getFeedbackState().combatText.visible, false);
    assert.ok(scene.recentSfx.includes('monster-attack'));

    // hurt
    scene.recentSfx = [];
    emit('hurt', { ...afterVortex, hearts: 1, lastSelectedIndex: 9 }, 9);
    assert.ok(scene.recentSfx.includes('bomb-boom'));
    assert.equal(scene.getFeedbackState().combatText.visible, false);

    // game-over (quota) stops BGM & controller.tick
    emit('game-over', { ...afterVortex, phase: 'gameover', hearts: 0, gameOverReason: 'quota', lastSelectedIndex: 9 }, 9);
    assert.equal(scene.getFeedbackState().combatText.visible, false);
    assert.equal(audio.musicPlaying, false);
    const prevTicks = tickCalls;
    const cb2 = rafQueue.shift();
    cb2?.(32);
    assert.equal(tickCalls, prevTicks, 'controller must not tick during gameover');

    // Restart resumes BGM
    emit('start', startSnap);
    assert.equal(audio.musicPlaying, true);

    scene.destroy();
  });
});

test('AudioEngine plays SFX and manages music lifecycle safely without WebAudio', () => {
  const engine = new AudioEngine();
  assert.doesNotThrow(() => engine.playSfx('tap', 0.2));
  assert.doesNotThrow(() => engine.syncMusic(true, 0.4, true));
  assert.doesNotThrow(() => engine.stopMusic());
  const clock = new FrameClock();
  assert.equal(typeof clock.step(16), 'number');
  const emitter = new DropletEmitter();
  emitter.explode(6, 100, 100, 4);
  assert.equal(emitter.getAliveParticleCount(), 6);
  emitter.killAll();
  assert.equal(emitter.getAliveParticleCount(), 0);
  const camera = new CameraEffects(WIDTH, HEIGHT);
  camera.shakeFor(100, 0.002);
  camera.update(20);
  camera.reset();
  assert.equal(camera.shake.running, false);
});

test('AudioEngine resumes both suspended and iOS Safari interrupted AudioContexts on unlock, playSfx, and syncMusic', () => {
  for (const initialState of ['suspended', 'interrupted']) {
    let resumeCalls = 0;
    let musicStarts = 0;
    class FakeAudioContext {
      constructor() {
        this.state = initialState;
        this.destination = {};
      }

      resume() {
        resumeCalls += 1;
        this.state = 'running';
        return Promise.resolve();
      }

      createBufferSource() {
        return {
          buffer: null,
          loop: false,
          playbackRate: { value: 1 },
          connect() {},
          disconnect() {},
          start() {
            if (this.loop) musicStarts += 1;
          },
          stop() {},
        };
      }

      createGain() {
        return { gain: { value: 1 }, connect() {}, disconnect() {} };
      }

      decodeAudioData(_copy, onSuccess) {
        onSuccess({ decoded: true });
      }
    }

    withPatchedGlobals({ AudioContext: FakeAudioContext }, () => {
      const engine = new AudioEngine();
      engine.storeBuffer('tap', new ArrayBuffer(8));
      engine.storeBuffer('bgm', new ArrayBuffer(8));

      // 1. unlock() resumes initial suspended/interrupted context
      engine.unlock();
      assert.equal(resumeCalls, 1, `${initialState}: unlock() must resume AudioContext`);

      // 2. playSfx() resumes if context re-enters suspended/interrupted
      engine.context.state = initialState;
      engine.playSfx('tap', 0.5);
      assert.equal(resumeCalls, 2, `${initialState}: playSfx() must resume AudioContext`);

      // 3. syncMusic(true, 0.4, true) resumes via flushMusic() before starting BGM
      engine.context.state = initialState;
      engine.syncMusic(true, 0.4, true);
      assert.equal(resumeCalls, 3, `${initialState}: syncMusic() must resume AudioContext before starting BGM`);
      assert.equal(musicStarts, 1);

      // 4. syncMusic() also resumes an already-active musicSource if iOS interrupted it
      engine.context.state = initialState;
      engine.syncMusic(true, 0.4, true);
      assert.equal(resumeCalls, 4, `${initialState}: flushMusic() must resume AudioContext even when musicSource exists`);

      // 5. running and closed contexts must NOT call resume()
      engine.context.state = 'running';
      engine.resumeContext();
      engine.context.state = 'closed';
      engine.resumeContext();
      assert.equal(resumeCalls, 4, 'running and closed contexts must not call resume()');
    });
  }
});

test('FrameClock passes steady 30 FPS frames at 1.0x real-time speed and clamps stall spikes to <= 50ms', () => {
  const clock = new FrameClock();
  let totalMs = 0;
  for (let i = 0; i < 90; i += 1) {
    totalMs += clock.step(33.4);
  }
  const speedRatio = totalMs / (90 * 33.4);
  assert.ok(Math.abs(totalMs - 3006) < 0.01, `expected ~3006ms across 90x33.4ms frames, got ${totalMs}`);
  assert.ok(Math.abs(speedRatio - 1) < 0.01, `expected speedRatio ~1.0, got ${speedRatio}`);

  const stallDelta = clock.step(500);
  assert.ok(stallDelta > 0 && stallDelta <= 50, `expected 500ms stall clamped to <= 50ms, got ${stallDelta}`);
});

test('BoardView.animateVortex devours real active good slots without fabricating ghosts on empty slots', () => {
  withPatchedGlobals({ document: createFakeDocument() }, () => {
    const scene = createFakeSceneForBoard(false);
    const boardView = new BoardView(scene);
    const snapshot = createEmptySnapshot();
    snapshot.slots[1] = { ...snapshot.slots[1], active: true, kind: 'bubble', durationMs: 1800, elapsedMs: 100 };
    snapshot.slots[3] = { ...snapshot.slots[3], active: true, kind: 'golden', durationMs: 1500, elapsedMs: 100 };
    snapshot.slots[4] = { ...snapshot.slots[4], active: true, kind: 'thorn', durationMs: 1800, elapsedMs: 100 };
    boardView.build(snapshot);

    // Vortex devours only real good slots [1, 3]; slot 4 is a purged thorn in affectedIndices only
    boardView.animateVortex([1, 3, 4], [1, 3]);
    const bubbleView = boardView.getView(1);
    const goldenView = boardView.getView(3);
    const thornView = boardView.getView(4);
    assert.equal(bubbleView.image.textureKey, 'target-sheep-action', 'real bubble slot must render target-sheep-action swell');
    assert.deepEqual(bubbleView.image.frame, { x: 0, y: 224, w: 224, h: 224 }, 'bubble slot must show F2 swell frame');
    assert.equal(bubbleView.image.y, bubbleView.sillY);
    assert.equal(goldenView.image.textureKey, 'golden-sheep-idle', 'real golden slot must preserve golden-sheep-idle');
    assert.equal(goldenView.image.y, goldenView.sillY);
    assert.equal(thornView.kind, 'thorn', 'thorn slot not in devouredGoodIndices must not be fabricated into a bubble');
    assert.equal(thornView.pendingRelease, null);
  });
});

test('BoardView flushes pending pop release when a new bubble respawns into the same slot mid-swell without dropping score or double-firing', () => {
  withPatchedGlobals({ document: createFakeDocument() }, () => {
    const scene = createFakeSceneForBoard(false);
    const boardView = new BoardView(scene);
    const snapshot = createEmptySnapshot();
    snapshot.slots[0] = { ...snapshot.slots[0], active: true, kind: 'golden', durationMs: 1500, elapsedMs: 100 };
    boardView.build(snapshot);

    const v0 = boardView.getView(0);
    // Pop golden slot 0 (starts 44ms swell tween with +35 pending score)
    boardView.animateCorrectAt(0, true, 35, undefined);
    const afterPopSnap = createEmptySnapshot();
    boardView.syncSlots(afterPopSnap, { effect: 'pop' }, new Set([0]));

    // Advance 16ms (still inside 44ms swell tween)
    scene.tweens.update(16);
    assert.equal(boardView.correctReleaseCount, 0);

    // Trigger skill-rush respawning a new golden bubble into slot 0 during swell
    const respawnSnap = createEmptySnapshot();
    respawnSnap.slots[0] = { ...respawnSnap.slots[0], active: true, kind: 'golden', durationMs: 1500, elapsedMs: 0 };
    boardView.syncSlots(respawnSnap, { effect: 'skill-rush' }, null);

    // Advance 100ms past original swell duration
    scene.tweens.update(100);

    assert.ok(scene.floatingTexts.some((cfg) => cfg.text === '+35'), 'pop +score must float when interrupted by respawn');
    assert.equal(boardView.correctReleaseCount, 1, 'release must flush exactly once with no double-fire');
    assert.equal(v0.pendingPoints, 0, 'pendingPoints must be cleared to 0');
    assert.equal(v0.active, true, 'respawned golden bubble must remain active');
    assert.equal(v0.kind, 'golden', 'respawned golden bubble kind must not be overwritten');

    // clear() must drop any pending release without firing VFX or incrementing release count
    boardView.animateCorrectAt(0, true, 50, undefined);
    boardView.clear();
    assert.equal(boardView.correctReleaseCount, 1);
    assert.equal(scene.floatingTexts.filter((cfg) => cfg.text === '+50').length, 0);
  });
});

test('BoardView switches Jazz Lamb to urgent panic frame at >= 70% lifetime and clears back to idle when frozen', () => {
  const counters = { drawImage: 0, stroke: 0, arc: 0, clip: 0, fill: 0 };
  withPatchedGlobals({ document: createFakeDocument(counters) }, () => {
    const scene = createFakeSceneForBoard(false);
    const boardView = new BoardView(scene);
    const snapshot = createEmptySnapshot();
    snapshot.slots[0] = { ...snapshot.slots[0], active: true, kind: 'bubble', durationMs: 2000, elapsedMs: 200 };
    boardView.build(snapshot);

    const view = boardView.getView(0);
    assert.equal(view.visualState, 'idle');
    assert.equal(view.isUrgent, false);
    assert.equal(view.image.textureKey, 'target-sheep-idle');
    assert.equal(view.image.y, view.sillY);

    // Cross 70% expiry threshold -> switches to target-sheep-action F1 (urgent) and renders threshold cue
    const urgentSnap = createEmptySnapshot({ slots: snapshot.slots.map((s) => ({ ...s })) });
    urgentSnap.slots[0].elapsedMs = 1500;
    boardView.syncSlots(urgentSnap, { effect: 'none' }, null);
    assert.equal(view.isUrgent, true);
    assert.ok(view.urgencyRatio > 0);
    assert.equal(view.visualState, 'urgent');
    assert.equal(view.image.textureKey, 'target-sheep-action');
    assert.deepEqual(view.image.frame, { x: 224, y: 0, w: 224, h: 224 });

    const ctx = createFake2dContext(counters);
    counters.stroke = 0;
    boardView.drawBubbles(ctx, { get: (img) => img }, urgentSnap, 240);
    assert.ok(counters.stroke > 0, 'urgent slot must draw threshold urgency lip glow');

    // Activating freeze clears urgency and restores target-sheep-idle cleanly
    const frozenSnap = createEmptySnapshot({
      slots: urgentSnap.slots.map((s) => ({ ...s })),
      activeBuffs: { freezeMs: 3500, magnetMs: 0, rushMs: 0 },
    });
    boardView.syncSlots(frozenSnap, { effect: 'skill-freeze' }, null);
    assert.equal(view.isUrgent, false);
    assert.equal(view.urgencyRatio, 0);
    assert.equal(view.visualState, 'idle');
    assert.equal(view.image.textureKey, 'target-sheep-idle');

    counters.arc = 0;
    boardView.drawBubbles(ctx, { get: (img) => img }, frozenSnap, 360);
    assert.ok(counters.arc > 0, 'frozen active slot must render frost overlay sheen');
  });
});

test('BoardView keeps expiring and swelling skill props drawn inside trapdoor clip (no 0ms vanish)', () => {
  const counters = { drawImage: 0, clip: 0, fill: 0, stroke: 0 };
  withPatchedGlobals({ document: createFakeDocument(counters) }, () => {
    const scene = createFakeSceneForBoard(false);
    const boardView = new BoardView(scene);
    const snapshot = createEmptySnapshot();
    snapshot.slots[5] = { ...snapshot.slots[5], active: true, kind: 'skill-freeze', durationMs: 2000, elapsedMs: 100 };
    snapshot.slots[6] = { ...snapshot.slots[6], active: true, kind: 'skill-guard', durationMs: 2000, elapsedMs: 100 };
    snapshot.slots[7] = { ...snapshot.slots[7], active: true, kind: 'skill-magnet', durationMs: 2000, elapsedMs: 100 };
    boardView.build(snapshot);

    // Expire skill-freeze (5) and skill-guard (6)
    const expiredSnap = createEmptySnapshot({
      slots: snapshot.slots.map((s) => ({ ...s })),
      lastExpiredIndices: [5, 6],
    });
    expiredSnap.slots[5].active = false;
    expiredSnap.slots[5].kind = 'empty';
    expiredSnap.slots[6].active = false;
    expiredSnap.slots[6].kind = 'empty';
    boardView.syncSlots(expiredSnap, { effect: 'none' }, null);

    const freezeView = boardView.getView(5);
    const guardView = boardView.getView(6);
    assert.equal(freezeView.exiting, true);
    assert.equal(guardView.exiting, true);
    scene.tweens.update(16);
    scene.tweens.update(80);
    assert.ok(freezeView.image.y > freezeView.restY, 'exiting skill prop must sink downward');
    assert.equal(freezeView.iconSprite.visible, true);

    // Trigger tap swell on skill-magnet (7): iconSprite must stay visible during 52ms swell
    const magnetView = boardView.getView(7);
    boardView.animateCorrectAt(7, true, 20, undefined);
    assert.equal(magnetView.iconSprite.visible, true, 'skill icon must stay visible during tap swell');

    const ctx = createFake2dContext(counters);
    counters.drawImage = 0;
    counters.clip = 0;
    boardView.drawBubbles(ctx, { get: (img) => img }, expiredSnap, 200);
    // 24 vent holes + 2 exiting skills + 1 swelling skill = 27 drawImage calls
    assert.ok(counters.drawImage >= 27, `expected exiting & swelling skills to draw (got ${counters.drawImage} drawImage calls)`);
    assert.ok(counters.clip >= 3, `expected exiting & swelling skills to clip to arch (got ${counters.clip})`);

    // Finish swell + exit tweens -> all icons hide cleanly
    scene.tweens.update(16);
    scene.tweens.update(250);
    assert.equal(freezeView.exiting, false);
    assert.equal(freezeView.iconSprite.visible, false);
    assert.equal(guardView.exiting, false);
    assert.equal(magnetView.iconSprite.visible, false);
    assert.equal(magnetView.image.visible, false);
  });
});

test('GameScene pauses SpriteAnimator during skill-freeze while keeping tweens running', () => {
  const rafQueue = [];
  const doc = createFakeDocument();
  const win = createEventTarget();
  win.innerWidth = WIDTH;
  win.innerHeight = HEIGHT;
  win.devicePixelRatio = 1;
  win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

  withPatchedGlobals({
    document: doc,
    window: win,
    requestAnimationFrame: (cb) => { rafQueue.push(cb); return rafQueue.length; },
    cancelAnimationFrame: () => {},
  }, () => {
    const subscribers = new Set();
    const controller = {
      subscribe(fn) {
        subscribers.add(fn);
        return () => subscribers.delete(fn);
      },
      tick() {},
      select() {},
    };
    const emit = (effect, snapshot, effectIndex) => {
      for (const fn of subscribers) fn({ effect, snapshot, effectIndex });
    };

    const scene = new GameScene(controller, {
      container: doc.createElement('div'),
      images: createFakeImages(),
      audio: createFakeAudio(),
    });

    const startSnap = createEmptySnapshot();
    startSnap.slots[0] = { ...startSnap.slots[0], active: true, kind: 'bubble', durationMs: 2000, elapsedMs: 100 };
    emit('start', startSnap);

    const view0 = scene.boardView.getView(0);
    const clip = scene.animator.clips.get(view0.image);
    assert.ok(clip, 'active sheep must register an idle clip in SpriteAnimator');

    // Prime RAF lastFrameTime
    rafQueue.shift()?.(16);

    // Freeze active: animator must pause while tweens keep running
    const frozenSnap = createEmptySnapshot({
      slots: startSnap.slots.map((s) => ({ ...s })),
      activeBuffs: { freezeMs: 3500, magnetMs: 0, rushMs: 0 },
    });
    emit('skill-freeze', frozenSnap);

    const frozenClipIndex = clip.index;
    const frozenClipElapsed = clip.elapsed;
    const frozenFrame = { ...view0.image.frame };
    const tweenProbe = { value: 0 };
    scene.tweens.add({ targets: tweenProbe, value: 100, duration: 80 });

    rafQueue.shift()?.(116);
    rafQueue.shift()?.(216);
    assert.equal(tweenProbe.value, 100, 'tweens must continue running while frozen');
    assert.equal(clip.index, frozenClipIndex, 'SpriteAnimator clip index must stay paused while frozen');
    assert.equal(clip.elapsed, frozenClipElapsed, 'SpriteAnimator clip elapsed must stay paused while frozen');
    assert.deepEqual(view0.image.frame, frozenFrame, 'frozen sheep frame must not advance');

    // Unfreeze: SpriteAnimator resumes advancing frames
    const unfrozenSnap = createEmptySnapshot({
      slots: startSnap.slots.map((s) => ({ ...s })),
      activeBuffs: { freezeMs: 0, magnetMs: 0, rushMs: 0 },
    });
    emit('none', unfrozenSnap);
    rafQueue.shift()?.(316);
    rafQueue.shift()?.(416);
    assert.notEqual(clip.index, frozenClipIndex, 'SpriteAnimator must resume advancing frames after freeze ends');

    scene.destroy();
  });
});

test('BoardView keeps armor break bounce (>= 1.15x, <= 0.85x) anchored at sillY and swaps to armor-sheep-cracked without halo', () => {
  withPatchedGlobals({ document: createFakeDocument() }, () => {
    const scene = createFakeSceneForBoard(false);
    const boardView = new BoardView(scene);
    const snapshot = createEmptySnapshot();
    snapshot.slots[1] = { ...snapshot.slots[1], active: true, kind: 'armor', armor: 1, durationMs: 2200, elapsedMs: 300 };
    boardView.build(snapshot);

    const armorView = boardView.getView(1);
    assert.equal(armorView.elapsedMs, 300);
    assert.equal(armorView.halo, undefined);
    assert.equal(armorView.haloPulse, undefined);

    boardView.animateArmorBreakAt(1, 10);
    const crackedSnap = createEmptySnapshot();
    crackedSnap.slots[1] = { ...crackedSnap.slots[1], active: true, kind: 'armor', armor: 0, durationMs: 2200, elapsedMs: 0 };
    boardView.syncSlots(crackedSnap, { effect: 'armor-break' }, null);

    // Cracked sheet swap, bottom-sill anchor, and rubber-hose squash onto sillY
    assert.equal(armorView.image.textureKey, 'armor-sheep-cracked');
    assert.equal(armorView.image.y, armorView.sillY);
    assert.ok(armorView.image.anchorY > 0.9);
    assert.ok(armorView.image.scaleX / armorView.baseScale >= 1.15, `armor break scaleX must be >= 1.15x (got ${armorView.image.scaleX / armorView.baseScale})`);
    assert.ok(armorView.image.scaleY / armorView.baseScale <= 0.85, `armor break scaleY must be <= 0.85x (got ${armorView.image.scaleY / armorView.baseScale})`);

    // Springs back to rest scale cleanly anchored at sillY
    scene.tweens.update(16);
    scene.tweens.update(250);
    assert.ok(Math.abs(armorView.image.scaleX / armorView.baseScale - 1) < 0.01);
    assert.ok(Math.abs(armorView.image.scaleY / armorView.baseScale - 1) < 0.01);
    assert.equal(armorView.image.y, armorView.sillY);
  });
});

test('brand copy uses 爵士羊 without stale 爵士猫 references and sheet anchorY comes directly from SPRITE_MANIFEST', () => {
  const brandFiles = [
    resolve(ROOT, 'index.html'),
  ];
  for (const filePath of brandFiles) {
    const content = readFileSync(filePath, 'utf8');
    assert.equal(content.includes('爵士猫'), false, `${relative(ROOT, filePath)} must not contain stale 爵士猫 copy`);
    assert.equal(content.includes('爵士羊'), true, `${relative(ROOT, filePath)} must reference 爵士羊`);
  }
  const appUiContent = readFileSync(resolve(SRC_DIR, 'ui/AppUI.js'), 'utf8');
  assert.equal(appUiContent.includes('爵士猫'), false, 'src/ui/AppUI.js must not contain stale 爵士猫 copy');

  assert.equal(SPRITE_MANIFEST.sheets['target-sheep-idle'].anchorY, 0.9643);
  assert.equal(SPRITE_MANIFEST.sheets['target-sheep-action'].anchorY, 0.9286);
  assert.equal(getSheetAnchorY('target-sheep-idle'), SPRITE_MANIFEST.sheets['target-sheep-idle'].anchorY);
  assert.equal(getSheetAnchorY('target-sheep-action'), SPRITE_MANIFEST.sheets['target-sheep-action'].anchorY);
});

test('GameScene audio cues follow F-Major pentatonic combo rates, golden accent, and distinct bomb/empty/quota sounds', () => {
  const doc = createFakeDocument();
  const win = createEventTarget();
  win.innerWidth = WIDTH;
  win.innerHeight = HEIGHT;
  win.devicePixelRatio = 1;
  win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

  withPatchedGlobals({
    document: doc,
    window: win,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  }, () => {
    const subscribers = new Set();
    const controller = {
      subscribe(fn) {
        subscribers.add(fn);
        return () => subscribers.delete(fn);
      },
      tick() {},
      select() {},
    };
    const emit = (effect, snapshot, effectIndex) => {
      for (const fn of subscribers) fn({ effect, snapshot, effectIndex });
    };

    const audio = createFakeAudio();
    const scene = new GameScene(controller, {
      container: doc.createElement('div'),
      images: createFakeImages(),
      audio,
    });

    // 1. Pentatonic combo playback rates: F5 -> G5 -> A5 -> C6 -> D6, capping cleanly at D6
    const expectedRates = [1, 1, 1.1225, 1.1225, 1.2599, 1.2599, 1.4983, 1.4983, 1.6818, 1.6818];
    assert.deepEqual(Array.from(COMBO_PENTATONIC_RATES), expectedRates);
    const observedRates = [];
    for (let combo = 1; combo <= 12; combo += 1) {
      audio.events.length = 0;
      scene.playCorrectPopSfx(combo, 0, 0.4);
      const sfx = audio.events.find((e) => e.type === 'sfx');
      assert.ok(sfx && sfx.key.startsWith('correct-pop-'));
      observedRates.push(sfx.rate);
    }
    assert.deepEqual(observedRates.slice(0, expectedRates.length), expectedRates);
    assert.equal(observedRates[10], COMBO_PENTATONIC_RATES.at(-1));
    assert.equal(observedRates[11], COMBO_PENTATONIC_RATES.at(-1));

    // Prime slots with golden sheep on slots 3, 4, 5 and thorn on slot 6
    const startSnap = createEmptySnapshot();
    startSnap.slots[3] = { ...startSnap.slots[3], active: true, kind: 'golden', durationMs: 1400 };
    startSnap.slots[4] = { ...startSnap.slots[4], active: true, kind: 'golden', durationMs: 1400 };
    startSnap.slots[5] = { ...startSnap.slots[5], active: true, kind: 'golden', durationMs: 1400 };
    startSnap.slots[6] = { ...startSnap.slots[6], active: true, kind: 'thorn', durationMs: 1800 };
    emit('start', startSnap);

    // 2a. Normal pop on golden sheep fires gimmick-crit alongside correct-pop-*
    audio.events.length = 0;
    const afterGoldenPop = createEmptySnapshot({
      slots: startSnap.slots.map((s) => ({ ...s })),
      combo: 3,
      lastSelectedIndex: 3,
      lastClearedIndices: [3],
      lastScoreDelta: 36,
    });
    afterGoldenPop.slots[3].active = false;
    afterGoldenPop.slots[3].kind = 'empty';
    emit('pop', afterGoldenPop, 3);
    const goldenSfx = audio.events.filter((e) => e.type === 'sfx');
    assert.equal(goldenSfx.filter((e) => e.key.startsWith('correct-pop-')).length, 1);
    const goldenCrits = goldenSfx.filter((e) => e.key === 'gimmick-crit');
    assert.equal(goldenCrits.length, 1, 'golden pop must trigger gimmick-crit once');
    assert.equal(goldenCrits[0].volume, 0.24);
    assert.equal(goldenCrits[0].rate, 1.0);

    // 2b. Quick-pop on golden sheep must NOT double-fire gimmick-crit
    audio.events.length = 0;
    const afterGoldenQuick = createEmptySnapshot({
      slots: afterGoldenPop.slots.map((s) => ({ ...s })),
      combo: 4,
      lastQuickPop: true,
      lastSelectedIndex: 4,
      lastClearedIndices: [4],
      lastScoreDelta: 54,
    });
    afterGoldenQuick.slots[4].active = false;
    afterGoldenQuick.slots[4].kind = 'empty';
    emit('quick-pop', afterGoldenQuick, 4);
    assert.equal(
      audio.events.filter((e) => e.type === 'sfx' && e.key === 'gimmick-crit').length,
      1,
      'golden quick-pop must fire gimmick-crit once, not twice',
    );

    // 2c. Magnet chain on golden sheep must NOT double-fire gimmick-crit
    audio.events.length = 0;
    const afterGoldenMagnet = createEmptySnapshot({
      slots: afterGoldenQuick.slots.map((s) => ({ ...s })),
      combo: 5,
      lastMagnetChain: { fromIndex: 5, toIndex: 0 },
      lastSelectedIndex: 5,
      lastClearedIndices: [5, 0],
      lastScoreDelta: 45,
    });
    afterGoldenMagnet.slots[5].active = false;
    afterGoldenMagnet.slots[5].kind = 'empty';
    emit('pop', afterGoldenMagnet, 5);
    assert.equal(
      audio.events.filter((e) => e.type === 'sfx' && e.key === 'gimmick-crit').length,
      1,
      'golden pop with magnet chain must fire gimmick-crit once',
    );

    // 3. empty-miss -> wrong-wobble (0.24, zero shake); hurt -> bomb-boom (0.48);
    //    quota-miss -> monster-attack; game-over(thorn) -> bomb-boom (0.5); game-over(quota) -> monster-attack (0.44)
    audio.events.length = 0;
    scene.camera.reset();
    emit('empty-miss', { ...afterGoldenMagnet, combo: 0, lastSelectedIndex: 9 }, 9);
    const emptySfx = audio.events.filter((e) => e.type === 'sfx');
    assert.deepEqual(emptySfx.map((e) => [e.key, e.volume]), [['wrong-wobble', 0.24]]);
    assert.equal(scene.camera.shake.running, false);

    audio.events.length = 0;
    emit('hurt', { ...afterGoldenMagnet, hearts: 2, lastSelectedIndex: 6 }, 6);
    assert.deepEqual(
      audio.events.filter((e) => e.type === 'sfx').map((e) => [e.key, e.volume]),
      [['bomb-boom', 0.48]],
    );

    audio.events.length = 0;
    emit('quota-miss', { ...afterGoldenMagnet, hearts: 1, lastQuotaFailed: true });
    assert.deepEqual(
      audio.events.filter((e) => e.type === 'sfx').map((e) => [e.key, e.volume]),
      [['monster-attack', 0.42]],
    );

    audio.events.length = 0;
    emit('game-over', { ...afterGoldenMagnet, phase: 'gameover', hearts: 0, gameOverReason: 'thorn', lastSelectedIndex: 6 }, 6);
    assert.deepEqual(
      audio.events.filter((e) => e.type === 'sfx').map((e) => [e.key, e.volume]),
      [['bomb-boom', 0.5]],
    );

    audio.events.length = 0;
    emit('game-over', { ...afterGoldenMagnet, phase: 'gameover', hearts: 0, gameOverReason: 'quota' });
    assert.deepEqual(
      audio.events.filter((e) => e.type === 'sfx').map((e) => [e.key, e.volume]),
      [['monster-attack', 0.44]],
    );

    scene.destroy();
  });
});

test('AudioEngine routes SFX and BGM through a single DynamicsCompressorNode master bus with fade-in, and falls back to destination when absent', () => {
  // Case 1: Full Web Audio context with DynamicsCompressorNode and AudioParam scheduling
  const compressors = [];
  const gainConnections = [];
  const gainSchedules = [];
  const destination = { id: 'destination' };

  class CompressorAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 1.5;
      this.destination = destination;
    }

    createDynamicsCompressor() {
      const node = {
        threshold: { value: 0 },
        knee: { value: 0 },
        ratio: { value: 1 },
        attack: { value: 0 },
        release: { value: 0 },
        connectedTo: [],
        connect(target) {
          this.connectedTo.push(target);
        },
      };
      compressors.push(node);
      return node;
    }

    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        playbackRate: { value: 1 },
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
    }

    createGain() {
      const ops = [];
      gainSchedules.push(ops);
      return {
        gain: {
          value: 1,
          cancelScheduledValues(t) {
            ops.push(['cancel', t]);
          },
          setValueAtTime(v, t) {
            ops.push(['set', v, t]);
          },
          linearRampToValueAtTime(v, t) {
            ops.push(['ramp', v, t]);
          },
        },
        connect(target) {
          gainConnections.push(target);
        },
        disconnect() {},
      };
    }

    decodeAudioData(_copy, onSuccess) {
      onSuccess({ decoded: true });
    }
  }

  withPatchedGlobals({ AudioContext: CompressorAudioContext }, () => {
    const engine = new AudioEngine();
    engine.storeBuffer('tap', new ArrayBuffer(8));
    engine.storeBuffer('bgm', new ArrayBuffer(8));
    engine.prepare();

    engine.playSfx('tap', 0.5);
    engine.playSfx('tap', 0.3);
    engine.syncMusic(true, 0.4, true);

    assert.equal(compressors.length, 1, 'must lazily create exactly one shared master compressor');
    const bus = compressors[0];
    assert.equal(bus.threshold.value, -6);
    assert.equal(bus.knee.value, 12);
    assert.equal(bus.ratio.value, 6);
    assert.equal(bus.attack.value, 0.003);
    assert.equal(bus.release.value, 0.12);
    assert.deepEqual(bus.connectedTo, [destination]);
    assert.deepEqual(gainConnections, [bus, bus, bus], 'all SFX gain nodes and musicGain must connect to masterBus');

    const musicOps = gainSchedules[2];
    assert.deepEqual(musicOps, [
      ['cancel', 1.5],
      ['set', 0.0001, 1.5],
      ['ramp', 0.4, 1.535],
    ]);

    // unlock() and duplicate same-volume syncMusic() must preserve the active 35ms fade-in
    engine.unlock();
    engine.syncMusic(true, 0.4, true);
    assert.equal(musicOps.length, 3, 'unlock() and same-volume syncMusic() must not cancel the 35ms BGM fade-in');

    // Changing volume cancels the scheduled ramp and sets the new gain deterministically
    engine.syncMusic(true, 0.25, true);
    assert.equal(engine.musicGain.gain.value, 0.25);
    assert.equal(musicOps.length, 4);
    assert.deepEqual(musicOps.at(-1), ['cancel', 1.5]);
  });

  // Case 1b: Suspended startup -> deferred BGM decode -> first-tap unlock() preserves 35ms fade-in
  const suspendedOps = [];
  class SuspendedStartupContext {
    constructor() {
      this.state = 'suspended';
      this.currentTime = 0;
      this.destination = destination;
    }

    resume() {
      this.state = 'running';
      return Promise.resolve();
    }

    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        playbackRate: { value: 1 },
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
    }

    createGain() {
      return {
        gain: {
          value: 1,
          cancelScheduledValues(t) {
            suspendedOps.push(['cancel', t]);
          },
          setValueAtTime(v, t) {
            suspendedOps.push(['set', v, t]);
          },
          linearRampToValueAtTime(v, t) {
            suspendedOps.push(['ramp', v, t]);
          },
        },
        connect() {},
        disconnect() {},
      };
    }

    decodeAudioData(_copy, onSuccess) {
      onSuccess({ decoded: true });
    }
  }

  withPatchedGlobals({ AudioContext: SuspendedStartupContext }, () => {
    const engine = new AudioEngine();
    engine.prepare();
    engine.syncMusic(true, 0.4, true);
    engine.storeBuffer('bgm', new ArrayBuffer(8));
    engine.unlock();
    assert.deepEqual(suspendedOps, [
      ['cancel', 0],
      ['set', 0.0001, 0],
      ['ramp', 0.4, 0.035],
    ], 'first-tap unlock() must not wipe out the pending 35ms fade-in');
  });

  // Case 2: Minimal AudioContext without createDynamicsCompressor or AudioParam scheduling
  const fallbackConnections = [];
  const fallbackDest = { id: 'fallback-destination' };

  class MinimalAudioContext {
    constructor() {
      this.state = 'running';
      this.destination = fallbackDest;
    }

    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        playbackRate: { value: 1 },
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
    }

    createGain() {
      return {
        gain: { value: 1 },
        connect(target) {
          fallbackConnections.push(target);
        },
        disconnect() {},
      };
    }

    decodeAudioData(_copy, onSuccess) {
      onSuccess({ decoded: true });
    }
  }

  withPatchedGlobals({ AudioContext: MinimalAudioContext }, () => {
    const engine = new AudioEngine();
    engine.storeBuffer('tap', new ArrayBuffer(8));
    engine.storeBuffer('bgm', new ArrayBuffer(8));
    engine.prepare();

    engine.playSfx('tap', 0.5);
    engine.syncMusic(true, 0.4, true);

    assert.deepEqual(fallbackConnections, [fallbackDest, fallbackDest]);
    assert.equal(engine.musicGain.gain.value, 0.4);
  });
});

test('GameScene armor-break with lastMagnetChain spawns ChainArcView, plays gimmick-crit, and keeps chained slot animating', () => {
  const doc = createFakeDocument();
  const win = createEventTarget();
  win.innerWidth = WIDTH;
  win.innerHeight = HEIGHT;
  win.devicePixelRatio = 1;
  win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

  withPatchedGlobals({
    document: doc,
    window: win,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  }, () => {
    const subscribers = new Set();
    const controller = {
      subscribe(fn) {
        subscribers.add(fn);
        return () => subscribers.delete(fn);
      },
      tick() {},
      select() {},
    };
    const emit = (effect, snapshot, effectIndex) => {
      for (const fn of subscribers) fn({ effect, snapshot, effectIndex });
    };

    const audio = createFakeAudio();
    const scene = new GameScene(controller, {
      container: doc.createElement('div'),
      images: createFakeImages(),
      audio,
    });

    const startSnap = createEmptySnapshot();
    startSnap.slots[1] = { ...startSnap.slots[1], active: true, kind: 'armor', armor: 1, durationMs: 2200 };
    startSnap.slots[2] = { ...startSnap.slots[2], active: true, kind: 'bubble', durationMs: 2000 };
    emit('start', startSnap);

    audio.events.length = 0;
    scene.transientEffects.clear();

    const afterArmorMagnet = createEmptySnapshot({
      slots: startSnap.slots.map((s) => ({ ...s })),
      combo: 4,
      activeBuffs: { freezeMs: 0, magnetMs: 3200, rushMs: 0 },
      lastSelectedIndex: 1,
      lastClearedIndices: [2],
      lastMagnetChain: { fromIndex: 1, toIndex: 2 },
      lastScoreDelta: 28,
    });
    afterArmorMagnet.slots[1].armor = 0;
    afterArmorMagnet.slots[2].active = false;
    afterArmorMagnet.slots[2].kind = 'empty';

    emit('armor-break', afterArmorMagnet, 1);

    assert.ok(
      [...scene.transientEffects].some((fx) => fx instanceof ChainArcView),
      'armor-break with lastMagnetChain must spawn ChainArcView',
    );
    const critEvent = audio.events.find((e) => e.type === 'sfx' && e.key === 'gimmick-crit');
    assert.ok(critEvent, 'armor-break with lastMagnetChain must play gimmick-crit');
    assert.equal(critEvent.volume, 0.28);
    assert.equal(critEvent.rate, 1.18);

    const chainedView = scene.boardView.getView(2);
    assert.equal(chainedView.visualState, 'swelling', 'chained slot must stay in swell pop animation instead of clearSlotImmediately');
    assert.equal(chainedView.image.visible, true);
    assert.ok(typeof chainedView.pendingRelease === 'function');

    scene.destroy();
  });
});

test('TextureAtlas.prewarm caches all 6 skill icons at SKILL_ICON_SIZE_RATIO so BoardView.syncSkillIcon hits cache with zero misses', () => {
  const counters = { drawImage: 0 };
  withPatchedGlobals({ document: createFakeDocument(counters) }, () => {
    assert.equal(SKILL_ICON_SIZE_RATIO, 0.78);
    assert.equal(Object.keys(SKILL_ICON_KEYS).length, 6);
    assert.equal(SKILL_ICON_KEYS['skill-cannon'], 'skill-cannon');
    const scene = createFakeSceneForBoard(false);
    scene.atlas.prewarm();

    const expectedSize = Math.round((BOARD_PLAY_WIDTH / 4) * 0.86 * SKILL_ICON_SIZE_RATIO);
    for (const key of Object.values(SKILL_ICON_KEYS)) {
      assert.ok(
        scene.atlas.scaled.has(`${key}:${expectedSize}x${expectedSize}`),
        `prewarm must cache ${key} at ${expectedSize}x${expectedSize}`,
      );
    }

    const boardView = new BoardView(scene);
    const snap = createEmptySnapshot();
    Object.keys(SKILL_ICON_KEYS).forEach((skillKind, idx) => {
      snap.slots[idx] = { ...snap.slots[idx], active: true, kind: skillKind, durationMs: 2000 };
    });

    const cachedKeysBefore = scene.atlas.scaled.size;
    const drawImageBefore = counters.drawImage;
    boardView.build(snap);
    assert.equal(scene.atlas.scaled.size, cachedKeysBefore, 'BoardView.syncSkillIcon must hit prewarmed skill icon cache');
    assert.equal(counters.drawImage, drawImageBefore, 'zero extra drawImage calls on prewarmed skill icon spawn');
  });
});

test('drawBoardBuffFrame renders one dominant border (freeze > rush > cannon > magnet > sprint), tangerine-brass cannon, rose-gold magnet, and shield halo at x - 13', () => {
  function recordFrame(state) {
    const strokes = [];
    const gradientStops = [];
    const roundedMoves = [];
    const ctx = {
      ...createFake2dContext(),
      moveTo(x, y) {
        roundedMoves.push([x, y]);
      },
      createLinearGradient() {
        return {
          addColorStop(offset, color) {
            gradientStops.push([offset, color]);
          },
        };
      },
      stroke() {
        strokes.push({ style: this.strokeStyle, lineWidth: this.lineWidth });
      },
    };
    drawBoardBuffFrame(ctx, {
      width: WIDTH,
      boardCenterY: BOARD_CENTER_Y,
      boardFrameWidth: BOARD_FRAME_WIDTH,
      boardFrameHeight: BOARD_FRAME_HEIGHT,
      timeMs: 300,
      reducedMotion: true,
      ...state,
    });
    return { strokes, gradientStops, roundedMoves };
  }

  const baseX = (WIDTH - BOARD_FRAME_WIDTH) / 2 + 24;
  const baseY = BOARD_CENTER_Y - BOARD_FRAME_HEIGHT / 2 + 24;

  // All 5 active + shield -> ONLY shield halo (at x - 13) + Freeze border
  const allActive = recordFrame({ freezeMs: 2000, rushMs: 2000, cannonMs: 2000, magnetMs: 2000, isFinalSprint: true, shields: 1 });
  const shieldOnly = recordFrame({ shields: 1 });
  const freezeOnly = recordFrame({ freezeMs: 2000 });
  assert.equal(
    allActive.strokes.length,
    shieldOnly.strokes.length + freezeOnly.strokes.length,
    'overlapping buffs must draw only the dominant freeze border plus outer shield halo',
  );
  // Shield halo roundedRectPath starts at moveTo(x - 13 + (radius + 11), y - 13)
  assert.deepEqual(shieldOnly.roundedMoves[0], [baseX - 13 + 59, baseY - 13]);

  // Rush + Cannon + Magnet + Sprint -> ONLY Rush border
  const rushOverCannon = recordFrame({ rushMs: 2000, cannonMs: 2000, magnetMs: 2000, isFinalSprint: true });
  const rushOnly = recordFrame({ rushMs: 2000 });
  assert.equal(rushOverCannon.strokes.length, rushOnly.strokes.length, 'rush must suppress cannon, magnet, and sprint borders');

  // Cannon + Magnet + Sprint -> ONLY Cannon Art Deco crimson-to-gold pyrotechnic border
  const cannonOverMagnet = recordFrame({ cannonMs: 2000, magnetMs: 2000, isFinalSprint: true });
  const cannonOnly = recordFrame({ cannonMs: 2000 });
  assert.equal(cannonOverMagnet.strokes.length, cannonOnly.strokes.length, 'cannon must suppress magnet and sprint borders');
  const cannonStops = cannonOnly.gradientStops.map(([, c]) => c);
  assert.ok(cannonStops.includes('#e6392e') && cannonStops.includes('#ff7a29') && cannonStops.includes('#ffe07d'));

  // Magnet + Sprint -> ONLY Magnet Art Deco rose-gold border (no hsla rainbow)
  const magnetOverSprint = recordFrame({ magnetMs: 2000, isFinalSprint: true });
  const magnetOnly = recordFrame({ magnetMs: 2000 });
  assert.equal(magnetOverSprint.strokes.length, magnetOnly.strokes.length, 'magnet must suppress sprint border');
  const stopColors = magnetOnly.gradientStops.map(([, c]) => c);
  assert.ok(stopColors.includes('#e04f8a') && stopColors.includes('#ff6fa5') && stopColors.includes('#f4c048'));
  assert.equal(stopColors.some((c) => String(c).includes('hsla')), false, 'magnet border must not use legacy rainbow hsla');

  // Sprint alone -> Sprint shimmer border
  const sprintOnly = recordFrame({ isFinalSprint: true });
  assert.equal(sprintOnly.strokes.length, 1);
});

test('GameScene handles skill-cannon trigger and CannonBlastView on pop & armor-break with 3x3 bomb detonation', () => {
  const doc = createFakeDocument();
  const win = createEventTarget();
  win.innerWidth = WIDTH;
  win.innerHeight = HEIGHT;
  win.devicePixelRatio = 1;
  win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

  withPatchedGlobals({
    document: doc,
    window: win,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  }, () => {
    const subscribers = new Set();
    const controller = {
      subscribe(fn) {
        subscribers.add(fn);
        return () => subscribers.delete(fn);
      },
      tick() {},
      select() {},
    };
    const emit = (effect, snapshot, effectIndex) => {
      for (const fn of subscribers) fn({ effect, snapshot, effectIndex });
    };

    const audio = createFakeAudio();
    const scene = new GameScene(controller, {
      container: doc.createElement('div'),
      images: createFakeImages(),
      audio,
    });

    const startSnap = createEmptySnapshot();
    startSnap.slots[5] = { ...startSnap.slots[5], active: true, kind: 'bubble', durationMs: 2000 };
    startSnap.slots[6] = { ...startSnap.slots[6], active: true, kind: 'thorn', durationMs: 2000 };
    startSnap.slots[7] = { ...startSnap.slots[7], active: true, kind: 'bubble', durationMs: 2000 };
    startSnap.slots[9] = { ...startSnap.slots[9], active: true, kind: 'armor', armor: 1, durationMs: 2200 };
    startSnap.slots[10] = { ...startSnap.slots[10], active: true, kind: 'golden', durationMs: 1800 };
    startSnap.slots[11] = { ...startSnap.slots[11], active: true, kind: 'skill-cannon', durationMs: 2000 };
    emit('start', startSnap);

    // 1. Triggering skill-cannon plays item-cannon SFX and emits burst rings without duplicate combatText
    audio.events.length = 0;
    const afterCannonTrigger = createEmptySnapshot({
      slots: startSnap.slots.map((s) => ({ ...s })),
      activeBuffs: { freezeMs: 0, magnetMs: 0, rushMs: 0, cannonMs: 3500 },
      lastSelectedIndex: 11,
      lastClearedIndices: [11],
      lastScoreDelta: 25,
      lastSkillTriggered: { id: 'skill-cannon', name: '舞台礼炮', icon: 'sprites/skill-cannon', row: 2, col: 3, affectedIndices: [], clearedIndices: [] },
    });
    afterCannonTrigger.slots[11].active = false;
    afterCannonTrigger.slots[11].kind = 'empty';
    emit('skill-cannon', afterCannonTrigger, 11);
    assert.ok(audio.events.some((e) => e.type === 'sfx' && e.key === 'item-cannon' && e.volume === 0.46));
    assert.equal(scene.getFeedbackState().combatText.visible, false);

    // 2. Pop during cannon with 3x3 bomb detonation spawns CannonBlastView, plays item-cannon + bomb-boom, shakes, hides thorn, and shows 殉爆！
    audio.events.length = 0;
    scene.transientEffects.clear();
    scene.camera.reset();
    const afterCannonPop = createEmptySnapshot({
      slots: afterCannonTrigger.slots.map((s) => ({ ...s })),
      combo: 5,
      activeBuffs: { freezeMs: 0, magnetMs: 0, rushMs: 0, cannonMs: 3200 },
      lastSelectedIndex: 5,
      lastClearedIndices: [5, 7, 6, 10],
      lastCannonBlast: {
        originIndex: 5,
        crossIndices: [7],
        detonatedThornIndices: [6],
        chainIndices: [10],
      },
      lastScoreDelta: 88,
    });
    for (const idx of [5, 6, 7, 10]) {
      afterCannonPop.slots[idx].active = false;
      afterCannonPop.slots[idx].kind = 'empty';
    }
    emit('pop', afterCannonPop, 5);

    const blastView = [...scene.transientEffects].find((fx) => fx instanceof CannonBlastView);
    assert.ok(blastView, 'pop with lastCannonBlast must spawn CannonBlastView');
    const drawCounters = { stroke: 0, fill: 0 };
    blastView.progress = 0.5;
    drawCannonBlast(createFake2dContext(drawCounters), blastView);
    assert.ok(drawCounters.stroke >= 4, 'drawCannonBlast must render layered ink + pyrotechnic beams');
    assert.ok(audio.events.some((e) => e.type === 'sfx' && e.key === 'item-cannon' && e.volume === 0.30));
    assert.ok(audio.events.some((e) => e.type === 'sfx' && e.key === 'bomb-boom' && e.volume === 0.30));
    assert.equal(scene.camera.shake.running, true, '3x3 bomb detonation must trigger light camera shake');
    assert.equal(scene.getFeedbackState().combatText.message, '殉爆！');
    assert.equal(scene.boardView.getView(6).image.visible, false, 'detonated thorn must hide cleanly');
    assert.equal(scene.boardView.getView(7).visualState, 'swelling', 'cross target must animate pop');
    assert.equal(scene.boardView.getView(10).visualState, 'swelling', '3x3 chain target must animate pop');

    // 3. Armor-break during cannon with bomb detonation also spawns CannonBlastView and shows 殉爆！
    const armorStart = createEmptySnapshot();
    armorStart.slots[9] = { ...armorStart.slots[9], active: true, kind: 'armor', armor: 1, durationMs: 2200 };
    armorStart.slots[13] = { ...armorStart.slots[13], active: true, kind: 'thorn', durationMs: 2000 };
    armorStart.slots[14] = { ...armorStart.slots[14], active: true, kind: 'bubble', durationMs: 2000 };
    emit('start', armorStart);

    audio.events.length = 0;
    scene.transientEffects.clear();
    scene.camera.reset();
    const afterArmorCannon = createEmptySnapshot({
      slots: armorStart.slots.map((s) => ({ ...s })),
      combo: 3,
      activeBuffs: { freezeMs: 0, magnetMs: 0, rushMs: 0, cannonMs: 2800 },
      lastSelectedIndex: 9,
      lastClearedIndices: [13, 14],
      lastCannonBlast: {
        originIndex: 9,
        crossIndices: [],
        detonatedThornIndices: [13],
        chainIndices: [14],
      },
      lastScoreDelta: 64,
    });
    afterArmorCannon.slots[9].armor = 0;
    afterArmorCannon.slots[13].active = false;
    afterArmorCannon.slots[13].kind = 'empty';
    afterArmorCannon.slots[14].active = false;
    afterArmorCannon.slots[14].kind = 'empty';
    emit('armor-break', afterArmorCannon, 9);

    assert.ok([...scene.transientEffects].some((fx) => fx instanceof CannonBlastView), 'armor-break with lastCannonBlast must spawn CannonBlastView');
    assert.ok(audio.events.some((e) => e.type === 'sfx' && e.key === 'item-cannon' && e.volume === 0.30));
    assert.ok(audio.events.some((e) => e.type === 'sfx' && e.key === 'bomb-boom' && e.volume === 0.30));
    assert.equal(scene.getFeedbackState().combatText.message, '殉爆！');
    assert.equal(scene.boardView.getView(13).image.visible, false);
    assert.equal(scene.boardView.getView(14).visualState, 'swelling');

    scene.destroy();
  });
});

test('cinemaFilter resolves presets, quantizes 14fps film ticks, freezes under reduced motion, and renders with zero drawImage calls', () => {
  assert.equal(DEFAULT_CINEMA_PRESET, 'standard');
  assert.equal(FILM_FRAME_MS, 72);
  assert.deepEqual(Object.keys(CINEMA_PRESETS), ['off', 'subtle', 'standard', 'heavy']);

  const defaultPreset = resolveCinemaPreset('');
  assert.equal(defaultPreset.id, 'standard');
  assert.equal(defaultPreset.enabled, true);
  assert.equal(resolveCinemaPreset('?seed=123&film=heavy').id, 'heavy');
  assert.equal(resolveCinemaPreset('?film=subtle').id, 'subtle');
  assert.equal(resolveCinemaPreset('?film=off').enabled, false);
  assert.equal(resolveCinemaPreset('?film=unknown').id, 'standard');

  assert.equal(getFilmTick(0, false), 0);
  assert.equal(getFilmTick(71, false), 0);
  assert.equal(getFilmTick(72, false), 1);
  assert.equal(getFilmTick(1440, true), 0, 'reducedMotion must freeze film tick at 0');

  // Node environment without canvas toDataURL/createImageData returns null cleanly
  assert.equal(createFilmGrainDataUrl(160), null);

  const attrs = {};
  const cssVars = {};
  const fakeShell = {
    setAttribute(k, v) { attrs[k] = v; },
    style: { setProperty(k, v) { cssVars[k] = v; } },
  };
  const applied = applyCinemaPresetToShell(fakeShell, 'heavy');
  assert.equal(applied.id, 'heavy');
  assert.equal(attrs['data-cinema-preset'], 'heavy');
  assert.equal(cssVars['--cinema-grain-opacity'], String(CINEMA_PRESETS.heavy.grainOpacity));
  assert.equal(cssVars['--cinema-grain-url'], 'none');

  const counters = { drawImage: 0, fill: 0, stroke: 0 };
  const ctx = createFake2dContext(counters);
  drawSlotContactShadow(ctx, { restX: 200, restY: 400, sillY: 450, diameter: 112, slotSize: 126, image: { alpha: 1 } });
  drawStageOpticalPass(ctx, WIDTH, HEIGHT, {
    preset: defaultPreset,
    snapshot: createEmptySnapshot({ activeBuffs: { freezeMs: 0, magnetMs: 0, rushMs: 2500, cannonMs: 0 } }),
    visualTimeMs: 420,
    reducedMotion: false,
  });
  drawCelluloidArtifacts(ctx, WIDTH, HEIGHT, 420, false, defaultPreset, { strength: 0.85 });
  assert.equal(counters.drawImage, 0, 'cinema optical and artifact passes must add zero drawImage calls');
  assert.ok(counters.fill > 0, 'optical/artifact passes must render spotlight/dust/vignette fills');

  const rmCounters = { drawImage: 0, stroke: 0 };
  drawCelluloidArtifacts(createFake2dContext(rmCounters), WIDTH, HEIGHT, 420, true, defaultPreset, { strength: 1 });
  assert.equal(rmCounters.stroke, 0, 'reducedMotion must suppress animated scratches and micro-hairs');
});

test('Stage Cannon VFX overhaul: activation salvo, compact slot pops, clamped 3x3 detonation, tiered game feel, composite reset, and reducedMotion guard', () => {
  const doc = createFakeDocument();
  const win = createEventTarget();
  win.innerWidth = WIDTH;
  win.innerHeight = HEIGHT;
  win.devicePixelRatio = 1;
  win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

  withPatchedGlobals({
    document: doc,
    window: win,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  }, () => {
    const subscribers = new Set();
    const controller = {
      subscribe(fn) {
        subscribers.add(fn);
        return () => subscribers.delete(fn);
      },
      tick() {},
      select() {},
    };
    const emit = (effect, snapshot, effectIndex) => {
      for (const fn of subscribers) fn({ effect, snapshot, effectIndex });
    };

    const audio = createFakeAudio();
    const scene = new GameScene(controller, {
      container: doc.createElement('div'),
      images: createFakeImages(),
      audio,
    });

    const startSnap = createEmptySnapshot();
    startSnap.slots[0] = { ...startSnap.slots[0], active: true, kind: 'thorn', durationMs: 2000 };
    startSnap.slots[5] = { ...startSnap.slots[5], active: true, kind: 'bubble', durationMs: 2000 };
    startSnap.slots[7] = { ...startSnap.slots[7], active: true, kind: 'bubble', durationMs: 2000 };
    startSnap.slots[10] = { ...startSnap.slots[10], active: true, kind: 'golden', durationMs: 1800 };
    startSnap.slots[11] = { ...startSnap.slots[11], active: true, kind: 'skill-cannon', durationMs: 2000 };
    emit('start', startSnap);

    // 1. animateCannonBurst spawns CannonActivationView and draws cleanly
    scene.transientEffects.clear();
    scene.boardView.animateCannonBurst();
    const activationView = [...scene.transientEffects].find((fx) => fx instanceof CannonActivationView);
    assert.ok(activationView, 'animateCannonBurst must spawn CannonActivationView');
    const actCounters = { stroke: 0, fill: 0 };
    const actCtx = createFake2dContext(actCounters);
    activationView.progress = 0.35;
    drawCannonActivation(actCtx, activationView);
    assert.ok(actCounters.stroke >= 6 && actCounters.fill >= 4, 'drawCannonActivation must draw sunburst, cross rays, and corner confetti cannons');
    assert.equal(actCtx.globalCompositeOperation, 'source-over', 'drawCannonActivation must reset globalCompositeOperation');

    // 2. Regular cross blast (no bomb detonation): CannonBlastView + micro shake & hitstop + CannonSlotPopView (not ComicBurstView) on cross target
    scene.transientEffects.clear();
    scene.camera.reset();
    scene.hitstop.reset();
    const regularCrossSnap = createEmptySnapshot({
      slots: startSnap.slots.map((s) => ({ ...s })),
      combo: 4,
      activeBuffs: { freezeMs: 0, magnetMs: 0, rushMs: 0, cannonMs: 3200 },
      lastSelectedIndex: 5,
      lastClearedIndices: [5, 7],
      lastCannonBlast: {
        originIndex: 5,
        crossIndices: [7],
        detonatedThornIndices: [],
        chainIndices: [],
      },
      lastScoreDelta: 42,
    });
    regularCrossSnap.slots[5].active = false;
    regularCrossSnap.slots[5].kind = 'empty';
    regularCrossSnap.slots[7].active = false;
    regularCrossSnap.slots[7].kind = 'empty';
    emit('pop', regularCrossSnap, 5);

    assert.ok([...scene.transientEffects].some((fx) => fx instanceof CannonBlastView), 'regular cross blast must spawn CannonBlastView');
    assert.equal(scene.camera.shake.running, true, 'regular cross blast must trigger micro camera shake');
    assert.equal(scene.camera.shake.duration, 45);
    assert.equal(scene.camera.shake.intensity, 0.0012);
    assert.equal(scene.hitstop.isActive(), true, 'regular cross blast must trigger micro hitstop');

    const crossTargetView = scene.boardView.getView(7);
    assert.equal(crossTargetView.visualState, 'swelling');
    assert.equal(typeof crossTargetView.pendingRelease, 'function');
    scene.transientEffects.clear();
    crossTargetView.pendingRelease();
    const slotPop = [...scene.transientEffects].find((fx) => fx instanceof CannonSlotPopView);
    assert.ok(slotPop, 'cannon cross target must release CannonSlotPopView');
    assert.equal(
      [...scene.transientEffects].some((fx) => fx instanceof ComicBurstView),
      false,
      'cannon cross target must not spawn giant ComicBurstView foam balls',
    );

    // 3. 3x3 bomb detonation at corner slot 0 (row 0, col 0): clamped 3x3 bounds inside 4x6 play area + stronger shake & hitstop
    const detStart = createEmptySnapshot();
    detStart.slots[0] = { ...detStart.slots[0], active: true, kind: 'thorn', durationMs: 2000 };
    detStart.slots[1] = { ...detStart.slots[1], active: true, kind: 'bubble', durationMs: 2000 };
    detStart.slots[4] = { ...detStart.slots[4], active: true, kind: 'bubble', durationMs: 2000 };
    emit('start', detStart);

    scene.transientEffects.clear();
    scene.camera.reset();
    scene.hitstop.reset();
    const detSnap = createEmptySnapshot({
      slots: detStart.slots.map((s) => ({ ...s })),
      combo: 6,
      activeBuffs: { freezeMs: 0, magnetMs: 0, rushMs: 0, cannonMs: 3000 },
      lastSelectedIndex: 4,
      lastClearedIndices: [4, 0, 1],
      lastCannonBlast: {
        originIndex: 4,
        crossIndices: [],
        detonatedThornIndices: [0],
        chainIndices: [1],
      },
      lastScoreDelta: 96,
    });
    for (const idx of [0, 1, 4]) {
      detSnap.slots[idx].active = false;
      detSnap.slots[idx].kind = 'empty';
    }
    emit('pop', detSnap, 4);

    const detView = [...scene.transientEffects].find((fx) => fx instanceof CannonDetonationView);
    assert.ok(detView, '3x3 bomb detonation must spawn CannonDetonationView');
    const playLeft = WIDTH / 2 - BOARD_PLAY_WIDTH / 2;
    const playTop = BOARD_CENTER_Y - BOARD_PLAY_HEIGHT / 2;
    assert.ok(detView.bounds.x >= playLeft - 1);
    assert.ok(detView.bounds.y >= playTop - 1);
    assert.ok(detView.bounds.x + detView.bounds.w <= playLeft + BOARD_PLAY_WIDTH + 1);
    assert.ok(detView.bounds.y + detView.bounds.h <= playTop + BOARD_PLAY_HEIGHT + 1);
    assert.ok(detView.bounds.w > 0 && detView.bounds.w <= 2 * 132 + 1, 'corner 3x3 detonation clamps to 2 columns wide');
    assert.ok(detView.bounds.h > 0 && detView.bounds.h <= 2 * 132 + 1, 'corner 3x3 detonation clamps to 2 rows tall');
    assert.equal(scene.camera.shake.running, true);
    assert.equal(scene.camera.shake.duration, 85);
    assert.equal(scene.camera.shake.intensity, 0.0024);
    assert.equal(scene.hitstop.isActive(), true);

    // 4. All new draw functions leave ctx.globalCompositeOperation === 'source-over'
    const compositeCtx = createFake2dContext({ stroke: 0, fill: 0 });
    const blastSample = new CannonBlastView(300, 700, 100, 600, 400, 1100);
    for (const p of [0.1, 0.35, 0.5, 0.78]) {
      blastSample.progress = p;
      drawCannonBlast(compositeCtx, blastSample);
      assert.equal(compositeCtx.globalCompositeOperation, 'source-over', `drawCannonBlast(p=${p}) must reset composite op`);
    }
    for (const p of [0.06, 0.45, 0.9]) {
      detView.progress = p;
      drawCannonDetonation(compositeCtx, detView);
      assert.equal(compositeCtx.globalCompositeOperation, 'source-over', `drawCannonDetonation(p=${p}) must reset composite op`);
    }
    activationView.progress = 0.5;
    drawCannonActivation(compositeCtx, activationView);
    assert.equal(compositeCtx.globalCompositeOperation, 'source-over');
    slotPop.progress = 0.4;
    drawCannonSlotPop(compositeCtx, slotPop);
    assert.equal(compositeCtx.globalCompositeOperation, 'source-over');
    drawBoardBuffFrame(compositeCtx, {
      cannonMs: 3000,
      width: WIDTH,
      boardCenterY: BOARD_CENTER_Y,
      boardFrameWidth: BOARD_FRAME_WIDTH,
      boardFrameHeight: BOARD_FRAME_HEIGHT,
      timeMs: 360,
      reducedMotion: false,
    });
    assert.equal(compositeCtx.globalCompositeOperation, 'source-over');

    // 5. reducedMotion: true spawns no transient cannon views, no shake, no hitstop
    scene.reducedMotion = true;
    scene.transientEffects.clear();
    scene.camera.reset();
    scene.hitstop.reset();
    emit('start', detStart);
    scene.transientEffects.clear();
    scene.boardView.animateCannonBurst();
    assert.equal(scene.transientEffects.size, 0, 'reducedMotion must not spawn CannonActivationView');

    emit('pop', detSnap, 4);
    const cannonTransients = [...scene.transientEffects].filter(
      (fx) => fx instanceof CannonBlastView
        || fx instanceof CannonDetonationView
        || fx instanceof CannonActivationView
        || fx instanceof CannonSlotPopView,
    );
    assert.equal(cannonTransients.length, 0, 'reducedMotion must not spawn transient cannon VFX views');
    assert.equal(scene.camera.shake.running, false, 'reducedMotion must not shake camera');
    assert.equal(scene.hitstop.isActive(), false, 'reducedMotion must not trigger hitstop');

    scene.destroy();
  });
});

test('All-Skills VFX overhaul: freeze shatter, magnet dipole & spark pops, vortex encore beacons, guard/block modes, composite reset, and reducedMotion guard', () => {
  const doc = createFakeDocument();
  const win = createEventTarget();
  win.innerWidth = WIDTH;
  win.innerHeight = HEIGHT;
  win.devicePixelRatio = 1;
  win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

  withPatchedGlobals({
    document: doc,
    window: win,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  }, () => {
    const subscribers = new Set();
    const controller = {
      subscribe(fn) {
        subscribers.add(fn);
        return () => subscribers.delete(fn);
      },
      tick() {},
      select() {},
    };
    const emit = (effect, snapshot, effectIndex) => {
      for (const fn of subscribers) fn({ effect, snapshot, effectIndex });
    };

    const audio = createFakeAudio();
    const scene = new GameScene(controller, {
      container: doc.createElement('div'),
      images: createFakeImages(),
      audio,
    });

    const startSnap = createEmptySnapshot();
    startSnap.slots[1] = { ...startSnap.slots[1], active: true, kind: 'bubble', durationMs: 2000 };
    startSnap.slots[3] = { ...startSnap.slots[3], active: true, kind: 'golden', durationMs: 1800 };
    startSnap.slots[4] = { ...startSnap.slots[4], active: true, kind: 'thorn', durationMs: 2000 };
    startSnap.slots[5] = { ...startSnap.slots[5], active: true, kind: 'skill-freeze', durationMs: 2000 };
    startSnap.slots[6] = { ...startSnap.slots[6], active: true, kind: 'skill-vortex', durationMs: 2000 };
    startSnap.slots[7] = { ...startSnap.slots[7], active: true, kind: 'skill-magnet', durationMs: 2000 };
    startSnap.slots[8] = { ...startSnap.slots[8], active: true, kind: 'skill-rush', durationMs: 2000 };
    startSnap.slots[9] = { ...startSnap.slots[9], active: true, kind: 'skill-guard', durationMs: 2000 };
    emit('start', startSnap);

    // 1. animateMagnetBurst spawns MagnetActivationView, and animateMagnetArc releases SlotSparkPopView (not ComicBurstView)
    scene.transientEffects.clear();
    scene.boardView.animateMagnetBurst();
    const magAct = [...scene.transientEffects].find((fx) => fx instanceof MagnetActivationView);
    assert.ok(magAct, 'animateMagnetBurst must spawn MagnetActivationView');

    scene.transientEffects.clear();
    scene.boardView.animateMagnetArc(1, 3);
    assert.ok([...scene.transientEffects].some((fx) => fx instanceof ChainArcView), 'animateMagnetArc must spawn ChainArcView');
    const chainedView = scene.boardView.getView(3);
    assert.equal(typeof chainedView.pendingRelease, 'function');
    scene.transientEffects.clear();
    chainedView.pendingRelease();
    const magSpark = [...scene.transientEffects].find((fx) => fx instanceof SlotSparkPopView);
    assert.ok(magSpark && magSpark.themeKey === 'magnet-spark', 'animateMagnetArc target must release magnet-spark SlotSparkPopView');
    assert.equal(
      [...scene.transientEffects].some((fx) => fx instanceof ComicBurstView),
      false,
      'animateMagnetArc target must not spawn ComicBurstView',
    );

    // 2. animateFreezeBurst([4]) spawns FrostBurstView and 'frost-shatter' SlotSparkPopView for cleared thorn slot
    scene.transientEffects.clear();
    scene.boardView.animateFreezeBurst([4]);
    const frostView = [...scene.transientEffects].find((fx) => fx instanceof FrostBurstView);
    const frostShatter = [...scene.transientEffects].find((fx) => fx instanceof SlotSparkPopView && fx.themeKey === 'frost-shatter');
    assert.ok(frostView, 'animateFreezeBurst must spawn FrostBurstView');
    assert.ok(frostShatter, 'animateFreezeBurst([4]) must spawn frost-shatter SlotSparkPopView for cleared thorn slot');
    assert.equal(scene.boardView.getView(4).kind, 'thorn', 'animateFreezeBurst must not fabricate or overwrite thorn slot state');

    // 3. animateVortex with encoreIndices spawns EncoreBeaconView and releases SlotSparkPopView for devoured targets without touching thorn slots
    emit('start', startSnap);
    scene.transientEffects.clear();
    scene.boardView.animateVortex([1, 4], [1], [10, 11]);
    const beacons = [...scene.transientEffects].filter((fx) => fx instanceof EncoreBeaconView);
    assert.equal(beacons.length, 2, 'animateVortex must spawn EncoreBeaconView for each encore target');
    assert.equal(scene.boardView.getView(4).kind, 'thorn', 'vortex must not touch purged thorn slot sprite state');
    const devouredView = scene.boardView.getView(1);
    assert.equal(typeof devouredView.pendingRelease, 'function');
    scene.transientEffects.clear();
    devouredView.pendingRelease();
    const vortexSpark = [...scene.transientEffects].find((fx) => fx instanceof SlotSparkPopView && fx.themeKey === 'vortex-spark');
    assert.ok(vortexSpark, 'devoured vortex target must release vortex-spark SlotSparkPopView');
    assert.equal([...scene.transientEffects].some((fx) => fx instanceof ComicBurstView), false);

    // 4. animateGuardBurst ('heal' | 'shield' | 'overflow') and animateShieldBlock ('block') set ShieldRippleView.mode and draw cleanly
    const guardCtx = createFake2dContext({ stroke: 0, fill: 0 });
    for (const outcome of ['heal', 'shield', 'overflow']) {
      scene.transientEffects.clear();
      scene.boardView.animateGuardBurst(9, outcome);
      const ripple = [...scene.transientEffects].find((fx) => fx instanceof ShieldRippleView);
      assert.ok(ripple, `animateGuardBurst(${outcome}) must spawn ShieldRippleView`);
      assert.equal(ripple.mode, outcome);
      ripple.progress = 0.45;
      drawShieldRipple(guardCtx, ripple);
      assert.equal(guardCtx.globalCompositeOperation, 'source-over', `drawShieldRipple(${outcome}) must reset composite op`);
    }

    scene.transientEffects.clear();
    scene.boardView.animateShieldBlock(4);
    const blockRipple = [...scene.transientEffects].find((fx) => fx instanceof ShieldRippleView);
    assert.ok(blockRipple, 'animateShieldBlock must spawn ShieldRippleView');
    assert.equal(blockRipple.mode, 'block');
    blockRipple.progress = 0.4;
    drawShieldRipple(guardCtx, blockRipple);
    assert.equal(guardCtx.globalCompositeOperation, 'source-over', 'drawShieldRipple(block) must reset composite op');

    // 5. All upgraded draw functions + drawBoardBuffFrame leave ctx.globalCompositeOperation === 'source-over'
    const compositeCtx = createFake2dContext({ stroke: 0, fill: 0, lineTo: 0 });

    const frostSample = new FrostBurstView(WIDTH / 2, BOARD_CENTER_Y, 320);
    frostSample.progress = 0.4;
    drawFrostBurst(compositeCtx, frostSample);
    assert.equal(compositeCtx.globalCompositeOperation, 'source-over', 'drawFrostBurst must reset composite op');

    const vortexSample = new VortexSpiralView(WIDTH / 2, BOARD_CENTER_Y, 260);
    vortexSample.scale = 1;
    vortexSample.rotation = 0.8;
    drawVortexSpiral(compositeCtx, vortexSample);
    assert.equal(compositeCtx.globalCompositeOperation, 'source-over', 'drawVortexSpiral must reset composite op');

    for (const mode of ['lightning', 'suction']) {
      const arcSample = new ChainArcView(180, 500, 480, 820, 33, { mode });
      arcSample.progress = 0.8;
      drawChainArc(compositeCtx, arcSample);
      assert.equal(compositeCtx.globalCompositeOperation, 'source-over', `drawChainArc(${mode}) must reset composite op`);
    }

    const spotSample = new SpotlightBeamView(WIDTH / 2, BOARD_CENTER_Y, BOARD_FRAME_WIDTH, BOARD_FRAME_HEIGHT, { mode: 'spotlight' });
    spotSample.progress = 0.35;
    drawSpotlightBeam(compositeCtx, spotSample);
    assert.equal(compositeCtx.globalCompositeOperation, 'source-over', 'drawSpotlightBeam(spotlight) must reset composite op');

    magAct.progress = 0.35;
    drawMagnetActivation(compositeCtx, magAct);
    assert.equal(compositeCtx.globalCompositeOperation, 'source-over', 'drawMagnetActivation must reset composite op');

    const beaconSample = new EncoreBeaconView(300, 600, 62);
    beaconSample.progress = 0.4;
    drawEncoreBeacon(compositeCtx, beaconSample);
    assert.equal(compositeCtx.globalCompositeOperation, 'source-over', 'drawEncoreBeacon must reset composite op');

    for (const themeKey of ['cannon-spark', 'frost-shatter', 'vortex-spark', 'magnet-spark', 'guard-spark']) {
      const popSample = new SlotSparkPopView(300, 600, 58, themeKey);
      popSample.progress = 0.4;
      drawSlotSparkPop(compositeCtx, popSample);
      assert.equal(compositeCtx.globalCompositeOperation, 'source-over', `drawSlotSparkPop(${themeKey}) must reset composite op`);
    }

    for (const buffState of [
      { freezeMs: 3000 },
      { rushMs: 3000 },
      { magnetMs: 3000 },
      { shields: 1 },
      { shields: 1, freezeMs: 3000 },
    ]) {
      drawBoardBuffFrame(compositeCtx, {
        width: WIDTH,
        boardCenterY: BOARD_CENTER_Y,
        boardFrameWidth: BOARD_FRAME_WIDTH,
        boardFrameHeight: BOARD_FRAME_HEIGHT,
        timeMs: 360,
        reducedMotion: false,
        ...buffState,
      });
      assert.equal(compositeCtx.globalCompositeOperation, 'source-over', 'drawBoardBuffFrame must reset composite op');
    }

    // 6. reducedMotion: true spawns none of the new transient views, no shake, no hitstop
    scene.reducedMotion = true;
    emit('start', startSnap);
    scene.transientEffects.clear();
    scene.camera.reset();
    scene.hitstop.reset();

    emit('skill-freeze', {
      ...startSnap,
      activeBuffs: { freezeMs: 5000, magnetMs: 0, rushMs: 0, cannonMs: 0 },
      lastSelectedIndex: 5,
      lastSkillTriggered: { id: 'skill-freeze', clearedIndices: [4] },
    }, 5);
    emit('skill-vortex', {
      ...startSnap,
      lastSelectedIndex: 6,
      lastSkillTriggered: { id: 'skill-vortex', affectedIndices: [1, 4], devouredGoodIndices: [1], encoreIndices: [10, 11] },
    }, 6);
    emit('skill-magnet', {
      ...startSnap,
      activeBuffs: { freezeMs: 0, magnetMs: 6500, rushMs: 0, cannonMs: 0 },
      lastSelectedIndex: 7,
      lastSkillTriggered: { id: 'skill-magnet' },
    }, 7);
    emit('skill-rush', {
      ...startSnap,
      activeBuffs: { freezeMs: 0, magnetMs: 0, rushMs: 6500, cannonMs: 0 },
      lastSelectedIndex: 8,
      lastSkillTriggered: { id: 'skill-rush' },
    }, 8);
    emit('skill-guard', {
      ...startSnap,
      shields: 1,
      lastGuardOutcome: 'shield',
      lastSelectedIndex: 9,
    }, 9);
    emit('shield-block', {
      ...startSnap,
      shields: 0,
      lastShieldBlocked: 'thorn',
      lastSelectedIndex: 4,
    }, 4);

    const newVfxTransients = [...scene.transientEffects].filter(
      (fx) => fx instanceof MagnetActivationView
        || fx instanceof EncoreBeaconView
        || fx instanceof SlotSparkPopView
        || fx instanceof FrostBurstView
        || fx instanceof SpotlightBeamView
        || fx instanceof ShieldRippleView
        || fx instanceof VortexSpiralView
        || fx instanceof ChainArcView,
    );
    assert.equal(newVfxTransients.length, 0, 'reducedMotion must not spawn any new skill VFX transient views');
    assert.equal(scene.camera.shake.running, false, 'reducedMotion must not trigger camera shake');
    assert.equal(scene.hitstop.isActive(), false, 'reducedMotion must not trigger hitstop');

    scene.destroy();
  });
});

test('AudioEngine.setMusicMood 切换寒霜/号角/冲刺变速与滤波，Buff 最后 2s 边框与炸弹探头红闪正常恢复上下文', () => {
  const ops = [];
  class MoodAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 1;
      this.destination = { name: 'dest' };
    }
    resume() { return Promise.resolve(); }
    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        playbackRate: {
          value: 1,
          cancelScheduledValues() {},
          setValueAtTime(v) { ops.push(['rate-set', v]); },
          linearRampToValueAtTime(v) { ops.push(['rate-ramp', v]); },
        },
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
    }
    createGain() {
      return { gain: { value: 1 }, connect() {}, disconnect() {} };
    }
    createBiquadFilter() {
      return {
        type: 'lowpass',
        Q: { value: 1 },
        frequency: {
          value: 20000,
          cancelScheduledValues() {},
          setValueAtTime(v) { ops.push(['freq-set', v]); },
          linearRampToValueAtTime(v) { ops.push(['freq-ramp', v]); },
        },
        connect() {},
        disconnect() {},
      };
    }
    decodeAudioData(_c, ok) { ok({ decoded: true }); }
  }

  withPatchedGlobals({ AudioContext: MoodAudioContext }, () => {
    const engine = new AudioEngine();
    engine.prepare();
    engine.storeBuffer('bgm', new ArrayBuffer(8));
    engine.syncMusic(true, 0.4, true);

    engine.setMusicMood('freeze');
    assert.ok(ops.some(([k, v]) => k === 'rate-ramp' && v === MUSIC_MOOD_PRESETS.freeze.rate));
    assert.ok(ops.some(([k, v]) => k === 'freq-ramp' && v === MUSIC_MOOD_PRESETS.freeze.filterHz));

    engine.setMusicMood('rush-sprint');
    assert.ok(ops.some(([k, v]) => k === 'rate-ramp' && v === MUSIC_MOOD_PRESETS['rush-sprint'].rate));
  });

  const ctx = createFake2dContext();
  ctx.globalAlpha = 1;
  drawBoardBuffFrame(ctx, {
    freezeMs: 0,
    cannonMs: 0,
    magnetMs: 0,
    rushMs: 1200,
    shields: 0,
    isFinalSprint: false,
    width: WIDTH,
    boardCenterY: BOARD_CENTER_Y,
    boardFrameWidth: BOARD_FRAME_WIDTH,
    boardFrameHeight: BOARD_FRAME_HEIGHT,
    timeMs: 320,
    reducedMotion: false,
  });
  assert.equal(ctx.globalAlpha, 1, 'drawBoardBuffFrame ending warning must restore globalAlpha');

  drawThornArmingSill(ctx, { index: 2, restX: 300, restY: 500, diameter: 110, slotSize: 124 }, 0.5, 160, false);
  assert.equal(ctx.globalAlpha, 1, 'drawThornArmingSill must restore globalAlpha');
});

test('回归：GameScene 延迟满蓄齐发（effect=none）仍播放音效并生成火花；AudioEngine 恢复/切 mood 取消旧滤波调度', () => {
  const rafQueue = [];
  const doc = createFakeDocument();
  const win = createEventTarget();
  win.innerWidth = WIDTH;
  win.innerHeight = HEIGHT;
  win.devicePixelRatio = 1;
  win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

  withPatchedGlobals({
    document: doc,
    window: win,
    requestAnimationFrame: (cb) => { rafQueue.push(cb); return rafQueue.length; },
    cancelAnimationFrame: () => {},
  }, () => {
    const subscribers = new Set();
    const controller = {
      subscribe(fn) {
        subscribers.add(fn);
        return () => subscribers.delete(fn);
      },
      tick() {},
      select() {},
    };
    const emit = (effect, snapshot) => {
      for (const fn of subscribers) fn({ effect, snapshot });
    };

    const audio = createFakeAudio();
    const scene = new GameScene(controller, {
      container: doc.createElement('div'),
      images: createFakeImages(),
      audio,
    });
    emit('start', createEmptySnapshot());

    const burstSnap = createEmptySnapshot({
      lastSkillBurst: { count: 2, indices: [3, 8] },
    });
    burstSnap.slots[3] = { ...burstSnap.slots[3], active: true, kind: 'skill-freeze', durationMs: 2000 };
    burstSnap.slots[8] = { ...burstSnap.slots[8], active: true, kind: 'skill-rush', durationMs: 2000 };
    emit('none', burstSnap);

    assert.ok(scene.recentSfx.includes('gimmick-crit'), 'deferred burst with effect=none must play gimmick-crit SFX');
    const sparkCount = [...scene.transientEffects].filter((fx) => fx instanceof SlotSparkPopView).length;
    assert.equal(sparkCount, 2, 'deferred burst must spawn one SlotSparkPopView per spawned skill slot');
    scene.destroy();
  });

  const ops = [];
  class AutomationAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 2;
      this.destination = { name: 'dest' };
    }
    resume() { return Promise.resolve(); }
    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        playbackRate: {
          value: 1,
          cancelAndHoldAtTime(t) { ops.push(['rate-hold', t]); },
          cancelScheduledValues(t) { ops.push(['rate-cancel', t]); },
          setValueAtTime(v) { ops.push(['rate-set', v]); },
          linearRampToValueAtTime(v) { ops.push(['rate-ramp', v]); },
        },
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
    }
    createGain() {
      return { gain: { value: 1 }, connect() {}, disconnect() {} };
    }
    createBiquadFilter() {
      return {
        type: 'lowpass',
        Q: { value: 1 },
        frequency: {
          value: 20000,
          cancelAndHoldAtTime(t) { ops.push(['freq-hold', t]); },
          cancelScheduledValues(t) { ops.push(['freq-cancel', t]); },
          setValueAtTime(v) { ops.push(['freq-set', v]); },
          linearRampToValueAtTime(v) { ops.push(['freq-ramp', v]); },
        },
        connect() {},
        disconnect() {},
      };
    }
    decodeAudioData(_c, ok) { ok({ decoded: true }); }
  }

  withPatchedGlobals({ AudioContext: AutomationAudioContext }, () => {
    const engine = new AudioEngine();
    engine.prepare();
    engine.storeBuffer('bgm', new ArrayBuffer(8));
    engine.syncMusic(true, 0.4, true);

    engine.setMusicMood('freeze');
    assert.ok(ops.some(([k]) => k === 'rate-hold'), 'setMusicMood must call cancelAndHoldAtTime when available');
    assert.ok(ops.some(([k]) => k === 'freq-hold'), 'setMusicMood must call cancelAndHoldAtTime on filter frequency');

    ops.length = 0;
    engine.stopMusic();
    engine.syncMusic(true, 0.4, true);
    assert.ok(ops.some(([k]) => k === 'freq-cancel'), 'flushMusic must cancel pending filter automation before resetting frequency');
  });
});

test('AudioEngine defers BGM start until async AudioContext.resume() resolves to running', async () => {
  let resolveResume = null;
  let musicStarts = 0;
  class AsyncSuspendAudioContext {
    constructor() {
      this.state = 'suspended';
      this.currentTime = 0;
      this.destination = {};
    }

    resume() {
      return new Promise((resolve) => {
        resolveResume = () => {
          this.state = 'running';
          resolve();
        };
      });
    }

    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        playbackRate: { value: 1 },
        connect() {},
        disconnect() {},
        start() {
          if (this.loop) musicStarts += 1;
        },
        stop() {},
      };
    }

    createGain() {
      return { gain: { value: 1 }, connect() {}, disconnect() {} };
    }

    decodeAudioData(_copy, onSuccess) {
      onSuccess({ decoded: true });
    }
  }

  await withPatchedGlobals({ AudioContext: AsyncSuspendAudioContext }, async () => {
    const engine = new AudioEngine();
    engine.prepare();
    engine.storeBuffer('bgm', new ArrayBuffer(8));
    engine.syncMusic(true, 0.4, true);

    assert.equal(musicStarts, 0, 'must not start BGM before async resume resolves');
    assert.equal(typeof resolveResume, 'function');

    resolveResume();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(musicStarts, 1, 'must start BGM once async resume resolves to running');
  });
});
