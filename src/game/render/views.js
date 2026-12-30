import { clamp } from './effects.js';

const MAX_TEXT_CACHE = 64;
const MAX_GLOW_CACHE = 48;
const textCanvasCache = new Map();
const glowCanvasCache = new Map();
const contextGradientCache = new WeakMap();
let measureContext = null;

// Reusable module-level scratch buffers for hot-path geometry (zero per-frame allocations)
const BLAST_ARM_STEPS = 14;
const _armTopX = new Float64Array(BLAST_ARM_STEPS + 1);
const _armTopY = new Float64Array(BLAST_ARM_STEPS + 1);
const _armBotX = new Float64Array(BLAST_ARM_STEPS + 1);
const _armBotY = new Float64Array(BLAST_ARM_STEPS + 1);

const SPIRAL_RIBBON_STEPS = 26;
const _ribbonLeftX = new Float64Array(SPIRAL_RIBBON_STEPS + 1);
const _ribbonLeftY = new Float64Array(SPIRAL_RIBBON_STEPS + 1);
const _ribbonRightX = new Float64Array(SPIRAL_RIBBON_STEPS + 1);
const _ribbonRightY = new Float64Array(SPIRAL_RIBBON_STEPS + 1);
const _ribbonSpineX = new Float64Array(SPIRAL_RIBBON_STEPS + 1);
const _ribbonSpineY = new Float64Array(SPIRAL_RIBBON_STEPS + 1);

const CHAIN_ARC_STEPS = 16;
const _arcMainX = new Float64Array(CHAIN_ARC_STEPS + 1);
const _arcMainY = new Float64Array(CHAIN_ARC_STEPS + 1);
const _arcForkX = new Float64Array(CHAIN_ARC_STEPS + 1);
const _arcForkY = new Float64Array(CHAIN_ARC_STEPS + 1);

const _transientsScratch = [];

function getCachedGradient(context, key, build) {
  let cache = contextGradientCache.get(context);
  if (!cache) {
    cache = new Map();
    contextGradientCache.set(context, cache);
  }
  let grad = cache.get(key);
  if (!grad) {
    grad = build();
    if (cache.size >= 64) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, grad);
  }
  return grad;
}

function getGlowCanvas(innerRgba, midRgba) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const key = `${innerRgba}|${midRgba}`;
  const cached = glowCanvasCache.get(key);
  if (cached) return cached;
  try {
    const canvas = document.createElement('canvas');
    if (!canvas || typeof canvas.getContext !== 'function') return null;
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof ctx.createRadialGradient !== 'function') return null;
    const grad = ctx.createRadialGradient(32, 32, 1, 32, 32, 32);
    grad.addColorStop(0, innerRgba);
    grad.addColorStop(0.45, midRgba);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(32, 32, 32, 0, Math.PI * 2);
    ctx.fill();
    if (glowCanvasCache.size >= MAX_GLOW_CACHE) {
      const oldest = glowCanvasCache.keys().next().value;
      if (oldest !== undefined) glowCanvasCache.delete(oldest);
    }
    glowCanvasCache.set(key, canvas);
    return canvas;
  } catch {
    return null;
  }
}

function rgba(color, alpha) {
  const red = (color >> 16) & 0xff;
  const green = (color >> 8) & 0xff;
  const blue = color & 0xff;
  return `rgba(${red},${green},${blue},${alpha})`;
}

function roundedRectPath(context, x, y, width, height, radius) {
  const r = clamp(radius, 0, Math.min(width / 2, height / 2));
  context.beginPath();
  context.moveTo(x + r, y);
  context.lineTo(x + width - r, y);
  context.arcTo(x + width, y, x + width, y + r, r);
  context.lineTo(x + width, y + height - r);
  context.arcTo(x + width, y + height, x + width - r, y + height, r);
  context.lineTo(x + r, y + height);
  context.arcTo(x, y + height, x, y + height - r, r);
  context.lineTo(x, y + r);
  context.arcTo(x, y, x + r, y, r);
  context.closePath();
}

const INK_SEPIA = '#1b1411';
const CREAM_PAPER = '#fff7e0';
const ANTIQUE_GOLD = '#f4c048';
const BURNISHED_BRASS = '#d4a144';

function drawFourPointStar(context, x, y, outerR, innerR, color, strokeColor = null, strokeWidth = 0) {
  drawMultiPointBurst(context, x, y, 4, outerR, innerR, -Math.PI / 2, color, strokeColor, strokeWidth);
}

function drawFivePointStar(context, x, y, outerR, innerR, color, strokeColor = null, strokeWidth = 0) {
  drawMultiPointBurst(context, x, y, 5, outerR, innerR, -Math.PI / 2, color, strokeColor, strokeWidth);
}

function drawMultiPointBurst(context, x, y, points, outerR, innerR, rot, fill, stroke = null, strokeWidth = 0) {
  context.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const angle = rot + (i * Math.PI) / points;
    const r = i % 2 === 0 ? outerR : innerR;
    const px = x + Math.cos(angle) * r;
    const py = y + Math.sin(angle) * r;
    if (i === 0) context.moveTo(px, py);
    else context.lineTo(px, py);
  }
  context.closePath();
  context.fillStyle = fill;
  context.fill();
  if (stroke && strokeWidth > 0) {
    context.strokeStyle = stroke;
    context.lineWidth = strokeWidth;
    context.lineJoin = 'round';
    context.stroke();
  }
}

function drawAdditiveGlow(context, x, y, r, innerRgba, midRgba) {
  if (!Number.isFinite(r) || r <= 1) return;
  context.save();
  context.globalCompositeOperation = 'lighter';
  const cached = getGlowCanvas(innerRgba, midRgba);
  if (cached) {
    context.drawImage(cached, x - r, y - r, r * 2, r * 2);
  } else {
    const grad = context.createRadialGradient(x, y, Math.min(2, r * 0.1), x, y, r);
    grad.addColorStop(0, innerRgba);
    grad.addColorStop(0.45, midRgba);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    context.fillStyle = grad;
    context.beginPath();
    context.arc(x, y, r, 0, Math.PI * 2);
    context.fill();
  }
  context.globalCompositeOperation = 'source-over';
  context.restore();
}

function drawAdditiveBeamGlow(context, x1, y1, x2, y2, width, color) {
  if (width <= 0.5) return;
  context.save();
  context.globalCompositeOperation = 'lighter';
  context.lineCap = 'round';
  context.strokeStyle = color;
  context.lineWidth = width;
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(x2, y2);
  context.stroke();
  context.globalCompositeOperation = 'source-over';
  context.restore();
}

function drawCurlyRibbon(context, x0, y0, angle, length, amp, freq, phase, width, color, ink = INK_SEPIA) {
  if (length <= 2) return;
  const steps = 20;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const nx = -sin;
  const ny = cos;
  context.save();
  context.lineCap = 'round';
  context.lineJoin = 'round';
  const trace = () => {
    context.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const s = i / steps;
      const dist = s * length;
      const env = Math.sin(s * Math.PI * 0.92);
      const wave = Math.sin(s * Math.PI * freq + phase) * amp * env;
      const px = x0 + cos * dist + nx * wave;
      const py = y0 + sin * dist + ny * wave;
      if (i === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    }
  };
  trace();
  context.strokeStyle = ink;
  context.lineWidth = width + 3.8;
  context.stroke();
  trace();
  context.strokeStyle = color;
  context.lineWidth = width;
  context.stroke();
  trace();
  context.strokeStyle = 'rgba(255, 250, 224, 0.78)';
  context.lineWidth = Math.max(1.4, width * 0.3);
  context.stroke();
  context.restore();
}

function drawVolumetricBlastArm(context, ox, oy, tx, ty, baseHalfW, tipHalfW, color, ink = null, inkW = 0, wobblePhase = 0) {
  const dx = tx - ox;
  const dy = ty - oy;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const steps = BLAST_ARM_STEPS;

  for (let i = 0; i <= steps; i += 1) {
    const s = i / steps;
    const envelope = Math.pow(1 - s, 0.58) * (0.9 + 0.28 * Math.sin(s * Math.PI));
    const ripple = 1 + Math.sin(s * Math.PI * 5 + wobblePhase) * 0.14 * Math.sin(s * Math.PI);
    const halfW = Math.max(tipHalfW, baseHalfW * envelope * ripple);
    const cx = ox + dx * s;
    const cy = oy + dy * s;
    _armTopX[i] = cx + nx * halfW;
    _armTopY[i] = cy + ny * halfW;
    _armBotX[i] = cx - nx * halfW;
    _armBotY[i] = cy - ny * halfW;
  }

  context.beginPath();
  context.moveTo(_armTopX[0], _armTopY[0]);
  for (let i = 1; i <= steps; i += 1) context.lineTo(_armTopX[i], _armTopY[i]);
  context.lineTo(tx + ux * Math.max(12, baseHalfW * 0.65), ty + uy * Math.max(12, baseHalfW * 0.65));
  for (let i = steps; i >= 0; i -= 1) context.lineTo(_armBotX[i], _armBotY[i]);
  context.closePath();
  context.fillStyle = color;
  context.fill();
  if (ink && inkW > 0) {
    context.strokeStyle = ink;
    context.lineWidth = inkW;
    context.lineJoin = 'round';
    context.stroke();
  }
}

function drawSmokeRing3D(context, x, y, angle, majorR, minorR, alpha, color = '#fff2d8') {
  if (alpha <= 0.01 || majorR <= 1 || minorR <= 1) return;
  context.save();
  context.globalAlpha *= clamp(alpha, 0, 1);
  context.translate(x, y);
  context.rotate(angle);
  context.beginPath();
  context.ellipse(0, 0, minorR, majorR, 0, 0, Math.PI * 2);
  context.strokeStyle = INK_SEPIA;
  context.lineWidth = 8;
  context.stroke();
  context.strokeStyle = color;
  context.lineWidth = 4.2;
  context.stroke();
  context.restore();
}

function drawScallopedPuff(context, x, y, radius, fill = '#fff1d6', highlight = '#ff6b35', ink = INK_SEPIA) {
  if (radius <= 1) return;
  context.save();
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fillStyle = fill;
  context.fill();
  context.strokeStyle = ink;
  context.lineWidth = 2.6;
  context.stroke();
  context.beginPath();
  context.arc(x - radius * 0.18, y - radius * 0.18, radius * 0.45, Math.PI * 0.85, Math.PI * 1.85);
  context.strokeStyle = highlight;
  context.lineWidth = 2;
  context.lineCap = 'round';
  context.stroke();
  context.restore();
}

function drawCannonballComet(context, ox, oy, hx, hy, radius, t) {
  const dx = hx - ox;
  const dy = hy - oy;
  const len = Math.hypot(dx, dy);
  if (len < 4 || radius <= 1) return;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const tailLen = Math.min(len, 195 * (1 - t * 0.3));
  const tx = hx - ux * tailLen;
  const ty = hy - uy * tailLen;

  drawAdditiveGlow(context, hx, hy, radius * 3.4, 'rgba(255, 232, 150, 0.72)', 'rgba(255, 92, 42, 0.34)');

  context.save();
  context.beginPath();
  context.moveTo(hx + ux * radius * 0.8, hy + uy * radius * 0.8);
  context.quadraticCurveTo(
    hx - ux * radius * 0.25 + nx * radius * 1.38,
    hy - uy * radius * 0.25 + ny * radius * 1.38,
    tx,
    ty,
  );
  context.quadraticCurveTo(
    hx - ux * radius * 0.25 - nx * radius * 1.38,
    hy - uy * radius * 0.25 - ny * radius * 1.38,
    hx + ux * radius * 0.8,
    hy + uy * radius * 0.8,
  );
  context.closePath();
  const grad = context.createLinearGradient(hx, hy, tx, ty);
  grad.addColorStop(0, '#fff7e0');
  grad.addColorStop(0.26, '#ffd166');
  grad.addColorStop(0.62, '#ff5a2c');
  grad.addColorStop(1, 'rgba(201, 36, 52, 0)');
  context.fillStyle = grad;
  context.fill();
  context.strokeStyle = INK_SEPIA;
  context.lineWidth = 2.8;
  context.stroke();

  context.translate(hx, hy);
  context.rotate(Math.atan2(dy, dx));
  context.beginPath();
  context.ellipse(0, 0, radius * 1.25, radius * 0.88, 0, 0, Math.PI * 2);
  context.fillStyle = '#2c2220';
  context.fill();
  context.strokeStyle = INK_SEPIA;
  context.lineWidth = 3.6;
  context.stroke();
  context.beginPath();
  context.ellipse(radius * 0.28, -radius * 0.12, radius * 0.6, radius * 0.45, 0, -Math.PI * 0.7, Math.PI * 0.55);
  context.fillStyle = '#ffd166';
  context.fill();
  context.beginPath();
  context.arc(radius * 0.44, -radius * 0.18, radius * 0.24, 0, Math.PI * 2);
  context.fillStyle = CREAM_PAPER;
  context.fill();
  context.restore();
}

function drawEighthNote(context, x, y, size, color, strokeColor = INK_SEPIA) {
  const s = size;
  context.save();
  context.translate(x, y);
  context.beginPath();
  context.ellipse(-s * 0.22, s * 0.36, s * 0.36, s * 0.26, -0.35, 0, Math.PI * 2);
  context.fillStyle = color;
  context.fill();
  context.strokeStyle = strokeColor;
  context.lineWidth = Math.max(1.5, s * 0.14);
  context.stroke();
  context.beginPath();
  context.moveTo(s * 0.08, s * 0.28);
  context.lineTo(s * 0.08, -s * 0.56);
  context.quadraticCurveTo(s * 0.56, -s * 0.42, s * 0.42, -s * 0.05);
  context.strokeStyle = strokeColor;
  context.lineWidth = Math.max(2, s * 0.22);
  context.lineCap = 'round';
  context.stroke();
  context.strokeStyle = color;
  context.lineWidth = Math.max(1, s * 0.09);
  context.stroke();
  context.restore();
}

function drawMiniHeart(context, x, y, size, fill, stroke = INK_SEPIA, strokeWidth = null) {
  const hs = size;
  context.save();
  context.translate(x, y);
  context.beginPath();
  context.moveTo(0, hs * 0.82);
  context.bezierCurveTo(-hs * 1.08, hs * 0.2, -hs * 1.05, -hs * 0.72, -hs * 0.46, -hs * 0.78);
  context.bezierCurveTo(-hs * 0.16, -hs * 0.82, 0, -hs * 0.54, 0, -hs * 0.42);
  context.bezierCurveTo(0, -hs * 0.54, hs * 0.16, -hs * 0.82, hs * 0.46, -hs * 0.78);
  context.bezierCurveTo(hs * 1.05, -hs * 0.72, hs * 1.08, hs * 0.2, 0, hs * 0.82);
  context.closePath();
  context.fillStyle = fill;
  context.fill();
  context.strokeStyle = stroke;
  context.lineWidth = strokeWidth ?? Math.max(1.6, hs * 0.14);
  context.lineJoin = 'round';
  context.stroke();
  context.restore();
}

function drawIceCrystal(context, x, y, radius, color, strokeColor = INK_SEPIA) {
  context.save();
  context.translate(x, y);
  context.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = -Math.PI / 2 + (i * Math.PI) / 3;
    const px = Math.cos(a) * radius;
    const py = Math.sin(a) * radius;
    if (i === 0) context.moveTo(px, py);
    else context.lineTo(px, py);
  }
  context.closePath();
  context.fillStyle = color;
  context.fill();
  context.strokeStyle = strokeColor;
  context.lineWidth = Math.max(1.6, radius * 0.12);
  context.stroke();
  context.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  context.lineWidth = Math.max(1.2, radius * 0.08);
  for (let i = 0; i < 3; i += 1) {
    const a = -Math.PI / 2 + (i * Math.PI) / 3;
    context.beginPath();
    context.moveTo(Math.cos(a) * radius * 0.72, Math.sin(a) * radius * 0.72);
    context.lineTo(-Math.cos(a) * radius * 0.72, -Math.sin(a) * radius * 0.72);
    context.stroke();
  }
  context.restore();
}

const ICICLE_SHARDS = [
  { ox: -11, len: 24, w: 6.5, tilt: -0.22 },
  { ox: 0, len: 32, w: 8.5, tilt: 0 },
  { ox: 11, len: 22, w: 6, tilt: 0.22 },
];

function drawIcicleCluster(context, cx, cy, angle) {
  context.save();
  context.translate(cx, cy);
  context.rotate(angle);
  for (const s of ICICLE_SHARDS) {
    context.save();
    context.translate(s.ox, 0);
    context.rotate(s.tilt);
    context.beginPath();
    context.moveTo(0, -s.len * 0.4);
    context.lineTo(s.w, 0);
    context.lineTo(0, s.len);
    context.lineTo(-s.w, 0);
    context.closePath();
    const g = getCachedGradient(context, `icicle:${s.len}`, () => {
      const grad = context.createLinearGradient(0, -s.len * 0.4, 0, s.len);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.5, '#b8ecff');
      grad.addColorStop(1, '#4ea8de');
      return grad;
    });
    context.fillStyle = g;
    context.fill();
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 2.2;
    context.lineJoin = 'round';
    context.stroke();
    context.restore();
  }
  drawIceCrystal(context, 0, 0, 15, '#d8f4ff', INK_SEPIA);
  drawFourPointStar(context, 0, 0, 8, 2.6, '#ffffff');
  context.restore();
}

