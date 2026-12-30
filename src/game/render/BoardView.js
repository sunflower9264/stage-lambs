import { THORN_ARMING_MS } from '../core/GameSession.js';
import { drawSlotContactShadow } from './cinemaFilter.js';
import { distanceBetween } from './effects.js';
import {
  ARMOR_DROPLET_TINTS, BOARD_CENTER_Y, BOARD_FRAME_HEIGHT, BOARD_FRAME_WIDTH,
  BOARD_PLAY_HEIGHT, BOARD_PLAY_WIDTH, BUBBLE_TEXTURE_SIZE, CANNON_DROPLET_TINTS,
  CHARACTER_SHEETS, FREEZE_DROPLET_TINTS, GOLDEN_DROPLET_TINTS, GUARD_DROPLET_TINTS,
  MAGNET_DROPLET_TINTS, POP_DROPLET_TINTS,
  SKILL_ICON_SIZE_RATIO, THORN_DROPLET_TINTS, VORTEX_DROPLET_TINTS, WIDTH,
  getActionClipFrames, getSheetAnchorY, getSheetFrames, getVfxPalette,
  isSkillKind, resolveBubbleTextures,
} from './renderCatalog.js';
import {
  ArmorShardView, CannonActivationView, CannonBlastView, CannonDetonationView,
  CannonSlotPopView, ChainArcView, ComicBurstView, EncoreBeaconView,
  FrostBurstView, MagnetActivationView, SLOT_SPARK_THEMES, ShieldRippleView,
  SlotSparkPopView, SpotlightBeamView, Sprite, VortexSpiralView,
  clipSlotArch, drawBoardBuffFrame, drawBoardGlow,
  drawGoldenAura, drawSlotExpiryUrgency,
  drawSlotFrostOverlay, drawSprite, drawThornArmingSill, drawVentHole,
} from './views.js';

export class BoardView {
  constructor(scene) {
    this.scene = scene;
    this.atlas = scene.atlas;
    this.tweens = scene.tweens;
    this.animator = scene.animator;

    this.bubbleTextureSize = BUBBLE_TEXTURE_SIZE;
    this.cellWidth = BOARD_PLAY_WIDTH / 4;
    this.cellHeight = BOARD_PLAY_HEIGHT / 6;
    this.startX = WIDTH / 2 - BOARD_PLAY_WIDTH / 2 + this.cellWidth / 2;
    this.startY = BOARD_CENTER_Y - BOARD_PLAY_HEIGHT / 2 + this.cellHeight / 2;
    this.slotHoleTexture = this.atlas.getScaledTexture('slot-hole', Math.ceil(Math.min(this.cellWidth, this.cellHeight) * 0.96));
    this.slotViews = [];
    this.currentBoardKey = '';
    this.feedbackPhase = 'idle';
    this.correctReleaseCount = 0;
    this.wrongWobbleCount = 0;

    const boardImage = this.atlas.getThreeSliceTexture(
      'board-frame',
      BOARD_FRAME_WIDTH,
      BOARD_FRAME_HEIGHT,
      0.24,
      0.24,
    );
    this.board = new Sprite('board-frame', boardImage, BOARD_FRAME_WIDTH, BOARD_FRAME_HEIGHT, 5)
      .setPosition(WIDTH / 2, BOARD_CENTER_Y);
    this.board.setDisplaySize(BOARD_FRAME_WIDTH, BOARD_FRAME_HEIGHT);
    this.boardBaseScaleX = this.board.scaleX;
    this.boardBaseScaleY = this.board.scaleY;
  }

  setVisible(visible) {
    this.board.setVisible(visible);
  }

  pulseBoard(scaleFactor, duration) {
    if (this.scene.reducedMotion) return;
    this.tweens.killTweensOf(this.board);
    this.board.setScale(this.boardBaseScaleX * scaleFactor, this.boardBaseScaleY * scaleFactor);
    this.tweens.add({
      targets: this.board,
      scaleX: this.boardBaseScaleX,
      scaleY: this.boardBaseScaleY,
      duration,
      ease: 'Jelly.Out',
    });
  }

  getView(index) {
    return this.slotViews[index] ?? null;
  }

  resetMetrics() {
    this.feedbackPhase = 'idle';
    this.correctReleaseCount = 0;
    this.wrongWobbleCount = 0;
  }

  stopSlotMotion(view, busy = false, { flushPending = true } = {}) {
    if (flushPending && view.pendingRelease) {
      const release = view.pendingRelease;
      view.pendingRelease = null;
      release();
    } else if (!flushPending) {
      view.pendingRelease = null;
      view.pendingPoints = 0;
      view.pendingLarge = false;
    }
    this.animator.stop(view.image);
    this.tweens.killTweensOf(view.image);
    view.isPressed = false;
    view.isBusy = busy;
  }

  applyRestVisual(view) {
    if (view.usingSheet) {
      view.image.clearTint();
    } else if (view.kind === 'thorn') {
      view.image.setTint(0xe096aa);
    } else if (view.kind === 'golden') {
      view.image.setTint(0xfff0a6);
    } else {
      view.image.clearTint();
    }
    view.image.setAlpha(1);
  }

  resolveSheetConfig(kind, armor = 0) {
    if (kind === 'armor') {
      const cfg = CHARACTER_SHEETS.armor;
      const idleKey = armor > 0 ? cfg.idle : (cfg.crackedIdle || cfg.idle);
      return this.atlas.getSheetImage(idleKey)
        ? { idleKey, actionKey: cfg.action }
        : null;
    }
    const cfg = CHARACTER_SHEETS[kind];
    if (!cfg) return null;
    return this.atlas.getSheetImage(cfg.idle)
      ? { idleKey: cfg.idle, actionKey: cfg.action }
      : null;
  }

  getSlotAnchorY(view) {
    return view.usingSheet ? view.sillY : view.restY;
  }

  applySheetFrame(view, sheetKey, frameRect) {
    const sheetImage = this.atlas.getSheetImage(sheetKey);
    if (!sheetImage || !frameRect) return false;
    view.image.setTexture(sheetKey, sheetImage, frameRect.w, frameRect.h, frameRect);
    view.image.setAnchor(0.5, getSheetAnchorY(sheetKey));
    view.baseScale = view.diameter / Math.max(1, frameRect.h);
    return true;
  }

  startIdleSheetLoop(view, randomizePhase = false) {
    if (!view.usingSheet || !view.sheetKey || !view.active || view.exiting) return;
    if (this.scene.reducedMotion) {
      const frames = getSheetFrames(view.sheetKey);
      if (frames[0]) {
        this.applySheetFrame(view, view.sheetKey, frames[0].frame);
      }
      return;
    }
    const frames = getSheetFrames(view.sheetKey);
    if (frames.length === 0) return;
    const offset = randomizePhase ? view.idlePhaseOffset : 0;
    this.animator.play(view.image, frames, {
      loop: true,
      tag: 'idle',
      startOffsetMs: offset,
      onFrame: (entry) => {
        if (!view.active || view.exiting || view.isPressed || view.isBusy || !view.usingSheet) return;
        this.applySheetFrame(view, view.sheetKey, entry.frame);
        this.scene.needsRender = true;
      },
    });
  }

