import { MAX_HEARTS, WAVE_DURATION_MS } from '../game/core/GameSession.js';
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
const INSTANT_HIGHLIGHT_MS = 1400;
const GUARD_DESCRIPTIONS = {
  heal: '回复 1 颗生命心',
  shield: '获得 1 层护盾，抵挡 1 次炸弹',
  overflow: '满心满盾，额外金星高分',
};

export function resolveSkillPanelState({
  canShow,
  showHint,
  activeBuffs,
  triggerOrder = [],
  instantHighlight = null,
  waveTheme = 'standard',
}) {
  if (!canShow) {
    return { visible: false, mode: 'hidden', stackCount: 0, primary: null, secondary: [] };
  }

  const orderRank = (id) => {
    const idx = triggerOrder.indexOf(id);
    if (idx >= 0) return idx;
    const fallbackIdx = TIMED_BUFF_FALLBACK_ORDER.indexOf(id);
    return triggerOrder.length + (fallbackIdx >= 0 ? fallbackIdx : TIMED_BUFF_FALLBACK_ORDER.length);
  };

  const activeTimed = [];
  for (const id of TIMED_SKILL_IDS) {
    const ms = activeBuffs?.[TIMED_BUFF_MS_KEYS[id]] ?? 0;
    const sec = ms > 0 ? Math.ceil(ms / 1000) : 0;
    if (sec > 0) {
      const skill = BOARD_SKILLS[id];
      activeTimed.push({
        id,
        shortLabel: skill.shortLabel,
        sec,
        icon: skill.icon,
      });
    }
  }
  activeTimed.sort((a, b) => orderRank(a.id) - orderRank(b.id));

  const stackCount = activeTimed.length + (instantHighlight ? 1 : 0);

  if (instantHighlight) {
    return {
      visible: true,
      mode: 'instant',
      stackCount,
      primary: {
        id: instantHighlight.id,
        title: instantHighlight.title,
        description: instantHighlight.description,
        badge: instantHighlight.badge,
        icon: instantHighlight.icon,
      },
      secondary: activeTimed,
    };
  }

  if (activeTimed.length >= 1) {
    const head = activeTimed[0];
    const skill = BOARD_SKILLS[head.id];
    return {
      visible: true,
      mode: 'timed',
      stackCount,
      primary: {
        id: head.id,
        title: skill.name,
        description: skill.description ?? '',
        badge: `${head.sec}s`,
        icon: skill.icon,
      },
      secondary: activeTimed.slice(1),
    };
  }

  if (showHint) {
    return { visible: false, mode: 'hidden', stackCount: 0, primary: null, secondary: [] };
  }

  let title = '绝招提示';
  let description = '8 连击保底刷奇物 · 击破续时叠加';
  if (waveTheme === 'armor-rush') {
    title = '铁盔突袭';
    description = '破盔涨连击，8 连击保底刷奇物';
  } else if (waveTheme === 'gold-blitz') {
    title = '金星狂欢';
    description = '金星概率大增，速通冲高分';
  }

  return {
    visible: true,
    mode: 'idle',
    stackCount: 0,
    primary: {
      id: 'idle',
      title,
      description,
      badge: '',
      icon: '',
    },
    secondary: [],
  };
}

export class AppUI {
  constructor(controller, root) {
    this.controller = controller;
    this.root = root;
    this.loadingStartedAt = performance.now();
    this.loadingProgress = 0;
    this.loadingCompletionTimer = undefined;
    this.loadingHideTimer = undefined;
    this.resourcesReady = false;
    this.hasHitTarget = false;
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
    this.lastShowHint = null;
    this.lastGameOverKey = '';
    this.wasGameOverVisible = false;
    this.buffTriggerOrder = [];
    this.instantHighlight = null;
    this.instantHighlightTimer = undefined;
    this.lastSkillPanelKey = '';
    this.latestSnapshot = null;
    this.comboPunchTimer = undefined;
    this.toastTimer = undefined;
    this.liveToken = 0;
    this.elements = new Map();
    this.abortController = new AbortController();

    this.root.parentElement?.querySelector(':scope > #loading-screen')?.remove();
    this.root.innerHTML = this.template();
    this.loadingBubbles = [...this.root.querySelectorAll('.loading-progress-bubbles i')];
    this.heartNodes = [...this.root.querySelectorAll('#hearts-display .heart-bubble')];
    this.bindGameOverModal();
    this.unsubscribe = this.controller.subscribe((update) => this.sync(update));
  }