function drawGuardCrest(context, x, y, radius, withHeart = true) {
  if (!Number.isFinite(radius) || radius <= 1) return;
  const s = radius;
  context.save();
  context.translate(x, y);
  context.beginPath();
  context.moveTo(0, -s * 0.92);
  context.bezierCurveTo(s * 0.46, -s * 0.88, s * 0.78, -s * 0.68, s * 0.84, -s * 0.56);
  context.bezierCurveTo(s * 0.86, s * 0.14, s * 0.48, s * 0.68, 0, s * 0.98);
  context.bezierCurveTo(-s * 0.48, s * 0.68, -s * 0.86, s * 0.14, -s * 0.84, -s * 0.56);
  context.bezierCurveTo(-s * 0.78, -s * 0.68, -s * 0.46, -s * 0.88, 0, -s * 0.92);
  context.closePath();
  const g = context.createLinearGradient(0, -s, 0, s);
  g.addColorStop(0, '#7ef3c8');
  g.addColorStop(0.45, '#27c993');
  g.addColorStop(1, '#117a58');
  context.fillStyle = g;
  context.fill();
  context.strokeStyle = INK_SEPIA;
  context.lineWidth = Math.max(3, s * 0.14);
  context.lineJoin = 'round';
  context.stroke();
  context.strokeStyle = ANTIQUE_GOLD;
  context.lineWidth = Math.max(2, s * 0.08);
  context.stroke();
  if (withHeart) {
    drawMiniHeart(context, 0, 0, s * 0.44, '#ff4d6d', '#ffd166', Math.max(1.8, s * 0.055));
  }
  context.restore();
}

function drawTaperedSpiralRibbon(
  context,
  baseAngle,
  innerR,
  outerR,
  sweepAngle,
  outerHalfW,
  innerHalfW,
  fill,
  stroke = INK_SEPIA,
  strokeWidth = 2.8,
  highlightColor = null,
) {
  const steps = SPIRAL_RIBBON_STEPS;
  const dr = outerR - innerR;

  for (let i = 0; i <= steps; i += 1) {
    const s = i / steps;
    const rad = innerR + dr * s;
    const a = baseAngle + s * sweepAngle;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const px = cos * rad;
    const py = sin * rad;
    _ribbonSpineX[i] = px;
    _ribbonSpineY[i] = py;

    const tx = dr * cos - rad * sweepAngle * sin;
    const ty = dr * sin + rad * sweepAngle * cos;
    const tLen = Math.hypot(tx, ty) || 1;
    const nx = -ty / tLen;
    const ny = tx / tLen;

    // Thickest near outer arc, tapering smoothly into vortex core (s -> 0)
    const taper = Math.pow(s, 0.78) * (1 - 0.22 * Math.pow(s, 6));
    const halfW = innerHalfW + (outerHalfW - innerHalfW) * taper;
    _ribbonLeftX[i] = px + nx * halfW;
    _ribbonLeftY[i] = py + ny * halfW;
    _ribbonRightX[i] = px - nx * halfW;
    _ribbonRightY[i] = py - ny * halfW;
  }

  context.save();
  context.beginPath();
  context.moveTo(_ribbonLeftX[0], _ribbonLeftY[0]);
  for (let i = 1; i <= steps; i += 1) context.lineTo(_ribbonLeftX[i], _ribbonLeftY[i]);
  for (let i = steps; i >= 0; i -= 1) context.lineTo(_ribbonRightX[i], _ribbonRightY[i]);
  context.closePath();
  context.fillStyle = fill;
  context.fill();
  if (stroke && strokeWidth > 0) {
    context.strokeStyle = stroke;
    context.lineWidth = strokeWidth;
    context.lineJoin = 'round';
    context.stroke();
  }
  if (highlightColor) {
    context.beginPath();
    for (let i = 2; i <= steps - 1; i += 1) {
      if (i === 2) context.moveTo(_ribbonSpineX[i], _ribbonSpineY[i]);
      else context.lineTo(_ribbonSpineX[i], _ribbonSpineY[i]);
    }
    context.lineCap = 'round';
    context.strokeStyle = highlightColor;
    context.lineWidth = Math.max(1.4, outerHalfW * 0.32);
    context.stroke();
  }
  context.restore();
}

export const SLOT_SPARK_THEMES = Object.freeze({
  'cannon-spark': {
    glowInner: 'rgba(255, 245, 195, 0.52)',
    glowMid: 'rgba(255, 118, 48, 0.24)',
    ring: '#ffd166',
    rayAlt: '#ff6b35',
    star: '#ffd166',
    shape: 'star',
    rays: 8,
  },
  'frost-shatter': {
    glowInner: 'rgba(220, 250, 255, 0.65)',
    glowMid: 'rgba(78, 168, 222, 0.28)',
    ring: '#7ad4ff',
    rayAlt: '#4ea8de',
    star: '#c8f1ff',
    shape: 'crystal',
    rays: 6,
  },
  'vortex-spark': {
    glowInner: 'rgba(245, 232, 255, 0.72)',
    glowMid: 'rgba(155, 102, 242, 0.36)',
    ring: '#c7a3ff',
    rayAlt: '#f4c048',
    star: '#ffd166',
    shape: 'star',
    rays: 8,
  },
  'magnet-spark': {
    glowInner: 'rgba(255, 240, 210, 0.72)',
    glowMid: 'rgba(224, 79, 138, 0.34)',
    ring: '#ff6fa5',
    rayAlt: '#ffd166',
    star: '#ffd166',
    shape: 'star',
    rays: 8,
  },
  'guard-spark': {
    glowInner: 'rgba(210, 255, 236, 0.72)',
    glowMid: 'rgba(39, 201, 147, 0.34)',
    ring: '#27c993',
    rayAlt: '#ffd166',
    star: '#7ef3c8',
    shape: 'star',
    rays: 8,
  },
});

function seededRand(seed) {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export class Sprite {
  constructor(textureKey, image, width = 1, height = 1, depth = 0) {
    this.textureKey = textureKey;
    this.image = image;
    this.width = width;
    this.height = height;
    this.frame = null;
    this.x = 0;
    this.y = 0;
    this.scaleX = 1;
    this.scaleY = 1;
    this.anchorX = 0.5;
    this.anchorY = 0.5;
    this.angle = 0;
    this.alpha = 1;
    this.visible = true;
    this.active = true;
    this.depth = depth;
    this.tint = 0xffffff;
  }

  get scale() {
    return (this.scaleX + this.scaleY) / 2;
  }

  set scale(value) {
    this.scaleX = value;
    this.scaleY = value;
  }

  clearFrame() {
    this.frame = null;
    return this;
  }

  setTexture(key, image, width, height, frame = undefined) {
    this.textureKey = key;
    this.image = image;
    if (frame !== undefined) {
      this.frame = frame && frame.w > 0 && frame.h > 0
        ? { x: frame.x ?? 0, y: frame.y ?? 0, w: frame.w, h: frame.h }
        : null;
    }
    if (width && height) {
      this.width = width;
      this.height = height;
    } else if (this.frame) {
      this.width = this.frame.w;
      this.height = this.frame.h;
    } else if (image) {
      this.width = image.naturalWidth || image.width || this.width;
      this.height = image.naturalHeight || image.height || this.height;
    }
    return this;
  }

  setDisplaySize(width, height) {
    this.scaleX = width / Math.max(1, this.width);
    this.scaleY = height / Math.max(1, this.height);
    return this;
  }

  setPosition(x, y) {
    this.x = x;
    this.y = y;
    return this;
  }

  setScale(scaleX, scaleY = scaleX) {
    this.scaleX = scaleX;
    this.scaleY = scaleY;
    return this;
  }

  setAnchor(anchorX, anchorY = anchorX) {
    this.anchorX = anchorX;
    this.anchorY = anchorY;
    return this;
  }

  setAngle(angle) {
    this.angle = angle;
    return this;
  }

  setAlpha(alpha) {
    this.alpha = alpha;
    return this;
  }

  setVisible(visible) {
    this.visible = visible;
    return this;
  }

  setTint(tint) {
    this.tint = tint;
    return this;
  }

  clearTint() {
    this.tint = 0xffffff;
    return this;
  }

  destroy() {
    this.active = false;
    this.visible = false;
  }
}

export class TextSprite {
  constructor(options) {
    this.x = options.x;
    this.y = options.y;
    this.text = options.text ?? '';
    this.fontFamily = options.fontFamily ?? '"Avenir Next Rounded", "PingFang SC", sans-serif';
    this.fontSize = options.fontSize ?? 30;
    this.fontStyle = options.fontStyle ?? 'bold';
    this.color = options.color ?? '#ffffff';
    this.stroke = options.stroke ?? '#fffdf4';
    this.strokeThickness = options.strokeThickness ?? 0;
    this.scaleX = 1;
    this.scaleY = 1;
    this.alpha = options.alpha ?? 1;
    this.visible = options.visible ?? true;
    this.depth = options.depth ?? 0;
    this.active = true;
  }

  get scale() {
    return (this.scaleX + this.scaleY) / 2;
  }

  set scale(value) {
    this.scaleX = value;
    this.scaleY = value;
  }

  setScale(scaleX, scaleY = scaleX) {
    this.scaleX = scaleX;
    this.scaleY = scaleY;
    return this;
  }

  destroy() {
    this.active = false;
    this.visible = false;
  }
}

export class CircleView {
  constructor(x, y, radius, fillColor = null, fillAlpha = 0, depth = 0) {
    this.x = x;
    this.y = y;
    this.radius = radius;
    this.fillColor = fillColor;
    this.fillAlpha = fillAlpha;
    this.strokeWidth = 0;
    this.strokeColor = 0xffffff;
    this.strokeAlpha = 1;
    this.scaleX = 1;
    this.scaleY = 1;
    this.alpha = 1;
    this.visible = true;
    this.depth = depth;
    this.active = true;
  }

  get scale() {
    return (this.scaleX + this.scaleY) / 2;
  }

  set scale(value) {
    this.scaleX = value;
    this.scaleY = value;
  }

  setStrokeStyle(lineWidth, color, alpha = 1) {
    this.strokeWidth = lineWidth;
    this.strokeColor = color;
    this.strokeAlpha = alpha;
    return this;
  }

  setScale(scaleX, scaleY = scaleX) {
    this.scaleX = scaleX;
    this.scaleY = scaleY;
    return this;
  }

  destroy() {
    this.active = false;
    this.visible = false;
  }
}

export class VortexSpiralView {
  constructor(x, y, maxRadius, depth = 34) {
    this.x = x;
    this.y = y;
    this.maxRadius = maxRadius;
    this.rotation = 0;
    this.scale = 0.25;
    this.alpha = 0.95;
    this.depth = depth;
    this.active = true;
    this.visible = true;
  }

  destroy() {
    this.active = false;
    this.visible = false;
  }
}

export class ChainArcView {
  constructor(x1, y1, x2, y2, depth = 33, options = {}) {
    this.x1 = x1;
    this.y1 = y1;
    this.x2 = x2;
    this.y2 = y2;
    this.controlX = options.controlX ?? (x1 + x2) / 2;
    this.controlY = options.controlY ?? (y1 + y2) / 2 - 28;
    this.outerColor = options.outerColor ?? 'rgba(224, 79, 138, 0.85)';
    this.innerColor = options.innerColor ?? 'rgba(255, 247, 224, 0.98)';
    this.starColor = options.starColor ?? '#fff5c8';
    this.outerWidth = options.outerWidth ?? 13;
    this.innerWidth = options.innerWidth ?? 4.5;
    this.starRadius = options.starRadius ?? 14;
    this.mode = options.mode ?? 'lightning';
    this.jaggedAmp = options.jaggedAmp ?? 18;
    this.seed = options.seed ?? Math.random() * 1000;
    this.progress = 0;
    this.alpha = 1;
    this.depth = depth;
    this.active = true;
    this.visible = true;
  }

  destroy() {
    this.active = false;
    this.visible = false;
  }
}

export class ComicBurstView {
  constructor(x, y, radius, palette = {}, options = {}) {
    this.x = x;
    this.y = y;
    this.radius = Math.max(24, radius);
    this.primary = palette.primary ?? '#4fd1c5';
    this.secondary = palette.secondary ?? CREAM_PAPER;
    this.accent = palette.accent ?? ANTIQUE_GOLD;
    this.puffColor = palette.puff ?? '#fff4d9';
    this.inkColor = palette.ink ?? INK_SEPIA;
    this.large = Boolean(options.large);
    this.seed = options.seed ?? (x * 0.13 + y * 0.29 + Math.random() * 97);
    this.progress = 0;
    this.alpha = 1;
    this.depth = options.depth ?? 31;
    this.active = true;
    this.visible = true;

    const lobeCount = this.large ? 9 : 7;
    this.lobes = [];
    for (let i = 0; i < lobeCount; i += 1) {
      const a = (i * Math.PI * 2) / lobeCount + (seededRand(this.seed + i * 3.1) - 0.5) * 0.42;
      this.lobes.push({
        angle: a,
        dist: 0.42 + seededRand(this.seed + i * 7.7) * 0.48,
        size: 0.22 + seededRand(this.seed + i * 11.3) * 0.16,
      });
    }
    const rayCount = this.large ? 10 : 8;
    this.rays = [];
    for (let i = 0; i < rayCount; i += 1) {
      this.rays.push({
        angle: (i * Math.PI * 2) / rayCount + (seededRand(this.seed + i * 5.9) - 0.5) * 0.28,
        len: 0.85 + seededRand(this.seed + i * 9.3) * 0.55,
      });
    }
    const accentCount = this.large ? 6 : 4;
    this.accents = [];
    for (let i = 0; i < accentCount; i += 1) {
      const r = seededRand(this.seed + i * 13.7);
      this.accents.push({
        angle: (i * Math.PI * 2) / accentCount + seededRand(this.seed + i * 4.2) * 0.6,
        dist: 0.95 + seededRand(this.seed + i * 8.1) * 0.55,
        kind: r < 0.34 ? 'note' : (r < 0.68 ? 'star' : 'confetti'),
        spin: (seededRand(this.seed + i * 2.3) - 0.5) * 2.4,
      });
    }
  }

  destroy() {
    this.active = false;
    this.visible = false;
  }
}

export class ArmorShardView {
  constructor(x, y, radius, options = {}) {
    this.x = x;
    this.y = y;
    this.radius = Math.max(24, radius);
    this.seed = options.seed ?? (x * 0.37 + y * 0.19 + Math.random() * 61);
    this.progress = 0;
    this.alpha = 1;
    this.depth = options.depth ?? 32;
    this.active = true;
    this.visible = true;

    this.shards = [];
    const count = 7;
    for (let i = 0; i < count; i += 1) {
      const angle = (i * Math.PI * 2) / count + (seededRand(this.seed + i * 4.7) - 0.5) * 0.55;
      this.shards.push({
        angle,
        speed: 1.05 + seededRand(this.seed + i * 6.3) * 0.9,
        w: 0.24 + seededRand(this.seed + i * 3.9) * 0.14,
        h: 0.16 + seededRand(this.seed + i * 8.5) * 0.12,
        rotStart: seededRand(this.seed + i * 11.1) * Math.PI * 2,
        rotSpeed: (seededRand(this.seed + i * 5.3) > 0.5 ? 1 : -1) * (3.2 + seededRand(this.seed + i * 2.1) * 3.2),
        hasRivet: i % 2 === 0,
      });
    }
  }

  destroy() {
    this.active = false;
    this.visible = false;
  }
}

export class FrostBurstView {
  constructor(x, y, maxRadius, options = {}) {
    this.x = x;
    this.y = y;
    this.maxRadius = Math.max(80, maxRadius);
    this.progress = 0;
    this.alpha = 1;
    this.depth = options.depth ?? 33;
    this.active = true;
    this.visible = true;
    this.flakes = [];
    for (let i = 0; i < 8; i += 1) {
      const a = (i * Math.PI * 2) / 8 + (i % 2) * 0.15;
      this.flakes.push({
        angle: a,
        dist: 0.48 + (i % 3) * 0.22,
        size: 13 + (i % 3) * 5,
      });
    }
  }

  destroy() {
    this.active = false;
    this.visible = false;
  }
}

export class SpotlightBeamView {
  constructor(x, y, width, height, options = {}) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
    this.mode = options.mode ?? 'spotlight';
    this.color = options.color ?? ANTIQUE_GOLD;
    this.progress = 0;
    this.alpha = 1;
    this.depth = options.depth ?? 31;
    this.active = true;
    this.visible = true;
  }

  destroy() {
    this.active = false;
    this.visible = false;
  }
}

export class ShieldRippleView {
  constructor(x, y, maxRadius, options = {}) {
    this.x = x;
    this.y = y;
    this.maxRadius = Math.max(48, maxRadius);
    this.withHeart = Boolean(options.withHeart);
    this.mode = options.mode ?? (this.withHeart ? 'shield' : 'block');
    this.progress = 0;
    this.alpha = 1;
    this.depth = options.depth ?? 32;
    this.active = true;
    this.visible = true;
  }

  destroy() {
    this.active = false;
    this.visible = false;
  }
}

export class CannonBlastView {
  constructor(originX, originY, leftX, rightX, topY, bottomY, depth = 33, options = {}) {
    this.originX = originX;
    this.originY = originY;
    this.leftX = leftX;
    this.rightX = rightX;
    this.topY = topY;
    this.bottomY = bottomY;
    this.beamWidth = options.beamWidth ?? 44;
    this.progress = 0;
    this.alpha = 1;
    this.depth = depth;
    this.active = true;
    this.visible = true;
  }

  destroy() {
    this.active = false;
    this.visible = false;
  }
}

export class CannonDetonationView {
  constructor(originX, originY, bounds, depth = 34) {
    this.originX = originX;
    this.originY = originY;
    this.bounds = bounds ?? { x: originX - 180, y: originY - 180, w: 360, h: 360 };
    this.progress = 0;
    this.alpha = 1;
    this.depth = depth;
    this.active = true;
    this.visible = true;
  }

  destroy() {
    this.active = false;
    this.visible = false;
  }
}

export class CannonActivationView {
  constructor(centerX, centerY, frameWidth, frameHeight, depth = 33) {
    this.centerX = centerX;
    this.centerY = centerY;
    this.frameWidth = frameWidth;
    this.frameHeight = frameHeight;
    this.progress = 0;
    this.alpha = 1;
    this.depth = depth;
    this.active = true;
    this.visible = true;
  }

  destroy() {
    this.active = false;
    this.visible = false;
  }
}

export class SlotSparkPopView {
  constructor(x, y, radius, themeKey = 'cannon-spark', depth = 31) {
    this.x = x;
    this.y = y;
    this.radius = Math.max(24, radius);
    this.themeKey = themeKey;
    this.progress = 0;
    this.alpha = 1;
    this.depth = depth;
    this.active = true;
    this.visible = true;
  }

  destroy() {
    this.active = false;
    this.visible = false;
  }
}

