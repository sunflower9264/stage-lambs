export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function distanceBetween(x1, y1, x2, y2) {
  return Math.hypot(x2 - x1, y2 - y1);
}

const EASINGS = {
  Linear: (v) => v,
  'Sine.Out': (v) => (v === 0 ? 0 : v === 1 ? 1 : Math.sin((v * Math.PI) / 2)),
  'Sine.InOut': (v) => (v === 0 ? 0 : v === 1 ? 1 : 0.5 * (1 - Math.cos(Math.PI * v))),
  'Cubic.In': (v) => v * v * v,
  'Cubic.Out': (v) => {
    const t = v - 1;
    return t * t * t + 1;
  },
  'Back.Out': (v) => {
    const overshoot = 1.70158;
    const t = v - 1;
    return t * t * ((overshoot + 1) * t + overshoot) + 1;
  },
  'Jelly.Out': (v) => (v === 0 ? 0 : v === 1 ? 1 : 1 - Math.exp(-6.5 * v) * Math.cos(2.6 * Math.PI * v)),
};

function getEasing(name) {
  return EASINGS[name] || EASINGS.Linear;
}

const TWEEN_RESERVED_KEYS = new Set([
  'targets',
  'duration',
  'delay',
  'ease',
  'yoyo',
  'repeat',
  'onComplete',
]);

class Tween {
  constructor(manager, config) {
    this.manager = manager;
    this.targets = Array.isArray(config.targets) ? config.targets.slice() : [config.targets];
    this.properties = Object.keys(config).filter((key) => !TWEEN_RESERVED_KEYS.has(key));
    this.endValues = {};
    for (const property of this.properties) this.endValues[property] = config[property];
    this.startValues = new Map();
    for (const target of this.targets) {
      const starts = {};
      for (const property of this.properties) starts[property] = target[property];
      this.startValues.set(target, starts);
    }
    this.duration = Math.max(0, config.duration ?? 0);
    this.delayLeft = Math.max(0, config.delay ?? 0);
    this.ease = getEasing(config.ease);
    this.yoyo = Boolean(config.yoyo);
    this.repeat = config.repeat ?? 0;
    this.onComplete = config.onComplete ?? null;
    this.elapsed = 0;
    this.hasStarted = false;
    this.state = 'active';
  }

  stop() {
    if (this.state !== 'active') return;
    this.state = 'stopped';
    this.manager.remove(this);
  }

  update(delta) {
    if (this.state !== 'active') return;
    if (!this.hasStarted) {
      this.hasStarted = true;
      delta = 0;
    }
    if (this.delayLeft > 0) {
      this.delayLeft -= delta;
      if (this.delayLeft > 0) return;
      delta = -this.delayLeft;
      this.delayLeft = 0;
    }
    this.elapsed += delta;
    const duration = this.duration;
    const cycle = this.yoyo ? duration * 2 : duration;
    if (this.repeat < 0) {
      const position = cycle > 0 ? this.elapsed % cycle : 0;
      this.applyAt(this.progressFor(position, duration));
      return;
    }
    let completed = 0;
    let localElapsed = this.elapsed;
    while (cycle > 0 && localElapsed >= cycle) {
      localElapsed -= cycle;
      completed += 1;
    }
    if (cycle === 0 || completed >= this.repeat + 1) {
      this.applyAt(this.yoyo ? 0 : 1);
      this.state = 'done';
      this.manager.remove(this);
      this.onComplete?.();
      return;
    }
    this.applyAt(this.progressFor(localElapsed, duration));
  }

  progressFor(elapsedInCycle, duration) {
    if (duration <= 0) return 1;
    if (!this.yoyo || elapsedInCycle <= duration) return clamp(elapsedInCycle / duration, 0, 1);
    return clamp((2 * duration - elapsedInCycle) / duration, 0, 1);
  }

  applyAt(t) {
    const eased = this.ease(t);
    for (const target of this.targets) {
      const starts = this.startValues.get(target);
      for (const property of this.properties) {
        const start = starts[property];
        const end = this.endValues[property];
        target[property] = start + (end - start) * eased;
      }
    }
  }
}

export class TweenManager {
  constructor() {
    this.tweens = [];
    this._iterScratch = [];
  }

  add(config) {
    const tween = new Tween(this, config);
    this.tweens.push(tween);
    return tween;
  }