  playActionFrame(view, clipName, onComplete = null, durationOverrideMs = null) {
    if (!view.usingSheet || !view.actionSheetKey) {
      onComplete?.();
      return false;
    }
    const rawFrames = getActionClipFrames(view.actionSheetKey, clipName);
    if (rawFrames.length === 0) {
      onComplete?.();
      return false;
    }
    const frames = Number.isFinite(durationOverrideMs) && durationOverrideMs > 0
      ? rawFrames.map((entry) => ({ ...entry, duration: durationOverrideMs }))
      : rawFrames;
    this.applySheetFrame(view, view.actionSheetKey, frames[0].frame);
    if (onComplete) {
      this.animator.play(view.image, frames, {
        loop: false,
        tag: clipName,
        onFrame: (entry) => {
          this.applySheetFrame(view, view.actionSheetKey, entry.frame);
          this.scene.needsRender = true;
        },
        onComplete,
      });
    }
    return true;
  }

  resetBubbleSprite(view) {
    const anchorY = this.getSlotAnchorY(view);
    if (!view.usingSheet) {
      view.image.setAnchor(0.5, 0.5);
    }
    view.image.setVisible(true).setAngle(0).setPosition(view.restX, anchorY).setScale(view.baseScale);
    this.applyRestVisual(view);
  }

  hideIcon(view) {
    if (!view.iconSprite) return;
    this.tweens.killTweensOf(view.iconSprite);
    view.iconSprite.setVisible(false);
  }

  floatScore(x, y, amount, large) {
    this.scene.spawnFloatingText({
      x, y: y - 12, text: `+${amount}`, fontSize: large ? 36 : 28,
      color: large ? '#ff9f1c' : '#ff6f7d',
      steps: [
        { y: y - 52, alpha: 1, scale: 1, duration: 125, ease: 'Back.Out' },
        { y: y - 82, alpha: 0, duration: 210, delay: 65, ease: 'Cubic.In' },
      ],
    });
  }

  completeReducedClear(view, amount, large) {
    view.image.setVisible(false);
    this.hideIcon(view);
    this.syncCoat(view, false);
    view.kind = 'empty';
    view.visualState = 'empty';
    view.isUrgent = false;
    view.urgencyRatio = 0;
    view.pendingPoints = 0;
    view.pendingLarge = false;
    view.pendingRelease = null;
    this.correctReleaseCount += 1;
    if (amount > 0) this.floatScore(view.restX, view.restY, amount, large);
  }

  drawBoard(context, tintCache, snapshot = null) {
    if (!this.board.visible) return;
    const isRush = (snapshot?.activeBuffs?.rushMs ?? 0) > 0;
    drawBoardGlow(context, isRush, WIDTH, BOARD_CENTER_Y, BOARD_FRAME_WIDTH, BOARD_FRAME_HEIGHT);
    drawSprite(context, this.board, tintCache);
  }

  drawBoardOverlays(context, snapshot, timeMs = 0) {
    if (!this.board.visible || !snapshot) return;
    const freezeMs = snapshot.activeBuffs?.freezeMs ?? 0;
    const cannonMs = snapshot.activeBuffs?.cannonMs ?? 0;
    const magnetMs = snapshot.activeBuffs?.magnetMs ?? 0;
    const rushMs = snapshot.activeBuffs?.rushMs ?? 0;
    const shields = snapshot.shields ?? 0;
    const isFinalSprint = Boolean(snapshot.isFinalSprint);
    if (freezeMs > 0 || cannonMs > 0 || magnetMs > 0 || rushMs > 0 || shields > 0 || isFinalSprint) {
      drawBoardBuffFrame(context, {
        freezeMs,
        cannonMs,
        magnetMs,
        rushMs,
        shields,
        isFinalSprint,
        width: WIDTH,
        boardCenterY: BOARD_CENTER_Y,
        boardFrameWidth: BOARD_FRAME_WIDTH,
        boardFrameHeight: BOARD_FRAME_HEIGHT,
        timeMs,
        reducedMotion: this.scene.reducedMotion,
      });
    }
  }

  drawBubbles(context, tintCache, snapshot = null, timeMs = 0) {
    const reduced = this.scene.reducedMotion;
    const isFrozen = (snapshot?.activeBuffs?.freezeMs ?? 0) > 0;

    for (const view of this.slotViews) {
      drawVentHole(context, view, timeMs, reduced, this.slotHoleTexture);
    }

    for (const view of this.slotViews) {
      if (!view.active || !view.image.visible || view.exiting) continue;
      if (view.kind === 'golden') {
        drawGoldenAura(context, view, timeMs, reduced);
      }
    }

    for (const view of this.slotViews) {
      if (!view.image.active || !view.image.visible || isSkillKind(view.kind)) continue;
      context.save();
      clipSlotArch(context, view);
      if (!reduced && !isFrozen && view.isUrgent && view.active && !view.exiting) {
        const shiverX = Math.sin(timeMs * 0.048 + view.index * 1.7) * (1.6 + view.urgencyRatio * 1.6);
        context.translate(shiverX, 0);
      }
      drawSprite(context, view.image, tintCache);
      if (view.coatSprite?.active && view.coatSprite.visible) {
        this.syncOverlayTransform(view, view.coatSprite, view.coatBaseScale);
        drawSprite(context, view.coatSprite, tintCache);
      }
      if (view.usingSheet) {
        drawSlotContactShadow(context, view);
      }
      context.restore();
      if (view.active && !view.exiting) {
        if (isFrozen) {
          drawSlotFrostOverlay(context, view, timeMs, reduced);
        } else if (view.kind === 'thorn' && view.elapsedMs < THORN_ARMING_MS) {
          drawThornArmingSill(context, view, view.elapsedMs / THORN_ARMING_MS, timeMs, reduced);
        } else if (view.isUrgent) {
          drawSlotExpiryUrgency(context, view, view.urgencyRatio, timeMs, reduced);
        }
      }
    }

    for (const view of this.slotViews) {
      if (!isSkillKind(view.kind)) continue;
      if (!(view.active || view.exiting || view.pendingRelease) || !view.image.visible) continue;
      const isIdleHover = view.active && !view.exiting && !view.pendingRelease && !isFrozen;
      const bobY = !reduced && isIdleHover ? Math.sin(timeMs * 0.0055 + view.index * 0.9) * 4.5 : 0;
      const tiltDeg = !reduced && isIdleHover ? Math.sin(timeMs * 0.004 + view.index * 1.1) * 7 : 0;
      const pulseScale = !reduced && isIdleHover ? 1 + Math.sin(timeMs * 0.007 + view.index * 0.7) * 0.06 : 1;

      context.save();
      clipSlotArch(context, view);
      if (view.iconSprite?.active && view.iconSprite.visible) {
        this.syncOverlayTransform(view, view.iconSprite, view.iconBaseScale * pulseScale);
        view.iconSprite.y += bobY;
        view.iconSprite.angle += tiltDeg;
        drawSprite(context, view.iconSprite, tintCache);
      }
      context.restore();

      if (view.active && !view.exiting) {
        if (isFrozen) {
          drawSlotFrostOverlay(context, view, timeMs, reduced);
        } else if (view.isUrgent) {
          drawSlotExpiryUrgency(context, view, view.urgencyRatio, timeMs, reduced);
        }
      }
    }
  }