export class CannonSlotPopView extends SlotSparkPopView {
  constructor(x, y, radius, depth = 31) {
    super(x, y, radius, 'cannon-spark', depth);
  }
}

export class MagnetActivationView {
  constructor(centerX, centerY, frameWidth, frameHeight, depth = 33) {
    this.centerX = centerX;
    this.centerY = centerY;
    this.frameWidth = frameWidth;
    this.frameHeight = frameHeight;
    this.progress = 0;
    this.alpha = 1;
    this.depth = depth;
    this.active = true;
    this.visible = true;
  }

  destroy() {
    this.active = false;
    this.visible = false;
  }
}

export class EncoreBeaconView {
  constructor(x, y, radius, depth = 32) {
    this.x = x;
    this.y = y;
    this.radius = Math.max(28, radius);
    this.progress = 0;
    this.alpha = 1;
    this.depth = depth;
    this.active = true;
    this.visible = true;
  }

  destroy() {
    this.active = false;
    this.visible = false;
  }
}

export function drawBoardGlow(context, isRush, width, boardCenterY, boardFrameWidth, boardFrameHeight = boardFrameWidth) {
  context.save();
  roundedRectPath(
    context,
    (width - boardFrameWidth) / 2 - 6,
    boardCenterY - boardFrameHeight / 2 + 14,
    boardFrameWidth + 12,
    boardFrameHeight,
    58,
  );
  context.fillStyle = rgba(isRush ? 0xffc857 : 0x1a100b, isRush ? 0.28 : 0.32);
  context.fill();
  context.restore();
}

const BUFF_ENDING_WARNING_MS = 2000;

function computeBuffEndingState(remainingMs, timeMs, reducedMotion) {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0 || remainingMs > BUFF_ENDING_WARNING_MS) {
    return { alphaScale: 1, chaseSpeed: 1 };
  }
  if (reducedMotion) {
    return { alphaScale: 0.56, chaseSpeed: 1 };
  }
  const urgency = clamp(1 - remainingMs / BUFF_ENDING_WARNING_MS, 0, 1);
  const flicker = 0.36 + 0.64 * (0.5 + 0.5 * Math.sin(timeMs * (0.024 + urgency * 0.02)));
  return { alphaScale: flicker, chaseSpeed: 2 };
}

export function drawBoardBuffFrame(context, state) {
  if (!state) return;
  const {
    freezeMs = 0, cannonMs = 0, magnetMs = 0, rushMs = 0, shields = 0, isFinalSprint = false,
    width, boardCenterY, boardFrameWidth: frameW, boardFrameHeight: frameH,
    timeMs = 0, reducedMotion = false,
  } = state;
  const x = (width - frameW) / 2 + 24;
  const y = boardCenterY - frameH / 2 + 24;
  const sizeW = frameW - 48;
  const sizeH = frameH - 48;
  const radius = 48;

  if (shields > 0) {
    const aura = reducedMotion ? 0.34 : 0.26 + Math.sin(timeMs * 0.0055) * 0.12;
    context.save();
    roundedRectPath(context, x - 13, y - 13, sizeW + 26, sizeH + 26, radius + 11);
    context.strokeStyle = `rgba(39, 201, 147, ${aura})`;
    context.lineWidth = 18;
    context.stroke();
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 10.5;
    context.stroke();
    context.strokeStyle = '#27c993';
    context.lineWidth = 6.2;
    context.stroke();
    context.strokeStyle = '#b8ffdf';
    context.lineWidth = 2.2;
    context.stroke();
    const shieldCorners = [
      [x - 4, y - 4],
      [x + sizeW + 4, y - 4],
      [x - 4, y + sizeH + 4],
      [x + sizeW + 4, y + sizeH + 4],
    ];
    for (const [cx, cy] of shieldCorners) {
      drawFourPointStar(context, cx, cy, 13, 4.2, '#7ef3c8', INK_SEPIA, 1.6);
      drawFourPointStar(context, cx, cy, 6, 2, CREAM_PAPER);
    }
    context.restore();
  }

  if (freezeMs > 0) {
    const ending = computeBuffEndingState(freezeMs, timeMs, reducedMotion);
    const alpha = reducedMotion ? 0.92 : 0.78 + Math.sin(timeMs * 0.006) * 0.16;
    context.save();
    const outerAlpha = context.globalAlpha;
    const frameAlpha = outerAlpha * ending.alphaScale;
    context.globalAlpha = frameAlpha;
    roundedRectPath(context, x - 12, y - 12, sizeW + 24, sizeH + 24, radius + 10);
    context.strokeStyle = 'rgba(78, 168, 222, 0.50)';
    context.lineWidth = 18;
    context.stroke();

    roundedRectPath(context, x - 6, y - 6, sizeW + 12, sizeH + 12, radius + 5);
    const iceFill = getCachedGradient(context, `frame-ice-fill:${x}:${y}:${sizeW}:${sizeH}`, () => {
      const g = context.createLinearGradient(x, y, x + sizeW, y + sizeH);
      g.addColorStop(0, 'rgba(196, 242, 255, 0.22)');
      g.addColorStop(0.5, 'rgba(78, 168, 222, 0.05)');
      g.addColorStop(1, 'rgba(196, 242, 255, 0.26)');
      return g;
    });
    context.fillStyle = iceFill;
    context.fill();

    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 12.5;
    context.stroke();

    const borderGrad = getCachedGradient(context, `frame-ice-border:${x}:${y}:${sizeW}:${sizeH}`, () => {
      const g = context.createLinearGradient(x, y, x + sizeW, y + sizeH);
      g.addColorStop(0, '#4ea8de');
      g.addColorStop(0.3, '#a8e6ff');
      g.addColorStop(0.5, '#f0fbff');
      g.addColorStop(0.7, '#a8e6ff');
      g.addColorStop(1, '#4ea8de');
      return g;
    });
    context.globalAlpha = frameAlpha * alpha;
    context.strokeStyle = borderGrad;
    context.lineWidth = 7.5;
    context.stroke();
    context.globalAlpha = frameAlpha;

    roundedRectPath(context, x - 1, y - 1, sizeW + 2, sizeH + 2, radius + 1);
    context.strokeStyle = 'rgba(240, 252, 255, 0.92)';
    context.lineWidth = 2.4;
    context.stroke();

    const sideStep = reducedMotion ? 0 : Math.floor((timeMs * ending.chaseSpeed) / 180);
    for (let i = 0; i < 6; i += 1) {
      const sy = y + 96 + ((sizeH - 192) * i) / 5;
      const lit = (i + sideStep) % 2 === 0;
      for (const sx of [x - 6, x + sizeW + 6]) {
        drawFourPointStar(
          context,
          sx,
          sy,
          lit ? 10 : 6,
          lit ? 3.2 : 2,
          lit ? '#ffffff' : '#9ce0ff',
          INK_SEPIA,
          1.4,
        );
      }
    }

    drawIcicleCluster(context, x + 16, y + 16, -0.75 * Math.PI);
    drawIcicleCluster(context, x + sizeW - 16, y + 16, -0.25 * Math.PI);
    drawIcicleCluster(context, x + 16, y + sizeH - 16, 0.75 * Math.PI);
    drawIcicleCluster(context, x + sizeW - 16, y + sizeH - 16, 0.25 * Math.PI);
    context.globalAlpha = outerAlpha;
    context.restore();
  } else if (rushMs > 0) {
    const ending = computeBuffEndingState(rushMs, timeMs, reducedMotion);
    context.save();
    const outerAlpha = context.globalAlpha;
    context.globalAlpha = outerAlpha * ending.alphaScale;
    roundedRectPath(context, x - 12, y - 12, sizeW + 24, sizeH + 24, radius + 10);
    context.strokeStyle = 'rgba(244, 192, 72, 0.52)';
    context.lineWidth = 18;
    context.stroke();

    roundedRectPath(context, x - 7, y - 7, sizeW + 14, sizeH + 14, radius + 5);
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 13;
    context.stroke();

    const g = getCachedGradient(context, `frame-rush:${x}:${y}:${sizeW}:${sizeH}`, () => {
      const grad = context.createLinearGradient(x, y, x + sizeW, y + sizeH);
      grad.addColorStop(0, '#d4a144');
      grad.addColorStop(0.28, '#ffd166');
      grad.addColorStop(0.5, '#fff6c7');
      grad.addColorStop(0.72, '#ffd166');
      grad.addColorStop(1, '#d4a144');
      return grad;
    });
    context.strokeStyle = g;
    context.lineWidth = 8;
    context.stroke();

    roundedRectPath(context, x - 1, y - 1, sizeW + 2, sizeH + 2, radius + 1);
    context.strokeStyle = 'rgba(255, 250, 224, 0.95)';
    context.lineWidth = 2.6;
    context.stroke();

    const bulbCount = 8;
    const step = reducedMotion ? 0 : Math.floor((timeMs * ending.chaseSpeed) / 120);
    for (let i = 0; i < bulbCount; i += 1) {
      const bx = x + 48 + ((sizeW - 96) * i) / (bulbCount - 1);
      const lit = (i + step) % 2 === 0;
      for (const by of [y - 7, y + sizeH + 7]) {
        if (lit) {
          drawAdditiveGlow(context, bx, by, 22, 'rgba(255, 248, 200, 0.72)', 'rgba(244, 192, 72, 0.25)');
        }
        context.fillStyle = lit ? '#fffdf0' : '#c78c28';
        context.strokeStyle = INK_SEPIA;
        context.lineWidth = 2;
        context.beginPath();
        context.arc(bx, by, lit ? 7.5 : 5, 0, Math.PI * 2);
        context.fill();
        context.stroke();
      }
    }

    for (let i = 0; i < bulbCount; i += 1) {
      const by = y + 76 + ((sizeH - 152) * i) / (bulbCount - 1);
      const lit = (i + step + 1) % 2 === 0;
      for (const sx of [x - 7, x + sizeW + 7]) {
        if (lit) {
          drawAdditiveGlow(context, sx, by, 20, 'rgba(255, 248, 200, 0.65)', 'rgba(244, 192, 72, 0.22)');
        }
        context.fillStyle = lit ? '#fffdf0' : '#c78c28';
        context.strokeStyle = INK_SEPIA;
        context.lineWidth = 2;
        context.beginPath();
        context.arc(sx, by, lit ? 7 : 4.8, 0, Math.PI * 2);
        context.fill();
        context.stroke();
      }
    }

    const rotDelta = reducedMotion ? 0 : timeMs * 0.0008;
    const corners = [
      [x + 18, y + 18],
      [x + sizeW - 18, y + 18],
      [x + 18, y + sizeH - 18],
      [x + sizeW - 18, y + sizeH - 18],
    ];
    for (const [cx, cy] of corners) {
      drawMultiPointBurst(context, cx, cy, 8, 22, 10, 0.2 + rotDelta, ANTIQUE_GOLD, INK_SEPIA, 2.2);
      drawFourPointStar(context, cx, cy, 13, 4.4, CREAM_PAPER, INK_SEPIA, 1.4);
    }
    context.globalAlpha = outerAlpha;
    context.restore();
  } else if (cannonMs > 0) {
    const ending = computeBuffEndingState(cannonMs, timeMs, reducedMotion);
    context.save();
    const outerAlpha = context.globalAlpha;
    context.globalAlpha = outerAlpha * ending.alphaScale;
    roundedRectPath(context, x - 12, y - 12, sizeW + 24, sizeH + 24, radius + 10);
    context.strokeStyle = 'rgba(218, 42, 38, 0.52)';
    context.lineWidth = 18;
    context.stroke();

    roundedRectPath(context, x - 7, y - 7, sizeW + 14, sizeH + 14, radius + 5);
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 12.5;
    context.stroke();

    const grad = getCachedGradient(context, `frame-cannon:${x}:${y}:${sizeW}:${sizeH}`, () => {
      const g = context.createLinearGradient(x, y, x + sizeW, y + sizeH);
      g.addColorStop(0, '#e6392e');
      g.addColorStop(0.25, '#ff7a29');
      g.addColorStop(0.5, '#ffe07d');
      g.addColorStop(0.75, '#ff7a29');
      g.addColorStop(1, '#e6392e');
      return g;
    });
    context.strokeStyle = grad;
    context.lineWidth = 7.5;
    context.stroke();

    roundedRectPath(context, x - 1, y - 1, sizeW + 2, sizeH + 2, radius + 1);
    context.strokeStyle = 'rgba(255, 247, 224, 0.94)';
    context.lineWidth = 2.6;
    context.stroke();

    const sideCount = 6;
    const chaseStep = reducedMotion ? 0 : Math.floor((timeMs * ending.chaseSpeed) / 100);
    for (let i = 0; i < sideCount; i += 1) {
      const sy = y + 90 + ((sizeH - 180) * i) / (sideCount - 1);
      const lit = (i + chaseStep) % 2 === 0;
      for (const sx of [x - 7, x + sizeW + 7]) {
        drawFourPointStar(
          context,
          sx,
          sy,
          lit ? 10.5 : 6,
          lit ? 3.5 : 2,
          lit ? CREAM_PAPER : '#ffd166',
          INK_SEPIA,
          1.5,
        );
      }
    }

    const rotDelta = reducedMotion ? 0 : timeMs * 0.001;
    const corners = [
      [x + 18, y + 18, 0.25 * Math.PI],
      [x + sizeW - 18, y + 18, 0.75 * Math.PI],
      [x + 18, y + sizeH - 18, -0.25 * Math.PI],
      [x + sizeW - 18, y + sizeH - 18, -0.75 * Math.PI],
    ];
    for (const [cx, cy, baseA] of corners) {
      drawMultiPointBurst(context, cx, cy, 8, 21, 9.5, baseA + rotDelta, '#ff5a2c', INK_SEPIA, 2.2);
      drawFourPointStar(context, cx, cy, 13, 4.4, '#ffd166', INK_SEPIA, 1.5);
      drawFourPointStar(context, cx, cy, 6.5, 2.4, CREAM_PAPER);
    }
    context.globalAlpha = outerAlpha;
    context.restore();
  } else if (magnetMs > 0) {
    const ending = computeBuffEndingState(magnetMs, timeMs, reducedMotion);
    const pulse = reducedMotion ? 0.92 : 0.78 + Math.sin(timeMs * 0.011) * 0.18;
    context.save();
    const outerAlpha = context.globalAlpha;
    const frameAlpha = outerAlpha * ending.alphaScale;
    context.globalAlpha = frameAlpha;
    roundedRectPath(context, x - 12, y - 12, sizeW + 24, sizeH + 24, radius + 10);
    context.strokeStyle = 'rgba(224, 79, 138, 0.50)';
    context.lineWidth = 18;
    context.stroke();

    roundedRectPath(context, x - 7, y - 7, sizeW + 14, sizeH + 14, radius + 5);
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 12.5;
    context.stroke();

    const grad = getCachedGradient(context, `frame-magnet:${x}:${y}:${sizeW}:${sizeH}`, () => {
      const g = context.createLinearGradient(x, y, x + sizeW, y + sizeH);
      g.addColorStop(0, '#e04f8a');
      g.addColorStop(0.32, '#ff6fa5');
      g.addColorStop(0.55, '#f4c048');
      g.addColorStop(0.78, '#ff6fa5');
      g.addColorStop(1, '#e04f8a');
      return g;
    });
    context.globalAlpha = frameAlpha * pulse;
    context.strokeStyle = grad;
    context.lineWidth = 7.5;
    context.stroke();

    context.globalAlpha = frameAlpha;
    roundedRectPath(context, x - 1, y - 1, sizeW + 2, sizeH + 2, radius + 1);
    context.strokeStyle = 'rgba(255, 247, 224, 0.94)';
    context.lineWidth = 2.5;
    context.stroke();

    const chaseStep = reducedMotion ? 0 : Math.floor((timeMs * ending.chaseSpeed) / 110);
    for (let i = 0; i < 6; i += 1) {
      const sy = y + 90 + ((sizeH - 180) * i) / 5;
      const lit = (i + chaseStep) % 2 === 0;
      for (const sx of [x - 7, x + sizeW + 7]) {
        drawFourPointStar(
          context,
          sx,
          sy,
          lit ? 10.5 : 6,
          lit ? 3.5 : 2,
          lit ? '#ffd166' : '#ff85b3',
          INK_SEPIA,
          1.5,
        );
      }
    }

    const rotDelta = reducedMotion ? 0 : timeMs * 0.0012;
    const corners = [
      [x + 18, y + 18],
      [x + sizeW - 18, y + 18],
      [x + 18, y + sizeH - 18],
      [x + sizeW - 18, y + sizeH - 18],
    ];
    for (const [cx, cy] of corners) {
      drawMultiPointBurst(context, cx, cy, 8, 20, 9, 0.3 + rotDelta, '#e04f8a', INK_SEPIA, 2.2);
      drawFourPointStar(context, cx, cy, 13, 4.4, '#ffd166', INK_SEPIA, 1.5);
      drawFourPointStar(context, cx, cy, 6, 2.2, CREAM_PAPER);
    }
    context.globalAlpha = outerAlpha;
    context.restore();
  } else if (isFinalSprint) {
    const shimmer = reducedMotion ? 0.45 : 0.34 + Math.sin(timeMs * 0.012) * 0.18;
    context.save();
    roundedRectPath(context, x - 5, y - 5, sizeW + 10, sizeH + 10, radius + 3);
    context.strokeStyle = `rgba(255, 200, 72, ${shimmer})`;
    context.lineWidth = 6;
    context.stroke();
    context.restore();
  }
}

