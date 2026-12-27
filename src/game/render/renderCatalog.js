import { SPRITE_MANIFEST, getActionClipFrames, getSheetFrames } from './spriteManifest.js';

export { SPRITE_MANIFEST, getActionClipFrames, getSheetFrames };

export const WIDTH = 720;
export const HEIGHT = 1460;
export const BOARD_CENTER_Y = 778;
export const BOARD_FRAME_WIDTH = 668;
export const BOARD_FRAME_HEIGHT = 936;
export const BOARD_PLAY_WIDTH = 528;
export const BOARD_PLAY_HEIGHT = 792;

export const BUBBLE_TEXTURE_SIZE = 512;
export const FONT_FAMILY = '"Avenir Next Rounded", "PingFang SC", sans-serif';

export const COMBAT_TEXT_Y = 266;

export const INK_COLOR = '#1b1411';

export const SKILL_EFFECTS = ['skill-freeze', 'skill-vortex', 'skill-magnet', 'skill-rush', 'skill-guard', 'skill-cannon'];

export const SKILL_ICON_SIZE_RATIO = 0.78;

export const SKILL_ICON_KEYS = {
  'skill-freeze': 'skill-freeze',
  'skill-vortex': 'skill-vortex',
  'skill-magnet': 'skill-magnet',
  'skill-rush': 'skill-rush',
  'skill-guard': 'skill-guard',
  'skill-cannon': 'skill-cannon',
};

export const CHARACTER_SHEETS = {
  bubble: { idle: 'target-sheep-idle', action: 'target-sheep-action' },
  golden: { idle: 'golden-sheep-idle', action: null },
  armor: { idle: 'armor-sheep-intact', crackedIdle: 'armor-sheep-cracked', action: null },
  thorn: { idle: 'hazard-bomb-sheep-idle', action: null },
};

const DEFAULT_SHEET_ANCHOR_Y = 216 / 224;

export const SHEET_ANCHOR_Y = Object.fromEntries(
  Object.entries(SPRITE_MANIFEST?.sheets ?? {})
    .filter(([, sheet]) => Number.isFinite(sheet?.anchorY))
    .map(([key, sheet]) => [key, sheet.anchorY]),
);

export function getSheetAnchorY(sheetKey) {
  return SHEET_ANCHOR_Y[sheetKey] ?? DEFAULT_SHEET_ANCHOR_Y;
}

export const VFX_PALETTES = {
  bubble: {
    primary: '#4fd1c5',
    secondary: '#fff7e0',
    accent: '#f4c048',
    puff: '#fff4d9',
    ink: INK_COLOR,
  },
  golden: {
    primary: '#f4c048',
    secondary: '#fff6c7',
    accent: '#ff9f1c',
    puff: '#fff3cc',
    ink: INK_COLOR,
  },
  armor: {
    primary: '#8e9aaf',
    secondary: '#d4a144',
    accent: '#c7a3ff',
    puff: '#ede7d9',
    ink: INK_COLOR,
  },
  thorn: {
    primary: '#c92434',
    secondary: '#ff7a59',
    accent: '#ffd166',
    puff: '#f7d8d0',
    ink: INK_COLOR,
  },
  'skill-freeze': {
    primary: '#4ea8de',
    secondary: '#d6f3ff',
    accent: '#fff7e0',
    puff: '#e8f7ff',
    ink: INK_COLOR,
  },
  'skill-vortex': {
    primary: '#9b66f2',
    secondary: '#f4c048',
    accent: '#f0e2ff',
    puff: '#f1e7ff',
    ink: INK_COLOR,
  },
  'skill-magnet': {
    primary: '#e04f8a',
    secondary: '#fff7e0',
    accent: '#f4c048',
    puff: '#ffe9f1',
    ink: INK_COLOR,
  },
  'skill-rush': {
    primary: '#f4c048',
    secondary: '#fff6cc',
    accent: '#ff8a24',
    puff: '#fff3cc',
    ink: INK_COLOR,
  },
  'skill-guard': {
    primary: '#27c993',
    secondary: '#f4c048',
    accent: '#ff6b8b',
    puff: '#e3faf0',
    ink: INK_COLOR,
  },
  'skill-cannon': {
    primary: '#ff6b35',
    secondary: '#fff7e0',
    accent: '#ffd166',
    puff: '#ffeedd',
    ink: INK_COLOR,
  },
};

