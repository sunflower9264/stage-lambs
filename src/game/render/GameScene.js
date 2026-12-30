import { DEFAULT_MUSIC_VOLUME } from '../audio/AudioEngine.js';
import { BoardInput } from './BoardInput.js';
import { BoardView } from './BoardView.js';
import {
  drawCelluloidArtifacts, drawStageOpticalPass, getFilmTick, resolveCinemaPreset,
} from './cinemaFilter.js';
import {
  CameraEffects, DropletEmitter, FrameClock, MicroHitstop, SpriteAnimator,
  TintedImageCache, TimerScheduler, TweenManager, createDropletCanvas,
  createMicroBubbleCanvas,
} from './effects.js';
import {
  CANNON_DROPLET_TINTS, FONT_FAMILY, GOLDEN_DROPLET_TINTS, HEIGHT,
  POP_DROPLET_TINTS, TextureAtlas, WIDTH,
} from './renderCatalog.js';
import {
  CircleView, SlotSparkPopView, Sprite, TextSprite, drawCircle,
  drawEffectLayer, drawSprite,
} from './views.js';

const MAX_RECENT_SFX = 12;
export const COMBO_PENTATONIC_RATES = Object.freeze(
  [0, 0, 2, 2, 4, 4, 7, 7, 9, 9].map((semitones) => Number(Math.pow(2, semitones / 12).toFixed(4))),
);
const AMBIENT_REST = [
  [38, 330, 5, 0xf6cf78],
  [682, 410, 4, 0xffe4a1],
  [44, 1170, 4.5, 0xf6cf78],
  [676, 1130, 5.5, 0xffe4a1],
];

function collectCannonAndMagnetIndices(snapshot, out) {
  const blast = snapshot.lastCannonBlast;
  if (blast) {
    for (const idx of blast.crossIndices ?? []) out.add(idx);
    for (const idx of blast.chainIndices ?? []) out.add(idx);
    for (const idx of blast.detonatedThornIndices ?? []) out.add(idx);
  }
  if (Number.isInteger(snapshot.lastMagnetChain?.toIndex)) {
    out.add(snapshot.lastMagnetChain.toIndex);
  }
}

function resolveClearedIndices(snapshot, update) {
  const { effect, effectIndex } = update;
  if (effect === 'pop' || effect === 'quick-pop') {
    const out = new Set();
    if (Number.isInteger(effectIndex)) out.add(effectIndex);
    else if (Number.isInteger(snapshot.lastSelectedIndex)) out.add(snapshot.lastSelectedIndex);
    collectCannonAndMagnetIndices(snapshot, out);
    return Array.from(out);
  }
  if (effect === 'armor-break') {
    const out = new Set();
    collectCannonAndMagnetIndices(snapshot, out);
    return Array.from(out);
  }
  if (effect === 'skill-vortex') {
    const out = new Set();
    if (Number.isInteger(snapshot.lastSelectedIndex)) out.add(snapshot.lastSelectedIndex);
    if (Number.isInteger(effectIndex)) out.add(effectIndex);
    for (const idx of snapshot.lastSkillTriggered?.devouredGoodIndices ?? []) out.add(idx);
    return Array.from(out);
  }
  if (effect === 'skill-freeze' || effect === 'skill-magnet' || effect === 'skill-rush' || effect === 'skill-guard' || effect === 'skill-cannon') {
    const out = new Set();
    if (Number.isInteger(snapshot.lastSelectedIndex)) out.add(snapshot.lastSelectedIndex);
    if (Number.isInteger(effectIndex)) out.add(effectIndex);
    return Array.from(out);
  }
  if (effect === 'shield-block') {
    if (snapshot.lastShieldBlocked === 'thorn') {
      if (Number.isInteger(snapshot.lastSelectedIndex)) return [snapshot.lastSelectedIndex];
      if (Number.isInteger(effectIndex)) return [effectIndex];
    }
    return [];
  }
  if (effect === 'hurt' || (effect === 'game-over' && snapshot.gameOverReason === 'thorn')) {
    if (Number.isInteger(snapshot.lastSelectedIndex)) return [snapshot.lastSelectedIndex];
    if (Number.isInteger(effectIndex)) return [effectIndex];
  }
  return [];
}

