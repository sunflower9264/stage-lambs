export const DEFAULT_CINEMA_PRESET = 'standard';
export const FILM_FRAME_MS = 72;

export const CINEMA_PRESETS = Object.freeze({
  off: Object.freeze({ enabled: false }),
  subtle: Object.freeze({
    enabled: true,
    grainOpacity: 0.24,
    flickerOpacity: 0.018,
    vignetteEdgeAlpha: 0.34,
    tintAlpha: 0.028,
    blackLiftAlpha: 0.025,
    warmWashAlpha: 0.025,
    spotlightAlpha: 0.14,
    scratchChance: 0.22,
    dustCount: 2,
    impactFringePx: 1.5,
  }),
  standard: Object.freeze({
    enabled: true,
    grainOpacity: 0.36,
    flickerOpacity: 0.030,
    vignetteEdgeAlpha: 0.44,
    tintAlpha: 0.045,
    blackLiftAlpha: 0.045,
    warmWashAlpha: 0.042,
    spotlightAlpha: 0.20,
    scratchChance: 0.36,
    dustCount: 3,
    impactFringePx: 2.2,
  }),
  heavy: Object.freeze({
    enabled: true,
    grainOpacity: 0.52,
    flickerOpacity: 0.045,
    vignetteEdgeAlpha: 0.56,
    tintAlpha: 0.072,
    blackLiftAlpha: 0.075,
    warmWashAlpha: 0.068,
    spotlightAlpha: 0.26,
    scratchChance: 0.52,
    dustCount: 5,
    impactFringePx: 3.0,
  }),
});

const grainUrlCache = new Map();
const contextGradientCache = new WeakMap();

function getCachedGradient(context, key, build) {
  let cache = contextGradientCache.get(context);
  if (!cache) {
    cache = new Map();
    contextGradientCache.set(context, cache);
  }
  let grad = cache.get(key);
  if (!grad) {
    grad = build();
    if (cache.size >= 48) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, grad);
  }
  return grad;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function hash01(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function createMulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function resolveCinemaPreset(search = '') {
  let presetId = DEFAULT_CINEMA_PRESET;
  if (typeof search === 'string' && search.trim().length > 0) {
    const trimmed = search.trim();
    const query = trimmed.startsWith('?') ? trimmed.slice(1) : trimmed;
    const params = new URLSearchParams(query);
    const paramValue = params.get('film');
    const candidate = (paramValue ?? trimmed).trim().toLowerCase();
    if (Object.prototype.hasOwnProperty.call(CINEMA_PRESETS, candidate)) {
      presetId = candidate;
    }
  }
  return Object.freeze({ id: presetId, ...CINEMA_PRESETS[presetId] });
}

export function getFilmTick(visualTimeMs = 0, reducedMotion = false) {
  if (reducedMotion) return 0;
  const safeMs = Number.isFinite(visualTimeMs) ? Math.max(0, visualTimeMs) : 0;
  return Math.floor(safeMs / FILM_FRAME_MS);
}

export function createFilmGrainDataUrl(size = 160) {
  const dim = Math.max(16, Math.min(512, Math.round(Number.isFinite(size) ? size : 160)));
  if (grainUrlCache.has(dim)) {
    return grainUrlCache.get(dim);
  }
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }

  try {
    const canvas = document.createElement('canvas');
    if (!canvas || typeof canvas.getContext !== 'function' || typeof canvas.toDataURL !== 'function') {
      return null;
    }
    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof ctx.createImageData !== 'function' || typeof ctx.putImageData !== 'function') {
      return null;
    }

    const imageData = ctx.createImageData(dim, dim);
    const pixels = imageData?.data;
    if (!pixels || pixels.length < dim * dim * 4) {
      return null;
    }

    const rand = createMulberry32(0x19305f11 ^ dim);
    const total = dim * dim;
    const raw = new Float32Array(total);
    for (let i = 0; i < total; i += 1) {
      // Triangular distribution approximates organic silver-halide density better than uniform white noise.
      raw[i] = (rand() + rand() - 1);
    }

    // Periodic 3x3 correlation pass creates tileable ~2px organic halide clumps with zero edge seams.
    for (let y = 0; y < dim; y += 1) {
      const yPrev = (y - 1 + dim) % dim;
      const yNext = (y + 1) % dim;
      const rowCurr = y * dim;
      const rowPrev = yPrev * dim;
      const rowNext = yNext * dim;

      for (let x = 0; x < dim; x += 1) {
        const xPrev = (x - 1 + dim) % dim;
        const xNext = (x + 1) % dim;

        const center = raw[rowCurr + x];
        const ortho = (
          raw[rowCurr + xPrev]
          + raw[rowCurr + xNext]
          + raw[rowPrev + x]
          + raw[rowNext + x]
        );
        const diag = (
          raw[rowPrev + xPrev]
          + raw[rowPrev + xNext]
          + raw[rowNext + xPrev]
          + raw[rowNext + xNext]
        );

        const clumped = center * 0.42 + ortho * 0.11 + diag * 0.035;
        const halide = clumped * 0.78 + center * 0.22;
        const mag = clamp(Math.abs(halide) * 1.45, 0, 1);

        const idx = (rowCurr + x) * 4;
        if (halide >= 0) {
          pixels[idx] = 255;
          pixels[idx + 1] = 236;
          pixels[idx + 2] = 196;
          pixels[idx + 3] = Math.round(mag * 88);
        } else {
          pixels[idx] = 24;
          pixels[idx + 1] = 14;
          pixels[idx + 2] = 9;
          pixels[idx + 3] = Math.round(mag * 116);
        }
      }
    }

    ctx.putImageData(imageData, 0, 0);
    const dataUrl = canvas.toDataURL('image/png');
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
      return null;
    }
    grainUrlCache.set(dim, dataUrl);
    return dataUrl;
  } catch {
    return null;
  }
}