export function drawVentHole(context, view, timeMs = 0, reducedMotion = false, slotHoleImage = null) {
  if (!view) return;
  const { restX: x, restY: y, diameter } = view;
  if (slotHoleImage) {
    const size = Math.round(diameter * 1.12);
    context.drawImage(slotHoleImage, x - size / 2, y - size / 2, size, size);
    return;
  }
  const r = diameter * 0.46;

  context.save();
  context.fillStyle = 'rgba(255, 244, 214, 0.22)';
  context.beginPath();
  context.arc(x, y + 2.5, r * 1.05, 0, Math.PI * 2);
  context.fill();

  const basin = context.createRadialGradient(x, y - r * 0.18, r * 0.08, x, y, r);
  basin.addColorStop(0, 'rgba(30, 18, 12, 0.92)');
  basin.addColorStop(0.68, 'rgba(54, 34, 22, 0.88)');
  basin.addColorStop(1, 'rgba(27, 18, 14, 0.96)');
  context.fillStyle = basin;
  context.beginPath();
  context.arc(x, y, r, 0, Math.PI * 2);
  context.fill();

  context.strokeStyle = BURNISHED_BRASS;
  context.lineWidth = 4;
  context.beginPath();
  context.arc(x, y, r * 0.97, 0, Math.PI * 2);
  context.stroke();

  context.strokeStyle = INK_SEPIA;
  context.lineWidth = 2.4;
  context.beginPath();
  context.arc(x, y, r * 1.02, 0, Math.PI * 2);
  context.stroke();

  const ripplePulse = reducedMotion ? 0.55 : 0.46 + Math.sin(timeMs * 0.0024 + view.index * 0.7) * 0.1;
  context.strokeStyle = `rgba(244, 192, 72, ${0.14 * ripplePulse + 0.08})`;
  context.lineWidth = 1.6;
  context.beginPath();
  context.ellipse(x, y + r * 0.08, r * ripplePulse, r * ripplePulse * 0.7, 0, 0, Math.PI * 2);
  context.stroke();
  context.restore();
}

export function drawBubbleTimerRing(context, view, progress, isFrozen = false, accentHex = null) {
  if (!view || !view.image.visible) return;
  const clamped = clamp(progress, 0, 1);
  if (clamped <= 0) return;
  const x = view.image.x;
  const y = view.image.y;
  const scaleRatio = view.baseScale ? view.image.scaleX / view.baseScale : 1;
  const radius = Math.max(4, (view.diameter * scaleRatio) * 0.56);
  const startAngle = -Math.PI / 2;
  const endAngle = startAngle + Math.PI * 2 * clamped;
  const urgent = !isFrozen && clamped < 0.3;

  let strokeColor = accentHex || '#3ad4c2';
  let glowColor = 'rgba(58, 212, 194, 0.36)';
  if (isFrozen) {
    strokeColor = '#66c9ff';
    glowColor = 'rgba(116, 212, 255, 0.48)';
  } else if (urgent) {
    strokeColor = '#ff635c';
    glowColor = 'rgba(255, 99, 92, 0.48)';
  } else if (view.kind === 'golden') {
    strokeColor = '#ffc82c';
    glowColor = 'rgba(255, 210, 64, 0.48)';
  } else if (view.kind === 'thorn') {
    strokeColor = '#c83e6a';
    glowColor = 'rgba(164, 34, 78, 0.42)';
  }

  context.save();
  context.globalAlpha *= clamp(view.image.alpha, 0, 1);
  context.lineCap = 'round';

  context.strokeStyle = 'rgba(16, 54, 68, 0.24)';
  context.lineWidth = 6;
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.stroke();

  context.strokeStyle = glowColor;
  context.lineWidth = 9.5;
  context.beginPath();
  context.arc(x, y, radius, startAngle, endAngle);
  context.stroke();

  context.strokeStyle = strokeColor;
  context.lineWidth = 5;
  context.beginPath();
  context.arc(x, y, radius, startAngle, endAngle);
  context.stroke();

  context.strokeStyle = isFrozen ? 'rgba(235, 252, 255, 0.92)' : 'rgba(255, 254, 244, 0.78)';
  context.lineWidth = 1.6;
  context.beginPath();
  context.arc(x, y, radius, startAngle, endAngle);
  context.stroke();

  context.restore();
}

export function clipSlotArch(context, view) {
  if (!view || typeof context?.clip !== 'function') return;
  const slotSize = view.slotSize ?? Math.round(view.diameter * 1.12);
  const left = view.restX - slotSize * 0.65;
  const right = view.restX + slotSize * 0.65;
  const top = view.restY - view.diameter * 1.9;
  const lipLeftX = view.restX - slotSize * 0.44;
  const lipRightX = view.restX + slotSize * 0.44;
  const lipEdgeY = view.restY + slotSize * 0.355;
  const lipMidY = view.restY + slotSize * 0.425;

  context.beginPath();
  context.moveTo(left, top);
  context.lineTo(right, top);
  context.lineTo(right, lipEdgeY);
  context.lineTo(lipRightX, lipEdgeY);
  context.quadraticCurveTo(view.restX, lipMidY, lipLeftX, lipEdgeY);
  context.lineTo(left, lipEdgeY);
  context.closePath();
  context.clip();
}

export function drawThornArmingSill(context, view, progress, timeMs = 0, reducedMotion = false) {
  if (!view || !Number.isFinite(progress) || progress < 0) return;
  const clamped = clamp(progress, 0, 1);
  const slotSize = view.slotSize ?? Math.round(view.diameter * 1.12);
  const lipLeftX = view.restX - slotSize * 0.42;
  const lipRightX = view.restX + slotSize * 0.42;
  const lipEdgeY = view.restY + slotSize * 0.355;
  const lipMidY = view.restY + slotSize * 0.425;
  const pulse = reducedMotion
    ? 0.85
    : 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(timeMs * 0.055 + view.index));
  const fade = (1 - clamped * 0.35) * pulse;

  context.save();
  const prevAlpha = context.globalAlpha;
  context.lineCap = 'round';

  context.globalAlpha = prevAlpha * fade * 0.9;
  context.strokeStyle = '#c92434';
  context.lineWidth = 4.2;
  context.beginPath();
  context.moveTo(lipLeftX, lipEdgeY);
  context.quadraticCurveTo(view.restX, lipMidY, lipRightX, lipEdgeY);
  context.stroke();

  context.globalAlpha = prevAlpha * fade * 0.95;
  context.strokeStyle = '#ffd166';
  context.lineWidth = 1.6;
  context.beginPath();
  context.moveTo(lipLeftX + 10, lipEdgeY + 0.5);
  context.quadraticCurveTo(view.restX, lipMidY - 0.5, lipRightX - 10, lipEdgeY + 0.5);
  context.stroke();

  context.globalAlpha = prevAlpha;
  context.restore();
}

export function drawSlotExpiryUrgency(context, view, progress, timeMs = 0, reducedMotion = false) {
  if (!view || !Number.isFinite(progress) || progress <= 0) return;
  const clamped = clamp(progress, 0, 1);
  const slotSize = view.slotSize ?? Math.round(view.diameter * 1.12);
  const lipLeftX = view.restX - slotSize * 0.44;
  const lipRightX = view.restX + slotSize * 0.44;
  const lipEdgeY = view.restY + slotSize * 0.355;
  const lipMidY = view.restY + slotSize * 0.425;
  const isBomb = view.kind === 'thorn';
  const pulseFreq = 0.012 + clamped * 0.014;
  const pulse = reducedMotion
    ? 0.82
    : 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(timeMs * pulseFreq + view.index * 1.3));
  const outerColor = isBomb ? '#c92434' : (clamped > 0.55 ? '#ff6b57' : '#ffbe48');
  const innerColor = isBomb ? '#ff8b94' : '#fff4d4';
  const baseAlpha = clamp((0.35 + clamped * 0.65) * pulse, 0, 1);

  context.save();
  const prevAlpha = context.globalAlpha;
  context.lineCap = 'round';

  context.globalAlpha = prevAlpha * baseAlpha * 0.45;
  context.strokeStyle = outerColor;
  context.lineWidth = 10 + clamped * 4;
  context.beginPath();
  context.moveTo(lipLeftX, lipEdgeY);
  context.quadraticCurveTo(view.restX, lipMidY, lipRightX, lipEdgeY);
  context.stroke();

  context.globalAlpha = prevAlpha * baseAlpha * 0.95;
  context.strokeStyle = outerColor;
  context.lineWidth = 4.5 + clamped * 2;
  context.beginPath();
  context.moveTo(lipLeftX, lipEdgeY);
  context.quadraticCurveTo(view.restX, lipMidY, lipRightX, lipEdgeY);
  context.stroke();

  context.globalAlpha = prevAlpha * baseAlpha * 0.9;
  context.strokeStyle = innerColor;
  context.lineWidth = 1.8;
  context.beginPath();
  context.moveTo(lipLeftX + 6, lipEdgeY + 0.5);
  context.quadraticCurveTo(view.restX, lipMidY - 0.5, lipRightX - 6, lipEdgeY + 0.5);
  context.stroke();
  context.restore();
}

export function drawSlotFrostOverlay(context, view, timeMs = 0, reducedMotion = false) {
  if (!view || !view.image?.visible) return;
  const slotSize = view.slotSize ?? Math.round(view.diameter * 1.12);
  const archR = slotSize * 0.42;
  const cx = view.restX;
  const cy = view.restY - slotSize * 0.04;
  const shimmer = reducedMotion
    ? 0.8
    : 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(timeMs * 0.008 + view.index * 1.4));

  context.save();
  const prevAlpha = context.globalAlpha;
  context.lineCap = 'round';
  context.translate(cx, cy);

  const sheen = getCachedGradient(context, `slot-frost:${Math.round(archR * 10)}`, () => {
    const g = context.createRadialGradient(0, -archR * 0.25, archR * 0.1, 0, 0, archR * 1.05);
    g.addColorStop(0, 'rgba(216, 246, 255, 0.22)');
    g.addColorStop(0.65, 'rgba(122, 212, 255, 0.12)');
    g.addColorStop(1, 'rgba(122, 212, 255, 0)');
    return g;
  });
  context.fillStyle = sheen;
  context.beginPath();
  context.arc(0, 0, archR * 1.05, Math.PI * 1.05, Math.PI * 1.95);
  context.closePath();
  context.fill();

  context.globalAlpha = prevAlpha * (0.58 + shimmer * 0.28);
  context.strokeStyle = '#7ad4ff';
  context.lineWidth = 4.5;
  context.beginPath();
  context.arc(0, 0, archR * 0.96, Math.PI * 1.16, Math.PI * 1.84);
  context.stroke();

  context.strokeStyle = '#effbff';
  context.lineWidth = 1.8;
  context.beginPath();
  context.arc(0, 0, archR * 0.94, Math.PI * 1.24, Math.PI * 1.76);
  context.stroke();

  const glintSize = 7.5 * (0.75 + shimmer * 0.35);
  context.globalAlpha = prevAlpha * clamp(0.65 + shimmer * 0.35, 0, 1);
  drawFourPointStar(
    context,
    -archR * 0.58,
    -archR * 0.68,
    glintSize,
    glintSize * 0.3,
    '#effbff',
    '#4ea8de',
    1.2,
  );
  drawFourPointStar(
    context,
    archR * 0.62,
    -archR * 0.56,
    glintSize * 0.72,
    glintSize * 0.24,
    '#d8f4ff',
    '#4ea8de',
    1,
  );
  context.restore();
}

export function drawGoldenAura(context, view, timeMs = 0, reducedMotion = false) {
  if (!view || !view.image.visible) return;
  const x = view.restX ?? view.image.x;
  const y = (view.restY ?? view.image.y) - 6;
  const scaleRatio = view.baseScale ? view.image.scaleX / view.baseScale : 1;
  const r = (view.diameter * scaleRatio) / 2;

  context.save();
  context.globalAlpha *= clamp(view.image.alpha, 0, 1);

  const baseAngle = reducedMotion ? 0.4 : timeMs * 0.0022 + view.index * 1.1;
  for (let i = 0; i < 3; i += 1) {
    const a = baseAngle + (i * Math.PI * 2) / 3;
    const sx = x + Math.cos(a) * r * 1.02;
    const sy = y + Math.sin(a) * r * 1.02;
    const twinkle = reducedMotion ? 1 : 0.65 + Math.sin(timeMs * 0.012 + i * 2.1 + view.index) * 0.35;
    drawFourPointStar(context, sx, sy, 9 * twinkle, 2.8 * twinkle, '#fffbe0');
  }
  context.restore();
}

export function drawThornHazardRing(context, view, timeMs = 0, reducedMotion = false) {
  if (!view || !view.image.visible) return;
  const x = view.image.x;
  const y = view.image.y;
  const scaleRatio = view.baseScale ? view.image.scaleX / view.baseScale : 1;
  const r = (view.diameter * scaleRatio) / 2;
  const pulse = reducedMotion ? 1 : 1 + Math.sin(timeMs * 0.01 + view.index) * 0.045;
  const rot = reducedMotion ? 0 : (timeMs * 0.0008 + view.index * 0.5) % (Math.PI * 2);
  const spikeCount = 10;

  context.save();
  context.globalAlpha *= clamp(view.image.alpha, 0, 1);

  const haze = context.createRadialGradient(x, y, r * 0.5, x, y, r * 1.32);
  haze.addColorStop(0, 'rgba(92, 16, 48, 0.38)');
  haze.addColorStop(0.7, 'rgba(138, 22, 62, 0.28)');
  haze.addColorStop(1, 'rgba(84, 12, 42, 0)');
  context.fillStyle = haze;
  context.beginPath();
  context.arc(x, y, r * 1.32, 0, Math.PI * 2);
  context.fill();

  context.translate(x, y);
  context.rotate(rot);
  context.beginPath();
  const innerR = r * 0.96 * pulse;
  const outerR = r * 1.24 * pulse;
  for (let i = 0; i < spikeCount * 2; i += 1) {
    const angle = (i * Math.PI) / spikeCount;
    const rad = i % 2 === 0 ? outerR : innerR;
    const px = Math.cos(angle) * rad;
    const py = Math.sin(angle) * rad;
    if (i === 0) context.moveTo(px, py);
    else context.lineTo(px, py);
  }
  context.closePath();
  context.fillStyle = 'rgba(134, 24, 62, 0.88)';
  context.fill();
  context.strokeStyle = 'rgba(255, 118, 152, 0.86)';
  context.lineWidth = 2.6;
  context.stroke();
  context.restore();
}

export function drawArmorGloss(context, view, cracked = false) {
  if (!view || !view.image.visible) return;
  const x = view.image.x;
  const y = view.image.y;
  const scaleRatio = view.baseScale ? view.image.scaleX / view.baseScale : 1;
  const r = (view.diameter * scaleRatio) / 2;

  context.save();
  context.globalAlpha *= clamp(view.image.alpha, 0, 1);
  context.lineCap = 'round';
  if (!cracked) {
    context.strokeStyle = 'rgba(232, 248, 255, 0.9)';
    context.lineWidth = 4.5;
    context.beginPath();
    context.arc(x, y, r * 0.86, -Math.PI * 0.82, -Math.PI * 0.42);
    context.stroke();
    drawFourPointStar(context, x + r * 0.52, y - r * 0.54, 8.5, 2.6, 'rgba(246, 253, 255, 0.95)');
  } else {
    context.strokeStyle = 'rgba(255, 250, 224, 0.92)';
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(x - r * 0.42, y - r * 0.28);
    context.lineTo(x - r * 0.08, y - r * 0.06);
    context.lineTo(x + r * 0.14, y - r * 0.3);
    context.moveTo(x - r * 0.08, y - r * 0.06);
    context.lineTo(x + r * 0.18, y + r * 0.26);
    context.stroke();
  }
  context.restore();
}

