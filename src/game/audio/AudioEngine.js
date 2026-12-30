export const DEFAULT_MUSIC_VOLUME = 0.4;
export const MUSIC_MOOD_PRESETS = Object.freeze({
  normal: Object.freeze({ rate: 1.0, filterHz: 20000 }),
  freeze: Object.freeze({ rate: 0.90, filterHz: 1450 }),
  sprint: Object.freeze({ rate: 1.04, filterHz: 20000 }),
  rush: Object.freeze({ rate: 1.06, filterHz: 20000 }),
  'rush-sprint': Object.freeze({ rate: 1.08, filterHz: 20000 }),
});

function rampAudioParam(param, target, now, durationSec) {
  if (!param) return;
  try {
    if (Number.isFinite(now)) {
      if (durationSec > 0 && typeof param.cancelAndHoldAtTime === 'function') {
        param.cancelAndHoldAtTime(now);
      } else if (typeof param.cancelScheduledValues === 'function') {
        param.cancelScheduledValues(now);
      }
    }
    if (
      durationSec > 0
      && typeof param.setValueAtTime === 'function'
      && typeof param.linearRampToValueAtTime === 'function'
      && Number.isFinite(now)
    ) {
      param.setValueAtTime(Number.isFinite(param.value) ? param.value : target, now);
      param.linearRampToValueAtTime(target, now + durationSec);
    } else {
      param.value = target;
    }
  } catch {
  }
}

export class AudioEngine {
  constructor() {
    this.context = null;
    this.masterBus = null;
    this.rawBuffers = new Map();
    this.decodedBuffers = new Map();
    this.decoding = new Set();
    this.musicSource = null;
    this.musicGain = null;
    this.musicFilter = null;
    this.musicMood = 'normal';
    this.musicState = { enabled: false, volume: DEFAULT_MUSIC_VOLUME, shouldPlay: false };
  }

  storeBuffer(key, arrayBuffer) {
    if (!arrayBuffer) return;
    this.rawBuffers.set(key, arrayBuffer);
    if (this.context) this.decodeKey(key);
  }