export function applyCinemaPresetToShell(shellEl, preset) {
  if (!shellEl) return null;
  const resolved = typeof preset === 'string'
    ? resolveCinemaPreset(preset)
    : (preset && typeof preset === 'object' && 'enabled' in preset
      ? { id: preset.id ?? (preset.enabled ? DEFAULT_CINEMA_PRESET : 'off'), ...preset }
      : resolveCinemaPreset());

  if (typeof shellEl.setAttribute === 'function') {
    shellEl.setAttribute('data-cinema-preset', resolved.id);
  } else if (shellEl.dataset) {
    shellEl.dataset.cinemaPreset = resolved.id;
  }

  const style = shellEl.style;
  if (style && typeof style.setProperty === 'function') {
    const enabled = Boolean(resolved.enabled);
    style.setProperty('--cinema-grain-opacity', enabled ? String(resolved.grainOpacity ?? 0) : '0');
    style.setProperty('--cinema-flicker-opacity', enabled ? String(resolved.flickerOpacity ?? 0) : '0');
    style.setProperty('--cinema-vignette-alpha', enabled ? String(resolved.vignetteEdgeAlpha ?? 0) : '0');
    style.setProperty('--cinema-tint-alpha', enabled ? String(resolved.tintAlpha ?? 0) : '0');
    const grainUrl = enabled ? createFilmGrainDataUrl(160) : null;
    style.setProperty('--cinema-grain-url', grainUrl ? `url("${grainUrl}")` : 'none');
  }

  return resolved;
}

export function drawSlotContactShadow(context, view) {
  if (!context || !view) return;
  const diameter = view.diameter ?? 96;
  const slotSize = view.slotSize ?? Math.round(diameter * 1.12);
  const sillY = view.sillY ?? (view.restY + slotSize * 0.39);
  const shadowHeight = Math.max(12, diameter * 0.18);
  const topY = sillY - shadowHeight;
  const bottomY = sillY + slotSize * 0.06;
  const left = view.restX - slotSize * 0.52;
  const width = slotSize * 1.04;
  const spriteAlpha = Number.isFinite(view.image?.alpha) ? clamp(view.image.alpha, 0, 1) : 1;
  if (spriteAlpha <= 0.01) return;

  const shadowSpan = bottomY - topY;
  if (shadowSpan <= 0) return;

  context.save();
  context.globalAlpha *= spriteAlpha;
  context.translate(left, topY);
  const grad = getCachedGradient(context, `slot-shadow:${Math.round(shadowSpan * 10)}`, () => {
    const g = context.createLinearGradient(0, 0, 0, shadowSpan);
    g.addColorStop(0, 'rgba(26, 15, 9, 0)');
    g.addColorStop(0.52, 'rgba(26, 15, 9, 0.14)');
    g.addColorStop(1, 'rgba(26, 15, 9, 0.36)');
    return g;
  });
  context.fillStyle = grad;
  context.fillRect(0, 0, width, shadowSpan);
  context.restore();
}