export function drawSkillAccentRing(context, view, accentHex, timeMs = 0, reducedMotion = false) {
  if (!view || !view.image.visible) return;
  const x = view.image.x;
  const y = view.image.y;
  const scaleRatio = view.baseScale ? view.image.scaleX / view.baseScale : 1;
  const r = (view.diameter * scaleRatio) / 2;
  const pulse = reducedMotion ? 1 : 1 + Math.sin(timeMs * 0.008 + view.index) * 0.05;

  context.save();
  context.globalAlpha *= clamp(view.image.alpha, 0, 1);

  const glow = context.createRadialGradient(x, y, r * 0.52, x, y, r * 1.3 * pulse);
  glow.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
  glow.addColorStop(0.66, accentHex + '55');
  glow.addColorStop(1, accentHex + '00');
  context.fillStyle = glow;
  context.beginPath();
  context.arc(x, y, r * 1.3 * pulse, 0, Math.PI * 2);
  context.fill();

  context.strokeStyle = accentHex;
  context.lineWidth = 4.5;
  context.beginPath();
  context.arc(x, y, r * 1.03, 0, Math.PI * 2);
  context.stroke();

  context.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  context.lineWidth = 2;
  context.beginPath();
  context.arc(x, y, r * 0.96, 0, Math.PI * 2);
  context.stroke();

  const orbAngle = reducedMotion ? 0 : timeMs * 0.0032 + view.index;
  for (let i = 0; i < 4; i += 1) {
    const a = orbAngle + (i * Math.PI) / 2;
    const ox = x + Math.cos(a) * r * 1.03;
    const oy = y + Math.sin(a) * r * 1.03;
    context.fillStyle = '#ffffff';
    context.beginPath();
    context.arc(ox, oy, 3.6, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
}

export function drawGuardIcon(context, x, y, radius) {
  if (!Number.isFinite(radius) || radius <= 0) return;
  const s = radius;
  context.save();
  context.translate(x, y);

  const shieldGrad = context.createLinearGradient(0, -s * 0.92, 0, s * 0.95);
  shieldGrad.addColorStop(0, '#62f2bd');
  shieldGrad.addColorStop(0.45, '#27c993');
  shieldGrad.addColorStop(1, '#13936b');

  context.beginPath();
  context.moveTo(0, -s * 0.88);
  context.bezierCurveTo(s * 0.42, -s * 0.84, s * 0.72, -s * 0.66, s * 0.78, -s * 0.56);
  context.bezierCurveTo(s * 0.8, s * 0.1, s * 0.46, s * 0.62, 0, s * 0.92);
  context.bezierCurveTo(-s * 0.46, s * 0.62, -s * 0.8, s * 0.1, -s * 0.78, -s * 0.56);
  context.bezierCurveTo(-s * 0.72, -s * 0.66, -s * 0.42, -s * 0.84, 0, -s * 0.88);
  context.closePath();
  context.fillStyle = shieldGrad;
  context.fill();

  context.strokeStyle = 'rgba(235, 255, 248, 0.96)';
  context.lineWidth = Math.max(2, s * 0.12);
  context.lineJoin = 'round';
  context.stroke();

  context.strokeStyle = 'rgba(255, 255, 255, 0.62)';
  context.lineWidth = Math.max(1.6, s * 0.08);
  context.lineCap = 'round';
  context.beginPath();
  context.moveTo(-s * 0.52, -s * 0.34);
  context.quadraticCurveTo(-s * 0.28, -s * 0.62, -s * 0.04, -s * 0.66);
  context.stroke();

  const hs = s * 0.42;
  const heartGrad = context.createRadialGradient(0, -hs * 0.18, hs * 0.05, 0, 0, hs * 1.15);
  heartGrad.addColorStop(0, '#fff9fb');
  heartGrad.addColorStop(0.55, '#ffd1df');
  heartGrad.addColorStop(1, '#ff7597');

  context.beginPath();
  context.moveTo(0, hs * 0.82);
  context.bezierCurveTo(-hs * 1.08, hs * 0.2, -hs * 1.05, -hs * 0.72, -hs * 0.46, -hs * 0.78);
  context.bezierCurveTo(-hs * 0.16, -hs * 0.82, 0, -hs * 0.54, 0, -hs * 0.42);
  context.bezierCurveTo(0, -hs * 0.54, hs * 0.16, -hs * 0.82, hs * 0.46, -hs * 0.78);
  context.bezierCurveTo(hs * 1.05, -hs * 0.72, hs * 1.08, hs * 0.2, 0, hs * 0.82);
  context.closePath();
  context.fillStyle = heartGrad;
  context.fill();

  context.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  context.lineWidth = Math.max(1.2, s * 0.055);
  context.stroke();

  context.restore();
}

export function drawVortexSpiral(context, view) {
  if (!view || !view.active || !view.visible || view.alpha <= 0.01) return;
  const maxR = Math.max(80, view.maxRadius);
  context.save();
  context.globalAlpha *= clamp(view.alpha, 0, 1);
  context.translate(view.x, view.y);
  context.scale(view.scale, view.scale);

  // 1. Additive royal-violet & gold stage glow
  drawAdditiveGlow(
    context,
    0,
    0,
    maxR * 0.92,
    'rgba(245, 224, 255, 0.78)',
    'rgba(138, 79, 240, 0.40)',
  );

  // 2. Art Deco brass magician portal ring with 8 diamond star studs
  const portalR = maxR * 0.56;
  context.save();
  context.rotate(view.rotation * 0.25);
  context.beginPath();
  context.arc(0, 0, portalR, 0, Math.PI * 2);
  context.strokeStyle = INK_SEPIA;
  context.lineWidth = 12;
  context.stroke();
  context.strokeStyle = ANTIQUE_GOLD;
  context.lineWidth = 6.5;
  context.stroke();
  context.strokeStyle = CREAM_PAPER;
  context.lineWidth = 2;
  context.stroke();
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    drawFourPointStar(
      context,
      Math.cos(a) * portalR,
      Math.sin(a) * portalR,
      i % 2 === 0 ? 15 : 10,
      4.5,
      i % 2 === 0 ? CREAM_PAPER : '#ffd166',
      INK_SEPIA,
      1.6,
    );
  }
  context.restore();

  // 3. 5 Tapered violet-and-gold velvet swirl ribbons pulling into the core
  context.save();
  context.rotate(view.rotation);
  const arms = 5;
  for (let arm = 0; arm < arms; arm += 1) {
    const baseAngle = (arm * Math.PI * 2) / arms + 0.2;
    const isViolet = arm % 2 === 0;
    drawTaperedSpiralRibbon(
      context,
      baseAngle,
      maxR * 0.08,
      maxR * 0.82,
      Math.PI * 1.45,
      isViolet ? 11.5 : 8,
      1.2,
      isViolet ? '#8c52ff' : ANTIQUE_GOLD,
      INK_SEPIA,
      isViolet ? 3 : 2.4,
      isViolet ? '#e6d4ff' : CREAM_PAPER,
    );
  }
  context.restore();

  // 4. Deep velvet top-hat void core + bright gold 10-point starflash
  const coreR = maxR * 0.25;
  const core = context.createRadialGradient(0, 0, 6, 0, 0, coreR);
  core.addColorStop(0, '#fffaf0');
  core.addColorStop(0.28, '#ffd166');
  core.addColorStop(0.62, '#4a1d8c');
  core.addColorStop(1, 'rgba(38, 14, 72, 0)');
  context.fillStyle = core;
  context.beginPath();
  context.arc(0, 0, coreR, 0, Math.PI * 2);
  context.fill();

  drawMultiPointBurst(context, 0, 0, 10, maxR * 0.18, maxR * 0.065, 0.3 + view.rotation * 0.4, ANTIQUE_GOLD, INK_SEPIA, 2.4);
  drawFourPointStar(context, 0, 0, maxR * 0.105, maxR * 0.032, CREAM_PAPER);
  context.restore();
}

export function drawChainArc(context, view) {
  if (!view || !view.active || !view.visible || view.alpha <= 0.01) return;
  const tMax = clamp(view.progress, 0.02, 1);
  const steps = CHAIN_ARC_STEPS;
  const dx = view.x2 - view.x1;
  const dy = view.y2 - view.y1;
  const len = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / len;
  const ny = dx / len;
  const isLightning = view.mode !== 'suction';

  const fillCurve = (outX, outY, seed, amp) => {
    for (let step = 0; step <= steps; step += 1) {
      const t = (tMax * step) / steps;
      const mt = 1 - t;
      let px = mt * mt * view.x1 + 2 * mt * t * view.controlX + t * t * view.x2;
      let py = mt * mt * view.y1 + 2 * mt * t * view.controlY + t * t * view.y2;
      if (amp > 0 && step > 0 && step < steps) {
        const env = Math.sin(t * Math.PI);
        const jitter = (seededRand(seed + step * 7.3) - 0.5) * 2 * amp * env;
        px += nx * jitter;
        py += ny * jitter;
      }
      outX[step] = px;
      outY[step] = py;
    }
  };

  const tracePoints = (ptsX, ptsY) => {
    context.beginPath();
    context.moveTo(ptsX[0], ptsY[0]);
    for (let i = 1; i <= steps; i += 1) {
      context.lineTo(ptsX[i], ptsY[i]);
    }
  };

  fillCurve(_arcMainX, _arcMainY, view.seed, isLightning ? (view.jaggedAmp ?? 18) : 0);
  const startX = _arcMainX[0];
  const startY = _arcMainY[0];
  const headX = _arcMainX[steps];
  const headY = _arcMainY[steps];
  const midIdx = steps >> 1;
  const midX = _arcMainX[midIdx];
  const midY = _arcMainY[midIdx];

  context.save();
  context.globalAlpha *= clamp(view.alpha, 0, 1);
  context.lineCap = 'round';
  context.lineJoin = 'round';

  if (isLightning) {
    // 1. Additive rose-magenta beam glow along main bolt
    context.save();
    context.globalCompositeOperation = 'lighter';
    tracePoints(_arcMainX, _arcMainY);
    context.strokeStyle = 'rgba(255, 111, 165, 0.55)';
    context.lineWidth = (view.outerWidth ?? 13) * 2.5;
    context.stroke();
    context.globalCompositeOperation = 'source-over';
    context.restore();

    // 2. Secondary flickering golden fork arc (deterministic offset seed)
    fillCurve(_arcForkX, _arcForkY, view.seed + 57.3, (view.jaggedAmp ?? 18) * 1.45);
    tracePoints(_arcForkX, _arcForkY);
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 9;
    context.stroke();
    context.strokeStyle = '#ffd166';
    context.lineWidth = 4.6;
    context.stroke();
    context.strokeStyle = CREAM_PAPER;
    context.lineWidth = 1.8;
    context.stroke();

    // 3. Main 4-layer Tesla bolt
    tracePoints(_arcMainX, _arcMainY);
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = (view.outerWidth ?? 13) + 4;
    context.stroke();
    context.strokeStyle = '#e04f8a';
    context.lineWidth = Math.max(8, (view.outerWidth ?? 13) * 0.88);
    context.stroke();
    context.strokeStyle = '#ffd166';
    context.lineWidth = Math.max(4, (view.innerWidth ?? 4.5) * 1.38);
    context.stroke();
    context.strokeStyle = CREAM_PAPER;
    context.lineWidth = Math.max(2, (view.innerWidth ?? 4.5) * 0.62);
    context.stroke();

    // 4. Glowing start & end Tesla bursts
    drawAdditiveGlow(context, startX, startY, 54, 'rgba(255, 246, 200, 0.78)', 'rgba(224, 79, 138, 0.34)');
    drawAdditiveGlow(context, headX, headY, 74, 'rgba(255, 248, 210, 0.88)', 'rgba(224, 79, 138, 0.42)');
    drawMultiPointBurst(context, startX, startY, 8, 22, 8.5, 0.2, '#ffd166', INK_SEPIA, 2);
    drawMultiPointBurst(context, headX, headY, 10, view.starRadius * 2.1, view.starRadius * 0.75, 0.4, '#ff6fa5', INK_SEPIA, 2.2);
    drawFourPointStar(context, headX, headY, view.starRadius * 1.25, view.starRadius * 0.42, CREAM_PAPER);
  } else {
    // Suction mode: additive violet glow + 4-layer comet ribbon + mid-stream gold star + comet head
    context.save();
    context.globalCompositeOperation = 'lighter';
    tracePoints(_arcMainX, _arcMainY);
    context.strokeStyle = 'rgba(155, 102, 242, 0.52)';
    context.lineWidth = (view.outerWidth ?? 12) * 2.15;
    context.stroke();
    context.globalCompositeOperation = 'source-over';
    context.restore();

    tracePoints(_arcMainX, _arcMainY);
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = (view.outerWidth ?? 12) + 3;
    context.stroke();
    context.strokeStyle = '#9b66f2';
    context.lineWidth = Math.max(6, (view.outerWidth ?? 12) * 0.84);
    context.stroke();
    context.strokeStyle = '#ffd166';
    context.lineWidth = Math.max(3, (view.innerWidth ?? 3.5) * 1.2);
    context.stroke();
    context.strokeStyle = CREAM_PAPER;
    context.lineWidth = Math.max(1.6, (view.innerWidth ?? 3.5) * 0.52);
    context.stroke();

    drawFourPointStar(context, midX, midY, 12, 4, '#ffd166', INK_SEPIA, 1.4);
    drawFourPointStar(context, headX, headY, view.starRadius, view.starRadius * 0.34, view.starColor, INK_SEPIA, 1.6);
  }
  context.restore();
}

export function drawComicBurst(context, view) {
  if (!view || !view.active || !view.visible || view.alpha <= 0.01) return;
  const t = clamp(view.progress, 0, 1);
  const easeOut = 1 - Math.pow(1 - t, 3);
  const r = view.radius;

  context.save();
  context.globalAlpha *= clamp(view.alpha, 0, 1);
  context.translate(view.x, view.y);

  if (t < 0.32) {
    const ft = 1 - t / 0.32;
    const starOuter = r * (0.62 + 0.5 * (1 - ft));
    const starInner = r * 0.28;
    drawFivePointStar(context, -1.4, 0, starOuter, starInner, 'rgba(214, 46, 38, 0.32)');
    drawFivePointStar(context, 1.4, 0, starOuter, starInner, 'rgba(44, 186, 208, 0.28)');
    drawFivePointStar(context, 0, 0, starOuter, starInner, view.secondary, view.inkColor, 3);
  }

  const lineStart = r * (0.28 + easeOut * 0.72);
  const lineEnd = r * (0.58 + easeOut * 0.98);
  context.lineCap = 'round';
  for (const ray of view.rays) {
    const sx = Math.cos(ray.angle) * lineStart * ray.len * 0.75;
    const sy = Math.sin(ray.angle) * lineStart * ray.len * 0.75;
    const ex = Math.cos(ray.angle) * lineEnd * ray.len;
    const ey = Math.sin(ray.angle) * lineEnd * ray.len;
    context.strokeStyle = view.inkColor;
    context.lineWidth = Math.max(2, (1 - t) * (view.large ? 6.5 : 5));
    context.beginPath();
    context.moveTo(sx, sy);
    context.lineTo(ex, ey);
    context.stroke();
  }

  const puffAlpha = t <= 0.72
    ? 1 - (t / 0.72) * 0.12
    : clamp(0.88 * (1 - (t - 0.72) / 0.28), 0, 0.88);
  const puffScale = t < 0.24
    ? 0.72 + (t / 0.24) * 0.42
    : Math.max(0, 1.14 * Math.pow(1 - (t - 0.24) / 0.76, 1.15));
  if (puffAlpha > 0.04 && puffScale > 0.04) {
    context.save();
    context.globalAlpha *= puffAlpha;
    for (const lobe of view.lobes) {
      const dist = r * lobe.dist * (0.45 + easeOut * 0.92);
      const lx = Math.cos(lobe.angle) * dist;
      const ly = Math.sin(lobe.angle) * dist;
      const lr = r * lobe.size * puffScale;
      if (lr <= 1.5) continue;
      context.beginPath();
      context.arc(lx, ly, lr, 0, Math.PI * 2);
      context.fillStyle = view.puffColor;
      context.fill();
      context.strokeStyle = view.inkColor;
      context.lineWidth = 2.8;
      context.stroke();
      context.beginPath();
      context.arc(lx - lr * 0.2, ly - lr * 0.2, lr * 0.46, Math.PI * 0.9, Math.PI * 1.85);
      context.strokeStyle = view.primary;
      context.lineWidth = 2;
      context.stroke();
    }
    context.restore();
  }

  for (const item of view.accents) {
    const dist = r * item.dist * (0.4 + easeOut * 1.15);
    const ax = Math.cos(item.angle) * dist;
    const ay = Math.sin(item.angle) * dist - (item.kind === 'note' ? easeOut * 22 : 0);
    const sz = r * (view.large ? 0.22 : 0.18) * (1 - t * 0.35);
    if (sz <= 2) continue;
    context.save();
    context.translate(ax, ay);
    context.rotate(item.spin * t * 2.2);
    if (item.kind === 'note') {
      drawEighthNote(context, 0, 0, sz, view.primary, view.inkColor);
    } else if (item.kind === 'star') {
      drawFourPointStar(context, 0, 0, sz * 1.05, sz * 0.36, view.accent, view.inkColor, 1.8);
    } else {
      context.beginPath();
      context.moveTo(0, -sz * 0.85);
      context.lineTo(sz * 0.72, sz * 0.55);
      context.lineTo(-sz * 0.72, sz * 0.55);
      context.closePath();
      context.fillStyle = view.primary;
      context.fill();
      context.strokeStyle = view.inkColor;
      context.lineWidth = 1.8;
      context.stroke();
    }
    context.restore();
  }

  context.restore();
}

export function drawArmorShards(context, view) {
  if (!view || !view.active || !view.visible || view.alpha <= 0.01) return;
  const t = clamp(view.progress, 0, 1);
  const easeOut = 1 - Math.pow(1 - t, 3);
  const r = view.radius;

  context.save();
  context.globalAlpha *= clamp(view.alpha, 0, 1);
  context.translate(view.x, view.y);

  if (t < 0.45) {
    const ft = 1 - t / 0.45;
    drawFivePointStar(context, 0, 0, r * (0.95 + (1 - ft) * 0.65), r * 0.38, '#fff5cc', INK_SEPIA, 3);
    drawFourPointStar(context, 0, 0, r * (0.72 + (1 - ft) * 0.4), r * 0.22, '#c7a3ff', null, 0);
  }

  for (const shard of view.shards) {
    const dist = r * shard.speed * easeOut * 1.65;
    const gravityDrop = t * t * r * 1.25;
    const sx = Math.cos(shard.angle) * dist;
    const sy = Math.sin(shard.angle) * dist + gravityDrop;
    const w = r * shard.w * (1 - t * 0.22);
    const h = r * shard.h * (1 - t * 0.22);
    context.save();
    context.translate(sx, sy);
    context.rotate(shard.rotStart + shard.rotSpeed * t);
    context.beginPath();
    context.moveTo(-w, -h * 0.65);
    context.lineTo(w * 0.78, -h);
    context.lineTo(w, h * 0.62);
    context.lineTo(-w * 0.52, h);
    context.closePath();
    context.fillStyle = '#6f7e91';
    context.fill();
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 2.6;
    context.lineJoin = 'round';
    context.stroke();
    context.beginPath();
    context.moveTo(-w * 0.7, -h * 0.45);
    context.lineTo(w * 0.48, -h * 0.68);
    context.strokeStyle = '#dce6f2';
    context.lineWidth = 2;
    context.stroke();
    if (shard.hasRivet) {
      context.beginPath();
      context.arc(0, 0, Math.max(2.2, h * 0.26), 0, Math.PI * 2);
      context.fillStyle = BURNISHED_BRASS;
      context.fill();
      context.strokeStyle = INK_SEPIA;
      context.lineWidth = 1.4;
      context.stroke();
    }
    context.restore();
  }
  context.restore();
}

export function drawFrostBurst(context, view) {
  if (!view || !view.active || !view.visible || view.alpha <= 0.01) return;
  const t = clamp(view.progress, 0, 1);
  const fade = clamp(1 - Math.max(0, (t - 0.5) / 0.5), 0, 1);
  if (fade <= 0.01) return;
  const easeOut = 1 - Math.pow(1 - t, 3);
  const scale = view.maxRadius / 320;

  context.save();
  context.globalAlpha *= clamp(view.alpha, 0, 1) * fade;
  context.translate(view.x, view.y);

  // 1. Additive cyan frost glow
  drawAdditiveGlow(
    context,
    0,
    0,
    290 * scale * (0.75 + easeOut * 0.25),
    'rgba(220, 250, 255, 0.72)',
    'rgba(78, 168, 222, 0.34)',
  );

  // 2. Counter-rotating double crystalline hexagons
  const outerR = (110 + easeOut * 195) * scale;
  const innerR = (72 + easeOut * 115) * scale;
  for (const [r, rot, lw] of [[outerR, t * 0.18, 10 * (1 - t * 0.32)], [innerR, -t * 0.24 + Math.PI / 6, 7 * (1 - t * 0.32)]]) {
    context.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const a = -Math.PI / 2 + (i * Math.PI) / 3 + rot;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    }
    context.closePath();
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = lw + 3.5;
    context.stroke();
    context.strokeStyle = '#5cc4f5';
    context.lineWidth = lw;
    context.stroke();
    context.strokeStyle = '#f2fcff';
    context.lineWidth = Math.max(1.5, lw * 0.35);
    context.stroke();
  }

  // 3. 6 Radial icicle lance shards blasting outward
  for (let i = 0; i < 6; i += 1) {
    const a = -Math.PI / 2 + (i * Math.PI) / 3;
    const d0 = (64 + easeOut * 36) * scale;
    const d1 = (148 + easeOut * 140) * scale;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    const nx = -uy;
    const ny = ux;
    const mid = d0 + 46 * scale;
    const halfW = 12 * scale * (1 - t * 0.22);
    context.beginPath();
    context.moveTo(ux * d0, uy * d0);
    context.lineTo(ux * mid + nx * halfW, uy * mid + ny * halfW);
    context.lineTo(ux * d1, uy * d1);
    context.lineTo(ux * mid - nx * halfW, uy * mid - ny * halfW);
    context.closePath();
    context.fillStyle = '#c8f1ff';
    context.fill();
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 2.6;
    context.lineJoin = 'round';
    context.stroke();
    drawFourPointStar(
      context,
      ux * (d1 + 10 * scale),
      uy * (d1 + 10 * scale),
      13 * scale * (1 - t * 0.22),
      4 * scale * (1 - t * 0.22),
      '#ffffff',
      '#4ea8de',
      1.4,
    );
  }

  // 4. Central Art Deco frosted brass clock face (snapped at 12:10)
  const clockR = (84 + easeOut * 14) * scale;
  context.beginPath();
  context.arc(0, 0, clockR, 0, Math.PI * 2);
  context.fillStyle = 'rgba(20, 48, 72, 0.42)';
  context.fill();
  context.strokeStyle = INK_SEPIA;
  context.lineWidth = 10;
  context.stroke();
  context.strokeStyle = ANTIQUE_GOLD;
  context.lineWidth = 5.5;
  context.stroke();
  context.strokeStyle = '#e8f9ff';
  context.lineWidth = 2;
  context.stroke();

  context.lineCap = 'round';
  for (let i = 0; i < 12; i += 1) {
    const a = (i * Math.PI) / 6;
    const major = i % 3 === 0;
    context.beginPath();
    context.moveTo(Math.cos(a) * (clockR - (major ? 18 : 11) * scale), Math.sin(a) * (clockR - (major ? 18 : 11) * scale));
    context.lineTo(Math.cos(a) * (clockR - 4 * scale), Math.sin(a) * (clockR - 4 * scale));
    context.strokeStyle = major ? '#ffffff' : '#b8ecff';
    context.lineWidth = major ? 4 : 2.2;
    context.stroke();
  }

  for (const [ang, len, w] of [[-Math.PI / 2, clockR * 0.68, 6], [-Math.PI / 6, clockR * 0.48, 7.5]]) {
    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(Math.cos(ang) * len, Math.sin(ang) * len);
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = w + 3.5;
    context.stroke();
    context.strokeStyle = '#f0fbff';
    context.lineWidth = w;
    context.stroke();
  }
  drawIceCrystal(context, 0, 0, 14 * scale, '#e2f8ff', INK_SEPIA);

  // 5. Spinning snowflakes
  for (const flake of view.flakes) {
    const d = view.maxRadius * flake.dist * (0.35 + easeOut * 0.92);
    const fx = Math.cos(flake.angle + t * 0.35) * d;
    const fy = Math.sin(flake.angle + t * 0.35) * d + t * 18;
    drawIceCrystal(context, fx, fy, flake.size * (1 - t * 0.2), '#d8f4ff', INK_SEPIA);
  }
  context.restore();
}

