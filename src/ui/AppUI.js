import { resolveAssetUrl } from '../assetUrl.js';
import {
  MAX_HEARTS,
  RANKS,
  WAVE_DURATION_MS,
} from '../game/core/GameSession.js';
import {
  BOARD_SKILLS,
  TIMED_BUFF_FALLBACK_ORDER,
  TIMED_SKILL_IDS,
  getSkill,
} from '../game/core/skills.js';

const LOADING_BUBBLE_COUNT = 8;
const POP_EFFECTS = new Set([
  'pop',
  'quick-pop',
  'armor-break',
  'skill-freeze',
  'skill-vortex',
  'skill-magnet',
  'skill-rush',
  'skill-guard',
  'skill-cannon',
]);
const TOAST_DURATION_MS = 1200;
const COMBO_PUNCH_DURATION_MS = 250;
const CHARGE_SURGE_DURATION_MS = 400;
const CHARGE_FX_WIDTH = 360;
const CHARGE_FX_HEIGHT = 120;
const CHARGE_FX_TRACK_LEFT = 36;
const CHARGE_FX_BAR_Y = 73;
const CHARGE_FX_MAX_PARTICLES = 44;
const CHARGE_FX_COLORS = Object.freeze(['#fff7e0', '#ffd166', '#f4c048', '#ff8a24']);

function resolveChargeTrackRight(ready, hasBurstTag) {
  if (ready) return hasBurstTag ? 192 : 246;
  return hasBurstTag ? 220 : 278;
}