const SPOTLIGHT_PALETTES = Object.freeze({
  freeze: Object.freeze({ id: 'freeze', core: [188, 226, 255], beam: [152, 206, 248] }),
  rush: Object.freeze({ id: 'rush', core: [255, 224, 132], beam: [255, 198, 92] }),
  cannon: Object.freeze({ id: 'cannon', core: [255, 204, 138], beam: [255, 162, 92] }),
  default: Object.freeze({ id: 'default', core: [255, 236, 188], beam: [255, 218, 152] }),
});

function resolveSpotlightPalette(snapshot) {
  const buffs = snapshot?.activeBuffs;
  if ((buffs?.freezeMs ?? 0) > 0) return SPOTLIGHT_PALETTES.freeze;
  if ((buffs?.rushMs ?? 0) > 0) return SPOTLIGHT_PALETTES.rush;
  if ((buffs?.cannonMs ?? 0) > 0) return SPOTLIGHT_PALETTES.cannon;
  return SPOTLIGHT_PALETTES.default;
}

export function drawStageOpticalPass(context, width, height, state = {}) {
  const preset = state?.preset;
  if (!context || !preset?.enabled || width <= 0 || height <= 0) return;

  const visualTimeMs = Number.isFinite(state.visualTimeMs) ? state.visualTimeMs : 0;
  const reducedMotion = Boolean(state.reducedMotion);
  const snapshot = state.snapshot ?? null;
  const sx = width / 720;
  const sy = height / 1460;

  const palette = resolveSpotlightPalette(snapshot);
  const spotlightAlpha = clamp(preset.spotlightAlpha ?? 0.18, 0, 0.5);
  const breathLeft = reducedMotion ? 1 : 0.92 + 0.08 * Math.sin(visualTimeMs * 0.0017);
  const breathRight = reducedMotion ? 1 : 0.92 + 0.08 * Math.sin(visualTimeMs * 0.0017 + 1.45);

  context.save();
  const baseAlpha = context.globalAlpha;

  // 1. Soft overhead lamp optical halation blooms (compact radius, zero full-screen overdraw).
  const haloRadius = 112 * sx;
  const halo = getCachedGradient(context, `lamp-halo:${palette.id}:${Math.round(haloRadius * 10)}`, () => {
    const g = context.createRadialGradient(0, 0, 4 * sx, 0, 0, haloRadius);
    g.addColorStop(0, `rgba(${palette.core[0]}, ${palette.core[1]}, ${palette.core[2]}, 0.95)`);
    g.addColorStop(0.4, `rgba(${palette.beam[0]}, ${palette.beam[1]}, ${palette.beam[2]}, 0.34)`);
    g.addColorStop(1, `rgba(${palette.beam[0]}, ${palette.beam[1]}, ${palette.beam[2]}, 0)`);
    return g;
  });

  context.fillStyle = halo;
  const leftLampX = 205 * sx;
  const leftLampY = 340 * sy;
  context.save();
  context.globalAlpha = baseAlpha * spotlightAlpha * breathLeft;
  context.translate(leftLampX, leftLampY);
  context.beginPath();
  context.arc(0, 0, haloRadius, 0, Math.PI * 2);
  context.fill();
  context.restore();

  const rightLampX = 515 * sx;
  const rightLampY = 315 * sy;
  context.save();
  context.globalAlpha = baseAlpha * spotlightAlpha * breathRight;
  context.translate(rightLampX, rightLampY);
  context.beginPath();
  context.arc(0, 0, haloRadius, 0, Math.PI * 2);
  context.fill();
  context.restore();

  // 2. Subtle stage-mood tint during active freeze/rush/cannon buffs only (normal idle frames = 0 full-screen fillRects).
  const buffs = snapshot?.activeBuffs;
  const hasMoodBuff = (buffs?.freezeMs ?? 0) > 0 || (buffs?.rushMs ?? 0) > 0 || (buffs?.cannonMs ?? 0) > 0;
  const warmWashAlpha = clamp(preset.warmWashAlpha ?? 0.042, 0, 0.25);
  if (hasMoodBuff && warmWashAlpha > 0) {
    context.globalAlpha = baseAlpha;
    context.fillStyle = `rgba(${palette.beam[0]}, ${palette.beam[1]}, ${palette.beam[2]}, ${(warmWashAlpha * 0.85).toFixed(4)})`;
    context.fillRect(0, 0, width, height);
  }

  context.restore();
}