  prepare() {
    if (this.context) return this.context;
    const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContextClass) return null;
    try {
      this.context = new AudioContextClass();
    } catch {
      return null;
    }
    for (const key of this.rawBuffers.keys()) this.decodeKey(key);
    return this.context;
  }

  resumeContext() {
    if (!this.context || this.context.state === 'running' || this.context.state === 'closed') return;
    try {
      const resumed = this.context.resume();
      if (resumed && typeof resumed.then === 'function') {
        resumed.then(() => {
          if (
            this.context
            && this.context.state === 'running'
            && this.musicState.enabled
            && this.musicState.shouldPlay
            && !this.musicSource
          ) {
            this.flushMusic();
          }
        }).catch(() => undefined);
      }
    } catch {
    }
  }

  unlock() {
    const context = this.prepare();
    if (!context) return;
    this.resumeContext();
    this.flushMusic();
  }

  decodeKey(key) {
    if (!this.context || this.decodedBuffers.has(key) || this.decoding.has(key)) return;
    const raw = this.rawBuffers.get(key);
    if (!raw) return;
    let copy;
    try {
      copy = raw.slice(0);
    } catch {
      copy = raw;
    }
    let settled = false;
    const finish = (buffer) => {
      if (settled) return;
      settled = true;
      this.decoding.delete(key);
      if (buffer) {
        this.decodedBuffers.set(key, buffer);
        this.rawBuffers.delete(key);
        if (key === 'bgm') this.flushMusic();
      }
    };
    this.decoding.add(key);
    try {
      const result = this.context.decodeAudioData(copy, finish, () => finish(null));
      if (result && typeof result.then === 'function') {
        result.then(finish).catch(() => finish(null));
      }
    } catch {
      finish(null);
    }
  }

  getMasterBus() {
    if (!this.context) return null;
    if (this.masterBus) return this.masterBus;
    if (typeof this.context.createDynamicsCompressor !== 'function') {
      return this.context.destination;
    }
    try {
      const compressor = this.context.createDynamicsCompressor();
      compressor.threshold.value = -6;
      compressor.knee.value = 12;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.12;
      compressor.connect(this.context.destination);
      this.masterBus = compressor;
      return this.masterBus;
    } catch {
      return this.context.destination;
    }
  }

  playSfx(key, volume = 1, playbackRate = 1) {
    let source = null;
    let gain = null;
    try {
      const context = this.context;
      const buffer = this.decodedBuffers.get(key);
      if (!context || context.state === 'closed' || !buffer) return;
      this.resumeContext();
      source = context.createBufferSource();
      source.buffer = buffer;
      const rate = Number.isFinite(playbackRate) ? Math.max(0.5, Math.min(2, playbackRate)) : 1;
      source.playbackRate.value = rate;
      gain = context.createGain();
      gain.gain.value = Number.isFinite(volume) ? Math.max(0, volume) : 1;
      source.connect(gain);
      gain.connect(this.getMasterBus());
      const activeSource = source;
      const activeGain = gain;
      source.onended = () => {
        try {
          activeSource.disconnect();
          activeGain.disconnect();
        } catch {
        }
      };
      source.start(0);
    } catch {
      try {
        source?.disconnect();
      } catch {
      }
      try {
        gain?.disconnect();
      } catch {
      }
    }
  }

  syncMusic(enabled, volume = DEFAULT_MUSIC_VOLUME, shouldPlay) {
    const prevVolume = this.musicState.volume;
    this.musicState = {
      enabled: Boolean(enabled),
      volume: Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0)),
      shouldPlay: Boolean(shouldPlay),
    };
    if (!this.musicState.enabled || !this.musicState.shouldPlay) {
      this.stopMusicSource();
      return;
    }
    if (this.musicSource && this.musicState.volume !== prevVolume) {
      this.applyMusicVolume();
    }
    this.flushMusic();
  }

  stopMusic() {
    this.musicState = { ...this.musicState, shouldPlay: false };
    this.stopMusicSource();
  }

  setMusicMood(mood = 'normal') {
    const nextMood = Object.prototype.hasOwnProperty.call(MUSIC_MOOD_PRESETS, mood) ? mood : 'normal';
    if (nextMood === this.musicMood) return;
    this.musicMood = nextMood;
    this.applyMusicMood(0.18);
  }

  applyMusicMood(rampSec = 0) {
    const preset = MUSIC_MOOD_PRESETS[this.musicMood] ?? MUSIC_MOOD_PRESETS.normal;
    const now = this.context?.currentTime;
    if (this.musicSource?.playbackRate) {
      rampAudioParam(this.musicSource.playbackRate, preset.rate, now, rampSec);
    }
    if (this.musicFilter?.frequency) {
      rampAudioParam(this.musicFilter.frequency, preset.filterHz, now, rampSec);
    }
  }

  flushMusic() {
    const { enabled, shouldPlay } = this.musicState;
    if (!enabled || !shouldPlay || !this.context || this.context.state === 'closed') {
      this.stopMusicSource();
      return;
    }
    this.resumeContext();
    if (this.context.state && this.context.state !== 'running') return;
    if (this.musicSource) return;
    const buffer = this.decodedBuffers.get('bgm');
    if (!buffer) return;
    let source = null;
    try {
      source = this.context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const moodPreset = MUSIC_MOOD_PRESETS[this.musicMood] ?? MUSIC_MOOD_PRESETS.normal;
      if (source.playbackRate) {
        source.playbackRate.value = moodPreset.rate;
      }
      if (!this.musicGain) {
        this.musicGain = this.context.createGain();
        if (typeof this.context.createBiquadFilter === 'function') {
          try {
            const filter = this.context.createBiquadFilter();
            filter.type = 'lowpass';
            if (filter.Q) filter.Q.value = 0.7;
            if (filter.frequency) filter.frequency.value = moodPreset.filterHz;
            this.musicGain.connect(filter);
            filter.connect(this.getMasterBus());
            this.musicFilter = filter;
          } catch {
            this.musicFilter = null;
            this.musicGain.connect(this.getMasterBus());
          }
        } else {
          this.musicGain.connect(this.getMasterBus());
        }
      } else if (this.musicFilter?.frequency) {
        rampAudioParam(this.musicFilter.frequency, moodPreset.filterHz, this.context.currentTime, 0);
      }
      const gainParam = this.musicGain.gain;
      const now = this.context.currentTime;
      if (
        typeof gainParam.setValueAtTime === 'function'
        && typeof gainParam.linearRampToValueAtTime === 'function'
        && Number.isFinite(now)
      ) {
        if (typeof gainParam.cancelScheduledValues === 'function') {
          gainParam.cancelScheduledValues(now);
        }
        gainParam.setValueAtTime(0.0001, now);
        gainParam.linearRampToValueAtTime(this.musicState.volume, now + 0.035);
      } else {
        gainParam.value = this.musicState.volume;
      }
      const activeSource = source;
      source.onended = () => {
        if (this.musicSource === activeSource) {
          this.musicSource = null;
        }
        try {
          activeSource.disconnect();
        } catch {
        }
      };
      source.connect(this.musicGain);
      source.start(0);
      this.musicSource = source;
    } catch {
      try {
        source?.disconnect();
      } catch {
      }
      this.musicSource = null;
    }
  }

  applyMusicVolume() {
    if (!this.musicGain) return;
    try {
      const gainParam = this.musicGain.gain;
      const now = this.context?.currentTime;
      if (typeof gainParam.cancelScheduledValues === 'function' && Number.isFinite(now)) {
        gainParam.cancelScheduledValues(now);
      }
      gainParam.value = this.musicState.volume;
    } catch {
    }
  }

  stopMusicSource() {
    if (!this.musicSource) return;
    const source = this.musicSource;
    this.musicSource = null;
    try {
      source.stop();
    } catch {
    }
    try {
      source.disconnect();
    } catch {
    }
  }
}