  bindGameOverModal() {
    const { signal } = this.abortController;
    const modal = this.get('#gameover-modal');
    const stopPropagation = (event) => {
      event.stopPropagation();
    };
    modal.addEventListener('pointerdown', stopPropagation, { signal });
    modal.addEventListener('pointermove', stopPropagation, { signal });
    modal.addEventListener('pointerup', stopPropagation, { signal });
    modal.addEventListener('click', stopPropagation, { signal });

    const restartButton = this.get('#restart-button');
    restartButton.addEventListener('click', (event) => {
      event.stopPropagation();
      this.controller.restart();
    }, { signal });
  }

  sync(update) {
    const { snapshot, effect } = update;

    if (effect === 'start') {
      this.hasHitTarget = false;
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
      this.lastShowHint = null;
      this.lastGameOverKey = '';
      this.buffTriggerOrder = [];
      this.lastSkillPanelKey = '';
      this.liveToken += 1;
      this.clearInstantHighlight();
      this.clearComboPunch();
      this.clearToast();
    }

    if (effect === 'game-over') {
      this.clearInstantHighlight();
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
    } else if (effect === 'skill-vortex') {
      const devouredCount = snapshot.lastSkillTriggered?.devouredGoodIndices?.length ?? 0;
      const skill = BOARD_SKILLS['skill-vortex'];
      this.setInstantHighlight({
        id: 'skill-vortex',
        title: skill.name,
        description: devouredCount > 0
          ? `清雷收割 ${devouredCount} 个，压轴补刷 2 只`
          : '清空炸弹羊，压轴登场金毛羊',
        badge: '瞬发',
        icon: skill.icon,
      });
    } else if (effect === 'skill-guard') {
      const skill = BOARD_SKILLS['skill-guard'];
      this.setInstantHighlight({
        id: 'skill-guard',
        title: skill.name,
        description: GUARD_DESCRIPTIONS[snapshot.lastGuardOutcome] ?? (skill.description ?? ''),
        badge: '瞬发',
        icon: skill.icon,
      });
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

    if (POP_EFFECTS.has(effect)) {
      this.hasHitTarget = true;
      if (comboVisible) this.triggerComboPunch();
    }

    const showHint = this.resourcesReady && !this.hasHitTarget && isPlaying;
    if (showHint !== this.lastShowHint) {
      this.lastShowHint = showHint;
      this.toggleClass('#play-hint', 'is-visible', showHint);
    }

    this.syncSkillPanel(snapshot, isPlaying && this.resourcesReady, showHint);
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

  setInstantHighlight(highlight) {
    this.instantHighlight = highlight;
    if (this.instantHighlightTimer !== undefined) {
      window.clearTimeout(this.instantHighlightTimer);
    }
    this.instantHighlightTimer = window.setTimeout(() => {
      this.instantHighlightTimer = undefined;
      this.instantHighlight = null;
      if (this.latestSnapshot?.phase === 'playing') {
        const showHintNow = this.resourcesReady && !this.hasHitTarget;
        this.syncSkillPanel(this.latestSnapshot, this.resourcesReady, showHintNow);
      }
    }, INSTANT_HIGHLIGHT_MS);
  }

  clearInstantHighlight() {
    if (this.instantHighlightTimer !== undefined) {
      window.clearTimeout(this.instantHighlightTimer);
      this.instantHighlightTimer = undefined;
    }
    this.instantHighlight = null;
  }

  syncSkillPanel(snapshot, canShow, showHint) {
    const state = resolveSkillPanelState({
      canShow,
      showHint,
      activeBuffs: snapshot?.activeBuffs,
      triggerOrder: this.buffTriggerOrder,
      instantHighlight: this.instantHighlight,
      waveTheme: snapshot?.waveTheme || 'standard',
    });

    const p = state.primary;
    const secondaryKey = state.secondary.map((item) => `${item.id}:${item.sec}`).join(',');
    const key = `${state.visible ? 1 : 0}|${state.mode}|${state.stackCount}|${p ? `${p.id}|${p.title}|${p.description}|${p.badge}|${p.icon}` : ''}|${secondaryKey}`;
    if (key === this.lastSkillPanelKey) return;
    this.lastSkillPanelKey = key;

    const container = this.get('#active-buffs');
    this.toggleClass(container, 'is-visible', state.visible);
    this.attribute(container, 'aria-hidden', String(!state.visible));

    const secondaryRow = this.get('.skill-panel-secondary');
    const hasSecondary = state.visible && state.secondary.length > 0;
    this.toggleClass(secondaryRow, 'has-secondary', hasSecondary);
    this.attribute(secondaryRow, 'aria-hidden', String(!hasSecondary));

    const secondaryMap = new Map(state.secondary.map((item) => [item.id, item]));
    for (const id of TIMED_SKILL_IDS) {
      const entry = secondaryMap.get(id);
      const pill = this.get(`.active-buff-pill[data-buff-id="${id}"]`);
      const active = state.visible && Boolean(entry);
      this.toggleClass(pill, 'is-visible', active);
      this.attribute(pill, 'aria-hidden', String(!active));
      if (entry) {
        const label = this.get(`.active-buff-pill[data-buff-id="${id}"] span`);
        const nextText = `${entry.shortLabel} ${entry.sec}s`;
        if (label.textContent !== nextText) label.textContent = nextText;
      }
    }

    if (!p) return;

    const primaryCard = this.get('.skill-panel-primary');
    this.attribute(primaryCard, 'data-skill-id', p.id);

    const iconImg = this.get('.skill-panel-icon-img');
    if (p.icon) {
      const nextSrc = `art/${p.icon}.webp`;
      if (iconImg.getAttribute('src') !== nextSrc) {
        iconImg.setAttribute('src', nextSrc);
      }
    } else if (iconImg.hasAttribute('src')) {
      iconImg.removeAttribute('src');
    }

    this.text('.skill-panel-title', p.title);
    this.text('.skill-panel-desc', p.description);

    const stackEl = this.get('.skill-panel-stack');
    const showStack = state.stackCount >= 2;
    this.toggleClass(stackEl, 'is-visible', showStack);
    this.attribute(stackEl, 'aria-hidden', String(!showStack));
    const stackText = showStack ? `×${state.stackCount} 叠加` : '';
    if (stackEl.textContent !== stackText) stackEl.textContent = stackText;

    const badgeEl = this.get('.skill-panel-badge');
    const showBadge = Boolean(p.badge);
    this.toggleClass(badgeEl, 'is-visible', showBadge);
    this.attribute(badgeEl, 'aria-hidden', String(!showBadge));
    const badgeText = showBadge ? p.badge : '';
    if (badgeEl.textContent !== badgeText) badgeEl.textContent = badgeText;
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
    const isNewBest = Boolean(snapshot.isNewBest) && score > 0;
    const key = isGameOver
      ? `1|${reason}|${rankId}|${score}|${bestScore}|${wave}|${maxCombo}|${poppedCount}|${skillsTriggered}|${isNewBest ? 1 : 0}`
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
    const reducedMotion = typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    toast.classList.toggle('is-static', reducedMotion);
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
      this.resourcesReady = true;
      const loading = this.get('#loading-screen');
      loading.classList.add('is-complete');
      this.loadingHideTimer = window.setTimeout(() => {
        this.loadingHideTimer = undefined;
        loading.classList.remove('is-visible');
        loading.setAttribute('aria-hidden', 'true');
        this.controller.start();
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
    this.clearInstantHighlight();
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
      return `<div class="active-buff-pill" data-buff-id="${id}" aria-hidden="true"><img src="art/${skill.icon}.webp" alt="" draggable="false"><span>${skill.shortLabel} ${initialSec}s</span></div>`;
    }).join('');

    return `
      <section id="loading-screen" class="loading-screen is-visible" aria-label="正在加载游戏资源" aria-live="polite">
        <div class="loading-brand" role="img" aria-label="戏羊羊 STAGE LAMBS">
          <h1 class="loading-brand-title">戏羊羊</h1>
          <span class="loading-brand-subtitle">STAGE LAMBS</span>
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
        <div class="skill-panel-secondary" aria-hidden="true">
          ${buffPills}
        </div>
        <div class="skill-panel-primary" data-skill-id="idle">
          <span class="skill-panel-icon" aria-hidden="true">
            <img class="skill-panel-icon-img" alt="" draggable="false">
          </span>
          <div class="skill-panel-copy">
            <div class="skill-panel-head">
              <strong class="skill-panel-title"></strong>
              <b class="skill-panel-stack" aria-hidden="true"></b>
            </div>
            <p class="skill-panel-desc"></p>
          </div>
          <span class="skill-panel-badge" aria-hidden="true"></span>
        </div>
      </aside>

      <div id="combo-burst" class="combo-burst" aria-hidden="true">
        <span><b id="combo-burst-value">2</b><i>连击</i></span>
        <strong>COMBO</strong>
      </div>
      <p id="play-hint" class="play-hint">点击爵士羊与金毛羊冲波，躲开炸弹羊，点奇物放绝招！</p>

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
          <button type="button" id="restart-button" class="restart-button">再来一局</button>
        </div>
      </section>

      <div id="live-region" class="sr-only" aria-live="polite"></div>
    `;
  }
}