  build(snapshot) {
    this.clear();
    const rows = snapshot?.rows || 6;
    const cols = snapshot?.cols || 4;
    this.currentBoardKey = `${rows}x${cols}`;

    const cellWidth = BOARD_PLAY_WIDTH / cols;
    const cellHeight = BOARD_PLAY_HEIGHT / rows;
    const diameter = Math.min(cellWidth, cellHeight) * 0.86;
    const startX = WIDTH / 2 - BOARD_PLAY_WIDTH / 2 + cellWidth / 2;
    const startY = BOARD_CENTER_Y - BOARD_PLAY_HEIGHT / 2 + cellHeight / 2;
    this.cellWidth = cellWidth;
    this.cellHeight = cellHeight;
    this.startX = startX;
    this.startY = startY;
    this.bubbleTextureSize = Math.ceil(diameter);
    this.slotHoleTexture = this.atlas.getScaledTexture('slot-hole', Math.ceil(Math.min(cellWidth, cellHeight) * 0.96));

    const slots = snapshot?.slots ?? [];
    const isFrozen = (snapshot?.activeBuffs?.freezeMs ?? 0) > 0;
    const slotSize = Math.round(diameter * 1.12);
    for (let index = 0; index < rows * cols; index += 1) {
      const slot = slots[index] ?? {
        index,
        row: Math.floor(index / cols),
        col: index % cols,
        active: false,
        kind: 'empty',
        armor: 0,
        elapsedMs: 0,
        durationMs: 0,
      };
      const x = startX + slot.col * cellWidth;
      const y = startY + slot.row * cellHeight;
      const sillY = Math.round(y + slotSize * 0.39);
      const textures = resolveBubbleTextures(slot);
      const image = new Sprite(
        textures.idle,
        this.atlas.getScaledTexture(textures.idle, this.bubbleTextureSize),
        BUBBLE_TEXTURE_SIZE,
        BUBBLE_TEXTURE_SIZE,
        10,
      ).setPosition(x, y).setDisplaySize(diameter, diameter);

      const view = {
        index: slot.index,
        row: slot.row,
        col: slot.col,
        restX: x,
        restY: y,
        diameter,
        slotSize,
        sillY,
        visualState: 'empty',
        isUrgent: false,
        urgencyRatio: 0,
        active: false,
        exiting: false,
        kind: 'empty',
        armor: 0,
        elapsedMs: 0,
        durationMs: 0,
        image,
        coatSprite: null,
        coatBaseScale: 0,
        iconSprite: null,
        iconBaseScale: 0,
        usingSheet: false,
        sheetKey: null,
        actionSheetKey: null,
        idlePhaseOffset: (index * 173 + Math.random() * 520) % 720,
        idleTextureKey: textures.idle,
        swellKey: textures.swell,
        isPressed: false,
        isBusy: false,
        pendingPoints: 0,
        pendingLarge: false,
        pendingRelease: null,
        baseScale: image.scaleX,
      };
      image.setVisible(false);
      this.slotViews.push(view);

      if (slot.active && slot.kind !== 'empty') {
        this.activateSlotView(view, slot, false, isFrozen);
      }
    }
  }

  syncCoat(view, visible) {
    if (!visible) {
      if (view.coatSprite) {
        this.tweens.killTweensOf(view.coatSprite);
        view.coatSprite.setVisible(false);
      }
      return;
    }
    const coatImage = this.atlas.getScaledTexture('bubble-jelly-coat', this.bubbleTextureSize);
    if (!coatImage) return;
    const coatSize = view.diameter * 1.06;
    if (!view.coatSprite) {
      view.coatSprite = new Sprite(
        'bubble-jelly-coat',
        coatImage,
        BUBBLE_TEXTURE_SIZE,
        BUBBLE_TEXTURE_SIZE,
        12,
      ).setPosition(view.restX, view.restY).setDisplaySize(coatSize, coatSize);
    } else {
      view.coatSprite
        .setTexture('bubble-jelly-coat', coatImage, BUBBLE_TEXTURE_SIZE, BUBBLE_TEXTURE_SIZE)
        .setDisplaySize(coatSize, coatSize);
    }
    view.coatBaseScale = view.coatSprite.scaleX;
    view.coatSprite.setVisible(true);
  }

  syncSkillIcon(view, kind) {
    const iconKey = this.atlas.resolveSkillIconKey(kind);
    if (!iconKey) {
      this.hideIcon(view);
      return;
    }
    const iconSize = Math.round(view.diameter * SKILL_ICON_SIZE_RATIO);
    const iconImage = this.atlas.getScaledTexture(iconKey, iconSize);
    if (!iconImage) {
      this.hideIcon(view);
      return;
    }
    const imgW = iconImage.naturalWidth || iconImage.width || iconSize;
    const imgH = iconImage.naturalHeight || iconImage.height || iconSize;
    if (!view.iconSprite) {
      view.iconSprite = new Sprite(iconKey, iconImage, imgW, imgH, 14)
        .setPosition(view.restX, view.restY)
        .setDisplaySize(iconSize, iconSize);
    } else {
      view.iconSprite
        .setTexture(iconKey, iconImage, imgW, imgH)
        .setDisplaySize(iconSize, iconSize);
    }
    view.iconBaseScale = view.iconSprite.scaleX;
    view.iconSprite.setVisible(true);
  }

  syncOverlayTransform(view, sprite, baseScale) {
    if (!sprite || !view.baseScale) return;
    sprite
      .setPosition(view.image.x, view.image.y)
      .setAngle(view.image.angle)
      .setAlpha(view.image.alpha)
      .setScale(
        baseScale * (view.image.scaleX / view.baseScale),
        baseScale * (view.image.scaleY / view.baseScale),
      );
  }

  setBubbleTexture(view, key) {
    const scaled = this.atlas.getScaledTexture(key, this.bubbleTextureSize);
    if (!scaled && view.image.image) return;
    view.image.clearFrame();
    view.image.setTexture(key, scaled, BUBBLE_TEXTURE_SIZE, BUBBLE_TEXTURE_SIZE, null);
  }