function pickMarginDustPosition(seed, width, height) {
  const zone = hash01(seed + 0.13);
  if (zone < 0.36) {
    // Left outer margin
    return [
      width * (0.02 + hash01(seed + 1.1) * 0.11),
      height * (0.08 + hash01(seed + 2.3) * 0.84),
    ];
  }
  if (zone < 0.72) {
    // Right outer margin
    return [
      width * (0.87 + hash01(seed + 1.1) * 0.11),
      height * (0.08 + hash01(seed + 2.3) * 0.84),
    ];
  }
  if (zone < 0.88) {
    // Top stage margin
    return [
      width * (0.10 + hash01(seed + 1.1) * 0.80),
      height * (0.04 + hash01(seed + 2.3) * 0.14),
    ];
  }
  // Bottom margin
  return [
    width * (0.10 + hash01(seed + 1.1) * 0.80),
    height * (0.85 + hash01(seed + 2.3) * 0.11),
  ];
}

export function drawCelluloidArtifacts(
  context,
  width,
  height,
  visualTimeMs = 0,
  reducedMotion = false,
  preset = null,
  impactPulse = null,
) {
  if (!context || width <= 0 || height <= 0) return;

  context.save();

  const cx = width / 2;
  const cy = height / 2;

  if (!preset?.enabled) {
    // Fallback vignette only when #cinema-overlay is disabled (preset=off or legacy caller).
    const vig = getCachedGradient(context, `fallback-vig:${width}x${height}`, () => {
      const g = context.createRadialGradient(
        cx,
        cy,
        Math.min(width, height) * 0.42,
        cx,
        cy,
        Math.max(width, height) * 0.74,
      );
      g.addColorStop(0, 'rgba(27, 20, 17, 0)');
      g.addColorStop(0.74, 'rgba(27, 20, 17, 0.07)');
      g.addColorStop(1, 'rgba(27, 20, 17, 0.28)');
      return g;
    });
    context.fillStyle = vig;
    context.fillRect(0, 0, width, height);
    context.restore();
    return;
  }

  const filmTick = getFilmTick(visualTimeMs, reducedMotion);

  if (!reducedMotion) {
    // 1. Hair-thin fleeting vertical emulsion scratches on quantized 14fps film ticks.
    const scratchChance = clamp(preset.scratchChance ?? 0.36, 0, 1);
    const scratchRoll = hash01(filmTick * 19.37 + 2.71);
    if (scratchRoll < scratchChance) {
      const scratchCount = hash01(filmTick * 31.13 + 7.9) < scratchChance * 0.45 ? 2 : 1;
      for (let i = 0; i < scratchCount; i += 1) {
        const s = filmTick * 43.7 + i * 17.3;
        const x = width * (0.06 + hash01(s + 1.4) * 0.88);
        const startY = height * (hash01(s + 2.9) * 0.28);
        const endY = height * (0.68 + hash01(s + 4.1) * 0.32);
        const driftX = (hash01(s + 5.7) - 0.5) * 4;
        const alpha = 0.06 + hash01(s + 6.3) * 0.05;
        const isPale = hash01(s + 8.2) > 0.42;

        context.strokeStyle = isPale
          ? `rgba(255, 232, 184, ${alpha.toFixed(4)})`
          : `rgba(28, 18, 12, ${alpha.toFixed(4)})`;
        context.lineWidth = 0.8 + hash01(s + 9.5) * 0.5;
        context.beginPath();
        context.moveTo(x, startY);
        context.lineTo(x + driftX, endY);
        context.stroke();
      }
    }

    // 2. Organic film-gate dust specks and micro-hairs biased toward outer margins.
    const dustCount = Math.max(0, Math.round(preset.dustCount ?? 3));
    for (let i = 0; i < dustCount; i += 1) {
      const seed = filmTick * 29.1 + i * 13.7 + 5.3;
      const [dx, dy] = pickMarginDustPosition(seed, width, height);
      const isHair = hash01(seed + 7.1) > 0.66;
      const isDark = hash01(seed + 8.4) > 0.35;
      const alpha = 0.08 + hash01(seed + 9.2) * 0.08;
      const color = isDark
        ? `rgba(30, 19, 13, ${alpha.toFixed(4)})`
        : `rgba(255, 236, 194, ${alpha.toFixed(4)})`;

      if (isHair) {
        const len = 4.5 + hash01(seed + 10.6) * 4.5;
        const angle = hash01(seed + 11.4) * Math.PI * 2;
        const midAngle = angle + (hash01(seed + 12.1) - 0.5) * 0.9;
        context.strokeStyle = color;
        context.lineWidth = 0.85;
        context.beginPath();
        context.moveTo(dx, dy);
        context.quadraticCurveTo(
          dx + Math.cos(midAngle) * len * 0.5,
          dy + Math.sin(midAngle) * len * 0.5,
          dx + Math.cos(angle) * len,
          dy + Math.sin(angle) * len,
        );
        context.stroke();
      } else {
        const rx = 0.9 + hash01(seed + 10.6) * 1.1;
        const ry = rx * (0.65 + hash01(seed + 11.9) * 0.55);
        context.fillStyle = color;
        context.beginPath();
        context.ellipse(dx, dy, rx, ry, hash01(seed + 13.2) * Math.PI, 0, Math.PI * 2);
        context.fill();
      }
    }

    // 3. Subtle warm floating stage dust motes inside the top spotlight beams.
    const t = visualTimeMs * 0.00045;
    for (let i = 0; i < 6; i += 1) {
      const isLeft = i % 2 === 0;
      const baseBeamX = isLeft ? width * 0.30 : width * 0.70;
      const seed = i * 21.3 + 4.7;
      const mx = baseBeamX + (hash01(seed) - 0.5) * width * 0.24 + Math.sin(t + i * 1.7) * 14;
      const my = height * (0.14 + ((hash01(seed + 3.1) - t * 0.06) % 1 + 1) % 1 * 0.36);
      const twinkle = 0.28 + 0.72 * (0.5 + 0.5 * Math.sin(visualTimeMs * 0.002 + i * 2.1));
      const r = 1.1 + (i % 3) * 0.55;
      context.fillStyle = `rgba(255, 238, 194, ${(twinkle * 0.24).toFixed(4)})`;
      context.beginPath();
      context.arc(mx, my, r, 0, Math.PI * 2);
      context.fill();
    }

    // 4. Decaying edge Technicolor red/cyan registration flash + warm bloom on impacts.
    if (impactPulse && Number.isFinite(impactPulse.strength) && impactPulse.strength > 0.01) {
      const strength = clamp(impactPulse.strength, 0, 1);
      const fringePx = Math.max(1, (preset.impactFringePx ?? 2.2) * strength);
      const edgeBand = Math.max(10, Math.round(width * 0.032 + fringePx * 2.2));
      const redAlpha = clamp(0.18 * strength, 0, 0.28);
      const cyanAlpha = clamp(0.16 * strength, 0, 0.24);

      const prevAlpha = context.globalAlpha;
      context.globalCompositeOperation = 'screen';

      const leftRed = getCachedGradient(context, `impact-red:${edgeBand}`, () => {
        const g = context.createLinearGradient(0, 0, edgeBand, 0);
        g.addColorStop(0, 'rgba(226, 52, 42, 1)');
        g.addColorStop(1, 'rgba(226, 52, 42, 0)');
        return g;
      });
      context.globalAlpha = prevAlpha * redAlpha;
      context.fillStyle = leftRed;
      context.fillRect(0, 0, edgeBand, height);

      const rightCyan = getCachedGradient(context, `impact-cyan:${width}:${edgeBand}`, () => {
        const g = context.createLinearGradient(width - edgeBand, 0, width, 0);
        g.addColorStop(0, 'rgba(46, 194, 214, 0)');
        g.addColorStop(1, 'rgba(46, 194, 214, 1)');
        return g;
      });
      context.globalAlpha = prevAlpha * cyanAlpha;
      context.fillStyle = rightCyan;
      context.fillRect(width - edgeBand, 0, edgeBand, height);

      const bloomAlpha = clamp(0.12 * strength, 0, 0.18);
      const edgeBloom = getCachedGradient(context, `impact-bloom:${width}x${height}`, () => {
        const g = context.createRadialGradient(
          cx,
          cy,
          Math.min(width, height) * 0.34,
          cx,
          cy,
          Math.max(width, height) * 0.72,
        );
        g.addColorStop(0, 'rgba(255, 224, 152, 0)');
        g.addColorStop(0.72, 'rgba(255, 224, 152, 0.35)');
        g.addColorStop(1, 'rgba(255, 214, 136, 1)');
        return g;
      });
      context.globalAlpha = prevAlpha * bloomAlpha;
      context.fillStyle = edgeBloom;
      context.fillRect(0, 0, width, height);
      context.globalAlpha = prevAlpha;
      context.globalCompositeOperation = 'source-over';
    }
  }

  context.restore();
}