  chain(target, steps, onComplete = null) {
    if (!Array.isArray(steps) || steps.length === 0) {
      onComplete?.();
      return;
    }
    let index = 0;
    const runNext = () => {
      if (index >= steps.length) {
        onComplete?.();
        return;
      }
      const step = steps[index];
      index += 1;
      const stepComplete = step.onComplete;
      this.add({
        ...step,
        targets: target,
        onComplete: () => {
          stepComplete?.();
          runNext();
        },
      });
    };
    runNext();
  }

  remove(tween) {
    const index = this.tweens.indexOf(tween);
    if (index >= 0) this.tweens.splice(index, 1);
  }

  killTweensOf(targets) {
    const list = Array.isArray(targets) ? targets : [targets];
    const targetSet = new Set(list);
    for (const tween of this.tweens.slice()) {
      if (tween.state !== 'active') continue;
      if (tween.targets.some((target) => targetSet.has(target))) tween.stop();
    }
  }

  update(delta) {
    if (!Number.isFinite(delta) || delta <= 0 || this.tweens.length === 0) return;
    const scratch = this._iterScratch;
    const count = this.tweens.length;
    scratch.length = count;
    for (let i = 0; i < count; i += 1) scratch[i] = this.tweens[i];
    for (let i = 0; i < count; i += 1) {
      const tween = scratch[i];
      if (tween.state === 'active') tween.update(delta);
    }
    scratch.length = 0;
  }
}

export class TimerScheduler {
  constructor() {
    this.timers = [];
    this._dueScratch = [];
  }

  delayedCall(delay, callback, tag = null) {
    const timer = {
      delay: Number.isFinite(delay) ? Math.max(0, delay) : 0,
      elapsed: 0,
      callback,
      tag,
      cancelled: false,
    };
    this.timers.push(timer);
    return timer;
  }

  clearTag(tag) {
    if (tag === null || tag === undefined) return;
    const remaining = [];
    for (const timer of this.timers) {
      if (timer.tag === tag) timer.cancelled = true;
      else remaining.push(timer);
    }
    this.timers = remaining;
  }

  update(delta) {
    if (!Number.isFinite(delta) || delta <= 0 || this.timers.length === 0) return false;
    const due = this._dueScratch;
    due.length = 0;
    let write = 0;
    for (let i = 0; i < this.timers.length; i += 1) {
      const timer = this.timers[i];
      if (timer.cancelled) continue;
      timer.elapsed += delta;
      if (timer.elapsed >= timer.delay) {
        due.push(timer);
      } else {
        this.timers[write] = timer;
        write += 1;
      }
    }
    this.timers.length = write;
    const dueCount = due.length;
    let fired = false;
    for (let i = 0; i < dueCount; i += 1) {
      const timer = due[i];
      if (timer.cancelled) continue;
      fired = true;
      timer.callback();
    }
    due.length = 0;
    return fired;
  }

  clear() {
    for (const timer of this.timers) timer.cancelled = true;
    this.timers = [];
  }
}

function frameDuration(frame) {
  return Number.isFinite(frame?.duration) ? Math.max(1, frame.duration) : 1;
}

export class SpriteAnimator {
  constructor() {
    this.clips = new Map();
    this._entriesScratch = [];
  }

  play(sprite, frames, { loop = false, onFrame = null, onComplete = null, startOffsetMs = 0, tag = null } = {}) {
    if (!sprite || sprite.active === false || !Array.isArray(frames) || frames.length === 0) return;
    const copiedFrames = frames.slice();
    let cycle = 0;
    for (let i = 0; i < copiedFrames.length; i += 1) cycle += frameDuration(copiedFrames[i]);
    const clip = {
      frames: copiedFrames,
      cycle,
      loop: Boolean(loop),
      onFrame,
      onComplete,
      tag,
      index: 0,
      elapsed: 0,
    };
    if (clip.loop && Number.isFinite(startOffsetMs) && startOffsetMs > 0 && cycle > 0) {
      let remaining = startOffsetMs % cycle;
      let idx = 0;
      while (remaining >= frameDuration(clip.frames[idx])) {
        remaining -= frameDuration(clip.frames[idx]);
        idx = (idx + 1) % clip.frames.length;
      }
      clip.index = idx;
      clip.elapsed = remaining;
    }
    this.clips.set(sprite, clip);
    clip.onFrame?.(clip.frames[clip.index], clip.index);
  }

  stop(sprite) {
    this.clips.delete(sprite);
  }

  clear() {
    this.clips.clear();
  }