  activateSlotView(view, slot, animatePopUp = true, isFrozen = false) {
    this.stopSlotMotion(view, false);
    const textures = resolveBubbleTextures(slot);
    view.active = true;
    view.exiting = false;
    view.kind = slot.kind;
    view.armor = slot.armor ?? 0;
    view.elapsedMs = slot.elapsedMs ?? 0;
    view.durationMs = slot.durationMs ?? 0;
    const ratio = view.durationMs > 0 ? view.elapsedMs / view.durationMs : 0;
    const nextUrgent = !isFrozen && ratio >= 0.70;
    view.isUrgent = nextUrgent;
    view.urgencyRatio = nextUrgent ? Math.min(1, (ratio - 0.70) / 0.30) : 0;
    view.idleTextureKey = textures.idle;
    view.swellKey = textures.swell;

    const sheetCfg = this.resolveSheetConfig(slot.kind, view.armor);
    if (sheetCfg) {
      view.usingSheet = true;
      view.sheetKey = sheetCfg.idleKey;
      view.actionSheetKey = sheetCfg.actionKey;
      const frames = getSheetFrames(view.sheetKey);
      if (frames[0]) this.applySheetFrame(view, view.sheetKey, frames[0].frame);
      view.image.setVisible(true).setAngle(0).setPosition(view.restX, view.sillY).setScale(view.baseScale);
      this.applyRestVisual(view);
      if (animatePopUp && !this.scene.reducedMotion) {
        view.visualState = 'appearing';
        if (view.actionSheetKey) {
          const played = this.playActionFrame(view, 'appear', () => {
            if (!view.active || view.exiting || view.isBusy || !view.usingSheet) return;
            if (view.isUrgent) {
              view.visualState = 'urgent';
              this.playActionFrame(view, 'urgent');
            } else {
              view.visualState = 'idle';
              this.startIdleSheetLoop(view, true);
            }
          }, 140);
          if (!played) this.startIdleSheetLoop(view, true);
        } else {
          this.startIdleSheetLoop(view, true);
        }
      } else if (view.isUrgent && view.actionSheetKey) {
        view.visualState = 'urgent';
        this.playActionFrame(view, 'urgent');
      } else {
        view.visualState = view.isUrgent ? 'urgent' : 'idle';
        this.startIdleSheetLoop(view, true);
      }
    } else {
      view.usingSheet = false;
      view.sheetKey = null;
      view.actionSheetKey = null;
      view.image.clearFrame();
      view.image.setAnchor(0.5, 0.5);
      this.setBubbleTexture(view, view.idleTextureKey);
      view.baseScale = view.diameter / Math.max(1, BUBBLE_TEXTURE_SIZE);
      this.resetBubbleSprite(view);
      view.visualState = animatePopUp && !this.scene.reducedMotion
        ? 'appearing'
        : (view.isUrgent ? 'urgent' : 'idle');
    }

    this.syncCoat(view, !view.usingSheet && slot.kind === 'armor' && view.armor > 0);
    this.syncSkillIcon(view, slot.kind);

    if (animatePopUp && !this.scene.reducedMotion) {
      const targetScale = view.baseScale;
      if (view.usingSheet) {
        view.image
          .setPosition(view.restX, view.sillY + view.diameter * 0.56)
          .setScale(targetScale * 0.80, targetScale * 1.18);
        this.tweens.add({
          targets: view.image,
          y: view.sillY,
          scaleX: targetScale,
          scaleY: targetScale,
          duration: 230,
          ease: 'Jelly.Out',
          onComplete: () => {
            if (view.active && !view.exiting && view.visualState === 'appearing') {
              view.visualState = view.isUrgent ? 'urgent' : 'idle';
            }
          },
        });
      } else {
        view.image
          .setPosition(view.restX, view.restY + 28)
          .setScale(targetScale * 0.35, targetScale * 0.35)
          .setAlpha(0.2);
        this.tweens.add({
          targets: view.image,
          y: view.restY,
          scaleX: targetScale,
          scaleY: targetScale,
          alpha: 1,
          duration: 220,
          ease: 'Jelly.Out',
          onComplete: () => {
            if (view.active && !view.exiting && view.visualState === 'appearing') {
              view.visualState = view.isUrgent ? 'urgent' : 'idle';
            }
          },
        });
      }
    }
  }

  shrinkOutSlot(view) {
    this.stopSlotMotion(view, true);
    view.active = false;
    view.exiting = true;
    view.isUrgent = false;
    view.urgencyRatio = 0;
    view.visualState = 'exiting';
    if (this.scene.reducedMotion) {
      view.exiting = false;
      view.isBusy = false;
      view.visualState = 'empty';
      view.kind = 'empty';
      view.image.setVisible(false);
      this.hideIcon(view);
      this.syncCoat(view, false);
      return;
    }
    if (view.usingSheet) {
      if (view.actionSheetKey) {
        this.playActionFrame(view, 'retreat');
      }
      this.tweens.add({
        targets: view.image,
        y: view.sillY + view.diameter * 0.86,
        scaleX: view.baseScale * 0.90,
        scaleY: view.baseScale * 0.86,
        alpha: 0,
        duration: 200,
        ease: 'Cubic.In',
        onComplete: () => {
          if (!view.exiting) return;
          view.exiting = false;
          view.isBusy = false;
          view.visualState = 'empty';
          view.kind = 'empty';
          view.image.setVisible(false).setAlpha(1).setPosition(view.restX, view.sillY).setScale(view.baseScale);
          this.hideIcon(view);
          this.syncCoat(view, false);
        },
      });
    } else {
      const startScale = view.image.scaleX;
      this.tweens.add({
        targets: view.image,
        y: view.restY + 34,
        scaleX: startScale * 0.25,
        scaleY: startScale * 0.25,
        alpha: 0,
        duration: 190,
        ease: 'Cubic.In',
        onComplete: () => {
          if (!view.exiting) return;
          view.exiting = false;
          view.isBusy = false;
          view.visualState = 'empty';
          view.kind = 'empty';
          view.image.setVisible(false).setAlpha(1).setPosition(view.restX, view.restY).setScale(view.baseScale);
          this.hideIcon(view);
          this.syncCoat(view, false);
        },
      });
    }
  }

  clearSlotImmediately(view) {
    view.exiting = false;
    view.isUrgent = false;
    view.urgencyRatio = 0;
    view.visualState = 'empty';
    view.kind = 'empty';
    this.stopSlotMotion(view, false);
    this.hideIcon(view);
    this.syncCoat(view, false);
    view.image.setVisible(false);
  }