export function getVfxPalette(kind) {
  return VFX_PALETTES[kind] || VFX_PALETTES.bubble;
}

export const SKILL_ACCENTS = {
  'skill-freeze': { hex: '#4ea8de', label: '寒霜沙漏！' },
  'skill-vortex': { hex: '#9b66f2', label: '秘法戏帽！' },
  'skill-magnet': { hex: '#e04f8a', label: '雷音磁铁！' },
  'skill-rush': { hex: '#f5b700', label: '黄金号角！' },
  'skill-guard': { hex: '#27c993', label: '翡翠护符！' },
  'skill-cannon': { hex: '#ff6b35', label: '舞台礼炮！' },
};

export const POP_DROPLET_TINTS = [0x63d6c5, 0xffe066, 0xff9de2, 0xffffff];
export const GOLDEN_DROPLET_TINTS = [0xffe066, 0xffb703, 0xfff3b0, 0xffffff];
export const ARMOR_DROPLET_TINTS = [0xc688ff, 0x9b66f2, 0xffa6d6, 0xffffff];
export const MAGNET_DROPLET_TINTS = [0xff6fa5, 0xffd66b, 0x6ee7b7, 0x60a5fa, 0xc084fc];
export const VORTEX_DROPLET_TINTS = [0x9b66f2, 0xc7a3ff, 0x7c4dff, 0xffffff];
export const FREEZE_DROPLET_TINTS = [0x4ea8de, 0xb8ecff, 0xe0f8ff, 0xffffff];
export const GUARD_DROPLET_TINTS = [0x27c993, 0x7ef3c8, 0xff8fab, 0xffffff];
export const THORN_DROPLET_TINTS = [0xc9385f, 0x7a1c42, 0xff7597, 0x431231];
export const CANNON_DROPLET_TINTS = [0xff6b35, 0xffd166, 0xf4c048, 0xfff7e0];

const TARGET_TEXTURE_SET = {
  idle: 'bubble-target',
  blink: 'bubble-target-blink',
  press: 'bubble-target-press',
  swell: 'bubble-target-swell',
};
const COUNTER_TEXTURE_SET = {
  idle: 'bubble-counter',
  blink: 'bubble-counter-blink',
  press: 'bubble-counter-press',
  swell: 'bubble-counter-swell',
};
const NORMAL_TEXTURE_SET = {
  idle: 'bubble-normal',
  blink: 'bubble-normal-blink',
  press: 'bubble-normal-wobble',
  swell: 'bubble-normal',
};

export const BUBBLE_TEXTURES = {
  normal: NORMAL_TEXTURE_SET,
  target: TARGET_TEXTURE_SET,
  counter: COUNTER_TEXTURE_SET,
};

export function isSkillKind(kind) {
  return typeof kind === 'string' && kind.startsWith('skill-');
}

export function resolveBubbleTextures(slot) {
  if (!slot || !slot.active || slot.kind === 'empty') return BUBBLE_TEXTURES.normal;
  if (slot.kind === 'thorn') return BUBBLE_TEXTURES.counter;
  if (isSkillKind(slot.kind)) return BUBBLE_TEXTURES.normal;
  return BUBBLE_TEXTURES.target;
}

export class TextureAtlas {
  constructor(images) {
    this.images = images;
    this.scaled = new Map();
  }

  getTexture(key) {
    return this.images?.get(key) || null;
  }

  hasTexture(key) {
    return Boolean(this.images?.has(key) && this.images.get(key));
  }

  getSheetImage(sheetKey) {
    return this.getTexture(sheetKey);
  }

  resolveSkillIconKey(kind) {
    const key = SKILL_ICON_KEYS[kind];
    return key && this.hasTexture(key) ? key : null;
  }