class ChargeBarParticles {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = typeof canvas?.getContext === 'function' ? canvas.getContext('2d') : null;
    this.particles = [];
    this.rafId = null;
    this.lastTime = 0;
    this.ambientRatio = 0;
    this.ambientReady = false;
    this.ambientCooldownMs = 0;
    this.trackRight = 278;
    this.active = false;
  }

  setState(visible, ratio, ready, hasBurstTag = false, reducedMotion = false) {
    this.trackRight = resolveChargeTrackRight(Boolean(ready), Boolean(hasBurstTag));
    this.active = Boolean(visible) && !reducedMotion;
    this.ambientRatio = this.active ? Math.max(0, Math.min(1, ratio)) : 0;
    this.ambientReady = this.active && Boolean(ready);
    if (!this.active) {
      this.clear();
      return;
    }
    if (this.ambientRatio > 0 || this.particles.length > 0) {
      this.ensureLoop();
    }
  }

  emitHit(ratio, delta = 1) {
    if (!this.active || !this.ctx) return;
    const clamped = Math.max(0.05, Math.min(1, ratio));
    const tipX = CHARGE_FX_TRACK_LEFT + (this.trackRight - CHARGE_FX_TRACK_LEFT) * clamped;
    const count = Math.min(14, 5 + Math.max(1, delta) * 3);
    for (let i = 0; i < count; i += 1) {
      const isStar = i < Math.max(2, delta + 1);
      const angle = -Math.PI * 0.5 + (Math.random() - 0.35) * 1.45;
      const speed = isStar ? 55 + Math.random() * 75 : 35 + Math.random() * 65;
      this.spawn({
        x: tipX + (Math.random() - 0.5) * 14,
        y: CHARGE_FX_BAR_Y + (Math.random() - 0.5) * 12,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 18,
        gravity: isStar ? 115 : 85,
        size: isStar ? 4.8 + Math.random() * 3.4 : 2.1 + Math.random() * 2.1,
        lifeMs: 0,
        maxLifeMs: isStar ? 440 + Math.random() * 220 : 320 + Math.random() * 200,
        star: isStar,
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 6,
        color: CHARGE_FX_COLORS[i % CHARGE_FX_COLORS.length],
      });
    }
    this.ensureLoop();
  }

  emitBurst() {
    if (!this.active || !this.ctx) return;
    const span = this.trackRight - CHARGE_FX_TRACK_LEFT;
    for (let i = 0; i < 22; i += 1) {
      const isStar = i % 2 === 0;
      const px = CHARGE_FX_TRACK_LEFT + span * ((i + Math.random() * 0.6) / 22);
      this.spawn({
        x: px,
        y: CHARGE_FX_BAR_Y + (Math.random() - 0.5) * 14,
        vx: (Math.random() - 0.5) * 70,
        vy: -(75 + Math.random() * 95),
        gravity: 130,
        size: isStar ? 5.6 + Math.random() * 3.6 : 2.4 + Math.random() * 2.2,
        lifeMs: 0,
        maxLifeMs: 500 + Math.random() * 260,
        star: isStar,
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 7,
        color: CHARGE_FX_COLORS[i % CHARGE_FX_COLORS.length],
      });
    }
    this.ensureLoop();
  }

  spawn(particle) {
    if (this.particles.length >= CHARGE_FX_MAX_PARTICLES) {
      this.particles.shift();
    }
    this.particles.push(particle);
  }

  ensureLoop() {
    if (this.rafId !== null || !this.ctx || typeof requestAnimationFrame !== 'function') return;
    this.lastTime = performance.now();
    const step = (now) => {
      const dtMs = Math.min(50, Math.max(0, now - this.lastTime));
      this.lastTime = now;
      this.update(dtMs);
      this.draw();
      if (this.particles.length > 0 || (this.active && this.ambientRatio > 0)) {
        this.rafId = requestAnimationFrame(step);
      } else {
        this.rafId = null;
      }
    };
    this.rafId = requestAnimationFrame(step);
  }

  update(dtMs) {
    const dt = dtMs / 1000;
    if (this.active && this.ambientRatio > 0) {
      this.ambientCooldownMs -= dtMs;
      if (this.ambientCooldownMs <= 0) {
        this.ambientCooldownMs = this.ambientReady ? 95 : (175 - this.ambientRatio * 75);
        const span = (this.trackRight - CHARGE_FX_TRACK_LEFT) * this.ambientRatio;
        const nearTip = Math.random() < 0.65;
        const px = nearTip
          ? CHARGE_FX_TRACK_LEFT + span + (Math.random() - 0.5) * 10
          : CHARGE_FX_TRACK_LEFT + Math.random() * Math.max(8, span);
        const isStar = this.ambientReady || Math.random() < 0.35;
        this.spawn({
          x: px,
          y: CHARGE_FX_BAR_Y + (Math.random() - 0.5) * 10,
          vx: (Math.random() - 0.5) * 20,
          vy: -(24 + Math.random() * 32),
          gravity: -6,
          size: isStar ? 3.8 + Math.random() * 2.2 : 1.7 + Math.random() * 1.4,
          lifeMs: 0,
          maxLifeMs: 420 + Math.random() * 240,
          star: isStar,
          rot: Math.random() * Math.PI,
          vRot: (Math.random() - 0.5) * 3.5,
          color: CHARGE_FX_COLORS[Math.floor(Math.random() * CHARGE_FX_COLORS.length)],
        });
      }
    }

    let write = 0;
    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i];
      p.lifeMs += dtMs;
      if (p.lifeMs >= p.maxLifeMs) continue;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vRot * dt;
      this.particles[write] = p;
      write += 1;
    }
    this.particles.length = write;
  }

  draw() {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.clearRect(0, 0, CHARGE_FX_WIDTH, CHARGE_FX_HEIGHT);
    if (this.particles.length === 0) return;

    ctx.save();
    for (const p of this.particles) {
      const t = p.lifeMs / p.maxLifeMs;
      const alpha = t < 0.18 ? t / 0.18 : Math.max(0, 1 - (t - 0.18) / 0.82);
      const scale = t < 0.2 ? 0.6 + (t / 0.2) * 0.45 : 1.05 - t * 0.38;
      const r = p.size * scale;
      if (r <= 0.4 || alpha <= 0.02) continue;

      ctx.globalAlpha = alpha;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.beginPath();
      if (p.star) {
        const inner = r * 0.34;
        for (let k = 0; k < 8; k += 1) {
          const a = (k * Math.PI) / 4;
          const rad = k % 2 === 0 ? r : inner;
          const sx = Math.cos(a) * rad;
          const sy = Math.sin(a) * rad;
          if (k === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
      } else {
        ctx.arc(0, 0, r, 0, Math.PI * 2);
      }
      ctx.fillStyle = p.color;
      ctx.fill();
      ctx.strokeStyle = '#1b1411';
      ctx.lineWidth = p.star ? 1.25 : 1;
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  clear() {
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.particles.length = 0;
    this.ambientRatio = 0;
    this.ambientReady = false;
    this.ctx?.clearRect(0, 0, CHARGE_FX_WIDTH, CHARGE_FX_HEIGHT);
  }
}

const SKILL_TOASTS = Object.freeze(
  Object.fromEntries(
    Object.values(BOARD_SKILLS).map((skill) => [skill.id, skill.toastText]),
  ),
);

const GUARD_TOASTS = {
  heal: '翡翠护符！回血 +1 心',
  shield: '翡翠护符！护盾 +1',
  overflow: '翡翠护符！满态金星高分',
};

const GAMEOVER_REASONS = {
  thorn: '点中炸弹羊！',
  quota: '本波未达标！',
};

const TIMED_BUFF_MS_KEYS = Object.freeze(
  Object.fromEntries(
    TIMED_SKILL_IDS.map((id) => [id, BOARD_SKILLS[id].buffKey]),
  ),
);

function clampGapRatio(raw) {
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.max(0.04, Math.min(0.99, raw));
}

export function resolveGameOverGap(snapshot) {
  const reason = snapshot?.gameOverReason ?? 'quota';
  const wave = Math.max(1, snapshot?.wave ?? 1);
  const score = Math.max(0, Math.floor(snapshot?.score ?? 0));
  const bestScore = Math.max(0, Math.floor(snapshot?.bestScore ?? 0));
  const isNewBest = Boolean(snapshot?.isNewBest) && score > 0;

  if (reason === 'quota') {
    const popped = Math.max(0, Math.floor(snapshot?.wavePopped ?? 0));
    const target = Math.max(1, Math.floor(snapshot?.waveTarget ?? 12));
    const missing = Math.max(1, target - popped);
    return {
      label: `第 ${wave} 波 ${popped}/${target} · 只差 ${missing} 只过波`,
      ratio: clampGapRatio(popped / target),
      tone: 'quota',
    };
  }

  let nextRank = null;
  for (let i = RANKS.length - 1; i >= 0; i -= 1) {
    if (RANKS[i].minScore > score) {
      nextRank = RANKS[i];
      break;
    }
  }

  if (!isNewBest && bestScore > 0 && score < bestScore && score >= bestScore * 0.5) {
    const diff = bestScore - score;
    const pct = Math.min(99, Math.floor((score / bestScore) * 100));
    return {
      label: `距历史最佳还差 ${diff} 分（已达 ${pct}%）`,
      ratio: clampGapRatio(score / bestScore),
      tone: 'best',
    };
  }

  if (nextRank) {
    const currMin = Math.max(0, snapshot?.rank?.minScore ?? 0);
    const span = Math.max(1, nextRank.minScore - currMin);
    const diff = nextRank.minScore - score;
    const prefix = isNewBest ? '新纪录！' : '';
    return {
      label: `${prefix}距「${nextRank.label}」还差 ${diff} 分`,
      ratio: clampGapRatio((score - currMin) / span),
      tone: 'rank',
    };
  }

  return {
    label: isNewBest ? '剧场王者 · 刷新历史最佳！' : '剧场王者 · 登顶全场',
    ratio: 1,
    tone: 'king',
  };
}

export function resolveSkillPanelState({
  canShow,
  activeBuffs,
  triggerOrder = [],
}) {
  if (!canShow) {
    return { visible: false, pills: [] };
  }

  const orderRank = (id) => {
    const idx = triggerOrder.indexOf(id);
    if (idx >= 0) return idx;
    const fallbackIdx = TIMED_BUFF_FALLBACK_ORDER.indexOf(id);
    return triggerOrder.length + (fallbackIdx >= 0 ? fallbackIdx : TIMED_BUFF_FALLBACK_ORDER.length);
  };

  const pills = [];
  for (const id of TIMED_SKILL_IDS) {
    const ms = activeBuffs?.[TIMED_BUFF_MS_KEYS[id]] ?? 0;
    const sec = ms > 0 ? Math.ceil(ms / 1000) : 0;
    if (sec > 0) {
      const skill = BOARD_SKILLS[id];
      pills.push({
        id,
        shortLabel: skill.shortLabel,
        sec,
        icon: skill.icon,
      });
    }
  }
  pills.sort((a, b) => orderRank(a.id) - orderRank(b.id));

  return {
    visible: pills.length > 0,
    pills,
  };
}

export function resolveChargeMeterState(snapshot, canShow = true) {
  const charge = Math.max(0, Math.floor(snapshot?.skillCharge ?? snapshot?.comboSinceSkill ?? 0));
  const target = Math.max(1, Math.floor(snapshot?.skillChargeTarget ?? 8));
  const burstCount = Math.max(1, Math.floor(snapshot?.nextSkillBurstCount ?? 1));
  const visible = Boolean(canShow && snapshot?.phase === 'playing');
  const ratio = Math.max(0, Math.min(1, charge / target));
  const ready = charge >= target;
  const label = ready ? '满蓄待发' : `${charge}/${target}`;
  const burstTag = burstCount >= 2 ? `×${burstCount} 齐发` : '';
  return {
    visible,
    charge,
    target,
    ratio,
    ready,
    label,
    burstCount,
    burstTag,
  };
}

export class AppUI {
  constructor(controller, root, options = {}) {
    this.controller = controller;
    this.root = root;
    this.onLoadLeaderboard = typeof options?.onLoadLeaderboard === 'function'
      ? options.onLoadLeaderboard
      : null;
    this.onShareResult = typeof options?.onShareResult === 'function'
      ? options.onShareResult
      : null;
    this.loadingStartedAt = performance.now();
    this.loadingProgress = 0;
    this.loadingCompletionTimer = undefined;
    this.loadingHideTimer = undefined;
    this.resourcesReady = false;
    this.lastHudVisible = null;
    this.lastWaveKey = '';
    this.lastWaveQuotaKey = '';
    this.lastTimerSec = -1;
    this.lastTimerUrgent = null;
    this.lastTimerFrozen = null;
    this.lastFinalSprint = null;
    this.lastHeartsKey = '';
    this.lastShields = -1;
    this.lastScore = -1;
    this.lastBestScore = -1;
    this.lastComboKey = '';
    this.lastComboTimerPaused = null;
    this.lastGameOverKey = '';
    this.wasGameOverVisible = false;
    this.lastStartOverlayKey = '';
    this.wasStartOverlayVisible = false;
    this.lastChargeKey = '';
    this.lastChargeValue = 0;
    this.chargeSurgeTimer = undefined;
    this.buffTriggerOrder = [];
    this.lastSkillPanelKey = '';
    this.latestSnapshot = null;
    this.comboPunchTimer = undefined;
    this.toastTimer = undefined;
    this.liveToken = 0;
    this.elements = new Map();
    this.cachedMatchMediaFn = null;
    this.reducedMotionQuery = null;
    this.leaderboardOpen = false;
    this.leaderboardPeriod = 'all';
    this.leaderboardToken = 0;
    this.shareAvailable = false;
    this.abortController = new AbortController();

    this.root.parentElement?.querySelector(':scope > #loading-screen')?.remove();
    this.root.innerHTML = this.template();
    this.loadingBubbles = [...this.root.querySelectorAll('.loading-progress-bubbles i')];
    this.heartNodes = [...this.root.querySelectorAll('#hearts-display .heart-bubble')];
    this.chargeFx = new ChargeBarParticles(this.root.querySelector('.charge-fx-canvas'));
    this.bindModalOverlay('#start-overlay', '#start-button', 'idle', () => this.controller.start());
    this.bindModalOverlay('#gameover-modal', '#restart-button', 'gameover', () => this.controller.restart());
    this.bindToyActions();
    this.unsubscribe = this.controller.subscribe((update) => this.sync(update));
  }

  setShareAvailable(available) {
    const next = Boolean(available);
    if (next === this.shareAvailable) return;
    this.shareAvailable = next;
    const shareButton = this.get('#gameover-share-button');
    this.toggleClass(shareButton, 'is-visible', next);
    this.attribute(shareButton, 'aria-hidden', String(!next));
  }

  bindToyActions() {
    const { signal } = this.abortController;
    const openFromStart = (event) => {
      event.stopPropagation();
      this.openLeaderboard();
    };
    this.get('#start-rank-button').addEventListener('click', openFromStart, { signal });
    this.get('#gameover-rank-button').addEventListener('click', openFromStart, { signal });

    this.get('#gameover-share-button').addEventListener('click', (event) => {
      event.stopPropagation();
      const snapshot = this.latestSnapshot ?? this.controller.getSnapshot();
      void this.onShareResult?.({
        score: snapshot.score ?? 0,
        wave: snapshot.wave ?? 1,
        rankLabel: snapshot.rank?.label ?? '',
      });
    }, { signal });

    const modal = this.get('#leaderboard-modal');
    const stopPropagation = (event) => event.stopPropagation();
    modal.addEventListener('pointerdown', stopPropagation, { signal });
    modal.addEventListener('pointermove', stopPropagation, { signal });
    modal.addEventListener('pointerup', stopPropagation, { signal });
    modal.addEventListener('click', (event) => {
      event.stopPropagation();
      if (event.target === modal) this.closeLeaderboard();
    }, { signal });

    this.get('#leaderboard-close').addEventListener('click', (event) => {
      event.stopPropagation();
      this.closeLeaderboard();
    }, { signal });

    this.get('#leaderboard-tab-all').addEventListener('click', (event) => {
      event.stopPropagation();
      this.selectLeaderboardPeriod('all');
    }, { signal });

    this.get('#leaderboard-tab-week').addEventListener('click', (event) => {
      event.stopPropagation();
      this.selectLeaderboardPeriod('week');
    }, { signal });

    this.get('#leaderboard-refresh').addEventListener('click', (event) => {
      event.stopPropagation();
      void this.fetchLeaderboard(this.leaderboardPeriod, true);
    }, { signal });

    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.leaderboardOpen) {
        this.closeLeaderboard();
      }
    }, { signal });
  }

  openLeaderboard() {
    if (this.latestSnapshot?.phase === 'playing') return;
    this.leaderboardOpen = true;
    const modal = this.get('#leaderboard-modal');
    this.toggleClass(modal, 'is-visible', true);
    this.attribute(modal, 'aria-hidden', 'false');
    this.syncLeaderboardTabs();
    void this.fetchLeaderboard(this.leaderboardPeriod, false);
    this.get('#leaderboard-close')?.focus?.({ preventScroll: true });
  }

  closeLeaderboard() {
    if (!this.leaderboardOpen) return;
    this.leaderboardOpen = false;
    this.leaderboardToken += 1;
    const modal = this.get('#leaderboard-modal');
    if (typeof document !== 'undefined' && modal.contains(document.activeElement)) {
      document.activeElement.blur?.();
    }
    this.toggleClass(modal, 'is-visible', false);
    this.attribute(modal, 'aria-hidden', 'true');
  }

  selectLeaderboardPeriod(period) {
    if (period !== 'all' && period !== 'week') return;
    if (this.leaderboardPeriod === period) return;
    this.leaderboardPeriod = period;
    this.syncLeaderboardTabs();
    void this.fetchLeaderboard(period, false);
  }

  syncLeaderboardTabs() {
    const allTab = this.get('#leaderboard-tab-all');
    const weekTab = this.get('#leaderboard-tab-week');
    const isAll = this.leaderboardPeriod === 'all';
    this.toggleClass(allTab, 'is-active', isAll);
    this.toggleClass(weekTab, 'is-active', !isAll);
    this.attribute(allTab, 'aria-selected', String(isAll));
    this.attribute(weekTab, 'aria-selected', String(!isAll));
  }

  async fetchLeaderboard(period, forceRefresh) {
    const token = ++this.leaderboardToken;
    const statusEl = this.get('#leaderboard-status');
    const listEl = this.get('#leaderboard-list');
    const meEl = this.get('#leaderboard-me');

    if (!this.onLoadLeaderboard) {
      statusEl.textContent = '请在 B站 Toy 环境查看全站排行榜';
      listEl.replaceChildren();
      meEl.textContent = this.formatLocalBestFooter();
      return;
    }

    statusEl.textContent = '正在加载榜单...';
    const result = await this.onLoadLeaderboard({ period, forceRefresh });
    if (token !== this.leaderboardToken || !this.leaderboardOpen) return;

    if (result?.status === 'unavailable') {
      statusEl.textContent = '请在 B站 Toy 环境查看全站排行榜';
      listEl.replaceChildren();
      meEl.textContent = this.formatLocalBestFooter();
      return;
    }

    if (result?.status === 'preview') {
      statusEl.textContent = '预览模式暂不支持排行榜，作品上线后自动开启';
      listEl.replaceChildren();
      meEl.textContent = this.formatLocalBestFooter();
      return;
    }

    if (result?.status === 'rate_limited') {
      statusEl.textContent = '请求过于频繁，请稍后再试（307044）';
      this.renderLeaderboardEntries(listEl, result.list ?? []);
      this.renderMyRankFooter(meEl, result.myRank);
      return;
    }

    if (!result?.ok) {
      statusEl.textContent = '榜单加载失败，请稍后重试';
      this.renderLeaderboardEntries(listEl, result?.list ?? []);
      this.renderMyRankFooter(meEl, result?.myRank ?? null);
      return;
    }

    if (result.cooldownRemainingMs > 0) {
      const sec = Math.max(1, Math.ceil(result.cooldownRemainingMs / 1000));
      statusEl.textContent = `已展示最新缓存（${sec}s 后可再次刷新）`;
    } else if ((result.list?.length ?? 0) === 0) {
      statusEl.textContent = '暂无上榜记录，快来拿下首杀！';
    } else {
      statusEl.textContent = period === 'week' ? '本周剧场前 20 名' : '全站剧场前 20 名';
    }

    this.renderLeaderboardEntries(listEl, result.list ?? []);
    this.renderMyRankFooter(meEl, result.myRank);
  }

  formatLocalBestFooter() {
    const snap = this.latestSnapshot ?? this.controller.getSnapshot();
    const bestScore = Math.max(0, Math.floor(snap?.bestScore ?? 0));
    const bestWave = Math.max(1, Math.floor(snap?.bestWave ?? 1));
    return bestScore > 0
      ? `本机最佳：${bestScore} 分 · 第 ${bestWave} 波`
      : '本机暂无纪录，开一局试试吧';
  }

  renderLeaderboardEntries(listEl, entries) {
    const frag = document.createDocumentFragment();
    for (const entry of entries) {
      const li = document.createElement('li');
      li.className = entry.isSelf ? 'leaderboard-row is-self' : 'leaderboard-row';

      const rankSpan = document.createElement('span');
      rankSpan.className = 'leaderboard-rank';
      rankSpan.dataset.rank = String(entry.rank);
      rankSpan.textContent = `#${entry.rank}`;

      const userWrap = document.createElement('div');
      userWrap.className = 'leaderboard-user';
      const nameEl = document.createElement('strong');
      nameEl.className = 'leaderboard-name';
      nameEl.textContent = entry.nickname;
      userWrap.append(nameEl);
      if (entry.scoreNote) {
        const noteEl = document.createElement('small');
        noteEl.className = 'leaderboard-note';
        noteEl.textContent = entry.scoreNote;
        userWrap.append(noteEl);
      }

      const scoreEl = document.createElement('strong');
      scoreEl.className = 'leaderboard-score';
      scoreEl.textContent = String(entry.score);

      li.append(rankSpan, userWrap, scoreEl);
      frag.append(li);
    }
    listEl.replaceChildren(frag);
  }

  renderMyRankFooter(meEl, myRank) {
    if (myRank && myRank.rank > 0) {
      const note = myRank.scoreNote ? ` · ${myRank.scoreNote}` : '';
      meEl.textContent = `我的排名：第 ${myRank.rank} 名 · ${myRank.score} 分${note}`;
    } else {
      meEl.textContent = `我的排名：暂未上榜（${this.formatLocalBestFooter()}）`;
    }
  }

  prefersReducedMotion() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    if (this.cachedMatchMediaFn !== window.matchMedia) {
      this.cachedMatchMediaFn = window.matchMedia;
      this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    }
    return Boolean(this.reducedMotionQuery?.matches);
  }

  bindModalOverlay(overlaySelector, buttonSelector, expectedPhase, onActivate) {
    const { signal } = this.abortController;
    const overlay = this.get(overlaySelector);
    const stopPropagation = (event) => {
      event.stopPropagation();
    };
    overlay.addEventListener('pointerdown', stopPropagation, { signal });
    overlay.addEventListener('pointermove', stopPropagation, { signal });
    overlay.addEventListener('pointerup', stopPropagation, { signal });
    overlay.addEventListener('click', stopPropagation, { signal });

    const button = this.get(buttonSelector);
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      if (this.latestSnapshot?.phase !== expectedPhase) return;
      onActivate();
    }, { signal });
  }

  sync(update) {
    const { snapshot, effect } = update;

    if (effect === 'start') {
      if (this.leaderboardOpen) this.closeLeaderboard();
      this.lastWaveKey = '';
      this.lastWaveQuotaKey = '';
      this.lastTimerSec = -1;
      this.lastTimerUrgent = null;
      this.lastTimerFrozen = null;
      this.lastFinalSprint = null;
      this.lastHeartsKey = '';
      this.lastShields = -1;
      this.lastScore = -1;
      this.lastBestScore = -1;
      this.lastComboKey = '';
      this.lastComboTimerPaused = null;
      this.lastGameOverKey = '';
      this.lastChargeKey = '';
      this.lastChargeValue = 0;
      this.buffTriggerOrder = [];
      this.lastSkillPanelKey = '';
      this.liveToken += 1;
      this.clearChargeSurge();
      this.chargeFx?.clear();
      this.clearComboPunch();
      this.clearToast();
    }

    if (effect === 'game-over') {
      this.clearChargeSurge();
    }

    this.latestSnapshot = snapshot;

    const isPlaying = snapshot.phase === 'playing';
    const isHudVisible = this.resourcesReady && snapshot.phase !== 'idle';
    if (isHudVisible !== this.lastHudVisible) {
      this.lastHudVisible = isHudVisible;
      this.toggleClass('#hud', 'is-visible', isHudVisible);
    }

    const wave = Math.max(1, snapshot.wave ?? 1);
    const themeShort = snapshot.waveThemeShortLabel || '';
    const waveKey = `${wave}|${themeShort}`;
    if (waveKey !== this.lastWaveKey) {
      this.lastWaveKey = waveKey;
      this.text('#wave-value', themeShort ? `第 ${wave} 波 · ${themeShort}` : `第 ${wave} 波`);
    }

    const wavePopped = Math.max(0, snapshot.wavePopped ?? 0);
    const waveTarget = Math.max(1, snapshot.waveTarget ?? 12);
    const quotaKey = `${wavePopped}|${waveTarget}`;
    if (quotaKey !== this.lastWaveQuotaKey) {
      this.lastWaveQuotaKey = quotaKey;
      const quotaEl = this.get('#wave-quota');
      this.text('#wave-quota', `${wavePopped}/${waveTarget}`);
      this.attribute(quotaEl, 'aria-label', `本波进度 ${wavePopped}/${waveTarget}`);
    }

    const waveDurationMs = Math.max(1000, snapshot.waveDurationMs ?? WAVE_DURATION_MS);
    const waveDurationSec = Math.max(1, Math.round(waveDurationMs / 1000));
    const timerSec = Math.max(0, Math.ceil((snapshot.waveRemainingMs ?? waveDurationMs) / 1000));
    const timerUrgent = timerSec <= 5 && isPlaying;
    const isFinalSprint = Boolean(snapshot.isFinalSprint) && isPlaying;
    if (timerSec !== this.lastTimerSec || timerUrgent !== this.lastTimerUrgent) {
      this.lastTimerSec = timerSec;
      this.lastTimerUrgent = timerUrgent;
      const ratio = Math.max(0, Math.min(1, timerSec / waveDurationSec));
      this.text('#timer-value', `${timerSec}s`);
      this.toggleClass('#timer-value', 'is-urgent', timerUrgent);
      this.toggleClass('#wave-card', 'is-urgent', timerUrgent);
      this.style('#wave-progress-fill', 'transform', `scaleX(${ratio.toFixed(4)})`);
      this.toggleClass('#wave-progress-fill', 'is-urgent', timerUrgent);
    }

    if (isFinalSprint !== this.lastFinalSprint) {
      this.lastFinalSprint = isFinalSprint;
      this.toggleClass('#wave-card', 'is-sprint', isFinalSprint);
      this.toggleClass('#wave-progress-fill', 'is-sprint', isFinalSprint);
    }

    const timerFrozen = (snapshot.activeBuffs?.freezeMs ?? 0) > 0 && isPlaying;
    if (timerFrozen !== this.lastTimerFrozen) {
      this.lastTimerFrozen = timerFrozen;
      this.toggleClass('#timer-value', 'is-frozen', timerFrozen);
      this.toggleClass('#wave-card', 'is-frozen', timerFrozen);
      this.toggleClass('#wave-progress-fill', 'is-frozen', timerFrozen);
    }

    this.syncHearts(
      snapshot.hearts ?? MAX_HEARTS,
      snapshot.maxHearts ?? MAX_HEARTS,
      snapshot.shields ?? 0,
    );

    const score = snapshot.score ?? 0;
    if (score !== this.lastScore) {
      this.lastScore = score;
      this.text('#score-value', String(score));
    }

    const bestScore = snapshot.bestScore ?? 0;
    if (bestScore !== this.lastBestScore) {
      this.lastBestScore = bestScore;
      this.text('#best-value', `最佳 ${bestScore}`);
    }

    if (TIMED_SKILL_IDS.includes(effect)) {
      this.buffTriggerOrder = [effect, ...this.buffTriggerOrder.filter((id) => id !== effect)];
    }

    const combo = snapshot.combo ?? 0;
    const comboVisible = combo >= 2 && isPlaying;
    const isHot = combo >= 10;
    const isFever = combo >= 25;
    const isOverdrive = combo >= 50;
    const comboKey = `${comboVisible ? 1 : 0}|${combo}|${isHot ? 1 : 0}|${isFever ? 1 : 0}|${isOverdrive ? 1 : 0}`;
    if (comboKey !== this.lastComboKey) {
      this.lastComboKey = comboKey;
      this.text('#combo-burst-value', String(combo));
      this.toggleClass('#combo-burst', 'is-visible', comboVisible);
      this.toggleClass('#combo-burst', 'is-hot', isHot);
      this.toggleClass('#combo-burst', 'is-fever', isFever);
      this.toggleClass('#combo-burst', 'is-overdrive', isOverdrive);
    }

    if (POP_EFFECTS.has(effect) && comboVisible) {
      this.triggerComboPunch();
      this.get('#combo-burst').classList.toggle('is-timer-alt');
    } else if (effect === 'shield-block' && comboVisible) {
      this.get('#combo-burst').classList.toggle('is-timer-alt');
    }

    const hasTappable = Array.isArray(snapshot.slots)
      && snapshot.slots.some((slot) => slot.active && slot.kind !== 'thorn');
    const comboTimerPaused = !comboVisible
      || (snapshot.activeBuffs?.freezeMs ?? 0) > 0
      || (snapshot.activeBuffs?.rushMs ?? 0) > 0
      || !hasTappable;
    if (comboTimerPaused !== this.lastComboTimerPaused) {
      this.lastComboTimerPaused = comboTimerPaused;
      this.toggleClass('#combo-burst', 'is-timer-paused', comboTimerPaused);
    }

    this.syncStartOverlay(snapshot);
    this.syncChargeMeter(snapshot, this.resourcesReady);
    this.syncSkillPanel(snapshot, isPlaying && this.resourcesReady);
    this.syncGameOverModal(snapshot);
    this.handleFeedbackEffect(snapshot, effect);
  }

  syncHearts(hearts, maxHearts, shields = 0) {
    const safeMax = Math.max(1, maxHearts);
    const safeHearts = Math.max(0, Math.min(safeMax, hearts));
    const safeShields = Math.max(0, shields);
    const key = `${safeHearts}|${safeMax}`;
    if (key !== this.lastHeartsKey) {
      this.lastHeartsKey = key;

      const container = this.get('#hearts-display');
      while (container.childElementCount > safeMax) {
        container.lastElementChild?.remove();
      }
      while (container.childElementCount < safeMax) {
        const heart = document.createElement('i');
        heart.className = 'heart-bubble';
        heart.setAttribute('aria-hidden', 'true');
        container.append(heart);
      }
      if (this.heartNodes.length !== container.childElementCount) {
        this.heartNodes = [...container.querySelectorAll('.heart-bubble')];
      }
      this.heartNodes.forEach((node, index) => {
        this.toggleClass(node, 'is-lost', index >= safeHearts);
      });
      this.attribute(container, 'aria-label', `剩余生命 ${safeHearts}/${safeMax}`);
    }

    if (safeShields !== this.lastShields) {
      this.lastShields = safeShields;
      const hasShield = safeShields > 0;
      const shieldBadge = this.get('#shield-badge');
      this.toggleClass(shieldBadge, 'is-visible', hasShield);
      this.attribute(shieldBadge, 'aria-hidden', String(!hasShield));
    }
  }

  syncStartOverlay(snapshot) {
    const isVisible = Boolean(this.resourcesReady && snapshot?.phase === 'idle');
    const key = isVisible ? '1' : '0';
    if (key === this.lastStartOverlayKey) return;
    this.lastStartOverlayKey = key;

    const wasVisible = this.wasStartOverlayVisible;
    this.wasStartOverlayVisible = isVisible;

    const overlay = this.get('#start-overlay');
    if (!isVisible && typeof document !== 'undefined' && overlay.contains(document.activeElement)) {
      document.activeElement.blur?.();
    }
    this.toggleClass(overlay, 'is-visible', isVisible);
    this.attribute(overlay, 'aria-hidden', String(!isVisible));

    if (!isVisible) return;

    if (!wasVisible) {
      this.get('#start-button')?.focus?.({ preventScroll: true });
    }
  }

  syncChargeMeter(snapshot, canShow) {
    const state = resolveChargeMeterState(snapshot, canShow);
    const key = state.visible
      ? `1|${state.charge}|${state.target}|${state.ready ? 1 : 0}|${state.burstCount}`
      : '0';

    if (key !== this.lastChargeKey) {
      this.lastChargeKey = key;
      const meter = this.get('#charge-meter');
      this.toggleClass(meter, 'is-visible', state.visible);
      this.toggleClass(meter, 'is-ready', state.visible && state.ready);
      this.attribute(meter, 'aria-hidden', String(!state.visible));

      if (state.visible) {
        this.attribute(meter, 'aria-valuenow', String(state.charge));
        this.attribute(meter, 'aria-valuemax', String(state.target));
        this.style('#charge-fill', 'transform', `scaleX(${state.ratio.toFixed(4)})`);
        this.text('#charge-value', state.label);

        const burstEl = this.get('#charge-burst-tag');
        const showBurst = Boolean(state.burstTag);
        this.toggleClass(burstEl, 'is-visible', showBurst);
        this.attribute(burstEl, 'aria-hidden', String(!showBurst));
        if (burstEl.textContent !== state.burstTag) burstEl.textContent = state.burstTag;
      }
    }

    this.chargeFx?.setState(
      state.visible,
      state.ratio,
      state.ready,
      Boolean(state.burstTag),
      this.prefersReducedMotion(),
    );
    if (state.visible && (snapshot?.lastSkillBurst?.count ?? 0) > 0) {
      this.triggerChargeSurge();
      this.chargeFx?.emitBurst();
    } else if (state.visible && state.charge > this.lastChargeValue) {
      this.chargeFx?.emitHit(state.ratio, state.charge - this.lastChargeValue);
    }
    this.lastChargeValue = state.visible ? state.charge : 0;
  }

  triggerChargeSurge() {
    const meter = this.get('#charge-meter');
    if (this.chargeSurgeTimer !== undefined) window.clearTimeout(this.chargeSurgeTimer);
    meter.classList.add('is-surge');
    meter.classList.toggle('is-surge-alt');
    this.chargeSurgeTimer = window.setTimeout(() => {
      this.chargeSurgeTimer = undefined;
      meter.classList.remove('is-surge', 'is-surge-alt');
    }, CHARGE_SURGE_DURATION_MS);
  }

  clearChargeSurge() {
    if (this.chargeSurgeTimer !== undefined) window.clearTimeout(this.chargeSurgeTimer);
    this.chargeSurgeTimer = undefined;
    this.get('#charge-meter').classList.remove('is-surge', 'is-surge-alt');
  }

  syncSkillPanel(snapshot, canShow) {
    const state = resolveSkillPanelState({
      canShow,
      activeBuffs: snapshot?.activeBuffs,
      triggerOrder: this.buffTriggerOrder,
    });

    const pillsKey = state.pills.map((item) => `${item.id}:${item.sec}`).join(',');
    const key = `${state.visible ? 1 : 0}|${pillsKey}`;
    if (key === this.lastSkillPanelKey) return;
    this.lastSkillPanelKey = key;

    const container = this.get('#active-buffs');
    this.toggleClass(container, 'is-visible', state.visible);
    this.attribute(container, 'aria-hidden', String(!state.visible));

    const pillIndexMap = new Map(state.pills.map((item, idx) => [item.id, { item, idx }]));
    for (const id of TIMED_SKILL_IDS) {
      const entry = pillIndexMap.get(id);
      const pill = this.get(`.active-buff-pill[data-buff-id="${id}"]`);
      const active = state.visible && Boolean(entry);
      this.toggleClass(pill, 'is-visible', active);
      this.attribute(pill, 'aria-hidden', String(!active));
      if (entry) {
        this.style(pill, 'order', String(entry.idx));
        const label = this.get(`.active-buff-pill[data-buff-id="${id}"] span`);
        const nextText = `${entry.item.shortLabel} ${entry.item.sec}s`;
        if (label.textContent !== nextText) label.textContent = nextText;
      }
    }
  }

  syncGameOverModal(snapshot) {
    const isGameOver = snapshot.phase === 'gameover';
    const rankId = snapshot.rank?.id ?? 'bronze';
    const rankLabel = snapshot.rank?.label ?? '青铜戏票';
    const reason = snapshot.gameOverReason ?? 'quota';
    const score = snapshot.score ?? 0;
    const bestScore = snapshot.bestScore ?? 0;
    const wave = snapshot.wave ?? 1;
    const maxCombo = snapshot.maxCombo ?? 0;
    const poppedCount = snapshot.poppedCount ?? 0;
    const skillsTriggered = snapshot.skillsTriggered ?? 0;
    const wavePopped = snapshot.wavePopped ?? 0;
    const waveTarget = snapshot.waveTarget ?? 12;
    const isNewBest = Boolean(snapshot.isNewBest) && score > 0;
    const key = isGameOver
      ? `1|${reason}|${rankId}|${score}|${bestScore}|${wave}|${wavePopped}|${waveTarget}|${maxCombo}|${poppedCount}|${skillsTriggered}|${isNewBest ? 1 : 0}`
      : '0';

    if (key === this.lastGameOverKey) return;
    this.lastGameOverKey = key;

    const wasVisible = this.wasGameOverVisible;
    this.wasGameOverVisible = isGameOver;

    const modal = this.get('#gameover-modal');
    if (!isGameOver && typeof document !== 'undefined' && modal.contains(document.activeElement)) {
      document.activeElement.blur?.();
    }
    this.toggleClass(modal, 'is-visible', isGameOver);
    this.attribute(modal, 'aria-hidden', String(!isGameOver));

    if (!isGameOver) return;

    const reasonEl = this.get('#gameover-reason');
    this.text('#gameover-reason', GAMEOVER_REASONS[reason] ?? '挑战结束');
    this.attribute(reasonEl, 'data-reason', reason);

    const rankEl = this.get('#gameover-rank');
    this.text('#gameover-rank', rankLabel);
    this.attribute(rankEl, 'data-rank-id', rankId);
    this.attribute(this.get('#gameover-medal'), 'data-rank-id', rankId);

    this.text('#gameover-score', String(score));
    this.toggleClass('#gameover-new-best', 'is-visible', isNewBest);
    this.text('#gameover-best', String(bestScore));
    this.text('#gameover-wave', String(wave));
    this.text('#gameover-max-combo', String(maxCombo));
    this.text('#gameover-popped', `击破 ${poppedCount} · 技能 ${skillsTriggered}`);

    const gap = resolveGameOverGap(snapshot);
    const gapEl = this.get('.gameover-gap');
    this.attribute(gapEl, 'data-tone', gap.tone);
    this.text('.gameover-gap-label', gap.label);
    this.style('.gameover-gap-fill', 'transform', `scaleX(${gap.ratio.toFixed(4)})`);

    if (!wasVisible) {
      this.get('#restart-button')?.focus?.({ preventScroll: true });
    }
  }

  handleFeedbackEffect(snapshot, effect) {
    if (effect === 'none' || effect === 'start') return;

    if (effect === 'game-over') {
      this.clearComboPunch();
      this.clearToast();
      const reasonText = GAMEOVER_REASONS[snapshot.gameOverReason] ?? '挑战结束';
      const rankLabel = snapshot.rank?.label ?? '青铜戏票';
      this.announce(`${reasonText}，本局得分 ${snapshot.score ?? 0}，到达第 ${snapshot.wave ?? 1} 波，段位 ${rankLabel}`);
      return;
    }

    if (snapshot.lastWaveCleared) {
      const wave = snapshot.wave ?? snapshot.lastWaveCleared.nextWave ?? 1;
      const themeLabel = snapshot.waveThemeLabel || '';
      const header = themeLabel ? `第 ${wave} 波 · ${themeLabel}` : `第 ${wave} 波`;
      const suffix = `速通 +${snapshot.lastWaveCleared.timeBonus} 分${snapshot.lastWaveCleared.healed ? ' · 回血 +1 心' : ''}`;
      const msg = `${header}！${suffix}`;
      this.showToast(msg, 'is-wave');
      this.announce(msg);
      return;
    }

    if (effect === 'quota-miss') {
      const msg = '本波未达标！-1 心';
      this.showToast(msg, 'is-hurt');
      this.announce(`${msg}，剩余 ${snapshot.hearts ?? 0} 心`);
      return;
    }

    if (effect === 'shield-block') {
      const msg = '护盾抵挡！免伤保连击';
      this.showToast(msg, 'is-guard');
      this.announce(msg);
      return;
    }

    if (getSkill(effect) !== null) {
      let msg = SKILL_TOASTS[effect] || snapshot.lastSkillTriggered?.name || '技能触发';
      let tone = 'is-skill';
      if (effect === 'skill-vortex') {
        const devouredCount = snapshot.lastSkillTriggered?.devouredGoodIndices?.length ?? 0;
        if (devouredCount > 0) msg = `秘法戏帽！收割 ${devouredCount} 个`;
      } else if (effect === 'skill-guard') {
        msg = GUARD_TOASTS[snapshot.lastGuardOutcome] ?? SKILL_TOASTS['skill-guard'];
        tone = 'is-guard';
      }
      this.showToast(msg, tone);
      this.announce(msg);
      return;
    }

    if (effect === 'hurt') {
      const msg = '点中炸弹羊！-1 心';
      this.showToast(msg, 'is-hurt');
      this.announce(`${msg}，剩余 ${snapshot.hearts ?? 0} 心`);
      return;
    }

    if (effect === 'armor-break') {
      this.announce('破盔成功');
    }
  }

  triggerComboPunch() {
    const combo = this.get('#combo-burst');
    if (this.comboPunchTimer !== undefined) window.clearTimeout(this.comboPunchTimer);
    combo.classList.add('is-punch');
    combo.classList.toggle('is-alt');
    this.comboPunchTimer = window.setTimeout(() => {
      this.comboPunchTimer = undefined;
      combo.classList.remove('is-punch', 'is-alt');
    }, COMBO_PUNCH_DURATION_MS);
  }

  clearComboPunch() {
    if (this.comboPunchTimer !== undefined) window.clearTimeout(this.comboPunchTimer);
    this.comboPunchTimer = undefined;
    this.get('#combo-burst').classList.remove('is-punch', 'is-alt');
  }

  showToast(message, tone = '') {
    const toast = this.get('#level-toast');
    toast.textContent = message;
    toast.classList.remove('is-wave', 'is-skill', 'is-guard', 'is-hurt');
    if (tone) toast.classList.add(tone);
    toast.classList.toggle('is-static', this.prefersReducedMotion());
    toast.classList.add('is-active');
    toast.classList.toggle('is-alt');
    if (this.toastTimer !== undefined) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastTimer = undefined;
      toast.classList.remove('is-active', 'is-alt');
    }, TOAST_DURATION_MS);
  }

  clearToast() {
    if (this.toastTimer !== undefined) window.clearTimeout(this.toastTimer);
    this.toastTimer = undefined;
    const toast = this.get('#level-toast');
    toast.classList.remove('is-active', 'is-alt', 'is-static', 'is-wave', 'is-skill', 'is-guard', 'is-hurt');
    if (toast.textContent !== '') toast.textContent = '';
  }

  setLoadingProgress(progress) {
    this.loadingProgress = Math.max(this.loadingProgress, Math.min(1, progress));
    const percent = Math.round(this.loadingProgress * 100);
    const progressBar = this.get('#loading-progress');
    this.attribute(progressBar, 'aria-valuenow', String(percent));
    this.text('#loading-progress-value', `${percent}%`);
    const filledCount = Math.ceil(this.loadingProgress * LOADING_BUBBLE_COUNT);
    this.loadingBubbles.forEach((bubble, index) => {
      this.toggleClass(bubble, 'is-filled', index < filledCount);
      this.toggleClass(bubble, 'is-current', index === filledCount - 1 && percent < 100);
    });
  }

  completeLoading() {
    this.setLoadingProgress(1);
    if (this.loadingCompletionTimer !== undefined || this.loadingHideTimer !== undefined || this.resourcesReady) return;
    const delay = Math.max(0, 500 - (performance.now() - this.loadingStartedAt));
    this.loadingCompletionTimer = window.setTimeout(() => {
      this.loadingCompletionTimer = undefined;
      const loading = this.get('#loading-screen');
      loading.classList.add('is-complete');
      this.loadingHideTimer = window.setTimeout(() => {
        this.loadingHideTimer = undefined;
        this.resourcesReady = true;
        loading.classList.remove('is-visible');
        loading.setAttribute('aria-hidden', 'true');
        const currentSnapshot = this.latestSnapshot ?? this.controller.getSnapshot();
        this.sync({ snapshot: currentSnapshot, effect: 'none' });
      }, 360);
    }, delay);
  }

  destroy() {
    if (this.loadingCompletionTimer !== undefined) {
      window.clearTimeout(this.loadingCompletionTimer);
      this.loadingCompletionTimer = undefined;
    }
    if (this.loadingHideTimer !== undefined) {
      window.clearTimeout(this.loadingHideTimer);
      this.loadingHideTimer = undefined;
    }
    this.clearChargeSurge();
    this.chargeFx?.clear();
    this.clearComboPunch();
    this.clearToast();
    this.liveToken += 1;
    this.abortController.abort();
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  toggleClass(target, name, active) {
    const element = typeof target === 'string' ? this.get(target) : target;
    if (element.classList.contains(name) !== active) element.classList.toggle(name, active);
  }

  text(selector, value) {
    const element = this.get(selector);
    if (element.textContent !== value) element.textContent = value;
  }

  attribute(element, name, value) {
    if (element.getAttribute(name) !== value) element.setAttribute(name, value);
  }

  announce(message) {
    const region = this.get('#live-region');
    if (region.textContent === message) region.textContent = '';
    const token = ++this.liveToken;
    window.setTimeout(() => {
      if (token !== this.liveToken) return;
      this.text('#live-region', message);
    }, 30);
  }

  style(target, property, value) {
    const element = typeof target === 'string' ? this.get(target) : target;
    if (element.style.getPropertyValue(property) !== value) element.style.setProperty(property, value);
  }

  get(selector) {
    const cached = this.elements.get(selector);
    if (cached) return cached;
    const element = this.root.querySelector(selector);
    if (!element) throw new Error(`Missing UI element: ${selector}`);
    this.elements.set(selector, element);
    return element;
  }

  template() {
    const initialHearts = Array.from(
      { length: MAX_HEARTS },
      () => '<i class="heart-bubble" aria-hidden="true"></i>',
    ).join('');
    const waveSec = Math.round(WAVE_DURATION_MS / 1000);
    const buffPills = TIMED_SKILL_IDS.map((id) => {
      const skill = BOARD_SKILLS[id];
      const initialSec = Math.max(1, Math.floor((skill.durationMs ?? 0) / 1000));
      return `<div class="active-buff-pill" data-buff-id="${id}" aria-hidden="true"><img src="${resolveAssetUrl(`art/${skill.icon}.webp`)}" alt="" draggable="false"><span>${skill.shortLabel} ${initialSec}s</span></div>`;
    }).join('');

    return `
      <section id="loading-screen" class="loading-screen is-visible" aria-label="正在加载游戏资源" aria-live="polite">
        <div class="loading-brand" role="img" aria-label="戏羊羊">
          <h1 class="loading-brand-title">戏羊羊</h1>
        </div>
        <div id="loading-progress" class="loading-progress-wrap" role="progressbar" aria-label="游戏资源加载进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
          <div class="loading-progress-bubbles" aria-hidden="true">
            ${Array.from({ length: LOADING_BUBBLE_COUNT }, () => '<i></i>').join('')}
          </div>
          <strong id="loading-progress-value" class="loading-progress-value">0%</strong>
        </div>
      </section>

      <section id="hud" class="hud" aria-label="游戏状态">
        <div class="hud-safe">
          <div class="hud-top-row">
            <div id="wave-card" class="wave-card" aria-label="波次、倒计时与生命">
              <div class="wave-meta">
                <span id="wave-value" class="wave-value">第 1 波</span>
                <strong id="timer-value" class="timer-value">${waveSec}s</strong>
              </div>
              <div id="wave-progress" class="wave-progress-track" aria-hidden="true">
                <i id="wave-progress-fill" class="wave-progress-fill" style="transform:scaleX(1)"></i>
              </div>
              <div class="wave-footer">
                <div class="wave-vitals">
                  <div id="hearts-display" class="hearts-display" role="img" aria-label="剩余生命 ${MAX_HEARTS}/${MAX_HEARTS}">
                    ${initialHearts}
                  </div>
                  <span id="shield-badge" class="shield-badge" aria-label="护盾保护中" aria-hidden="true">
                    <i class="shield-badge-icon" aria-hidden="true"></i>
                    <span>盾</span>
                  </span>
                </div>
                <span id="wave-quota" class="wave-quota" aria-label="本波进度 0/12">0/12</span>
              </div>
            </div>
            <div id="score-card" class="score-card" aria-label="得分与最佳纪录">
              <small class="score-label">得分</small>
              <strong id="score-value" class="score-value">0</strong>
              <span id="best-value" class="best-value">最佳 0</span>
            </div>
          </div>
          <div id="level-toast" class="level-toast" aria-hidden="true"></div>
        </div>
      </section>

      <aside id="active-buffs" class="active-buffs" aria-label="当前生效技能" aria-hidden="true">
        ${buffPills}
      </aside>

      <div id="charge-meter" class="charge-meter" role="progressbar" aria-label="奇物蓄能进度" aria-valuemin="0" aria-valuemax="8" aria-valuenow="0" aria-hidden="true">
        <canvas class="charge-fx-canvas" width="360" height="120" aria-hidden="true"></canvas>
        <div class="charge-meter-track" aria-hidden="true">
          <i id="charge-fill" class="charge-meter-fill" style="transform:scaleX(0)"></i>
        </div>
        <div class="charge-meter-meta">
          <strong id="charge-value" class="charge-meter-value">0/8</strong>
          <span id="charge-burst-tag" class="charge-burst-tag" aria-hidden="true"></span>
        </div>
      </div>

      <div id="combo-burst" class="combo-burst" aria-hidden="true">
        <span><b id="combo-burst-value">2</b><i>连击</i></span>
        <strong>COMBO</strong>
        <div class="combo-timer-track" aria-hidden="true"><i class="combo-timer-fill"></i></div>
      </div>

      <section id="start-overlay" class="start-overlay" role="dialog" aria-modal="true" aria-labelledby="start-title" aria-hidden="true">
        <div class="start-card">
          <h2 id="start-title" class="start-title">戏羊羊</h2>
          <button type="button" id="start-button" class="start-button">开始游戏</button>
          <button type="button" id="start-rank-button" class="start-rank-button">剧场榜</button>
        </div>
      </section>

      <section id="gameover-modal" class="gameover-modal" role="dialog" aria-modal="true" aria-labelledby="gameover-reason" aria-hidden="true">
        <div class="gameover-card">
          <div class="gameover-header">
            <span id="gameover-reason" class="gameover-reason" data-reason="quota">本波未达标！</span>
            <span id="gameover-rank" class="gameover-rank" data-rank-id="bronze">青铜戏票</span>
          </div>
          <div class="gameover-medal" id="gameover-medal" data-rank-id="bronze" aria-hidden="true"></div>
          <div class="gameover-score-block">
            <small class="gameover-score-label">本局得分</small>
            <strong id="gameover-score" class="gameover-score">0</strong>
            <span id="gameover-new-best" class="gameover-new-best">新纪录！</span>
          </div>
          <div class="gameover-stats">
            <div class="gameover-stat">
              <small>历史最佳</small>
              <strong id="gameover-best">0</strong>
            </div>
            <div class="gameover-stat">
              <small>到达波次</small>
              <strong id="gameover-wave">1</strong>
            </div>
            <div class="gameover-stat">
              <small>最高连击</small>
              <strong id="gameover-max-combo">0</strong>
            </div>
          </div>
          <p id="gameover-popped" class="gameover-popped">击破 0 · 技能 0</p>
          <div class="gameover-gap" data-tone="quota">
            <span class="gameover-gap-label"></span>
            <div class="gameover-gap-track" aria-hidden="true">
              <i class="gameover-gap-fill" style="transform:scaleX(0)"></i>
            </div>
          </div>
          <button type="button" id="restart-button" class="restart-button">再来一局</button>
          <div class="gameover-secondary-actions">
            <button type="button" id="gameover-rank-button" class="gameover-rank-button">剧场榜</button>
            <button type="button" id="gameover-share-button" class="gameover-share-button" aria-hidden="true">分享战绩</button>
          </div>
        </div>
      </section>

      <section id="leaderboard-modal" class="leaderboard-modal" role="dialog" aria-modal="true" aria-labelledby="leaderboard-title" aria-hidden="true">
        <div class="leaderboard-card">
          <div class="leaderboard-head">
            <h2 id="leaderboard-title" class="leaderboard-title">剧场榜</h2>
            <button type="button" id="leaderboard-close" class="leaderboard-close" aria-label="关闭排行榜">×</button>
          </div>
          <div class="leaderboard-toolbar">
            <div class="leaderboard-tabs" role="tablist" aria-label="榜单周期">
              <button type="button" id="leaderboard-tab-all" class="leaderboard-tab is-active" role="tab" aria-selected="true">总榜</button>
              <button type="button" id="leaderboard-tab-week" class="leaderboard-tab" role="tab" aria-selected="false">周榜</button>
            </div>
            <button type="button" id="leaderboard-refresh" class="leaderboard-refresh">刷新</button>
          </div>
          <p id="leaderboard-status" class="leaderboard-status" aria-live="polite"></p>
          <ol id="leaderboard-list" class="leaderboard-list"></ol>
          <div id="leaderboard-me" class="leaderboard-me"></div>
        </div>
      </section>

      <div id="live-region" class="sr-only" aria-live="polite"></div>
    `;
  }
}