  syncSlots(snapshot, update, animatedClearedIndices) {
    const expiredSet = snapshot.lastExpiredIndices?.length
      ? new Set(snapshot.lastExpiredIndices)
      : null;
    const isFrozen = (snapshot?.activeBuffs?.freezeMs ?? 0) > 0;

    for (const slot of snapshot.slots ?? []) {
      const view = this.slotViews[slot.index];
      if (!view) continue;

      if (!slot.active || slot.kind === 'empty') {
        const wasActive = view.active;
        view.elapsedMs = 0;
        view.durationMs = 0;
        if (!wasActive) {
          continue;
        }
        view.active = false;
        view.armor = 0;
        view.isUrgent = false;
        view.urgencyRatio = 0;
        if (animatedClearedIndices?.has(slot.index)) {
          continue;
        }
        if (expiredSet?.has(slot.index)) {
          this.shrinkOutSlot(view);
          continue;
        }
        this.clearSlotImmediately(view);
        continue;
      }

      const prevActive = view.active;
      const prevKind = view.kind;
      const prevArmor = view.armor;
      const nextArmor = slot.armor ?? 0;

      if (!prevActive || prevKind !== slot.kind) {
        this.activateSlotView(view, slot, true, isFrozen);
        continue;
      }

      view.elapsedMs = slot.elapsedMs ?? 0;
      view.durationMs = slot.durationMs ?? 0;
      view.armor = nextArmor;

      if (prevArmor !== nextArmor) {
        if (view.usingSheet && slot.kind === 'armor') {
          const sheetCfg = this.resolveSheetConfig('armor', nextArmor);
          if (sheetCfg && sheetCfg.idleKey !== view.sheetKey) {
            view.sheetKey = sheetCfg.idleKey;
            this.startIdleSheetLoop(view, false);
          }
        }
        this.syncCoat(view, !view.usingSheet && slot.kind === 'armor' && nextArmor > 0);
        if (
          prevArmor > 0
          && nextArmor === 0
          && update?.effect !== 'armor-break'
          && !this.scene.reducedMotion
        ) {
          this.scene.dropletEmitter.explode(10, view.restX, view.restY, 12, ARMOR_DROPLET_TINTS, { style: 'jazz' });
        }
      }

      if (view.exiting || view.isBusy) continue;
      const ratio = view.durationMs > 0 ? view.elapsedMs / view.durationMs : 0;
      const nextUrgent = !isFrozen && ratio >= 0.70;
      view.urgencyRatio = nextUrgent ? Math.min(1, (ratio - 0.70) / 0.30) : 0;
      if (nextUrgent === view.isUrgent) continue;
      view.isUrgent = nextUrgent;
      if (view.visualState === 'appearing') continue;
      view.visualState = nextUrgent ? 'urgent' : 'idle';
      if (!view.usingSheet || !view.actionSheetKey) continue;
      if (nextUrgent) {
        this.animator.stop(view.image);
        this.playActionFrame(view, 'urgent');
      } else {
        this.startIdleSheetLoop(view, false);
      }
    }
  }

  hitTest(x, y, radiusFactor = 0.54) {
    let selectedIndex = -1;
    let selectedDistance = Number.POSITIVE_INFINITY;
    for (let index = 0; index < this.slotViews.length; index += 1) {
      const view = this.slotViews[index];
      if (!view) continue;
      const distance = distanceBetween(x, y, view.restX, view.restY);
      const hitRadius = view.diameter * radiusFactor;
      if (distance <= hitRadius && distance < selectedDistance) {
        selectedIndex = index;
        selectedDistance = distance;
      }
    }
    return selectedIndex;
  }

  animateArmorBreakAt(index, amount) {
    const view = this.slotViews[index];
    if (!view) return;
    const { image, restX: x, restY: y, diameter } = view;
    this.stopSlotMotion(view, false);
    this.syncCoat(view, false);
    if (view.usingSheet) {
      const sheetCfg = this.resolveSheetConfig('armor', 0);
      if (sheetCfg) {
        view.sheetKey = sheetCfg.idleKey;
        const frames = getSheetFrames(view.sheetKey);
        if (frames[0]) this.applySheetFrame(view, view.sheetKey, frames[0].frame);
      }
      this.resetBubbleSprite(view);
      this.startIdleSheetLoop(view, false);
    } else {
      this.setBubbleTexture(view, view.idleTextureKey);
      this.resetBubbleSprite(view);
    }
    const restScale = view.baseScale;
    if (!this.scene.reducedMotion) {
      image.setScale(restScale * 1.22, restScale * 0.78);
      this.tweens.add({
        targets: image,
        scaleX: restScale,
        scaleY: restScale,
        duration: 200,
        ease: 'Jelly.Out',
      });
      this.scene.spawnRippleRing({
        x, y, radius: diameter * 0.38, strokeWidth: 9, color: 0xf4c048,
        strokeAlpha: 0.9, startScale: 0.65, endScale: 1.95, duration: 220,
      });
      const shards = new ArmorShardView(x, y, diameter * 0.62, { depth: 32 });
      this.scene.transientEffects.add(shards);
      this.tweens.add({
        targets: shards,
        progress: 1,
        alpha: 0,
        duration: 380,
        ease: 'Cubic.Out',
        onComplete: () => this.scene.destroyTransient(shards),
      });
      this.scene.dropletEmitter.explode(12, x, y, 10, ARMOR_DROPLET_TINTS, { style: 'jazz' });
    }
    if (amount > 0) this.floatScore(x, y, amount, false);
  }

  animateCorrectAt(index, large, amount, dropletPalette, options = {}) {
    const view = this.slotViews[index];
    if (!view) return;
    const { image } = view;
    const popKind = view.kind;
    this.stopSlotMotion(view, true);
    view.pendingPoints = amount;
    view.pendingLarge = large;
    view.active = false;
    view.exiting = false;
    view.isUrgent = false;
    view.urgencyRatio = 0;
    view.visualState = 'swelling';
    if (!isSkillKind(popKind)) {
      this.hideIcon(view);
    }
    this.syncCoat(view, false);
    if (view.usingSheet && view.actionSheetKey) {
      this.playActionFrame(view, 'swell');
    } else if (!view.usingSheet) {
      this.setBubbleTexture(view, view.swellKey);
    }
    this.resetBubbleSprite(view);
    if (this.scene.reducedMotion) {
      this.completeReducedClear(view, amount, large);
      return;
    }
    const anchorY = this.getSlotAnchorY(view);
    const baseAfterTex = view.baseScale;
    image.setScale(baseAfterTex * 1.22, baseAfterTex * 0.78);
    this.feedbackPhase = 'pressed-correct';
    view.pendingRelease = () => this.releaseCorrectBubble(view, large, amount, dropletPalette, popKind, options);
    this.tweens.add({
      targets: image,
      y: anchorY - 4,
      scaleX: baseAfterTex * 1.16,
      scaleY: baseAfterTex * 1.15,
      duration: 52,
      ease: 'Cubic.Out',
      onComplete: () => {
        if (!view.pendingRelease) return;
        const release = view.pendingRelease;
        view.pendingRelease = null;
        release();
      },
    });
  }

