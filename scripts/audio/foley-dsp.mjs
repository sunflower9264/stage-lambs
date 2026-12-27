/**
 * Deterministic 1930s Broadway Vaudeville / Fleischer cartoon acoustic Foley DSP library.
 * All generators operate on Float64Array mono buffers at sample rate `sr` (typically 44100 Hz).
 * Zero water droplets, zero generic sine beeps — strictly tactile acoustic & cartoon Foley.
 */

export function createRng(seed = 1) {
  let state = (seed >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNoise(length, seed) {
  const rng = createRng(seed);
  const out = new Float64Array(length);
  for (let i = 0; i < length; i += 1) {
    out[i] = rng() * 2 - 1;
  }
  return out;
}

/**
 * State-variable swept filter for resonant air whooshes, cracks, sizzles, and wood snaps.
 */
export function svfSweep(samples, sr, fStart, fEnd, q = 1.2, mode = 'bandpass') {
  const out = new Float64Array(samples.length);
  const damp = 1 / Math.max(0.55, q);
  let low = 0;
  let band = 0;
  const maxFc = sr * 0.24;
  const ratio = samples.length > 1 ? Math.max(1e-4, fEnd / Math.max(20, fStart)) : 1;

  for (let i = 0; i < samples.length; i += 1) {
    const p = samples.length > 1 ? i / (samples.length - 1) : 0;
    const fc = Math.max(25, Math.min(maxFc, fStart * Math.pow(ratio, p)));
    const f = Math.min(0.88, 2 * Math.sin((Math.PI * fc) / sr));
    low += f * band;
    const high = samples[i] - low - damp * band;
    band += f * high;
    if (mode === 'lowpass') out[i] = low;
    else if (mode === 'highpass') out[i] = high;
    else out[i] = band;
  }
  return out;
}

export function addSweptNoise(
  buf,
  sr,
  start,
  dur,
  fStart,
  fEnd,
  q,
  gain,
  seed,
  decay = 18,
  mode = 'bandpass',
  attackSec = 0.001,
) {
  const s0 = Math.max(0, Math.floor(start * sr));
  const s1 = Math.min(buf.length, Math.ceil((start + dur) * sr));
  const len = s1 - s0;
  if (len <= 0) return;

  const filtered = svfSweep(makeNoise(len, seed), sr, fStart, fEnd, q, mode);
  const relWindow = Math.min(0.02, dur * 0.3);
  for (let i = 0; i < len; i += 1) {
    const t = i / sr;
    const atk = attackSec > 0 ? Math.min(1, t / attackSec) : 1;
    const rel = relWindow > 0 ? Math.min(1, Math.max(0, (dur - t) / relWindow)) : 1;
    buf[s0 + i] += filtered[i] * gain * atk * rel * Math.exp(-t * decay);
  }
}

export function addModalModes(buf, sr, start, dur, freqs, decays, gains, attackSec = 0.0008) {
  const s0 = Math.max(0, Math.floor(start * sr));
  const s1 = Math.min(buf.length, Math.ceil((start + dur) * sr));
  const len = s1 - s0;
  if (len <= 0) return;

  const phases = new Float64Array(freqs.length);
  const relWindow = Math.min(0.018, dur * 0.25);
  for (let i = 0; i < len; i += 1) {
    const t = i / sr;
    const atk = attackSec > 0 ? Math.min(1, t / attackSec) : 1;
    const rel = relWindow > 0 ? Math.min(1, Math.max(0, (dur - t) / relWindow)) : 1;
    let sum = 0;
    for (let k = 0; k < freqs.length; k += 1) {
      phases[k] += (Math.PI * 2 * freqs[k]) / sr;
      sum += Math.sin(phases[k]) * gains[k] * Math.exp(-t * decays[k]);
    }
    buf[s0 + i] += sum * atk * rel;
  }
}

export function addPitchGlide(
  buf,
  sr,
  start,
  dur,
  fStart,
  fEnd,
  gain,
  decay = 24,
  curve = 1.0,
  attackSec = 0.0008,
  harm2 = 0,
) {
  const s0 = Math.max(0, Math.floor(start * sr));
  const s1 = Math.min(buf.length, Math.ceil((start + dur) * sr));
  const len = s1 - s0;
  if (len <= 0) return;

  let phase = 0;
  const relWindow = Math.min(0.014, dur * 0.28);
  for (let i = 0; i < len; i += 1) {
    const t = i / sr;
    const p = Math.min(1, t / Math.max(1e-5, dur));
    const freq = fStart * Math.pow(fEnd / fStart, Math.pow(p, curve));
    phase += (Math.PI * 2 * freq) / sr;
    const atk = attackSec > 0 ? Math.min(1, t / attackSec) : 1;
    const rel = relWindow > 0 ? Math.min(1, Math.max(0, (dur - t) / relWindow)) : 1;
    const wave = harm2 > 0
      ? Math.sin(phase) + harm2 * Math.sin(phase * 2) * Math.exp(-t * decay * 1.4)
      : Math.sin(phase);
    buf[s0 + i] += wave * gain * atk * rel * Math.exp(-t * decay);
  }
}

/**
 * Hollow walnut woodblock / theater trapdoor knock.
 */
export function addWoodKnock(buf, sr, start, gain = 0.85, pitchHz = 760, seed = 11) {
  // Crisp mallet tap impact
  addSweptNoise(buf, sr, start, 0.007, 2600, 4400, 1.9, gain * 0.42, seed, 340, 'bandpass', 0.0003);
  // Hollow walnut shell resonant modes
  addModalModes(
    buf,
    sr,
    start,
    0.055,
    [pitchHz * 0.52, pitchHz, pitchHz * 1.62, pitchHz * 2.71, pitchHz * 4.05],
    [85, 62, 108, 165, 240],
    [gain * 0.24, gain * 0.58, gain * 0.28, gain * 0.14, gain * 0.06],
    0.0005,
  );
  // Tiny low wooden panel thump
  addPitchGlide(buf, sr, start, 0.022, pitchHz * 0.34, pitchHz * 0.18, gain * 0.28, 120, 1.1, 0.0004);
}

/**
 * Crisp brass theater latch / mechanical detent click.
 */
export function addBrassLatchClick(buf, sr, start, gain = 0.45, seed = 23) {
  const clicks = [0, 0.0048];
  clicks.forEach((offset, idx) => {
    const g = gain * (idx === 0 ? 1.0 : 0.62);
    addSweptNoise(buf, sr, start + offset, 0.0045, 3600, 6800, 2.2, g * 0.45, seed + idx * 17, 460, 'bandpass', 0.0002);
    addModalModes(
      buf,
      sr,
      start + offset,
      0.018,
      [2950 + idx * 320, 5180 - idx * 240, 7420],
      [240, 310, 390],
      [g * 0.32, g * 0.22, g * 0.12],
      0.0002,
    );
  });
}

/**
 * Classic 1930s Fleischer cartoon cork-pop ("BOP-POP!").
 * Dry acoustic air-pop with snappy hollow wooden neck impulse — zero wet droplet feel.
 */
export function addCorkPop(buf, sr, start, gain = 0.88, fStart = 340, fEnd = 1040, seed = 37) {
  // Dry hollow wooden rim tap right at t=0
  addSweptNoise(buf, sr, start, 0.006, 1800, 3900, 1.5, gain * 0.42, seed, 360, 'bandpass', 0.0002);
  // Punchy upward acoustic pop snap with warm odd-harmonic brassiness
  const dur = 0.036;
  const s0 = Math.max(0, Math.floor(start * sr));
  const s1 = Math.min(buf.length, Math.ceil((start + dur) * sr));
  let phase = 0;
  for (let i = 0; i < s1 - s0; i += 1) {
    const t = i / sr;
    const p = Math.min(1, t / dur);
    // Sharp initial pop acceleration then rapid settle
    const freq = fStart * Math.pow(fEnd / fStart, Math.pow(p, 0.62));
    phase += (Math.PI * 2 * freq) / sr;
    const atk = Math.min(1, t / 0.0007);
    const rel = Math.min(1, Math.max(0, (dur - t) / 0.005));
    const core = Math.sin(phase) + 0.28 * Math.sin(phase * 3) * Math.exp(-t * 140);
    buf[s0 + i] += Math.tanh(core * 1.35) * gain * 0.68 * atk * rel * Math.exp(-t * 105);
  }
  // Crisp air puff release
  addSweptNoise(buf, sr, start + 0.004, 0.014, 2400, 5600, 1.1, gain * 0.28, seed + 13, 210, 'highpass', 0.0005);
  // Subtle hollow chest thud
  addPitchGlide(buf, sr, start, 0.018, 175, 86, gain * 0.25, 130, 1.0, 0.0004);
}

/**
 * Vaudeville slapstick / wooden clapper snap for extra comedy sparkle.
 */
export function addSlapstickSnap(buf, sr, start, gain = 0.68, seed = 53) {
  addSweptNoise(buf, sr, start, 0.009, 1700, 5100, 1.35, gain * 0.62, seed, 290, 'bandpass', 0.0002);
  addSweptNoise(buf, sr, start + 0.0055, 0.012, 2200, 5800, 1.6, gain * 0.42, seed + 7, 250, 'bandpass', 0.0003);
  addModalModes(
    buf,
    sr,
    start,
    0.032,
    [680, 1180, 2150],
    [130, 165, 220],
    [gain * 0.24, gain * 0.22, gain * 0.16],
    0.0003,
  );
}

/**
 * Vintage 1930s brass hotel / Broadway stage service-bell ping.
 */
export function addBrassBellPing(buf, sr, start, dur = 0.22, baseHz = 1396.91, gain = 0.58) {
  // Crisp brass striker transient
  addModalModes(
    buf,
    sr,
    start,
    0.012,
    [baseHz * 3.1, baseHz * 4.8],
    [280, 340],
    [gain * 0.26, gain * 0.16],
    0.0002,
  );
  // Authentic bell inharmonic overtone series (tuned to F6 = 1396.91 Hz by default)
  addModalModes(
    buf,
    sr,
    start,
    dur,
    [baseHz, baseHz * 1.003, baseHz * 2.0, baseHz * 2.756, baseHz * 3.98],
    [11, 13, 18, 25, 36],
    [gain * 0.48, gain * 0.22, gain * 0.26, gain * 0.16, gain * 0.09],
    0.0004,
  );
}

/**
 * Heavy vintage brass diving-helmet "CLANG-KRRACK!" with iron rivet crack & ricochet.
 */
export function addDivingHelmetClang(buf, sr, start, dur = 0.26, gain = 0.9, seed = 71) {
  // Massive heavy mallet impact thud
  addPitchGlide(buf, sr, start, 0.045, 215, 76, gain * 0.55, 58, 1.15, 0.0004, 0.25);
  addSweptNoise(buf, sr, start, 0.016, 1800, 5200, 1.5, gain * 0.52, seed, 210, 'bandpass', 0.0002);

  // Hollow spherical brass dome metallic modes (dual-detuned pairs for beating resonance)
  addModalModes(
    buf,
    sr,
    start,
    dur,
    [418, 424.5, 692, 700, 1148, 1756, 2510, 3620, 4880],
    [15, 17, 17, 19, 22, 26, 33, 44, 58],
    [
      gain * 0.36, gain * 0.24,
      gain * 0.34, gain * 0.20,
      gain * 0.32, gain * 0.26,
      gain * 0.22, gain * 0.14, gain * 0.09,
    ],
    0.0004,
  );

  // Iron rivet crack burst at +18ms
  addSweptNoise(buf, sr, start + 0.018, 0.032, 2600, 6900, 1.9, gain * 0.56, seed + 19, 105, 'bandpass', 0.0003);
  addSweptNoise(buf, sr, start + 0.034, 0.026, 3400, 7400, 2.1, gain * 0.38, seed + 31, 120, 'bandpass', 0.0004);

  // Bright golden ricochet ring
  addPitchGlide(buf, sr, start + 0.022, 0.11, 2280, 3560, gain * 0.24, 34, 0.85, 0.0008);
}

/**
 * 1930s Fleischer cherry-bomb "TSS-KA-BLAM!" with comic fuse crackle, blast & spring rattle.
 */
export function addCartoonBombBlast(buf, sr, start, dur = 0.36, gain = 0.92, seed = 89) {
  // Split-second comic fuse sizzle & spark crack (0..18ms)
  addSweptNoise(buf, sr, start, 0.018, 4800, 9200, 1.8, gain * 0.38, seed, 60, 'bandpass', 0.0004);
  addSweptNoise(buf, sr, start + 0.006, 0.010, 6200, 10500, 2.4, gain * 0.34, seed + 5, 180, 'bandpass', 0.0002);

  // KA-BLAM! impact at +15ms
  const hit = start + 0.015;
  // Punchy comic blast thump (audible on mobile speakers via warm odd harmonics)
  const thumpDur = 0.17;
  const s0 = Math.max(0, Math.floor(hit * sr));
  const s1 = Math.min(buf.length, Math.ceil((hit + thumpDur) * sr));
  let phase = 0;
  for (let i = 0; i < s1 - s0; i += 1) {
    const t = i / sr;
    const p = Math.min(1, t / thumpDur);
    const freq = 192 * Math.pow(39 / 192, Math.pow(p, 0.55));
    phase += (Math.PI * 2 * freq) / sr;
    const atk = Math.min(1, t / 0.0008);
    const rel = Math.min(1, Math.max(0, (thumpDur - t) / 0.025));
    const sig = Math.sin(phase) + 0.42 * Math.sin(phase * 2) + 0.22 * Math.sin(phase * 3);
    buf[s0 + i] += Math.tanh(sig * 1.45) * gain * 0.72 * atk * rel * Math.exp(-t * 17);
  }

  // Sculpted theatrical gunpowder blast roar (fast sweeping lowpass + crackling sparks)
  addSweptNoise(buf, sr, hit, 0.22, 5200, 240, 0.95, gain * 0.78, seed + 17, 13, 'lowpass', 0.0006);
  addSweptNoise(buf, sr, hit, 0.09, 1400, 4200, 1.3, gain * 0.46, seed + 29, 36, 'bandpass', 0.0004);

  // Comic brass stage-prop rattle bounces after blast
  const rattles = [
    { offset: 0.055, g: 0.22, f: 980 },
    { offset: 0.115, g: 0.16, f: 1240 },
    { offset: 0.165, g: 0.11, f: 860 },
  ];
  for (const r of rattles) {
    addModalModes(
      buf,
      sr,
      hit + r.offset,
      0.06,
      [r.f, r.f * 1.63, r.f * 2.41],
      [48, 66, 92],
      [gain * r.g, gain * r.g * 0.65, gain * r.g * 0.35],
      0.0005,
    );
  }
}

/**
 * Mechanical antique brass pocket-watch tick-STOP + delicate frost air shimmer.
 */
export function addPocketWatchTickStop(buf, sr, start, dur = 0.38, gain = 0.85, seed = 101) {
  // Tick 1 at 0ms
  addBrassLatchClick(buf, sr, start, gain * 0.95, seed);
  addModalModes(buf, sr, start, 0.024, [2720, 4920, 7650], [185, 240, 310], [gain * 0.32, gain * 0.22, gain * 0.12], 0.0002);

  // Tick 2 at 46ms (tighter, slightly higher)
  addBrassLatchClick(buf, sr, start + 0.046, gain * 0.78, seed + 13);
  addModalModes(buf, sr, start + 0.046, 0.022, [3120, 5480], [210, 270], [gain * 0.26, gain * 0.16], 0.0002);

  // Mechanical STOP-clack at 90ms (locking the brass hourglass gears!)
  addWoodKnock(buf, sr, start + 0.090, gain * 0.42, 1180, seed + 29);
  addBrassLatchClick(buf, sr, start + 0.090, gain * 0.92, seed + 37);

  // Delicate crystalline frost air shimmer sweeping upward
  addSweptNoise(buf, sr, start + 0.04, Math.max(0.18, dur - 0.06), 3800, 9600, 1.7, gain * 0.24, seed + 53, 8.5, 'bandpass', 0.012);
  addSweptNoise(buf, sr, start + 0.09, Math.max(0.15, dur - 0.11), 5400, 11200, 2.2, gain * 0.18, seed + 71, 9.5, 'bandpass', 0.015);
}

/**
 * Swirling theatrical velvet cape / magician's top-hat smoke whoosh + finale pop.
 */
export function addVelvetWhoosh(buf, sr, start, dur = 0.42, gain = 0.82, seed = 113) {
  const swirlDur = Math.min(dur * 0.82, 0.34);
  const s0 = Math.max(0, Math.floor(start * sr));
  const s1 = Math.min(buf.length, Math.ceil((start + swirlDur) * sr));
  const len = s1 - s0;
  if (len > 0) {
    const bandA = svfSweep(makeNoise(len, seed), sr, 260, 2450, 2.2, 'bandpass');
    const bandB = svfSweep(makeNoise(len, seed + 19), sr, 1750, 520, 1.7, 'bandpass');
    for (let i = 0; i < len; i += 1) {
      const t = i / sr;
      const p = t / swirlDur;
      // Accelerating magic swirl LFO
      const swirlLfo = 0.65 + 0.35 * Math.sin(2 * Math.PI * (9 + 14 * p) * t);
      const env = Math.sin(Math.PI * Math.pow(p, 0.72));
      buf[s0 + i] += (bandA[i] * 0.65 + bandB[i] * 0.35) * gain * 0.62 * env * swirlLfo;
    }
  }
  // Crisp theatrical "TA-DA!" silk snap & cork pop near climax
  addSlapstickSnap(buf, sr, start + swirlDur * 0.82, gain * 0.45, seed + 41);
  addCorkPop(buf, sr, start + swirlDur * 0.86, gain * 0.68, 420, 1280, seed + 59);
}

/**
 * Vintage 1930s horseshoe magnet cast-iron CLACK + cartoon Tesla-coil electric ZAP-BZZT!
 */
export function addTeslaCoilZap(buf, sr, start, dur = 0.34, gain = 0.88, seed = 127) {
  // Heavy horseshoe cast-iron CLACK at t=0
  addWoodKnock(buf, sr, start, gain * 0.55, 620, seed);
  addModalModes(
    buf,
    sr,
    start,
    0.09,
    [340, 860, 1980, 3540, 5120],
    [42, 55, 78, 115, 155],
    [gain * 0.32, gain * 0.36, gain * 0.28, gain * 0.18, gain * 0.10],
    0.0003,
  );

  // Cartoon Tesla-coil electric arc buzz (120Hz AC pulse + jittering stepped spark resonance)
  const zapStart = start + 0.004;
  const zapDur = Math.min(0.24, dur - 0.04);
  const s0 = Math.max(0, Math.floor(zapStart * sr));
  const s1 = Math.min(buf.length, Math.ceil((zapStart + zapDur) * sr));
  const len = s1 - s0;
  if (len > 0) {
    const rng = createRng(seed + 23);
    const raw = new Float64Array(len);
    let carrierPhase = 0;
    let arcFreq = 1150;
    const stepSamples = Math.max(1, Math.floor(sr / 95));
    for (let i = 0; i < len; i += 1) {
      if (i % stepSamples === 0) {
        arcFreq = 720 + rng() * 1650;
      }
      const t = i / sr;
      // 120 Hz vintage AC transformer pulse modulation
      const acGate = 0.45 + 0.55 * Math.pow(Math.abs(Math.sin(Math.PI * 120 * t)), 0.5);
      carrierPhase += (Math.PI * 2 * arcFreq) / sr;
      // Sawtooth-like jagged electric arc
      const saw = ((carrierPhase / (Math.PI * 2)) % 1) * 2 - 1;
      const crackle = (rng() > 0.92 ? (rng() * 2 - 1) * 1.8 : 0);
      raw[i] = (saw * 0.72 + crackle * 0.45) * acGate;
    }
    const zapped = svfSweep(raw, sr, 1850, 4800, 1.5, 'bandpass');
    for (let i = 0; i < len; i += 1) {
      const t = i / sr;
      const atk = Math.min(1, t / 0.002);
      const rel = Math.min(1, Math.max(0, (zapDur - t) / 0.035));
      buf[s0 + i] += Math.tanh(zapped[i] * 1.6) * gain * 0.58 * atk * rel * Math.exp(-t * 6.5);
    }
  }
  // Final bright electric snap
  addSweptNoise(buf, sr, zapStart + 0.055, 0.03, 3200, 7800, 2.0, gain * 0.34, seed + 61, 110, 'bandpass', 0.0003);
}