export class GameScene {
  constructor(controller, { container, images, audio, cinemaPreset }) {
    this.controller = controller;
    this.container = container;
    this.audio = audio;
    this.cinemaPreset = cinemaPreset || resolveCinemaPreset();

    this.atlas = new TextureAtlas(images);
    this.tweens = new TweenManager();
    this.animator = new SpriteAnimator();
    this.timers = new TimerScheduler();
    this.dropletEmitter = new DropletEmitter();
    this.tintCache = new TintedImageCache();
    this.camera = new CameraEffects(WIDTH, HEIGHT);
    this.frameClock = new FrameClock();
    this.hitstop = new MicroHitstop();

    this.reducedMotion = false;
    this.transientEffects = new Set();
    this.latestSnapshot = undefined;
    this.manualTime = false;
    this.combatText = undefined;
    this.lastCombatText = { message: '', y: 0 };
    this.recentSfx = [];
    this.audioKey = '';
    this.ambientBubbles = [];
    this.needsRender = true;
    this.lastFrameTime = null;
    this.rafId = null;
    this.visualTimeMs = 0;
    this.lastFilmTick = -1;
    this.cinemaImpact = { strength: 0, durationMs: 160 };

    this.bindReducedMotion(true);
    this.initializeScene();
    this.unsubscribe = this.controller.subscribe((update) => {
      this.latestSnapshot = update.snapshot;
      this.sync(update);
    });
    this.startLoop();
  }

  bindReducedMotion(attach) {
    if (attach) {
      if (typeof window.matchMedia !== 'function') return;
      const query = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = Boolean(query.matches);
      this.reducedMotionQuery = query;
      this.handleReducedMotionChange = (event) => {
        this.reducedMotion = Boolean(event.matches);
        this.applyReducedMotion();
        this.needsRender = true;
      };
      if (typeof query.addEventListener === 'function') {
        query.addEventListener('change', this.handleReducedMotionChange);
      } else if (typeof query.addListener === 'function') {
        query.addListener(this.handleReducedMotionChange);
      }
      return;
    }
    const query = this.reducedMotionQuery;
    if (!query || !this.handleReducedMotionChange) return;
    if (typeof query.removeEventListener === 'function') {
      query.removeEventListener('change', this.handleReducedMotionChange);
    } else if (typeof query.removeListener === 'function') {
      query.removeListener(this.handleReducedMotionChange);
    }
  }

  applyReducedMotion() {
    if (this.reducedMotion) {
      this.stopAmbientBubbles();
      this.animator.clear();
      this.clearTransientEffects();
      this.dropletEmitter.killAll();
      this.camera.reset();
      this.hitstop.reset();
      this.cinemaImpact.strength = 0;
    } else if (this.latestSnapshot?.phase === 'playing') {
      this.startAmbientBubbles();
    }
    this.boardView.applyReducedMotion(this.reducedMotion);
  }