  releaseCorrectBubble(view, large, amount, dropletPalette, popKind = null, options = {}) {
    const { image, diameter, restX: x, restY: y } = view;
    const effectKind = popKind || view.kind || 'bubble';
    view.pendingRelease = null;
    this.stopSlotMotion(view, false);
    this.hideIcon(view);
    view.pendingPoints = 0;
    view.pendingLarge = false;
    view.isUrgent = false;
    view.urgencyRatio = 0;
    view.visualState = 'empty';
    view.kind = 'empty';
    this.feedbackPhase = 'released-correct';
    this.correctReleaseCount += 1;
    image.setVisible(false);

    const burstStyle = options?.burstStyle;
    if (burstStyle && SLOT_SPARK_THEMES[burstStyle]) {
      const popView = burstStyle === 'cannon-spark'
        ? new CannonSlotPopView(x, y, diameter * 0.56, 31)
        : new SlotSparkPopView(x, y, diameter * 0.56, burstStyle, 31);
      this.scene.transientEffects.add(popView);
      this.tweens.add({
        targets: popView,
        progress: 1,
        duration: 280,
        ease: 'Cubic.Out',
        onComplete: () => this.scene.destroyTransient(popView),
      });
      const fallbackTints = burstStyle === 'frost-shatter'
        ? FREEZE_DROPLET_TINTS
        : burstStyle === 'vortex-spark'
          ? VORTEX_DROPLET_TINTS
          : burstStyle === 'magnet-spark'
            ? MAGNET_DROPLET_TINTS
            : burstStyle === 'guard-spark'
              ? GUARD_DROPLET_TINTS
              : CANNON_DROPLET_TINTS;
      this.scene.dropletEmitter.explode(
        8,
        x,
        y,
        4,
        dropletPalette || fallbackTints,
        { style: burstStyle === 'frost-shatter' ? 'frost' : 'jazz' },
      );
    } else {
      const palette = getVfxPalette(effectKind);
      const burst = new ComicBurstView(x, y, diameter * (large ? 0.82 : 0.68), palette, { large, depth: 31 });
      this.scene.transientEffects.add(burst);
      this.tweens.add({
        targets: burst,
        progress: 1,
        duration: large ? 330 : 270,
        ease: 'Cubic.Out',
        onComplete: () => this.scene.destroyTransient(burst),
      });

      this.scene.spawnRippleRing({
        x, y, radius: diameter * 0.34, depth: 29, strokeWidth: large ? 11 : 8,
        color: 0xfff7e0, strokeAlpha: 0.9, startScale: 0.55,
        endScale: large ? 2.4 : 2.0, duration: large ? 280 : 230,
      });

      this.scene.dropletEmitter.explode(
        large ? 18 : 12,
        x,
        y,
        4,
        dropletPalette || POP_DROPLET_TINTS,
        { style: 'jazz' },
      );
      if (large) this.pulseBoard(0.99, 140);
    }
    if (amount > 0) this.floatScore(x, y, amount, large);
  }

  animateThornHitAt(index) {
    const view = this.slotViews[index];
    if (!view) return;
    const { restX: x, restY: y, diameter } = view;
    view.active = false;
    view.exiting = false;
    view.isUrgent = false;
    view.urgencyRatio = 0;
    view.visualState = 'empty';
    view.kind = 'empty';
    this.stopSlotMotion(view, false);
    this.hideIcon(view);
    this.syncCoat(view, false);
    view.image.setVisible(false);
    this.feedbackPhase = 'wobbling-wrong';
    this.wrongWobbleCount += 1;
    if (!this.scene.reducedMotion) {
      const burst = new ComicBurstView(x, y, diameter * 0.82, getVfxPalette('thorn'), { large: true, depth: 31 });
      this.scene.transientEffects.add(burst);
      this.tweens.add({
        targets: burst,
        progress: 1,
        duration: 320,
        ease: 'Cubic.Out',
        onComplete: () => this.scene.destroyTransient(burst),
      });
      this.scene.spawnRippleRing({
        x, y, radius: diameter * 0.42, depth: 29, strokeWidth: 11,
        color: 0xc92434, strokeAlpha: 0.92, startScale: 0.6, endScale: 2.1, duration: 280,
      });
      this.scene.dropletEmitter.explode(16, x, y, 10, THORN_DROPLET_TINTS, { style: 'jazz' });
    }
    this.pulseBoard(0.98, 160);
    this.scene.needsRender = true;
  }

  animateEmptySoftMissAt(index) {
    const view = this.slotViews[index];
    if (!view) return;
    const { restX: x, restY: y, diameter } = view;
    if (!this.scene.reducedMotion) {
      this.scene.spawnRippleRing({
        x, y, radius: diameter * 0.36, depth: 28, strokeWidth: 5,
        color: 0xd0e8ec, strokeAlpha: 0.65, startScale: 0.48, endScale: 1.32, duration: 220,
      });
    }
    this.scene.needsRender = true;
  }

  animateVortex(affectedIndices = [], devouredGoodIndices = [], encoreIndices = []) {
    if (!this.scene.reducedMotion) {
      const spiral = new VortexSpiralView(
        WIDTH / 2,
        BOARD_CENTER_Y,
        Math.max(BOARD_PLAY_WIDTH, BOARD_PLAY_HEIGHT) * 0.48,
        34,
      );
      this.scene.transientEffects.add(spiral);
      this.tweens.chain(spiral, [
        { scale: 1.05, rotation: Math.PI * 1.4, alpha: 0.96, duration: 220, ease: 'Cubic.Out' },
        { scale: 1.24, rotation: Math.PI * 2.5, alpha: 0, duration: 240, ease: 'Cubic.In' },
      ], () => this.scene.destroyTransient(spiral));
      this.scene.dropletEmitter.explode(24, WIDTH / 2, BOARD_CENTER_Y, 16, VORTEX_DROPLET_TINTS, { style: 'jazz' });
      this.pulseBoard(0.968, 220);
      for (const idx of affectedIndices) {
        const view = this.slotViews[idx];
        if (!view) continue;
        this.scene.dropletEmitter.explode(8, view.restX, view.restY, 10, VORTEX_DROPLET_TINTS, { style: 'jazz' });
      }
      for (const idx of devouredGoodIndices) {
        const view = this.slotViews[idx];
        if (!view) continue;
        const midX = (view.restX + WIDTH / 2) / 2;
        const midY = (view.restY + BOARD_CENTER_Y) / 2;
        const arc = new ChainArcView(view.restX, view.restY, WIDTH / 2, BOARD_CENTER_Y, 33, {
          mode: 'suction',
          controlX: midX + (view.restX < WIDTH / 2 ? -32 : 32),
          controlY: midY - 24,
          outerColor: 'rgba(155, 102, 242, 0.84)',
          innerColor: 'rgba(255, 247, 224, 0.96)',
          starColor: '#f4c048',
          outerWidth: 12,
          innerWidth: 3.5,
          starRadius: 12,
        });
        this.scene.transientEffects.add(arc);
        this.tweens.chain(arc, [
          { progress: 1, duration: 135, ease: 'Cubic.Out' },
          { alpha: 0, duration: 175, ease: 'Sine.Out' },
        ], () => this.scene.destroyTransient(arc));
      }
      for (const idx of encoreIndices) {
        const view = this.slotViews[idx];
        if (!view) continue;
        const beacon = new EncoreBeaconView(view.restX, view.restY, view.diameter * 0.58, 32);
        this.scene.transientEffects.add(beacon);
        this.tweens.add({
          targets: beacon,
          progress: 1,
          duration: 520,
          delay: 140,
          ease: 'Cubic.Out',
          onComplete: () => this.scene.destroyTransient(beacon),
        });
      }
    }
    for (const idx of devouredGoodIndices) {
      this.animateCorrectAt(idx, true, 0, VORTEX_DROPLET_TINTS, { burstStyle: 'vortex-spark' });
    }
    this.scene.needsRender = true;
  }