  update(delta) {
    if (!Number.isFinite(delta) || delta <= 0 || this.clips.size === 0) return;
    const scratch = this._entriesScratch;
    scratch.length = 0;
    for (const [sprite, clip] of this.clips) {
      scratch.push(sprite, clip);
    }
    const total = scratch.length;
    for (let i = 0; i < total; i += 2) {
      const sprite = scratch[i];
      const clip = scratch[i + 1];
      if (this.clips.get(sprite) !== clip) continue;
      if (sprite.active === false || clip.frames.length === 0) {
        this.clips.delete(sprite);
        continue;
      }
      clip.elapsed += delta;
      if (clip.loop && clip.cycle > 0 && clip.elapsed >= clip.cycle) {
        clip.elapsed %= clip.cycle;
      }
      let current = clip.frames[clip.index];
      while (current && clip.elapsed >= frameDuration(current)) {
        clip.elapsed -= frameDuration(current);
        clip.index += 1;
        if (clip.index >= clip.frames.length) {
          if (clip.loop) {
            clip.index = 0;
          } else {
            this.clips.delete(sprite);
            clip.onComplete?.();
            break;
          }
        }
        current = clip.frames[clip.index];
        if (!current) {
          this.clips.delete(sprite);
          break;
        }
        clip.onFrame?.(current, clip.index);
        if (this.clips.get(sprite) !== clip || sprite.active === false) {
          if (sprite.active === false) this.clips.delete(sprite);
          break;
        }
      }
    }
    scratch.length = 0;
  }
}

export class MicroHitstop {
  constructor() {
    this.remainingMs = 0;
  }

  trigger(durationMs = 22) {
    if (!Number.isFinite(durationMs) || durationMs <= 0) return;
    this.remainingMs = Math.max(this.remainingMs, Math.min(durationMs, 48));
  }

  isActive() {
    return this.remainingMs > 0;
  }

  reset() {
    this.remainingMs = 0;
  }

  consume(delta) {
    if (!Number.isFinite(delta) || delta <= 0) return 0;
    if (this.remainingMs <= 0) return delta;
    if (delta <= this.remainingMs) {
      this.remainingMs -= delta;
      return 0;
    }
    const leftover = delta - this.remainingMs;
    this.remainingMs = 0;
    return leftover;
  }
}

const DROPLET_TINTS = [0xff8e8a, 0xffd66b, 0x63d6c5, 0x8fa7f2];
export const MAX_PARTICLES = 180;
const tintCssCache = new Map();