  getScaledTexture(key, targetWidth, targetHeight = targetWidth) {
    const cacheKey = `${key}:${targetWidth}x${targetHeight}`;
    const cached = this.scaled.get(cacheKey);
    if (cached) return cached;
    const source = this.getTexture(key);
    if (!source) return null;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(targetWidth));
    canvas.height = Math.max(1, Math.round(targetHeight));
    const context = canvas.getContext('2d');
    if (context) {
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
    }
    this.scaled.set(cacheKey, canvas);
    return canvas;
  }

  getCoverTexture(key, targetWidth, targetHeight) {
    const dstW = Math.max(1, Math.round(targetWidth));
    const dstH = Math.max(1, Math.round(targetHeight));
    const cacheKey = `cover:${key}:${dstW}x${dstH}`;
    const cached = this.scaled.get(cacheKey);
    if (cached) return cached;
    const source = this.getTexture(key);
    if (!source) return null;

    const srcW = Math.max(1, source.naturalWidth || source.width || dstW);
    const srcH = Math.max(1, source.naturalHeight || source.height || dstH);
    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const context = canvas.getContext('2d');
    if (context) {
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      const srcAspect = srcW / srcH;
      const dstAspect = dstW / dstH;
      let sx = 0;
      let sy = 0;
      let sw = srcW;
      let sh = srcH;
      if (srcAspect > dstAspect) {
        sw = srcH * dstAspect;
        sx = (srcW - sw) / 2;
      } else if (srcAspect < dstAspect) {
        sh = srcW / dstAspect;
        sy = (srcH - sh) / 2;
      }
      context.drawImage(source, sx, sy, sw, sh, 0, 0, dstW, dstH);
    }
    this.scaled.set(cacheKey, canvas);
    return canvas;
  }

  getThreeSliceTexture(key, targetWidth, targetHeight, topRatio = 0.24, bottomRatio = 0.24) {
    const dstW = Math.max(1, Math.round(targetWidth));
    const dstH = Math.max(1, Math.round(targetHeight));
    const cacheKey = `3slice:${key}:${dstW}x${dstH}:${topRatio}:${bottomRatio}`;
    const cached = this.scaled.get(cacheKey);
    if (cached) return cached;
    const source = this.getTexture(key);
    if (!source) return null;

    const srcW = Math.max(1, source.naturalWidth || source.width || dstW);
    const srcH = Math.max(1, source.naturalHeight || source.height || dstH);
    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const context = canvas.getContext('2d');
    if (context) {
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      const aspectDelta = Math.abs((srcW / srcH) - (dstW / dstH));
      if (aspectDelta <= 0.06) {
        context.drawImage(source, 0, 0, dstW, dstH);
      } else {
        const srcTopH = Math.round(srcH * topRatio);
        const srcBottomH = Math.round(srcH * bottomRatio);
        const srcMidH = srcH - srcTopH - srcBottomH;
        const scaleX = dstW / srcW;
        const dstTopH = Math.round(srcTopH * scaleX);
        const dstBottomH = Math.round(srcBottomH * scaleX);
        const dstMidH = dstH - dstTopH - dstBottomH;
        const SLICE_OVERLAP_PX = 1;
        if (srcMidH > 0 && dstMidH > 0) {
          context.drawImage(source, 0, 0, srcW, srcTopH, 0, 0, dstW, dstTopH);
          context.drawImage(
            source,
            0,
            srcTopH,
            srcW,
            srcMidH,
            0,
            Math.max(0, dstTopH - SLICE_OVERLAP_PX),
            dstW,
            dstMidH + SLICE_OVERLAP_PX * 2,
          );
          context.drawImage(source, 0, srcH - srcBottomH, srcW, srcBottomH, 0, dstH - dstBottomH, dstW, dstBottomH);
        } else {
          context.drawImage(source, 0, 0, dstW, dstH);
        }
      }
    }
    this.scaled.set(cacheKey, canvas);
    return canvas;
  }

  prewarm() {
    const defaultCell = BOARD_PLAY_WIDTH / 4;
    if (this.images?.has('slot-hole')) {
      this.getScaledTexture('slot-hole', Math.ceil(defaultCell * 0.96));
    }
    const defaultDiameter = defaultCell * 0.86;
    const defaultBubbleSize = Math.ceil(defaultDiameter);
    const bubbleKeys = new Set([
      ...Object.values(BUBBLE_TEXTURES).flatMap((set) => Object.values(set)),
      'bubble-jelly-coat',
    ]);
    for (const key of bubbleKeys) {
      if (this.images?.has(key)) {
        this.getScaledTexture(key, defaultBubbleSize);
      }
    }
    const defaultSkillIconSize = Math.round(defaultDiameter * SKILL_ICON_SIZE_RATIO);
    for (const key of Object.values(SKILL_ICON_KEYS)) {
      if (this.images?.has(key)) {
        this.getScaledTexture(key, defaultSkillIconSize);
      }
    }
  }
}