  animateGuardBurst(index, outcome = 'shield') {
    const view = Number.isInteger(index) ? this.slotViews[index] : null;
    const x = view ? view.restX : WIDTH / 2;
    const y = view ? view.restY : BOARD_CENTER_Y;
    if (!this.scene.reducedMotion) {
      const ripple = new ShieldRippleView(x, y, (view?.diameter || 100) * 1.25, {
        withHeart: outcome === 'heal' || outcome === 'shield',
        mode: outcome,
        depth: 33,
      });
      this.scene.transientEffects.add(ripple);
      this.tweens.add({
        targets: ripple,
        progress: 1,
        duration: 480,
        ease: 'Linear',
        onComplete: () => this.scene.destroyTransient(ripple),
      });
      this.scene.dropletEmitter.explode(18, x, y, 16, GUARD_DROPLET_TINTS, { style: 'jazz' });
      this.pulseBoard(0.98, 180);
    }
    this.scene.needsRender = true;
  }

  animateShieldBlock(index) {
    const view = Number.isInteger(index) ? this.slotViews[index] : null;
    const x = view ? view.restX : WIDTH / 2;
    const y = view ? view.restY : BOARD_CENTER_Y;
    if (view && view.active) {
      view.active = false;
      view.exiting = false;
      view.isUrgent = false;
      view.urgencyRatio = 0;
      view.visualState = 'empty';
      view.kind = 'empty';
      this.stopSlotMotion(view, false);
      this.hideIcon(view);
      this.syncCoat(view, false);
      view.image.setVisible(false);
    }
    if (!this.scene.reducedMotion) {
      const ripple = new ShieldRippleView(x, y, (view?.diameter || 110) * 1.32, {
        withHeart: false,
        mode: 'block',
        depth: 33,
      });
      this.scene.transientEffects.add(ripple);
      this.tweens.add({
        targets: ripple,
        progress: 1,
        duration: 440,
        ease: 'Linear',
        onComplete: () => this.scene.destroyTransient(ripple),
      });
      this.scene.dropletEmitter.explode(18, x, y, 14, GUARD_DROPLET_TINTS, { style: 'jazz' });
      this.pulseBoard(0.976, 170);
    }
    this.scene.needsRender = true;
  }

  animateFreezeBurst(clearedIndices = []) {
    if (this.scene.reducedMotion) return;
    const frost = new FrostBurstView(WIDTH / 2, BOARD_CENTER_Y, Math.min(BOARD_PLAY_WIDTH, BOARD_PLAY_HEIGHT) * 0.62, { depth: 33 });
    this.scene.transientEffects.add(frost);
    this.tweens.add({
      targets: frost,
      progress: 1,
      duration: 520,
      ease: 'Linear',
      onComplete: () => this.scene.destroyTransient(frost),
    });
    for (const idx of clearedIndices) {
      const view = this.slotViews[idx];
      if (!view) continue;
      const shatter = new SlotSparkPopView(view.restX, view.restY, view.diameter * 0.58, 'frost-shatter', 32);
      this.scene.transientEffects.add(shatter);
      this.tweens.add({
        targets: shatter,
        progress: 1,
        duration: 320,
        ease: 'Cubic.Out',
        onComplete: () => this.scene.destroyTransient(shatter),
      });
      this.scene.dropletEmitter.explode(8, view.restX, view.restY, 8, FREEZE_DROPLET_TINTS, { style: 'frost' });
    }
    this.scene.dropletEmitter.explode(20, WIDTH / 2, BOARD_CENTER_Y, 24, FREEZE_DROPLET_TINTS, { style: 'frost' });
    this.scene.needsRender = true;
  }

  animateMagnetBurst() {
    if (this.scene.reducedMotion) return;
    const activation = new MagnetActivationView(WIDTH / 2, BOARD_CENTER_Y, BOARD_FRAME_WIDTH, BOARD_FRAME_HEIGHT, 33);
    this.scene.transientEffects.add(activation);
    this.tweens.add({
      targets: activation,
      progress: 1,
      duration: 480,
      ease: 'Sine.Out',
      onComplete: () => this.scene.destroyTransient(activation),
    });
    this.scene.dropletEmitter.explode(20, WIDTH / 2, BOARD_CENTER_Y, 18, MAGNET_DROPLET_TINTS, { style: 'jazz' });
    this.pulseBoard(0.978, 190);
    this.scene.needsRender = true;
  }

  animateMagnetArc(fromIndex, toIndex) {
    const fromView = this.slotViews[fromIndex];
    const toView = this.slotViews[toIndex];
    if (!fromView || !toView) return;
    if (!this.scene.reducedMotion) {
      const midX = (fromView.restX + toView.restX) / 2;
      const midY = (fromView.restY + toView.restY) / 2;
      const arc = new ChainArcView(fromView.restX, fromView.restY, toView.restX, toView.restY, 33, {
        mode: 'lightning',
        jaggedAmp: 20,
        controlX: midX + (fromView.restY < toView.restY ? -24 : 24),
        controlY: midY - 26,
        outerColor: 'rgba(224, 79, 138, 0.88)',
        innerColor: 'rgba(255, 247, 224, 0.99)',
        starColor: '#f4c048',
        outerWidth: 13,
        innerWidth: 4.5,
        starRadius: 15,
      });
      this.scene.transientEffects.add(arc);
      this.tweens.chain(arc, [
        { progress: 1, duration: 115, ease: 'Cubic.Out' },
        { alpha: 0, duration: 175, ease: 'Sine.Out' },
      ], () => this.scene.destroyTransient(arc));
      this.scene.dropletEmitter.explode(12, toView.restX, toView.restY, 10, MAGNET_DROPLET_TINTS, { style: 'jazz' });
    }
    this.animateCorrectAt(toIndex, true, 0, MAGNET_DROPLET_TINTS, { burstStyle: 'magnet-spark' });
    this.scene.needsRender = true;
  }

  animateRushBurst() {
    if (this.scene.reducedMotion) return;
    const beam = new SpotlightBeamView(WIDTH / 2, BOARD_CENTER_Y, BOARD_FRAME_WIDTH, BOARD_FRAME_HEIGHT, {
      mode: 'spotlight',
      depth: 31,
    });
    this.scene.transientEffects.add(beam);
    this.tweens.add({
      targets: beam,
      progress: 1,
      duration: 680,
      ease: 'Sine.Out',
      onComplete: () => this.scene.destroyTransient(beam),
    });
    this.scene.dropletEmitter.explode(22, WIDTH / 2, BOARD_CENTER_Y, 20, GOLDEN_DROPLET_TINTS, { style: 'notes', upwardBias: true });
    this.pulseBoard(0.972, 220);
    this.scene.needsRender = true;
  }

  animateCannonBurst() {
    if (this.scene.reducedMotion) return;
    const activation = new CannonActivationView(WIDTH / 2, BOARD_CENTER_Y, BOARD_FRAME_WIDTH, BOARD_FRAME_HEIGHT, 33);
    this.scene.transientEffects.add(activation);
    this.tweens.add({
      targets: activation,
      progress: 1,
      duration: 480,
      ease: 'Sine.Out',
      onComplete: () => this.scene.destroyTransient(activation),
    });
    this.scene.dropletEmitter.explode(24, WIDTH / 2, BOARD_CENTER_Y, 20, CANNON_DROPLET_TINTS, { style: 'jazz' });
    this.pulseBoard(0.972, 200);
    this.scene.needsRender = true;
  }