function tintToHexCss(tint) {
  const num = Number.isFinite(tint) ? tint : 0xf4c048;
  let css = tintCssCache.get(num);
  if (!css) {
    css = `#${num.toString(16).padStart(6, '0')}`;
    if (tintCssCache.size < 64) tintCssCache.set(num, css);
  }
  return css;
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

export class DropletEmitter {
  constructor() {
    this.particles = [];
  }

  explode(count, x, y, spawnRadius = 0, palette = DROPLET_TINTS, options = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(count) || count <= 0) return;
    const spawnCount = Math.min(Math.floor(count), MAX_PARTICLES);
    const overflow = this.particles.length + spawnCount - MAX_PARTICLES;
    if (overflow > 0) {
      this.particles.splice(0, overflow);
    }
    const safeRadius = Number.isFinite(spawnRadius) ? Math.max(0, spawnRadius) : 0;
    const tints = Array.isArray(palette) && palette.length > 0 ? palette : DROPLET_TINTS;
    const opts = options && typeof options === 'object' ? options : {};
    const microBubbleRatio = Number.isFinite(opts.microBubbleRatio) ? clamp(opts.microBubbleRatio, 0, 1) : 0.35;
    const style = opts.style || 'mixed';
    const noteRatio = Number.isFinite(opts.noteRatio) ? clamp(opts.noteRatio, 0, 1) : 0.28;
    const confettiRatio = Number.isFinite(opts.confettiRatio) ? clamp(opts.confettiRatio, 0, 1) : 0.26;
    for (let index = 0; index < spawnCount; index += 1) {
      let kind = 'droplet';
      if (style === 'jazz' || opts.jazzShapes) {
        const roll = Math.random();
        if (roll < noteRatio) kind = 'note';
        else if (roll < noteRatio + confettiRatio) kind = 'confetti';
        else kind = 'spark';
      } else if (style === 'notes') {
        kind = Math.random() < 0.62 ? 'note' : 'spark';
      } else if (style === 'frost') {
        kind = Math.random() < 0.6 ? 'diamond' : 'spark';
      } else if (spawnCount >= 6 && Math.random() < microBubbleRatio) {
        kind = 'micro-bubble';
      }
      const isFloaty = kind === 'micro-bubble' || kind === 'note' || kind === 'diamond';
      const life = isFloaty ? randomBetween(420, 680) : randomBetween(280, 480);
      const speed = isFloaty ? randomBetween(85, 195) : randomBetween(145, 290);
      const direction = opts.upwardBias
        ? ((randomBetween(200, 340)) * Math.PI) / 180
        : (randomBetween(0, 360) * Math.PI) / 180;
      const offset = safeRadius * Math.sqrt(Math.random());
      const scale = kind === 'micro-bubble'
        ? randomBetween(0.45, 0.95)
        : (kind === 'note' ? randomBetween(0.85, 1.25) : randomBetween(0.75, 1.18));
      const tint = tints[Math.floor(Math.random() * tints.length)];
      this.particles.push({
        kind,
        x: x + Math.cos(direction) * offset,
        y: y + Math.sin(direction) * offset,
        velocityX: Math.cos(direction) * speed,
        velocityY: Math.sin(direction) * speed - (isFloaty ? 65 : 35),
        gravity: kind === 'micro-bubble' ? -140 : (kind === 'note' ? -55 : (kind === 'diamond' ? 70 : 320)),
        spin: kind === 'confetti' || kind === 'spark' ? randomBetween(-280, 280) : (kind === 'note' ? randomBetween(-48, 48) : 0),
        wobblePhase: randomBetween(0, Math.PI * 2),
        wobbleSpeed: randomBetween(6, 11),
        life,
        age: 0,
        alpha: 0.96,
        scale,
        baseScale: scale,
        rotate: kind === 'micro-bubble' ? 0 : randomBetween(-140, 140),
        tint,
        tintCss: tintToHexCss(tint),
      });
    }
  }

  killAll() {
    this.particles.length = 0;
  }

  getAliveParticleCount() {
    return this.particles.length;
  }

  update(delta) {
    if (!Number.isFinite(delta) || delta <= 0 || this.particles.length === 0) return;
    const step = delta / 1000;
    let write = 0;
    for (let i = 0; i < this.particles.length; i += 1) {
      const particle = this.particles[i];
      const t = clamp(particle.age / particle.life, 0, 1);
      particle.velocityY += (particle.gravity ?? 320) * step;
      if (particle.kind === 'micro-bubble') {
        particle.velocityX *= Math.pow(0.45, step);
        particle.wobblePhase += particle.wobbleSpeed * step;
        particle.x += (particle.velocityX + Math.sin(particle.wobblePhase) * 28) * step;
        particle.y += particle.velocityY * step;
        particle.alpha = clamp(0.9 * (1 - t * t), 0, 1);
        particle.scale = particle.baseScale * (1 + t * 0.25);
      } else if (particle.kind === 'note' || particle.kind === 'diamond') {
        particle.velocityX *= Math.pow(0.55, step);
        particle.wobblePhase += particle.wobbleSpeed * step;
        particle.x += (particle.velocityX + Math.sin(particle.wobblePhase) * 32) * step;
        particle.y += particle.velocityY * step;
        particle.rotate += (particle.spin ?? 0) * step;
        particle.alpha = clamp(0.98 * (1 - t * t), 0, 1);
        particle.scale = particle.baseScale * (1 - 0.25 * t);
      } else if (particle.kind === 'confetti' || particle.kind === 'spark') {
        particle.velocityX *= Math.pow(0.65, step);
        particle.x += particle.velocityX * step;
        particle.y += particle.velocityY * step;
        particle.rotate += (particle.spin ?? 0) * step;
        particle.alpha = clamp(0.98 * (1 - t * 0.92), 0, 1);
        particle.scale = particle.baseScale * (1 - 0.6 * t);
      } else {
        particle.x += particle.velocityX * step;
        particle.y += particle.velocityY * step;
        particle.alpha = clamp(0.95 * (1 - t), 0, 1);
        particle.scale = particle.baseScale * (1 - 0.86 * t);
      }
      particle.age += delta;
      if (particle.age < particle.life) {
        this.particles[write] = particle;
        write += 1;
      }
    }
    this.particles.length = write;
  }
}