export function drawSpotlightBeam(context, view) {
  if (!view || !view.active || !view.visible || view.alpha <= 0.01) return;
  const t = clamp(view.progress, 0, 1);

  context.save();
  context.globalAlpha *= clamp(view.alpha, 0, 1);

  if (view.mode === 'wave-sweep') {
    const sweepY = view.y + view.height * (0.55 - t * 1.15);
    const bandH = 140;
    const grad = context.createLinearGradient(0, sweepY - bandH / 2, 0, sweepY + bandH / 2);
    grad.addColorStop(0, 'rgba(255, 240, 175, 0)');
    grad.addColorStop(0.5, 'rgba(255, 232, 130, 0.44)');
    grad.addColorStop(1, 'rgba(255, 240, 175, 0)');
    context.fillStyle = grad;
    context.fillRect(view.x - view.width / 2, sweepY - bandH / 2, view.width, bandH);
    for (let i = 0; i < 5; i += 1) {
      const sx = view.x - view.width * 0.36 + i * (view.width * 0.18);
      drawFourPointStar(context, sx, sweepY + Math.sin(i * 1.7) * 20, 14, 4.5, CREAM_PAPER, INK_SEPIA, 1.8);
    }
  } else {
    const easeOut = 1 - Math.pow(1 - t, 3);
    const fade = clamp(1 - Math.max(0, (t - 0.56) / 0.44), 0, 1);
    context.globalAlpha *= fade;

    const topY = view.y - view.height * 0.50;
    const botY = view.y + view.height * 0.48;
    const swing = Math.sin(t * Math.PI * 2) * 52;
    const beams = [
      { ox: view.x - 210, tx: view.x + 90 + swing },
      { ox: view.x + 210, tx: view.x - 90 - swing },
    ];

    // 1. Luminous additive crossing Broadway spotlights
    context.save();
    context.globalCompositeOperation = 'lighter';
    for (const beam of beams) {
      const grad = context.createLinearGradient(beam.ox, topY, beam.tx, botY);
      grad.addColorStop(0, 'rgba(255, 250, 210, 0.65)');
      grad.addColorStop(0.55, 'rgba(255, 209, 102, 0.24)');
      grad.addColorStop(1, 'rgba(244, 192, 72, 0)');
      context.fillStyle = grad;
      context.beginPath();
      context.moveTo(beam.ox - 22, topY);
      context.lineTo(beam.ox + 22, topY);
      context.lineTo(beam.tx + 185, botY);
      context.lineTo(beam.tx - 185, botY);
      context.closePath();
      context.fill();
    }
    context.globalCompositeOperation = 'source-over';
    context.restore();

    // 2. Blazing brass lamp starbursts at top light sources
    for (const beam of beams) {
      drawAdditiveGlow(context, beam.ox, topY + 6, 75, 'rgba(255, 252, 224, 0.9)', 'rgba(255, 209, 102, 0.35)');
      drawFourPointStar(context, beam.ox, topY + 6, 22 * (1 - t * 0.25), 6 * (1 - t * 0.25), CREAM_PAPER, INK_SEPIA, 1.8);
    }

    // 3. Center 3-ring Art Deco golden brass sonic fanfare arcs + 12-point sunburst
    drawAdditiveGlow(context, view.x, view.y, 240 * (0.75 + easeOut * 0.25), 'rgba(255, 248, 205, 0.72)', 'rgba(244, 192, 72, 0.30)');
    context.lineCap = 'round';
    for (let ring = 0; ring < 3; ring += 1) {
      const r = 60 + ring * 52 + easeOut * 78;
      for (const startA of [-Math.PI * 0.28, Math.PI * 0.72]) {
        context.beginPath();
        context.arc(view.x, view.y, r, startA, startA + Math.PI * 0.56);
        context.strokeStyle = INK_SEPIA;
        context.lineWidth = (12 - ring * 2) * (1 - t * 0.35);
        context.stroke();
        context.strokeStyle = ring === 0 ? '#ffd166' : (ring === 1 ? ANTIQUE_GOLD : '#ff9f1c');
        context.lineWidth = (7.5 - ring * 1.4) * (1 - t * 0.35);
        context.stroke();
        context.strokeStyle = CREAM_PAPER;
        context.lineWidth = 2.4 * (1 - t * 0.3);
        context.stroke();
      }
    }
    drawMultiPointBurst(context, view.x, view.y, 12, 64 * (1 - t * 0.22), 24 * (1 - t * 0.22), 0.25 + t * 0.4, ANTIQUE_GOLD, INK_SEPIA, 2.8);
    drawFourPointStar(context, view.x, view.y, 34 * (1 - t * 0.22), 11 * (1 - t * 0.22), CREAM_PAPER);

    // 4. 5 joyful floating golden eighth-notes & stage stars
    const notes = [
      [-135, -95, 22],
      [140, -110, 24],
      [-155, 85, 20],
      [138, 105, 22],
      [0, -155, 24],
    ];
    for (const [dx, dy, sz] of notes) {
      const nx = view.x + dx * (0.45 + easeOut * 0.85);
      const ny = view.y + dy * (0.45 + easeOut * 0.85) - easeOut * 28;
      drawEighthNote(context, nx, ny, sz * (1 - t * 0.18), '#ffd166', INK_SEPIA);
      drawFourPointStar(
        context,
        view.x + dx * (0.55 + easeOut * 1.0),
        view.y + dy * (0.4 + easeOut * 0.72) - easeOut * 18,
        12 * (1 - t * 0.25),
        4 * (1 - t * 0.25),
        CREAM_PAPER,
        INK_SEPIA,
        1.5,
      );
    }
  }
  context.restore();
}