  initializeScene() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.canvas.setAttribute('aria-label', '戏羊羊游戏区：点击冒出的目标，躲开炸弹羊，点击奇物释放绝招');
    this.canvas.setAttribute('role', 'img');
    this.container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.handleResize = () => this.fitCanvas();
    window.addEventListener('resize', this.handleResize);
    window.visualViewport?.addEventListener?.('resize', this.handleResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.handleResize);
      this.resizeObserver.observe(this.container);
    }
    this.lastContainerWidth = 0;
    this.lastContainerHeight = 0;
    this.lastDpr = 0;
    this.fitCanvas();

    this.background = new Sprite(
      'stage-bg',
      this.atlas.getCoverTexture('stage-bg', WIDTH, HEIGHT),
      WIDTH,
      HEIGHT,
      0,
    ).setPosition(WIDTH / 2, HEIGHT / 2).setDisplaySize(WIDTH, HEIGHT);
    for (const [x, y, radius, color] of AMBIENT_REST) {
      this.ambientBubbles.push(new CircleView(x, y, radius, color, 0.18, 2).setStrokeStyle(2, 0xffffff, 0.45));
    }
    this.dropletCanvas = createDropletCanvas();
    this.microBubbleCanvas = createMicroBubbleCanvas();
    this.atlas.prewarm();

    this.boardView = new BoardView(this);
    this.boardInput = new BoardInput({
      canvas: this.canvas,
      boardView: this.boardView,
      getSnapshot: () => this.latestSnapshot,
      onSelect: (index, tapVolume) => {
        this.playSfx('tap', tapVolume);
        this.controller.select(index);
      },
    });
    this.boardInput.bind();
  }

  fitCanvas() {
    const rect = this.container.getBoundingClientRect();
    const containerWidth = rect.width > 0 ? rect.width : window.innerWidth || WIDTH;
    const containerHeight = rect.height > 0 ? rect.height : window.innerHeight || HEIGHT;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (
      containerWidth === this.lastContainerWidth
      && containerHeight === this.lastContainerHeight
      && dpr === this.lastDpr
    ) {
      return;
    }
    this.lastContainerWidth = containerWidth;
    this.lastContainerHeight = containerHeight;
    this.lastDpr = dpr;
    const scale = Math.min(containerWidth / WIDTH, containerHeight / HEIGHT);
    const displayWidth = WIDTH * scale;
    const displayHeight = HEIGHT * scale;
    const backingWidth = Math.max(1, Math.min(WIDTH, Math.round(displayWidth * dpr)));
    const backingHeight = Math.max(1, Math.round((backingWidth * HEIGHT) / WIDTH));
    if (this.canvas.width !== backingWidth || this.canvas.height !== backingHeight) {
      this.canvas.width = backingWidth;
      this.canvas.height = backingHeight;
    }
    Object.assign(this.canvas.style, {
      position: 'absolute',
      left: `${(containerWidth - displayWidth) / 2}px`,
      top: `${(containerHeight - displayHeight) / 2}px`,
      width: `${displayWidth}px`,
      height: `${displayHeight}px`,
    });
    this.needsRender = true;
  }

  startLoop() {
    this.lastFrameTime = null;
    const frame = (time) => {
      this.rafId = requestAnimationFrame(frame);
      const cw = this.container.clientWidth;
      const ch = this.container.clientHeight;
      if (
        (cw > 0 && cw !== Math.round(this.lastContainerWidth))
        || (ch > 0 && ch !== Math.round(this.lastContainerHeight))
      ) {
        this.fitCanvas();
      }
      const rawDelta = this.lastFrameTime === null ? 0 : Math.max(0, time - this.lastFrameTime);
      this.lastFrameTime = time;
      const phase = this.latestSnapshot?.phase;
      if (phase !== 'playing') {
        this.frameClock.resetAccumulated();
      } else {
        const ruleDelta = this.frameClock.step(rawDelta);
        if (!this.manualTime && ruleDelta > 0) this.controller.tick(Math.min(ruleDelta, 100));
      }
      if (phase !== 'idle') {
        const delta = Math.min(rawDelta, 100);
        if (delta > 0) {
          const isFrozen = (this.latestSnapshot?.activeBuffs?.freezeMs ?? 0) > 0;
          const visualDelta = this.reducedMotion ? delta : this.hitstop.consume(delta);
          const hadMotion = this.tweens.tweens.length > 0
            || (!isFrozen && this.animator.clips.size > 0)
            || (isFrozen && !this.reducedMotion)
            || this.dropletEmitter.particles.length > 0
            || this.camera.shake.running
            || this.hitstop.isActive();
          if (visualDelta > 0) {
            this.tweens.update(visualDelta);
            if (!isFrozen) {
              this.animator.update(visualDelta);
            }
            this.dropletEmitter.update(visualDelta);
          }
          const timerFired = this.timers.update(delta);
          this.camera.update(delta);
          const impactActive = this.cinemaImpact.strength > 0.01;
          if (this.cinemaImpact.strength > 0) {
            const impactDuration = this.cinemaImpact.durationMs || 160;
            this.cinemaImpact.strength = Math.max(0, this.cinemaImpact.strength - delta / impactDuration);
          }
          if (!this.reducedMotion && phase === 'playing') {
            this.visualTimeMs = (this.visualTimeMs + delta) % 60000;
          }
          const filmTick = getFilmTick(this.visualTimeMs, this.reducedMotion);
          let filmTickAdvanced = false;
          if (!this.reducedMotion && phase === 'playing' && this.cinemaPreset?.enabled && filmTick !== this.lastFilmTick) {
            this.lastFilmTick = filmTick;
            filmTickAdvanced = true;
          }
          if (hadMotion || timerFired || filmTickAdvanced || impactActive || this.cinemaImpact.strength > 0.01) {
            this.needsRender = true;
          }
        }
      }
      if (this.needsRender) {
        this.render();
        this.needsRender = false;
      }
    };
    this.rafId = requestAnimationFrame(frame);
  }

  setManualTime(value) {
    this.manualTime = value;
  }

  getFeedbackState() {
    const activeFloatingTexts = [];
    for (const effect of this.transientEffects) {
      if (effect instanceof TextSprite && effect.active && effect.visible && effect.text) {
        activeFloatingTexts.push(effect.text);
      }
    }
    return {
      transientEffects: this.transientEffects.size,
      activeDroplets: this.dropletEmitter.getAliveParticleCount(),
      phase: this.boardView.feedbackPhase,
      correctReleaseCount: this.boardView.correctReleaseCount,
      wrongWobbleCount: this.boardView.wrongWobbleCount,
      performance: { fpsTarget: 120, fpsLimit: 120 },
      combatText: {
        visible: Boolean(this.combatText?.active),
        message: this.lastCombatText.message,
        anchorY: Math.round(this.lastCombatText.y),
      },
      activeFloatingTexts,
      audio: { recentSfx: this.recentSfx },
      transformedBubbles: this.boardView.getTransformedDebugState(),
    };
  }

  sync(update) {
    const { snapshot } = update;
    this.needsRender = true;
    if (snapshot.phase === 'idle') {
      this.resetRuntime(false);
      this.boardView.setVisible(true);
      if (`${snapshot.rows}x${snapshot.cols}` !== this.boardView.currentBoardKey) {
        this.boardView.build(snapshot);
      }
      this.boardView.syncSlots(snapshot, update, null);
      this.syncAudio();
      return;
    }
    if (update.effect === 'start') {
      this.resetRuntime(true);
      this.startAmbientBubbles();
    } else if (snapshot.phase === 'gameover') {
      this.stopAmbientBubbles();
    }

    this.boardView.setVisible(true);
    if (`${snapshot.rows}x${snapshot.cols}` !== this.boardView.currentBoardKey) {
      this.boardView.build(snapshot);
    }

    const cleared = resolveClearedIndices(snapshot, update);
    const clearedSet = cleared.length > 0 ? new Set(cleared) : null;
    this.handleEffect(update, cleared);
    this.boardView.syncSlots(snapshot, update, clearedSet);
    this.syncAudio();
  }

  resetRuntime(resetSession) {
    this.animator.clear();
    this.boardView.clear();
    this.clearTransientEffects();
    this.dropletEmitter.killAll();
    this.timers.clear();
    this.hitstop.reset();
    this.cinemaImpact.strength = 0;
    this.stopAmbientBubbles();
    this.boardView.feedbackPhase = 'idle';
    if (!resetSession) return;
    this.boardView.resetMetrics();
    this.recentSfx = [];
    this.tweens.killTweensOf(this.boardView.board);
    this.boardView.board.setScale(this.boardView.boardBaseScaleX, this.boardView.boardBaseScaleY);
    this.camera.reset();
    this.lastCombatText = { message: '', y: 0 };
  }

  handleEffect(update, cleared) {
    const { effect, snapshot } = update;
    if (effect === 'start') return;

    if (effect !== 'none') {
      this.handlePrimaryEffect(update, cleared);
    }

    if (snapshot.lastSkillBurst?.indices?.length > 0) {
      this.handleSkillChargeBurst(snapshot.lastSkillBurst);
    }

    if (snapshot.lastWaveCleared) {
      this.handleWaveClearedOverlay(snapshot);
    }
  }

  handleSkillChargeBurst(burst) {
    this.playSfx('gimmick-crit', 0.26, 1.12);
    if (this.reducedMotion) return;
    for (const idx of burst.indices ?? []) {
      const view = Number.isInteger(idx) ? this.boardView.getView(idx) : null;
      if (!view) continue;
      const fx = new SlotSparkPopView(view.restX, view.restY, view.diameter * 0.54, 'cannon-spark', 32);
      this.transientEffects.add(fx);
      this.tweens.add({
        targets: fx,
        progress: 1,
        duration: 360,
        ease: 'Cubic.Out',
        onComplete: () => this.destroyTransient(fx),
      });
    }
  }

  triggerCinemaImpact(strength = 1) {
    if (this.reducedMotion || !this.cinemaPreset?.enabled) return;
    this.cinemaImpact.strength = Math.max(this.cinemaImpact.strength, Math.min(1, Math.max(0, strength)));
    this.needsRender = true;
  }

  handleWaveClearedOverlay(snapshot) {
    this.playSfx('level-up', 0.44);
    this.boardView.pulseBoard(0.972, 210);
    this.boardView.animateWaveClearSweep(snapshot.waveTheme);
    this.triggerCinemaImpact(0.75);
  }

  handleSecondaryComboEffects(snapshot, targetIndex) {
    const hasCannonDetonation = Boolean(snapshot.lastCannonBlast?.detonatedThornIndices?.length);
    if (snapshot.lastCannonBlast) {
      this.boardView.animateCannonBlast(snapshot.lastCannonBlast);
      this.playSfx('item-cannon', 0.30, 1.12);
      if (hasCannonDetonation) {
        this.playSfx('bomb-boom', 0.30, 1.22);
        if (!this.reducedMotion) {
          this.hitstop.trigger(24);
          this.camera.shakeFor(85, 0.0024);
        }
        this.triggerCinemaImpact(0.9);
        this.floatSlotCallout(targetIndex, '殉爆！', '#ff6b35', 30);
      } else if (!this.reducedMotion) {
        this.hitstop.trigger(16);
        this.camera.shakeFor(45, 0.0012);
      }
    }
    if (snapshot.lastMagnetChain) {
      this.boardView.animateMagnetArc(snapshot.lastMagnetChain.fromIndex, snapshot.lastMagnetChain.toIndex);
      this.playSfx('gimmick-crit', 0.28, 1.18);
      if (!this.reducedMotion && !hasCannonDetonation) this.hitstop.trigger(12);
    }
    return hasCannonDetonation;
  }

  handlePrimaryEffect(update, cleared) {
    const { effect, effectIndex, snapshot } = update;

    const scoreDelta = snapshot?.lastScoreDelta ?? 0;
    const targetIndex = Number.isInteger(effectIndex)
      ? effectIndex
      : snapshot.lastSelectedIndex;

    if (effect === 'pop' || effect === 'quick-pop') {
      const isQuick = effect === 'quick-pop' || Boolean(snapshot.lastQuickPop);
      const view = Number.isInteger(targetIndex) ? this.boardView.getView(targetIndex) : null;
      const isGolden = view?.kind === 'golden';
      const palette = isGolden ? GOLDEN_DROPLET_TINTS : POP_DROPLET_TINTS;
      if (Number.isInteger(targetIndex)) {
        this.boardView.animateCorrectAt(targetIndex, isQuick || isGolden, scoreDelta, palette);
      }
      const hasCannonDetonation = this.handleSecondaryComboEffects(snapshot, targetIndex);
      this.playCorrectPopSfx(snapshot.combo, targetIndex ?? 0, isQuick ? 0.44 : 0.4);
      if (isQuick) {
        if (!this.reducedMotion) this.hitstop.trigger(20);
        if (!snapshot.lastMagnetChain) this.playSfx('gimmick-crit', 0.34, 1.08);
        if (!hasCannonDetonation) this.floatSlotCallout(targetIndex, '极速！', '#ff8a24', 28);
      } else if (isGolden && !snapshot.lastMagnetChain) {
        this.playSfx('gimmick-crit', 0.24, 1.0);
      }
      return;
    }

    if (effect === 'empty-miss') {
      if (Number.isInteger(targetIndex)) {
        this.boardView.animateEmptySoftMissAt(targetIndex);
      }
      this.playSfx('wrong-wobble', 0.24);
      return;
    }

    if (effect === 'armor-break') {
      if (Number.isInteger(targetIndex)) {
        this.boardView.animateArmorBreakAt(targetIndex, scoreDelta);
      }
      const hasCannonDetonation = this.handleSecondaryComboEffects(snapshot, targetIndex);
      if (!this.reducedMotion && !hasCannonDetonation) this.hitstop.trigger(22);
      this.playSfx('shield-crack', 0.36);
      this.playCorrectPopSfx(snapshot.combo, targetIndex ?? 0, 0.32);
      if (!hasCannonDetonation) this.floatSlotCallout(targetIndex, '破盔！', '#9b45d9', 28);
      return;
    }

    if (effect === 'skill-freeze') {
      const clearedThornIndices = (snapshot.lastSkillTriggered?.clearedIndices ?? []).filter((idx) => idx !== targetIndex);
      if (Number.isInteger(targetIndex)) {
        this.boardView.animateCorrectAt(targetIndex, true, scoreDelta, undefined, { burstStyle: 'frost-shatter' });
      }
      if (!this.reducedMotion) {
        this.hitstop.trigger(24);
        this.camera.shakeFor(55, 0.0014);
      }
      this.boardView.animateFreezeBurst(clearedThornIndices);
      this.playSfx('item-freeze', 0.44);
      this.triggerCinemaImpact(0.65);
      return;
    }

    if (effect === 'skill-vortex') {
      const skill = snapshot.lastSkillTriggered;
      const devouredGood = (skill?.devouredGoodIndices ?? []).filter((idx) => idx !== targetIndex);
      if (Number.isInteger(targetIndex)) {
        this.boardView.animateCorrectAt(targetIndex, true, scoreDelta, undefined, { burstStyle: 'vortex-spark' });
      }
      if (!this.reducedMotion) this.hitstop.trigger(24);
      this.boardView.animateVortex(skill?.affectedIndices ?? cleared, devouredGood, skill?.encoreIndices ?? []);
      this.playSfx('item-vortex', 0.46);
      if (!this.reducedMotion) this.camera.shakeFor(65, 0.0018);
      this.triggerCinemaImpact(0.85);
      return;
    }

    if (effect === 'skill-guard') {
      if (Number.isInteger(targetIndex)) {
        this.boardView.animateCorrectAt(targetIndex, true, scoreDelta, undefined, { burstStyle: 'guard-spark' });
      }
      if (!this.reducedMotion) this.hitstop.trigger(20);
      this.boardView.animateGuardBurst(targetIndex, snapshot.lastGuardOutcome || 'shield');
      this.playSfx('counter-parry', 0.42);
      this.triggerCinemaImpact(0.55);
      return;
    }

    if (effect === 'shield-block') {
      const blockedIdx = snapshot.lastShieldBlocked === 'thorn' ? targetIndex : null;
      this.boardView.animateShieldBlock(blockedIdx);
      this.playSfx('shield-crack', 0.44);
      if (!this.reducedMotion) {
        this.hitstop.trigger(22);
        this.camera.shakeFor(75, 0.0020);
      }
      this.triggerCinemaImpact(0.75);
      return;
    }

    if (effect === 'skill-magnet') {
      if (Number.isInteger(targetIndex)) {
        this.boardView.animateCorrectAt(targetIndex, true, scoreDelta, undefined, { burstStyle: 'magnet-spark' });
      }
      if (!this.reducedMotion) this.hitstop.trigger(22);
      this.boardView.animateMagnetBurst();
      this.playSfx('item-rainbow', 0.46);
      return;
    }

    if (effect === 'skill-rush') {
      if (Number.isInteger(targetIndex)) {
        this.boardView.animateCorrectAt(targetIndex, true, scoreDelta, GOLDEN_DROPLET_TINTS);
      }
      if (!this.reducedMotion) {
        this.hitstop.trigger(24);
        this.camera.shakeFor(55, 0.0014);
      }
      this.boardView.animateRushBurst();
      this.playSfx('frenzy-start', 0.46);
      this.triggerCinemaImpact(0.70);
      return;
    }

    if (effect === 'skill-cannon') {
      if (Number.isInteger(targetIndex)) {
        this.boardView.animateCorrectAt(targetIndex, true, scoreDelta, CANNON_DROPLET_TINTS);
      }
      if (!this.reducedMotion) this.hitstop.trigger(22);
      this.boardView.animateCannonBurst();
      this.playSfx('item-cannon', 0.46);
      return;
    }

    if (effect === 'quota-miss') {
      this.playSfx('monster-attack', 0.42);
      if (!this.reducedMotion) this.camera.shakeFor(85, 0.0022);
      return;
    }

    if (effect === 'hurt') {
      const view = Number.isInteger(targetIndex) ? this.boardView.getView(targetIndex) : null;
      if (view && view.active) this.boardView.animateThornHitAt(targetIndex);
      this.playSfx('bomb-boom', 0.48);
      if (!this.reducedMotion) this.camera.shakeFor(85, 0.0022);
      this.triggerCinemaImpact(1.0);
      return;
    }

    if (effect === 'game-over') {
      if (snapshot.gameOverReason === 'thorn') {
        if (Number.isInteger(targetIndex)) this.boardView.animateThornHitAt(targetIndex);
        this.playSfx('bomb-boom', 0.5);
      } else {
        this.playSfx('monster-attack', 0.44);
      }
      if (!this.reducedMotion) this.camera.shakeFor(110, 0.0026);
      this.triggerCinemaImpact(1.0);
    }
  }

  spawnFloatingText({ x, y, text, fontSize, color, depth = 35, initialAlpha = 0, initialScale = 0.6, reducedDuration = 650, steps }) {
    const sprite = new TextSprite({
      x, y, text, fontFamily: FONT_FAMILY, fontSize, fontStyle: 'bold', color,
      stroke: '#fffdf4', strokeThickness: 7, depth, alpha: this.reducedMotion ? 1 : initialAlpha,
    }).setScale(this.reducedMotion ? 1 : initialScale);
    this.transientEffects.add(sprite);
    if (this.reducedMotion) this.timers.delayedCall(reducedDuration, () => this.destroyTransient(sprite), 'transient');
    else this.tweens.chain(sprite, steps, () => this.destroyTransient(sprite));
    return sprite;
  }

  floatSlotCallout(slotIndex, message, color, size = 28) {
    const view = Number.isInteger(slotIndex) ? this.boardView.getView(slotIndex) : null;
    if (!view) return;
    if (this.combatText) this.destroyTransient(this.combatText);
    const startY = view.restY - 52;
    this.combatText = this.spawnFloatingText({
      x: view.restX,
      y: startY,
      text: message,
      fontSize: size,
      color,
      depth: 40,
      initialAlpha: 1,
      initialScale: 0.72,
      reducedDuration: 550,
      steps: [
        { y: startY - 26, scale: 1, duration: 130, ease: 'Back.Out' },
        { y: startY - 50, alpha: 0, duration: 190, delay: 110, ease: 'Cubic.In' },
      ],
    });
    this.lastCombatText = { message, y: startY };
  }

  spawnRippleRing({ x, y, radius, depth = 29, fillColor = null, fillAlpha = 0, strokeWidth = 0, color = 0xffffff, strokeAlpha = 1, startScale = 1, endScale, endScaleX, endScaleY, duration, ease = 'Cubic.Out' }) {
    const ring = new CircleView(x, y, radius, fillColor, fillAlpha, depth);
    if (strokeWidth > 0) ring.setStrokeStyle(strokeWidth, color, strokeAlpha);
    if (startScale !== 1) ring.setScale(startScale);
    this.transientEffects.add(ring);
    const tweenConfig = { targets: ring, alpha: 0, duration, ease, onComplete: () => this.destroyTransient(ring) };
    if (endScaleX !== undefined || endScaleY !== undefined) {
      tweenConfig.scaleX = endScaleX ?? startScale;
      tweenConfig.scaleY = endScaleY ?? startScale;
    } else if (endScale !== undefined) {
      tweenConfig.scale = endScale;
    }
    this.tweens.add(tweenConfig);
    return ring;
  }

  destroyTransient(target) {
    this.transientEffects.delete(target);
    if (target === this.combatText) this.combatText = undefined;
    this.animator.stop(target);
    this.tweens.killTweensOf(target);
    target.destroy();
    this.needsRender = true;
  }

  clearTransientEffects() {
    this.timers.clearTag('transient');
    for (const effect of this.transientEffects) {
      this.animator.stop(effect);
      this.tweens.killTweensOf(effect);
      effect.destroy();
    }
    this.transientEffects.clear();
    this.combatText = undefined;
  }

  render() {
    const context = this.ctx;
    if (!context) return;
    context.setTransform(this.canvas.width / WIDTH, 0, 0, this.canvas.height / HEIGHT, 0, 0);
    context.globalAlpha = 1;
    context.fillStyle = '#1c1722';
    context.fillRect(0, 0, WIDTH, HEIGHT);

    context.save();
    if (this.camera.shake.running) context.translate(this.camera.shake.offsetX, this.camera.shake.offsetY);
    drawSprite(context, this.background, this.tintCache);
    for (const bubble of this.ambientBubbles) drawCircle(context, bubble);
    const snapshot = this.latestSnapshot;
    this.boardView.drawBoard(context, this.tintCache, snapshot);
    this.boardView.drawBoardOverlays(context, snapshot, this.visualTimeMs);
    this.boardView.drawBubbles(context, this.tintCache, snapshot, this.visualTimeMs);
    drawEffectLayer(
      context,
      this.transientEffects,
      this.dropletEmitter.particles,
      this.dropletCanvas,
      this.microBubbleCanvas,
      this.tintCache,
    );
    drawStageOpticalPass(context, WIDTH, HEIGHT, {
      preset: this.cinemaPreset,
      snapshot,
      visualTimeMs: this.visualTimeMs,
      reducedMotion: this.reducedMotion,
    });
    drawCelluloidArtifacts(
      context,
      WIDTH,
      HEIGHT,
      this.visualTimeMs,
      this.reducedMotion,
      this.cinemaPreset,
      this.cinemaImpact,
    );
    context.restore();
  }

  syncAudio() {
    const snapshot = this.latestSnapshot;
    const phase = snapshot?.phase;
    const shouldPlay = phase === 'playing' && !document.hidden;
    let mood = 'normal';
    if (shouldPlay) {
      if ((snapshot?.activeBuffs?.freezeMs ?? 0) > 0) {
        mood = 'freeze';
      } else if ((snapshot?.activeBuffs?.rushMs ?? 0) > 0) {
        mood = snapshot?.isFinalSprint ? 'rush-sprint' : 'rush';
      } else if (snapshot?.isFinalSprint) {
        mood = 'sprint';
      }
    }
    this.audio?.setMusicMood?.(mood);
    const audioKey = shouldPlay ? 'playing' : 'idle';
    if (audioKey === this.audioKey) return;
    this.audioKey = audioKey;
    if (shouldPlay) this.audio?.syncMusic(true, DEFAULT_MUSIC_VOLUME, true);
    else this.audio?.stopMusic();
  }

  recordSfx(key) {
    this.recentSfx.push(key);
    if (this.recentSfx.length > MAX_RECENT_SFX) this.recentSfx.shift();
  }

  playSfx(key, volume, playbackRate = 1) {
    this.recordSfx(key);
    this.audio?.playSfx(key, volume, playbackRate);
  }

  playCorrectPopSfx(combo, seedIndex, volume) {
    const steps = Math.max(0, (combo || 1) - 1);
    const rate = COMBO_PENTATONIC_RATES[Math.min(steps, COMBO_PENTATONIC_RATES.length - 1)];
    this.playSfx(`correct-pop-${((steps + (seedIndex ?? 0)) % 3) + 1}`, volume, rate);
  }

  stopAmbientBubbles() {
    this.tweens.killTweensOf(this.ambientBubbles);
    this.ambientBubbles.forEach((bubble, index) => {
      [bubble.x, bubble.y] = AMBIENT_REST[index];
    });
  }

  startAmbientBubbles() {
    this.stopAmbientBubbles();
    if (this.reducedMotion) return;
    this.ambientBubbles.forEach((bubble, index) => {
      const [x, y, radius] = AMBIENT_REST[index];
      this.tweens.add({
        targets: bubble,
        y: y - 18,
        x: x + 7,
        duration: 2600 + radius * 35,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.InOut',
      });
    });
  }

  destroy() {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    window.removeEventListener('resize', this.handleResize);
    window.visualViewport?.removeEventListener?.('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    this.bindReducedMotion(false);
    this.boardInput?.unbind();
    this.unsubscribe?.();
    this.resetRuntime(false);
    this.atlas?.scaled?.clear();
    this.tintCache?.cache?.clear();
    this.canvas?.remove();
  }
}