  animateCannonBlast(blast) {
    if (!blast) return;
    const cols = Math.max(1, Math.round(BOARD_PLAY_WIDTH / this.cellWidth));
    const rows = Math.max(1, Math.round(BOARD_PLAY_HEIGHT / this.cellHeight));
    const originView = this.slotViews[blast.originIndex];
    if (originView && !this.scene.reducedMotion) {
      const leftX = this.startX - this.cellWidth * 0.42;
      const rightX = this.startX + (cols - 1) * this.cellWidth + this.cellWidth * 0.42;
      const topY = this.startY - this.cellHeight * 0.42;
      const bottomY = this.startY + (rows - 1) * this.cellHeight + this.cellHeight * 0.42;
      const crossView = new CannonBlastView(
        originView.restX,
        originView.restY,
        leftX,
        rightX,
        topY,
        bottomY,
        33,
      );
      this.scene.transientEffects.add(crossView);
      this.tweens.add({
        targets: crossView,
        progress: 1,
        duration: 380,
        ease: 'Linear',
        onComplete: () => this.scene.destroyTransient(crossView),
      });
      this.pulseBoard(0.982, 160);
    }

    for (const idx of blast.crossIndices ?? []) {
      this.animateCorrectAt(idx, true, 0, CANNON_DROPLET_TINTS, { burstStyle: 'cannon-spark' });
    }
    for (const idx of blast.chainIndices ?? []) {
      this.animateCorrectAt(idx, true, 0, CANNON_DROPLET_TINTS, { burstStyle: 'cannon-spark' });
    }
    for (const idx of blast.detonatedThornIndices ?? []) {
      const thornView = this.slotViews[idx];
      if (!thornView) continue;
      const { restX: x, restY: y, row, col } = thornView;
      thornView.active = false;
      this.clearSlotImmediately(thornView);
      if (!this.scene.reducedMotion) {
        const r0 = Math.max(0, row - 1);
        const r1 = Math.min(rows - 1, row + 1);
        const c0 = Math.max(0, col - 1);
        const c1 = Math.min(cols - 1, col + 1);
        const bounds = {
          x: this.startX + c0 * this.cellWidth - this.cellWidth * 0.48,
          y: this.startY + r0 * this.cellHeight - this.cellHeight * 0.48,
          w: (c1 - c0 + 1) * this.cellWidth - this.cellWidth * 0.04,
          h: (r1 - r0 + 1) * this.cellHeight - this.cellHeight * 0.04,
        };
        const detonation = new CannonDetonationView(x, y, bounds, 34);
        this.scene.transientEffects.add(detonation);
        this.tweens.add({
          targets: detonation,
          progress: 1,
          duration: 460,
          ease: 'Linear',
          onComplete: () => this.scene.destroyTransient(detonation),
        });
        this.scene.dropletEmitter.explode(18, x, y, 14, CANNON_DROPLET_TINTS, { style: 'jazz' });
      }
    }
    this.scene.needsRender = true;
  }

  animateWaveClearSweep(waveTheme = 'standard') {
    if (this.scene.reducedMotion) return;
    const color = waveTheme === 'armor-rush' ? '#c7a3ff' : '#f4c048';
    const sweep = new SpotlightBeamView(WIDTH / 2, BOARD_CENTER_Y, BOARD_FRAME_WIDTH, BOARD_FRAME_HEIGHT, {
      mode: 'wave-sweep',
      color,
      depth: 34,
    });
    this.scene.transientEffects.add(sweep);
    this.tweens.add({
      targets: sweep,
      progress: 1,
      alpha: 0,
      duration: 540,
      ease: 'Cubic.Out',
      onComplete: () => this.scene.destroyTransient(sweep),
    });
    this.scene.dropletEmitter.explode(14, WIDTH / 2, BOARD_CENTER_Y, 28, GOLDEN_DROPLET_TINTS, { style: 'notes', upwardBias: true });
    this.scene.needsRender = true;
  }

  applyReducedMotion(reduced) {
    if (!reduced) {
      for (const view of this.slotViews) {
        if (view.usingSheet && view.active && !view.exiting) {
          if (view.isUrgent && view.actionSheetKey) {
            this.playActionFrame(view, 'urgent');
          } else {
            this.startIdleSheetLoop(view, true);
          }
        }
      }
      return;
    }
    this.feedbackPhase = 'idle';
    this.tweens.killTweensOf(this.board);
    this.board.setScale(this.boardBaseScaleX, this.boardBaseScaleY);
    for (const view of this.slotViews) {
      const hadPending = Boolean(view.pendingRelease);
      const { pendingPoints, pendingLarge } = view;
      this.stopSlotMotion(view, false, { flushPending: false });
      if (!view.active) {
        view.exiting = false;
        view.isUrgent = false;
        view.urgencyRatio = 0;
        view.visualState = 'empty';
        view.kind = 'empty';
        if (hadPending) this.completeReducedClear(view, pendingPoints, Boolean(pendingLarge));
        else {
          view.image.setVisible(false);
          this.hideIcon(view);
          this.syncCoat(view, false);
        }
      } else {
        view.visualState = view.isUrgent ? 'urgent' : 'idle';
        if (view.usingSheet) {
          if (view.isUrgent && view.actionSheetKey) {
            this.playActionFrame(view, 'urgent');
          } else {
            const frames = getSheetFrames(view.sheetKey);
            if (frames[0]) this.applySheetFrame(view, view.sheetKey, frames[0].frame);
          }
        } else {
          this.setBubbleTexture(view, view.idleTextureKey);
        }
        this.resetBubbleSprite(view);
      }
    }
  }

  clear() {
    for (const view of this.slotViews) {
      this.stopSlotMotion(view, false, { flushPending: false });
      if (view.coatSprite) {
        this.tweens.killTweensOf(view.coatSprite);
        view.coatSprite.destroy();
      }
      if (view.iconSprite) {
        this.tweens.killTweensOf(view.iconSprite);
        view.iconSprite.destroy();
      }
      view.image.destroy();
    }
    this.slotViews = [];
    this.currentBoardKey = '';
  }

  getTransformedDebugState() {
    return this.slotViews
      .map((view, index) => ({
        index,
        kind: view.kind,
        texture: view.image.textureKey,
        scaleX: Number((view.image.scaleX / view.baseScale).toFixed(2)),
        scaleY: Number((view.image.scaleY / view.baseScale).toFixed(2)),
        angle: Math.round(view.image.angle),
        alpha: Number(view.image.alpha.toFixed(2)),
        visible: view.image.visible,
      }))
      .filter((bubble) => bubble.visible && (bubble.scaleX !== 1 || bubble.scaleY !== 1 || bubble.angle !== 0 || bubble.alpha !== 1));
  }
}