export function drawShieldRipple(context, view) {
  if (!view || !view.active || !view.visible || view.alpha <= 0.01) return;
  const t = clamp(view.progress, 0, 1);
  const fade = clamp(1 - Math.max(0, (t - 0.5) / 0.5), 0, 1);
  if (fade <= 0.01) return;
  const easeOut = 1 - Math.pow(1 - t, 3);
  const r = view.maxRadius * (0.34 + easeOut * 0.85);
  const scale = clamp(view.maxRadius / 135, 0.7, 1.35);
  const mode = view.mode ?? (view.withHeart ? 'shield' : 'block');

  context.save();
  context.globalAlpha *= clamp(view.alpha, 0, 1) * fade;
  context.translate(view.x, view.y);

  if (mode === 'heal') {
    // Emerald-rose additive glow + twin vertical healing light columns + scalloped wave + rising radiant heart
    drawAdditiveGlow(context, 0, 0, 175 * scale, 'rgba(255, 222, 234, 0.78)', 'rgba(39, 201, 147, 0.34)');
    context.save();
    context.globalCompositeOperation = 'lighter';
    for (const ox of [-26 * scale, 26 * scale]) {
      const colH = (120 + easeOut * 95) * scale;
      const g = context.createLinearGradient(ox, 40 * scale, ox, -colH);
      g.addColorStop(0, 'rgba(39, 201, 147, 0)');
      g.addColorStop(0.45, 'rgba(126, 243, 200, 0.42)');
      g.addColorStop(1, 'rgba(255, 240, 245, 0)');
      context.fillStyle = g;
      context.fillRect(ox - 12 * scale, -colH, 24 * scale, colH + 40 * scale);
    }
    context.globalCompositeOperation = 'source-over';
    context.restore();

    const scallops = 12;
    context.beginPath();
    for (let i = 0; i <= scallops * 2; i += 1) {
      const a = (i * Math.PI) / scallops;
      const rad = i % 2 === 0 ? r * 1.05 : r * 0.92;
      if (i === 0) context.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else context.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    context.closePath();
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 10 * (1 - t * 0.42);
    context.stroke();
    context.strokeStyle = '#27c993';
    context.lineWidth = 6 * (1 - t * 0.42);
    context.stroke();
    context.strokeStyle = '#ffd166';
    context.lineWidth = 2.4 * (1 - t * 0.35);
    context.stroke();

    // Rising radiant crimson-gold heart emblem + upward sparkles
    drawMiniHeart(context, 0, -14 * scale - easeOut * 48 * scale, 28 * scale * (1 - t * 0.14), '#ff4d6d', '#ffd166');
    for (let i = 0; i < 4; i += 1) {
      const sx = (i - 1.5) * 34 * scale;
      const sy = -10 * scale - easeOut * (56 + (i % 2) * 32) * scale;
      drawFourPointStar(context, sx, sy, 10 * (1 - t * 0.3), 3.4 * (1 - t * 0.3), i % 2 === 0 ? CREAM_PAPER : '#7ef3c8', INK_SEPIA, 1.4);
    }
  } else if (mode === 'overflow') {
    // Golden-emerald sunburst fanfare + expanding brass sun-ring + 8 radial gold stars
    drawAdditiveGlow(context, 0, 0, 190 * scale, 'rgba(255, 248, 200, 0.85)', 'rgba(39, 201, 147, 0.35)');
    context.beginPath();
    context.arc(0, 0, r, 0, Math.PI * 2);
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 11 * (1 - t * 0.4);
    context.stroke();
    context.strokeStyle = ANTIQUE_GOLD;
    context.lineWidth = 6.5 * (1 - t * 0.4);
    context.stroke();
    context.strokeStyle = CREAM_PAPER;
    context.lineWidth = 2.4 * (1 - t * 0.35);
    context.stroke();

    drawMultiPointBurst(context, 0, 0, 12, 56 * scale * (1 - t * 0.2), 22 * scale * (1 - t * 0.2), t * 0.5, ANTIQUE_GOLD, INK_SEPIA, 2.4);
    drawMultiPointBurst(context, 0, 0, 8, 36 * scale * (1 - t * 0.2), 14 * scale * (1 - t * 0.2), -t * 0.4, '#27c993', INK_SEPIA, 1.8);
    drawFourPointStar(context, 0, 0, 20 * scale * (1 - t * 0.2), 6.5 * scale * (1 - t * 0.2), CREAM_PAPER);

    for (let i = 0; i < 8; i += 1) {
      const a = (i * Math.PI * 2) / 8 + t * 0.35;
      const d = r * 1.08;
      drawFourPointStar(
        context,
        Math.cos(a) * d,
        Math.sin(a) * d,
        (i % 2 === 0 ? 14 : 10) * (1 - t * 0.25),
        4.2 * (1 - t * 0.25),
        i % 2 === 0 ? CREAM_PAPER : '#ffd166',
        INK_SEPIA,
        1.5,
      );
    }
  } else if (mode === 'block') {
    // Heroic parry flash + deflect shockwave + 10 alternating gold/crimson rays + 6 shattered shards + cracked crest
    drawAdditiveGlow(context, 0, 0, 195 * scale, 'rgba(232, 255, 244, 0.88)', 'rgba(39, 201, 147, 0.42)');

    context.beginPath();
    context.arc(0, 0, r * 0.96, 0, Math.PI * 2);
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 12 * (1 - t * 0.4);
    context.stroke();
    context.strokeStyle = '#27c993';
    context.lineWidth = 7 * (1 - t * 0.4);
    context.stroke();
    context.strokeStyle = '#ffd166';
    context.lineWidth = 3 * (1 - t * 0.35);
    context.stroke();

    context.lineCap = 'round';
    for (let i = 0; i < 10; i += 1) {
      const a = (i * Math.PI * 2) / 10 + 0.15;
      const d0 = (38 + easeOut * 22) * scale;
      const d1 = (88 + easeOut * 66) * scale;
      context.beginPath();
      context.moveTo(Math.cos(a) * d0, Math.sin(a) * d0);
      context.lineTo(Math.cos(a) * d1, Math.sin(a) * d1);
      context.strokeStyle = INK_SEPIA;
      context.lineWidth = 8 * (1 - t * 0.45);
      context.stroke();
      context.strokeStyle = i % 3 === 0 ? '#ff6b57' : '#ffd166';
      context.lineWidth = 4 * (1 - t * 0.45);
      context.stroke();
    }

    for (let i = 0; i < 6; i += 1) {
      const a = (i * Math.PI * 2) / 6 + 0.35;
      const d = (42 + easeOut * (68 + (i % 2) * 24)) * scale;
      context.save();
      context.translate(Math.cos(a) * d, Math.sin(a) * d);
      context.rotate(a + 0.5 + t * 1.4);
      context.beginPath();
      context.moveTo(0, -16 * scale);
      context.lineTo(13 * scale, -4 * scale);
      context.lineTo(7 * scale, 15 * scale);
      context.lineTo(-11 * scale, 9 * scale);
      context.closePath();
      context.fillStyle = i % 2 === 0 ? '#5cf0bc' : '#27c993';
      context.fill();
      context.strokeStyle = INK_SEPIA;
      context.lineWidth = 2.6;
      context.stroke();
      context.strokeStyle = '#ffd166';
      context.lineWidth = 1.4;
      context.stroke();
      context.restore();
    }

    drawMultiPointBurst(context, 0, 0, 10, 64 * scale * (1 - t * 0.25), 24 * scale * (1 - t * 0.25), 0.2, '#ffd166', INK_SEPIA, 2.6);
    drawGuardCrest(context, 0, 0, 40 * scale * (1 - t * 0.14), false);

    // Crisp white lightning crack across the parried crest
    context.beginPath();
    context.moveTo(-14 * scale, -22 * scale);
    context.lineTo(4 * scale, -4 * scale);
    context.lineTo(-6 * scale, 8 * scale);
    context.lineTo(12 * scale, 24 * scale);
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 5.5;
    context.lineCap = 'round';
    context.stroke();
    context.strokeStyle = CREAM_PAPER;
    context.lineWidth = 2.6;
    context.stroke();
  } else {
    // 'shield': emerald-gold additive glow + bold scalloped wave + 4 orbiting stars + rising heraldic guard crest
    drawAdditiveGlow(context, 0, 0, 185 * scale, 'rgba(218, 255, 238, 0.82)', 'rgba(39, 201, 147, 0.38)');
    const scallops = 12;
    context.beginPath();
    for (let i = 0; i <= scallops * 2; i += 1) {
      const a = (i * Math.PI) / scallops;
      const rad = i % 2 === 0 ? r * 1.06 : r * 0.92;
      if (i === 0) context.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else context.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    context.closePath();
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 11 * (1 - t * 0.42);
    context.stroke();
    context.strokeStyle = '#27c993';
    context.lineWidth = 6.5 * (1 - t * 0.42);
    context.stroke();
    context.strokeStyle = '#ffd166';
    context.lineWidth = 2.6 * (1 - t * 0.35);
    context.stroke();

    for (let i = 0; i < 4; i += 1) {
      const a = (i * Math.PI) / 2 + 0.4 + t * 0.55;
      drawFourPointStar(
        context,
        Math.cos(a) * (r + 14 * scale),
        Math.sin(a) * (r + 14 * scale),
        14 * (1 - t * 0.25),
        4.6 * (1 - t * 0.25),
        i % 2 === 0 ? CREAM_PAPER : '#ffd166',
        INK_SEPIA,
        1.6,
      );
    }

    drawGuardCrest(context, 0, -18 * easeOut * scale, 48 * scale * (1 - t * 0.12), true);
  }
  context.restore();
}

export function drawCannonBlast(context, view) {
  if (!view || !view.active || !view.visible || view.alpha <= 0.01) return;
  const t = clamp(view.progress, 0, 1);
  const travelT = clamp(t * 2.15, 0, 1);
  const travelEase = 1 - Math.pow(1 - travelT, 2.2);
  const scorchAlpha = clamp(1 - Math.max(0, (t - 0.22) / 0.50), 0, 1);
  const aftermathFade = clamp(1 - Math.max(0, (t - 0.48) / 0.52), 0, 1);
  const streamerIn = clamp((t - 0.25) / 0.14, 0, 1);

  const arms = [
    { tx: view.leftX, ty: view.originY, angle: Math.PI },
    { tx: view.rightX, ty: view.originY, angle: 0 },
    { tx: view.originX, ty: view.topY, angle: -Math.PI / 2 },
    { tx: view.originX, ty: view.bottomY, angle: Math.PI / 2 },
  ];

  context.save();
  context.globalAlpha *= clamp(view.alpha, 0, 1);

  // 1. Warm additive stage lighting wash along the 4 cardinal lanes & origin
  if (scorchAlpha > 0.02) {
    drawAdditiveGlow(
      context,
      view.originX,
      view.originY,
      145 * (0.85 + (1 - t) * 0.2),
      'rgba(255, 244, 195, 0.72)',
      'rgba(230, 57, 46, 0.34)',
    );
    drawAdditiveBeamGlow(context, view.leftX, view.originY, view.rightX, view.originY, 72 * scorchAlpha, 'rgba(255, 118, 44, 0.30)');
    drawAdditiveBeamGlow(context, view.originX, view.topY, view.originX, view.bottomY, 72 * scorchAlpha, 'rgba(255, 118, 44, 0.30)');
  }

  // 2. Origin expanding brass/crimson recoil shock ring
  const ringAlpha = clamp(1 - t * 1.15, 0, 1);
  if (ringAlpha > 0.02) {
    context.save();
    context.globalAlpha *= ringAlpha;
    context.beginPath();
    context.arc(view.originX, view.originY, 32 + t * 94, 0, Math.PI * 2);
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 12;
    context.stroke();
    context.strokeStyle = '#e6392e';
    context.lineWidth = 7;
    context.stroke();
    context.strokeStyle = '#ffd166';
    context.lineWidth = 3.2;
    context.stroke();
    context.strokeStyle = CREAM_PAPER;
    context.lineWidth = 1.6;
    context.stroke();
    context.restore();
  }

  // 3. Cardinal arms: fiery wake + speed lines + 3D smoke rings + flying cannonballs + golden streamers
  arms.forEach((arm, idx) => {
    const hx = view.originX + (arm.tx - view.originX) * travelEase;
    const hy = view.originY + (arm.ty - view.originY) * travelEase;
    const distTotal = Math.hypot(arm.tx - view.originX, arm.ty - view.originY);
    const cos = Math.cos(arm.angle);
    const sin = Math.sin(arm.angle);
    const nx = -sin;
    const ny = cos;

    if (scorchAlpha > 0.03) {
      context.save();
      context.globalAlpha *= scorchAlpha;
      const wakeW = 24 * (1 - t * 0.62);
      drawVolumetricBlastArm(context, view.originX, view.originY, hx, hy, wakeW, 2.5, '#ff5a2c', INK_SEPIA, 2.8, idx * 2 + t * 10);
      drawVolumetricBlastArm(context, view.originX, view.originY, hx, hy, wakeW * 0.48, 1, CREAM_PAPER, null, 0, idx);
      context.lineCap = 'round';
      for (const offset of [-26, 26]) {
        context.beginPath();
        context.moveTo(view.originX + nx * offset + cos * 28, view.originY + ny * offset + sin * 28);
        context.lineTo(hx + nx * offset * 0.55, hy + ny * offset * 0.55);
        context.strokeStyle = INK_SEPIA;
        context.lineWidth = 3.6;
        context.stroke();
        context.strokeStyle = '#ffd166';
        context.lineWidth = 1.6;
        context.stroke();
      }
      context.restore();
    }

    for (let rIdx = 0; rIdx < 2; rIdx += 1) {
      const ringFrac = 0.24 + rIdx * 0.38;
      if (travelEase >= ringFrac) {
        const ringAge = clamp((t - ringFrac * 0.24) / 0.65, 0, 1);
        const rx = view.originX + (arm.tx - view.originX) * ringFrac;
        const ry = view.originY + (arm.ty - view.originY) * ringFrac;
        drawSmokeRing3D(
          context,
          rx,
          ry,
          arm.angle,
          20 + ringAge * 24,
          8 + ringAge * 7,
          clamp((1 - ringAge) * 0.9, 0, 1),
          '#fff0d4',
        );
      }
    }

    if (t >= 0.25 && aftermathFade > 0.02) {
      context.save();
      context.globalAlpha *= streamerIn * aftermathFade;
      const ribLen = distTotal * clamp(travelEase * 0.88, 0.2, 0.9);
      drawCurlyRibbon(
        context,
        view.originX + cos * 24,
        view.originY + sin * 24,
        arm.angle + 0.04,
        ribLen,
        13,
        3.8,
        idx * 1.5 + t * 5,
        5.4,
        '#ffd166',
      );
      for (let p = 0; p < 2; p += 1) {
        const f = 0.32 + p * 0.38;
        const sx = view.originX + cos * distTotal * f + (seededRand(idx * 11 + p * 3) - 0.5) * 34;
        const sy = view.originY + sin * distTotal * f + (seededRand(idx * 19 + p * 7) - 0.5) * 34 - t * 14;
        drawFourPointStar(context, sx, sy, 10.5, 3.5, p === 0 ? CREAM_PAPER : '#ffd166', INK_SEPIA, 1.5);
      }
      context.restore();
    }

    if (t < 0.62) {
      context.save();
      context.globalAlpha *= clamp(1 - Math.max(0, (t - 0.42) / 0.2), 0, 1);
      drawCannonballComet(context, view.originX, view.originY, hx, hy, 22 * (1 - t * 0.16), t);
      context.restore();
    } else {
      const puffR = Math.max(0, 22 * (1 - (t - 0.62) / 0.38));
      if (puffR > 1.5) {
        context.save();
        context.globalAlpha *= clamp(1 - (t - 0.62) / 0.38, 0, 1);
        drawScallopedPuff(context, arm.tx, arm.ty, puffR, '#fff0d4', '#ff6b35', INK_SEPIA);
        context.restore();
      }
    }
  });

  // 4. Origin 12-point / 8-point Art Deco muzzle sunburst
  if (t < 0.48) {
    const mt = 1 - t / 0.48;
    drawMultiPointBurst(context, view.originX, view.originY, 12, 74 * mt + 18, 26 * mt + 6, 0.2 + t * 0.5, '#e6392e', INK_SEPIA, 3.2);
    drawMultiPointBurst(context, view.originX, view.originY, 8, 48 * mt + 12, 16 * mt + 4, -t * 0.4, '#ffd166', INK_SEPIA, 2.2);
    drawFourPointStar(context, view.originX, view.originY, 26 * mt + 6, 9 * mt + 2, CREAM_PAPER);
  }

  context.restore();
}

export function drawCannonDetonation(context, view) {
  if (!view || !view.active || !view.visible || view.alpha <= 0.01) return;
  const t = clamp(view.progress, 0, 1);
  const { originX, originY, bounds } = view;
  const { x, y, w, h } = bounds;
  const cx = x + w / 2;
  const cy = y + h / 2;

  context.save();
  context.globalAlpha *= clamp(view.alpha, 0, 1);

  if (t < 0.14) {
    const at = t / 0.14;
    const fuseR = 44 * (1 - at * 0.62);
    drawAdditiveGlow(context, originX, originY, 68 * (0.6 + at * 0.5), 'rgba(255, 248, 198, 0.85)', 'rgba(255, 112, 42, 0.38)');
    context.beginPath();
    context.arc(originX, originY, fuseR, 0, Math.PI * 2);
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 7.5;
    context.stroke();
    context.strokeStyle = '#ffd166';
    context.lineWidth = 3.8;
    context.stroke();
    drawFourPointStar(context, originX, originY, 22 + at * 14, 7 + at * 4, '#ffd166', INK_SEPIA, 1.8);
    drawFourPointStar(context, originX, originY, 11 + at * 7, 3.8 + at * 2, CREAM_PAPER);
    context.restore();
    return;
  }

  const bt = clamp((t - 0.14) / 0.86, 0, 1);
  const frameAlpha = clamp(1 - Math.max(0, (bt - 0.5) / 0.5), 0, 1);
  const burstAlpha = clamp(1 - Math.max(0, (bt - 0.58) / 0.42), 0, 1);

  // 1. Warm additive glow illuminating the 3x3 block & blast center
  drawAdditiveGlow(
    context,
    cx,
    cy,
    Math.max(w, h) * 0.68,
    `rgba(255, 224, 130, ${(0.34 * frameAlpha).toFixed(3)})`,
    `rgba(255, 92, 42, ${(0.18 * frameAlpha).toFixed(3)})`,
  );
  drawAdditiveGlow(
    context,
    originX,
    originY,
    210 * (0.7 + bt * 0.3),
    `rgba(255, 248, 200, ${(0.84 * burstAlpha).toFixed(3)})`,
    `rgba(255, 92, 42, ${(0.42 * burstAlpha).toFixed(3)})`,
  );

  // 2. Clamped 3x3 rounded-rect perimeter frame + 4 Art Deco corner medallions
  if (frameAlpha > 0.02) {
    context.save();
    context.globalAlpha *= frameAlpha;
    roundedRectPath(context, x, y, w, h, 26);
    context.fillStyle = 'rgba(255, 104, 46, 0.18)';
    context.fill();
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 11;
    context.stroke();
    context.strokeStyle = '#ff5a2c';
    context.lineWidth = 6.2;
    context.stroke();
    context.setLineDash([18, 10]);
    context.strokeStyle = '#fff5cc';
    context.lineWidth = 2.8;
    context.stroke();
    context.setLineDash([]);

    for (const [px, py] of [[x + 5, y + 5], [x + w - 5, y + 5], [x + 5, y + h - 5], [x + w - 5, y + h - 5]]) {
      drawMultiPointBurst(context, px, py, 8, 20, 9, 0.2 + bt * 0.5, '#e6392e', INK_SEPIA, 2.2);
      drawFourPointStar(context, px, py, 13, 4.5, '#ffd166', INK_SEPIA, 1.5);
      drawFourPointStar(context, px, py, 6.5, 2.5, CREAM_PAPER);
    }
    context.restore();
  }

  // 3. 16 radiant Broadway chrysanthemum firework streaks + shockwave ring + crisp center star + 4 perimeter puffs
  if (burstAlpha > 0.02) {
    context.save();
    context.globalAlpha *= burstAlpha;
    const streakCount = 16;
    for (let i = 0; i < streakCount; i += 1) {
      const a = (i * Math.PI * 2) / streakCount + 0.08;
      const innerD = 30 + bt * 38;
      const outerD = 104 + bt * 96 * (i % 2 === 0 ? 1 : 0.78);
      context.beginPath();
      context.moveTo(originX + Math.cos(a) * innerD, originY + Math.sin(a) * innerD);
      context.lineTo(originX + Math.cos(a) * outerD, originY + Math.sin(a) * outerD);
      context.lineCap = 'round';
      context.strokeStyle = INK_SEPIA;
      context.lineWidth = 9 * (1 - bt * 0.42);
      context.stroke();
      context.strokeStyle = i % 2 === 0 ? '#ff5a2c' : '#ffd166';
      context.lineWidth = 5 * (1 - bt * 0.42);
      context.stroke();
      context.strokeStyle = CREAM_PAPER;
      context.lineWidth = 2 * (1 - bt * 0.42);
      context.stroke();
      drawFourPointStar(
        context,
        originX + Math.cos(a) * outerD,
        originY + Math.sin(a) * outerD,
        (i % 2 === 0 ? 15 : 10) * (1 - bt * 0.2),
        (i % 2 === 0 ? 4.8 : 3.2) * (1 - bt * 0.2),
        i % 2 === 0 ? CREAM_PAPER : '#ffd166',
        INK_SEPIA,
        1.6,
      );
    }

    context.beginPath();
    context.arc(originX, originY, 56 + bt * 132, 0, Math.PI * 2);
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 12 * (1 - bt * 0.4);
    context.stroke();
    context.strokeStyle = '#ff5a2c';
    context.lineWidth = 7 * (1 - bt * 0.4);
    context.stroke();
    context.strokeStyle = CREAM_PAPER;
    context.lineWidth = 2.6 * (1 - bt * 0.4);
    context.stroke();

    drawMultiPointBurst(context, originX, originY, 12, 74 * (1 - bt * 0.2), 28 * (1 - bt * 0.2), bt * 0.5, '#e6392e', INK_SEPIA, 3.2);
    drawMultiPointBurst(context, originX, originY, 8, 52 * (1 - bt * 0.2), 18 * (1 - bt * 0.2), -bt * 0.4, '#ffd166', INK_SEPIA, 2.2);
    drawFourPointStar(context, originX, originY, 32 * (1 - bt * 0.2), 10 * (1 - bt * 0.2), CREAM_PAPER);

    for (let i = 0; i < 4; i += 1) {
      const a = (i * Math.PI) / 2 + 0.78;
      const d = 88 + bt * 52;
      drawScallopedPuff(context, originX + Math.cos(a) * d, originY + Math.sin(a) * d, 16 * (1 - bt * 0.25), '#fff2db', '#ff6b35', INK_SEPIA);
    }
    context.restore();
  }

  context.restore();
}

export function drawCannonActivation(context, view) {
  if (!view || !view.active || !view.visible || view.alpha <= 0.01) return;
  const t = clamp(view.progress, 0, 1);
  const fade = clamp(1 - Math.max(0, (t - 0.52) / 0.48), 0, 1);
  const cx = view.centerX;
  const cy = view.centerY;
  const leftEdge = cx - view.frameWidth / 2 + 42;
  const rightEdge = cx + view.frameWidth / 2 - 42;
  const botEdge = cy + view.frameHeight / 2 - 42;

  context.save();
  context.globalAlpha *= clamp(view.alpha, 0, 1) * fade;

  drawAdditiveGlow(
    context,
    cx,
    cy,
    260 * (0.72 + t * 0.3),
    'rgba(255, 245, 195, 0.72)',
    'rgba(255, 112, 46, 0.32)',
  );

  const r = 95 + t * 195;
  context.beginPath();
  context.arc(cx, cy, r, 0, Math.PI * 2);
  context.strokeStyle = INK_SEPIA;
  context.lineWidth = 12 * (1 - t * 0.35);
  context.stroke();
  context.strokeStyle = '#ff5a2c';
  context.lineWidth = 7 * (1 - t * 0.35);
  context.stroke();
  context.strokeStyle = CREAM_PAPER;
  context.lineWidth = 2.6 * (1 - t * 0.35);
  context.stroke();

  const armLen = 148 + t * 145;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    drawVolumetricBlastArm(context, cx, cy, cx + dx * armLen, cy + dy * armLen, 22 * (1 - t * 0.35), 2.5, '#ff6b35', INK_SEPIA, 2.6, t * 7);
    drawVolumetricBlastArm(context, cx, cy, cx + dx * armLen * 0.84, cy + dy * armLen * 0.84, 13 * (1 - t * 0.35), 1.5, '#ffd166');
    drawVolumetricBlastArm(context, cx, cy, cx + dx * armLen * 0.65, cy + dy * armLen * 0.65, 6.5 * (1 - t * 0.35), 0.8, CREAM_PAPER);
    drawSmokeRing3D(context, cx + dx * armLen * 0.52, cy + dy * armLen * 0.52, Math.atan2(dy, dx), 22 + t * 10, 8 + t * 4, 0.85 * fade, '#fff2d8');
  }
  drawMultiPointBurst(context, cx, cy, 12, 62 * (1 - t * 0.2), 24 * (1 - t * 0.2), t * 0.4, '#e6392e', INK_SEPIA, 2.8);
  drawMultiPointBurst(context, cx, cy, 8, 44 * (1 - t * 0.2), 16 * (1 - t * 0.2), -t * 0.4, '#ffd166', INK_SEPIA, 2);
  drawFourPointStar(context, cx, cy, 28 * (1 - t * 0.2), 9.5 * (1 - t * 0.2), CREAM_PAPER);

  const origins = [
    { x: leftEdge, y: botEdge, baseA: -Math.PI * 0.34 },
    { x: rightEdge, y: botEdge, baseA: -Math.PI * 0.66 },
  ];
  for (const o of origins) {
    drawAdditiveGlow(context, o.x, o.y, 115, 'rgba(255, 245, 195, 0.68)', 'rgba(255, 107, 53, 0.28)');
    drawScallopedPuff(context, o.x, o.y, 38 * (0.75 + t * 0.25), '#fff2db', '#ff6b35', INK_SEPIA);
    drawMultiPointBurst(context, o.x, o.y, 8, 46 * (1 - t * 0.2), 17 * (1 - t * 0.2), 0.25, '#ffd166', INK_SEPIA, 2.2);
    for (let i = -1; i <= 1; i += 1) {
      const a = o.baseA + i * 0.19;
      const len = (215 + (1 - Math.abs(i)) * 75) * (0.4 + t * 0.8);
      drawCurlyRibbon(context, o.x, o.y, a, len, 16, 3.4, i * 1.4 + t * 4, 6.8, i === 0 ? '#ffd166' : '#ff5a2c');
      drawFourPointStar(
        context,
        o.x + Math.cos(a) * (len + 16),
        o.y + Math.sin(a) * (len + 16),
        15 * (1 - t * 0.2),
        5 * (1 - t * 0.2),
        i === 0 ? CREAM_PAPER : '#ffd166',
        INK_SEPIA,
        1.8,
      );
    }
  }
  context.restore();
}

export function drawSlotSparkPop(context, view) {
  if (!view || !view.active || !view.visible || view.alpha <= 0.01) return;
  const theme = SLOT_SPARK_THEMES[view.themeKey] || SLOT_SPARK_THEMES['cannon-spark'];
  const t = clamp(view.progress, 0, 1);
  const easeOut = 1 - Math.pow(1 - t, 3);
  const scale = view.radius / 64;

  context.save();
  context.globalAlpha *= clamp(view.alpha, 0, 1);
  drawAdditiveGlow(
    context,
    view.x,
    view.y,
    76 * scale * (0.6 + easeOut * 0.5),
    theme.glowInner,
    theme.glowMid,
  );

  context.globalAlpha *= clamp(1 - t * 0.85, 0, 1);
  const ringR = (28 + easeOut * 34) * scale;
  context.beginPath();
  context.arc(view.x, view.y, ringR, 0, Math.PI * 2);
  context.strokeStyle = INK_SEPIA;
  context.lineWidth = 7.5 * (1 - t * 0.48);
  context.stroke();
  context.strokeStyle = theme.ring;
  context.lineWidth = 4.2 * (1 - t * 0.48);
  context.stroke();

  const rayCount = theme.rays ?? 8;
  context.lineCap = 'round';
  for (let i = 0; i < rayCount; i += 1) {
    const a = (i * Math.PI * 2) / rayCount + 0.22;
    const d0 = (15 + easeOut * 20) * scale;
    const d1 = (36 + easeOut * 44) * scale;
    context.beginPath();
    context.moveTo(view.x + Math.cos(a) * d0, view.y + Math.sin(a) * d0);
    context.lineTo(view.x + Math.cos(a) * d1, view.y + Math.sin(a) * d1);
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 5.2 * (1 - t * 0.52);
    context.stroke();
    context.strokeStyle = i % 2 === 0 ? CREAM_PAPER : theme.rayAlt;
    context.lineWidth = 2.6 * (1 - t * 0.52);
    context.stroke();
  }

  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2 + 0.4 + t * 0.8;
    const d = (24 + easeOut * 46) * scale;
    const sx = view.x + Math.cos(a) * d;
    const sy = view.y + Math.sin(a) * d;
    if (theme.shape === 'crystal') {
      drawIceCrystal(context, sx, sy, 10 * scale * (1 - t * 0.3), '#e2f8ff', INK_SEPIA);
    } else {
      drawFourPointStar(
        context,
        sx,
        sy,
        11 * scale * (1 - t * 0.35),
        3.6 * scale * (1 - t * 0.35),
        i % 2 === 0 ? CREAM_PAPER : theme.star,
        INK_SEPIA,
        1.4,
      );
    }
  }
  context.restore();
}