export function createMicroBubbleCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 24;
  canvas.height = 24;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  const grad = context.createRadialGradient(9, 8, 1, 12, 12, 10.5);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
  grad.addColorStop(0.55, 'rgba(218, 255, 250, 0.24)');
  grad.addColorStop(0.86, 'rgba(130, 232, 224, 0.56)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0.85)');
  context.fillStyle = grad;
  context.beginPath();
  context.arc(12, 12, 10, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = 'rgba(255, 255, 255, 0.96)';
  context.beginPath();
  context.ellipse(8.2, 7.6, 2.8, 1.6, -0.65, 0, Math.PI * 2);
  context.fill();
  return canvas;
}

export function createDropletCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 22;
  canvas.height = 28;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  const gradient = context.createRadialGradient(8, 7, 1, 11, 14, 13);
  gradient.addColorStop(0, '#ffffff');
  gradient.addColorStop(0.32, '#b8fff2');
  gradient.addColorStop(1, '#63d6c5');
  context.fillStyle = gradient;
  context.beginPath();
  context.moveTo(11, 1);
  context.bezierCurveTo(15, 8, 21, 14, 21, 19);
  context.bezierCurveTo(21, 25, 16, 28, 11, 28);
  context.bezierCurveTo(5, 28, 1, 25, 1, 19);
  context.bezierCurveTo(1, 14, 7, 8, 11, 1);
  context.fill();
  return canvas;
}

export class TintedImageCache {
  constructor() {
    this.cache = new Map();
  }

  get(image, tint, cacheKey = 'image') {
    if (!image) return null;
    if (tint === 0xffffff || tint === undefined || tint === null) return image;
    const width = image.naturalWidth || image.width || 1;
    const height = image.naturalHeight || image.height || 1;
    const key = `${cacheKey}:${width}x${height}:${tint}`;
    const cached = this.cache.get(key);
    if (cached) return cached;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return image;
    const red = (tint >> 16) & 0xff;
    const green = (tint >> 8) & 0xff;
    const blue = tint & 0xff;
    context.drawImage(image, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height);
    const data = pixels.data;
    for (let index = 0; index < data.length; index += 4) {
      data[index] = (data[index] * red) / 255;
      data[index + 1] = (data[index + 1] * green) / 255;
      data[index + 2] = (data[index + 2] * blue) / 255;
    }
    context.putImageData(pixels, 0, 0);
    this.cache.set(key, canvas);
    return canvas;
  }
}

export class CameraEffects {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.shake = { running: false, elapsed: 0, duration: 0, intensity: 0, offsetX: 0, offsetY: 0 };
  }

  shakeFor(duration, intensity) {
    if (!Number.isFinite(duration) || !Number.isFinite(intensity) || duration <= 0 || intensity <= 0) return;
    if (this.shake.running && intensity < this.shake.intensity) return;
    this.shake.running = true;
    this.shake.elapsed = 0;
    this.shake.duration = duration;
    this.shake.intensity = intensity;
    this.shake.offsetX = 0;
    this.shake.offsetY = 0;
  }

  reset() {
    this.shake.running = false;
    this.shake.elapsed = 0;
    this.shake.duration = 0;
    this.shake.intensity = 0;
    this.shake.offsetX = 0;
    this.shake.offsetY = 0;
  }

  update(delta) {
    if (!Number.isFinite(delta) || delta <= 0 || !this.shake.running) return;
    const shake = this.shake;
    shake.elapsed += delta;
    if (shake.elapsed < shake.duration) {
      shake.offsetX = (Math.random() * 2 - 1) * shake.intensity * this.width;
      shake.offsetY = (Math.random() * 2 - 1) * shake.intensity * this.height;
    } else {
      shake.running = false;
      shake.offsetX = 0;
      shake.offsetY = 0;
    }
  }
}

const MAX_FPS = 120;
const MAX_STALL_DELTA_MS = 50;

export class FrameClock {
  constructor() {
    this.limitRate = 1000 / MAX_FPS;
    this.maxDelta = MAX_STALL_DELTA_MS;
    this.accumulated = 0;
  }

  resetAccumulated() {
    this.accumulated = 0;
  }

  step(rawDelta) {
    if (!Number.isFinite(rawDelta)) return 0;
    this.accumulated += Math.max(0, rawDelta);
    if (this.accumulated < this.limitRate) return 0;
    const delta = Math.min(this.accumulated, this.maxDelta);
    this.accumulated = 0;
    return delta;
  }
}