export function drawCannonSlotPop(context, view) {
  drawSlotSparkPop(context, view);
}

export function drawMagnetActivation(context, view) {
  if (!view || !view.active || !view.visible || view.alpha <= 0.01) return;
  const t = clamp(view.progress, 0, 1);
  const easeOut = 1 - Math.pow(1 - t, 3);
  const fade = clamp(1 - Math.max(0, (t - 0.46) / 0.54), 0, 1);
  const cx = view.centerX;
  const cy = view.centerY;
  const halfW = view.frameWidth / 2 - 42;
  const halfH = view.frameHeight / 2 - 42;

  context.save();
  context.globalAlpha *= clamp(view.alpha, 0, 1) * fade;

  // 1. Warm rose-magenta & gold additive flash
  drawAdditiveGlow(
    context,
    cx,
    cy,
    245 * (0.72 + easeOut * 0.32),
    'rgba(255, 224, 240, 0.72)',
    'rgba(224, 79, 138, 0.34)',
  );

  // 2. 2 Sweeping elliptical dipole magnetic field loops (left & right)
  for (const side of [-1, 1]) {
    context.beginPath();
    context.ellipse(
      cx + side * (96 + easeOut * 38),
      cy,
      78 + easeOut * 36,
      165 + easeOut * 65,
      0,
      0,
      Math.PI * 2,
    );
    context.setLineDash([18, 12]);
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 7.5 * (1 - t * 0.3);
    context.stroke();
    context.strokeStyle = side < 0 ? '#ff6fa5' : '#ffd166';
    context.lineWidth = 3.8 * (1 - t * 0.3);
    context.stroke();
    context.setLineDash([]);
  }

  // 3. 4 Crackling corner Tesla arcs jumping between polar nodes
  const poles = [
    [cx - halfW, cy - halfH, cx, cy - halfH * 0.55, 11],
    [cx + halfW, cy - halfH, cx, cy - halfH * 0.55, 29],
    [cx - halfW, cy + halfH, cx, cy + halfH * 0.55, 47],
    [cx + halfW, cy + halfH, cx, cy + halfH * 0.55, 73],
  ];
  context.lineCap = 'round';
  context.lineJoin = 'round';
  for (const [x1, y1, x2, y2, seed] of poles) {
    const adx = x2 - x1;
    const ady = y2 - y1;
    const alen = Math.max(1, Math.hypot(adx, ady));
    const anx = -ady / alen;
    const any = adx / alen;
    context.beginPath();
    context.moveTo(x1, y1);
    const segs = 8;
    for (let i = 1; i <= segs; i += 1) {
      const s = i / segs;
      const jit = i < segs ? (seededRand(seed + i * 6.7) - 0.5) * 32 * Math.sin(s * Math.PI) : 0;
      context.lineTo(x1 + adx * s + anx * jit, y1 + ady * s + any * jit);
    }
    context.strokeStyle = INK_SEPIA;
    context.lineWidth = 9.5 * (1 - t * 0.35);
    context.stroke();
    context.strokeStyle = '#e04f8a';
    context.lineWidth = 5.5 * (1 - t * 0.35);
    context.stroke();
    context.strokeStyle = '#ffd166';
    context.lineWidth = 2.4 * (1 - t * 0.35);
    context.stroke();
    drawFourPointStar(context, x1, y1, 13 * (1 - t * 0.25), 4.2 * (1 - t * 0.25), '#ffd166', INK_SEPIA, 1.5);
  }

  // 4. Center electric starburst
  drawMultiPointBurst(context, cx, cy, 10, 58 * (1 - t * 0.22), 20 * (1 - t * 0.22), 0.25 + t * 0.45, '#e04f8a', INK_SEPIA, 2.6);
  drawMultiPointBurst(context, cx, cy, 8, 38 * (1 - t * 0.22), 14 * (1 - t * 0.22), -t * 0.35, '#ffd166', INK_SEPIA, 1.8);
  drawFourPointStar(context, cx, cy, 24 * (1 - t * 0.22), 8 * (1 - t * 0.22), CREAM_PAPER);
  context.restore();
}

export function drawEncoreBeacon(context, view) {
  if (!view || !view.active || !view.visible || view.alpha <= 0.01) return;
  const t = clamp(view.progress, 0, 1);
  const easeOut = 1 - Math.pow(1 - t, 3);
  const fade = clamp(1 - Math.max(0, (t - 0.55) / 0.45), 0, 1);
  const ringR = view.radius * (0.78 + easeOut * 0.28);

  context.save();
  context.globalAlpha *= clamp(view.alpha, 0, 1) * fade;

  drawAdditiveGlow(
    context,
    view.x,
    view.y,
    view.radius * 1.35,
    'rgba(255, 248, 200, 0.62)',
    'rgba(155, 102, 242, 0.28)',
  );

  context.save();
  context.translate(view.x, view.y);
  context.rotate(t * 0.85);
  context.beginPath();
  context.arc(0, 0, ringR, 0, Math.PI * 2);
  context.setLineDash([14, 10]);
  context.strokeStyle = INK_SEPIA;
  context.lineWidth = 8 * (1 - t * 0.3);
  context.stroke();
  context.strokeStyle = '#ffd166';
  context.lineWidth = 4.4 * (1 - t * 0.3);
  context.stroke();
  context.setLineDash([]);
  context.restore();

  const twinkle = 0.8 + Math.sin(t * Math.PI * 2) * 0.25;
  drawFourPointStar(context, view.x, view.y - ringR, 14 * twinkle, 4.5 * twinkle, CREAM_PAPER, INK_SEPIA, 1.5);
  drawFourPointStar(context, view.x, view.y + ringR, 11 * twinkle, 3.6 * twinkle, '#ffd166', INK_SEPIA, 1.4);
  context.restore();
}

export function drawSprite(context, view, tintCache) {
  if (!view || !view.active || !view.visible || !view.image) return;
  const image = tintCache.get(view.image, view.tint, view.textureKey);
  if (!image) return;
  context.save();
  context.globalAlpha *= clamp(view.alpha, 0, 1);
  context.translate(view.x, view.y);
  if (view.angle) context.rotate((view.angle * Math.PI) / 180);
  context.scale(view.scaleX, view.scaleY);
  const ox = -view.width * (view.anchorX ?? 0.5);
  const oy = -view.height * (view.anchorY ?? 0.5);
  if (view.frame && view.frame.w > 0 && view.frame.h > 0) {
    context.drawImage(
      image,
      view.frame.x,
      view.frame.y,
      view.frame.w,
      view.frame.h,
      ox,
      oy,
      view.width,
      view.height,
    );
  } else {
    context.drawImage(image, ox, oy, view.width, view.height);
  }
  context.restore();
}

function getMeasureContext() {
  if (measureContext) return measureContext;
  const canvas = document.createElement('canvas');
  measureContext = canvas.getContext('2d');
  return measureContext;
}

function textCanvasFor(view) {
  const cacheKey = `${view.text}|${view.fontSize}|${view.fontFamily}|${view.fontStyle}|${view.color}|${view.stroke}|${view.strokeThickness}`;
  const cached = textCanvasCache.get(cacheKey);
  if (cached) return cached;
  const measure = getMeasureContext();
  if (!measure) return null;
  const font = `${view.fontStyle} ${view.fontSize}px ${view.fontFamily}`;
  measure.font = font;
  const textWidth = measure.measureText(view.text).width;
  const padding = Math.ceil(view.strokeThickness / 2) + 6;
  const width = Math.max(1, Math.ceil(textWidth + padding * 2));
  const height = Math.max(1, Math.ceil(view.fontSize * 1.25 + padding * 2));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.font = font;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.lineJoin = 'round';
  const cx = width / 2;
  const cy = height / 2;
  context.lineWidth = Math.max(2, view.strokeThickness > 0 ? view.strokeThickness * 0.9 : 2.5);
  context.strokeStyle = 'rgba(214, 46, 38, 0.34)';
  context.strokeText(view.text, cx - 1.1, cy);
  context.strokeStyle = 'rgba(44, 186, 208, 0.30)';
  context.strokeText(view.text, cx + 1.1, cy);
  if (view.strokeThickness > 0) {
    context.lineWidth = view.strokeThickness;
    context.strokeStyle = view.stroke;
    context.strokeText(view.text, cx, cy);
  }
  context.fillStyle = view.color;
  context.fillText(view.text, cx, cy);
  if (textCanvasCache.size >= MAX_TEXT_CACHE) {
    const oldestKey = textCanvasCache.keys().next().value;
    if (oldestKey !== undefined) textCanvasCache.delete(oldestKey);
  }
  textCanvasCache.set(cacheKey, canvas);
  return canvas;
}

export function drawText(context, view) {
  if (!view || !view.active || !view.visible || !view.text) return;
  const canvas = textCanvasFor(view);
  if (!canvas) return;
  context.save();
  context.globalAlpha *= clamp(view.alpha, 0, 1);
  context.translate(view.x, view.y);
  context.scale(view.scaleX, view.scaleY);
  context.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  context.restore();
}

export function drawCircle(context, view) {
  if (!view || !view.active || !view.visible) return;
  context.save();
  context.globalAlpha *= clamp(view.alpha, 0, 1);
  context.translate(view.x, view.y);
  context.scale(view.scaleX, view.scaleY);
  if (view.fillColor !== null && view.fillAlpha > 0) {
    context.beginPath();
    context.arc(0, 0, view.radius, 0, Math.PI * 2);
    context.fillStyle = rgba(view.fillColor, view.fillAlpha);
    context.fill();
  }
  if (view.strokeWidth > 0) {
    context.beginPath();
    context.arc(0, 0, view.radius, 0, Math.PI * 2);
    context.lineWidth = view.strokeWidth;
    context.strokeStyle = rgba(view.strokeColor, view.strokeAlpha);
    context.stroke();
  }
  context.restore();
}

export function drawTransient(context, effect, tintCache) {
  if (effect instanceof TextSprite) drawText(context, effect);
  else if (effect instanceof ComicBurstView) drawComicBurst(context, effect);
  else if (effect instanceof ArmorShardView) drawArmorShards(context, effect);
  else if (effect instanceof FrostBurstView) drawFrostBurst(context, effect);
  else if (effect instanceof SpotlightBeamView) drawSpotlightBeam(context, effect);
  else if (effect instanceof ShieldRippleView) drawShieldRipple(context, effect);
  else if (effect instanceof CannonBlastView) drawCannonBlast(context, effect);
  else if (effect instanceof CannonDetonationView) drawCannonDetonation(context, effect);
  else if (effect instanceof CannonActivationView) drawCannonActivation(context, effect);
  else if (effect instanceof MagnetActivationView) drawMagnetActivation(context, effect);
  else if (effect instanceof EncoreBeaconView) drawEncoreBeacon(context, effect);
  else if (effect instanceof SlotSparkPopView) drawSlotSparkPop(context, effect);
  else if (effect instanceof CircleView) drawCircle(context, effect);
  else if (effect instanceof VortexSpiralView) drawVortexSpiral(context, effect);
  else if (effect instanceof ChainArcView) drawChainArc(context, effect);
  else if (effect instanceof Sprite) drawSprite(context, effect, tintCache);
}

function tintHexCss(tint) {
  const num = Number.isFinite(tint) ? tint : 0xf4c048;
  return `#${num.toString(16).padStart(6, '0')}`;
}

function drawDroplets(context, particles, dropletCanvas, microBubbleCanvas, tintCache) {
  for (const particle of particles) {
    if (particle.kind === 'note') {
      context.save();
      context.globalAlpha = particle.alpha;
      context.translate(particle.x, particle.y);
      context.rotate((particle.rotate * Math.PI) / 180);
      context.scale(particle.scale, particle.scale);
      drawEighthNote(context, 0, 0, 11, particle.tintCss || tintHexCss(particle.tint), INK_SEPIA);
      context.restore();
      continue;
    }
    if (particle.kind === 'spark') {
      context.save();
      context.globalAlpha = particle.alpha;
      context.translate(particle.x, particle.y);
      context.rotate((particle.rotate * Math.PI) / 180);
      context.scale(particle.scale, particle.scale);
      drawFourPointStar(context, 0, 0, 10.5, 3.6, particle.tintCss || tintHexCss(particle.tint), INK_SEPIA, 1.4);
      context.restore();
      continue;
    }
    if (particle.kind === 'confetti') {
      context.save();
      context.globalAlpha = particle.alpha;
      context.translate(particle.x, particle.y);
      context.rotate((particle.rotate * Math.PI) / 180);
      context.scale(particle.scale, particle.scale);
      context.fillStyle = particle.tintCss || tintHexCss(particle.tint);
      context.strokeStyle = INK_SEPIA;
      context.lineWidth = 1.6;
      context.beginPath();
      context.moveTo(0, -8);
      context.lineTo(7, 6);
      context.lineTo(-7, 6);
      context.closePath();
      context.fill();
      context.stroke();
      context.restore();
      continue;
    }
    if (particle.kind === 'diamond') {
      context.save();
      context.globalAlpha = particle.alpha;
      context.translate(particle.x, particle.y);
      context.rotate((particle.rotate * Math.PI) / 180);
      context.scale(particle.scale, particle.scale);
      context.fillStyle = particle.tintCss || tintHexCss(particle.tint);
      context.strokeStyle = INK_SEPIA;
      context.lineWidth = 1.5;
      context.beginPath();
      context.moveTo(0, -9);
      context.lineTo(6.5, 0);
      context.lineTo(0, 9);
      context.lineTo(-6.5, 0);
      context.closePath();
      context.fill();
      context.stroke();
      context.restore();
      continue;
    }
    if (particle.kind === 'micro-bubble') {
      if (!microBubbleCanvas) continue;
      context.save();
      context.globalAlpha = particle.alpha;
      context.translate(particle.x, particle.y);
      context.scale(particle.scale, particle.scale);
      context.drawImage(microBubbleCanvas, -12, -12, 24, 24);
      context.restore();
      continue;
    }
    const image = tintCache.get(dropletCanvas, particle.tint, 'bubble-droplet');
    if (!image) continue;
    context.save();
    context.globalAlpha = particle.alpha;
    context.translate(particle.x, particle.y);
    context.rotate((particle.rotate * Math.PI) / 180);
    context.scale(particle.scale, particle.scale);
    context.drawImage(image, -11, -14, 22, 28);
    context.restore();
  }
}

export function drawEffectLayer(context, transientEffects, particles, dropletCanvas, microBubbleCanvas, tintCache) {
  if (transientEffects.size === 0 && particles.length === 0) return;
  const transients = _transientsScratch;
  transients.length = 0;
  for (const effect of transientEffects) if (effect?.active) transients.push(effect);
  if (transients.length > 1) transients.sort((a, b) => (a.depth ?? 0) - (b.depth ?? 0));
  let split = 0;
  while (split < transients.length && (transients[split].depth ?? 0) < 32) {
    drawTransient(context, transients[split], tintCache);
    split += 1;
  }
  if (particles.length > 0) drawDroplets(context, particles, dropletCanvas, microBubbleCanvas, tintCache);
  for (let i = split; i < transients.length; i += 1) drawTransient(context, transients[i], tintCache);
  transients.length = 0;
}
