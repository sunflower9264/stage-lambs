/**
 * Declarative catalog of all 16 custom 1930s Broadway Vaudeville / Fleischer SFX cues.
 * Every cue conforms to SfxCueSpec:
 *   { file, durationSec, sampleRate, midi?, midiGain?, foley?, foleyGain?, masterPreset, targetPeak }
 * All melodic SFX harmonize in Concert F Major to blend cleanly with the BGM.
 */

import { addBendRamp, noteToMidi } from './midi-writer.mjs';
import {
  addBrassBellPing,
  addBrassLatchClick,
  addCartoonBombBlast,
  addCorkPop,
  addDivingHelmetClang,
  addPocketWatchTickStop,
  addSlapstickSnap,
  addSweptNoise,
  addTeslaCoilZap,
  addVelvetWhoosh,
  addWoodKnock,
} from './foley-dsp.mjs';

const SFX_SR = 44_100;
const SFX_BPM = 120; // 1 beat = 0.500s exact -> beat = seconds * 2
const sec = (s) => s * 2;

function note(ch, startSec, durSec, pitch, vel, bend) {
  const ev = { ch, beat: sec(startSec), dur: sec(durSec), pitch: noteToMidi(pitch), vel };
  if (typeof bend === 'number') ev.bend = bend;
  return ev;
}

export const SFX_CATALOG = [
  // 1. tap.wav (0.060s): Crisp hollow walnut woodblock knock + tiny brass latch click
  {
    file: 'tap.wav',
    durationSec: 0.060,
    sampleRate: SFX_SR,
    midi: {
      bpm: SFX_BPM,
      tpq: 480,
      totalBeats: sec(0.08),
      tailBeats: 0.1,
      channels: [
        { ch: 0, bank: 0, program: 115, volume: 118, pan: 64, reverb: 6, chorus: 0, expression: 127, name: 'Woodblock' },
      ],
      notes: [
        note(0, 0.0, 0.045, 'F5', 112),
      ],
      bends: [],
      ccs: [],
    },
    midiGain: 0.72,
    foley: (buf, sr) => {
      addWoodKnock(buf, sr, 0.0, 0.88, 860, 11);
      addBrassLatchClick(buf, sr, 0.001, 0.42, 23);
    },
    foleyGain: 0.82,
    masterPreset: 'sfxCrispPerc',
    targetPeak: 0.88,
  },

  // 2. correct-pop-1.wav (0.200s, concert F5): Cartoon cork-pop + bright rosewood Xylophone F5 + Jazz rimsnap
  {
    file: 'correct-pop-1.wav',
    durationSec: 0.200,
    sampleRate: SFX_SR,
    midi: {
      bpm: SFX_BPM,
      tpq: 480,
      totalBeats: sec(0.22),
      tailBeats: 0.2,
      channels: [
        { ch: 0, bank: 0, program: 13, volume: 108, pan: 64, reverb: 24, chorus: 0, expression: 124, name: 'Xylophone' },
        { ch: 1, bank: 0, program: 11, volume: 124, pan: 64, reverb: 26, chorus: 0, expression: 127, name: 'Vibraphone' },
        { ch: 9, bank: 128, program: 32, volume: 90, pan: 64, reverb: 16, chorus: 0, expression: 118, name: 'Jazz Kit' },
      ],
      notes: [
        note(0, 0.002, 0.14, 'F5', 108),
        note(0, 0.022, 0.12, 'C6', 84),
        note(1, 0.003, 0.17, 'F5', 122), // warm concert-F5 sustain matching pop-2 & pop-3 loudness
        note(1, 0.016, 0.15, 'C6', 82),
        note(9, 0.0, 0.05, 37, 74),      // crisp rimstick snap
        note(9, 0.008, 0.07, 38, 64),    // light brush/snare body
      ],
      bends: [],
      ccs: [],
    },
    midiGain: 1.15,
    foley: (buf, sr) => {
      addCorkPop(buf, sr, 0.0, 0.72, 360, 1080, 31);
      addWoodKnock(buf, sr, 0.0, 0.20, 920, 33);
    },
    foleyGain: 0.56,
    masterPreset: 'sfxCrispPerc',
    targetPeak: 0.90,
  },

  // 3. correct-pop-2.wav (0.200s, concert F5): Hollow wood/cork-pop + Xylophone/Vibraphone F5 + Pizzicato F5 pluck
  {
    file: 'correct-pop-2.wav',
    durationSec: 0.200,
    sampleRate: SFX_SR,
    midi: {
      bpm: SFX_BPM,
      tpq: 480,
      totalBeats: sec(0.22),
      tailBeats: 0.2,
      channels: [
        { ch: 0, bank: 0, program: 13, volume: 112, pan: 64, reverb: 22, chorus: 0, expression: 125, name: 'Xylophone' },
        { ch: 1, bank: 0, program: 11, volume: 102, pan: 64, reverb: 26, chorus: 0, expression: 120, name: 'Vibraphone' },
        { ch: 2, bank: 0, program: 45, volume: 110, pan: 64, reverb: 18, chorus: 0, expression: 124, name: 'Pizzicato' },
      ],
      notes: [
        note(0, 0.004, 0.14, 'F5', 112),
        note(1, 0.006, 0.16, 'F5', 96),
        note(1, 0.018, 0.13, 'A5', 74),
        note(1, 0.032, 0.12, 'C6', 68),
        note(2, 0.0, 0.13, 'F5', 116),
      ],
      bends: [],
      ccs: [],
    },
    midiGain: 0.94,
    foley: (buf, sr) => {
      addCorkPop(buf, sr, 0.0, 0.90, 390, 1140, 47);
      addWoodKnock(buf, sr, 0.0, 0.42, 820, 49);
    },
    foleyGain: 0.76,
    masterPreset: 'sfxCrispPerc',
    targetPeak: 0.90,
  },

  // 4. correct-pop-3.wav (0.200s, concert F5): Slapstick/cork-pop + Xylophone F5 + staccato Clarinet F5 chirp
  {
    file: 'correct-pop-3.wav',
    durationSec: 0.200,
    sampleRate: SFX_SR,
    midi: {
      bpm: SFX_BPM,
      tpq: 480,
      totalBeats: sec(0.22),
      tailBeats: 0.2,
      channels: [
        { ch: 0, bank: 0, program: 13, volume: 114, pan: 64, reverb: 22, chorus: 0, expression: 126, name: 'Xylophone' },
        { ch: 1, bank: 0, program: 71, volume: 106, pan: 64, reverb: 24, chorus: 0, expression: 122, name: 'Clarinet' },
      ],
      notes: [
        note(0, 0.003, 0.14, 'F5', 114),
        note(0, 0.028, 0.11, 'A5', 78),
        note(1, 0.004, 0.022, 'E5', 92), // jaunty grace chirp
        note(1, 0.024, 0.11, 'F5', 112),
      ],
      bends: [],
      ccs: [],
    },
    midiGain: 0.94,
    foley: (buf, sr) => {
      addCorkPop(buf, sr, 0.0, 0.88, 410, 1210, 61);
      addSlapstickSnap(buf, sr, 0.0, 0.52, 67);
    },
    foleyGain: 0.76,
    masterPreset: 'sfxCrispPerc',
    targetPeak: 0.90,
  },

  // 5. gimmick-crit.wav (0.240s): Showtime Bell & Golden Glint — Vibraphone + Glockenspiel F6/9 + brass bell ping
  {
    file: 'gimmick-crit.wav',
    durationSec: 0.240,
    sampleRate: SFX_SR,
    midi: {
      bpm: SFX_BPM,
      tpq: 480,
      totalBeats: sec(0.26),
      tailBeats: 0.25,
      channels: [
        { ch: 0, bank: 0, program: 9, volume: 96, pan: 64, reverb: 28, chorus: 0, expression: 118, name: 'Glockenspiel' },
        { ch: 1, bank: 0, program: 11, volume: 124, pan: 64, reverb: 28, chorus: 0, expression: 127, name: 'Vibraphone' },
        { ch: 2, bank: 0, program: 13, volume: 104, pan: 64, reverb: 20, chorus: 0, expression: 124, name: 'Xylophone' },
      ],
      notes: [
        // Sparkling F6/9 showtime arpeggio: A5 -> C6 -> D6 -> F6 (warm Vibraphone body so 1.18x playback stays silky)
        note(2, 0.000, 0.09, 'F5', 114),
        note(1, 0.000, 0.18, 'A5', 120),
        note(0, 0.004, 0.15, 'A5', 94),
        note(1, 0.026, 0.17, 'C6', 122),
        note(0, 0.030, 0.15, 'C6', 96),
        note(1, 0.052, 0.16, 'D6', 124),
        note(0, 0.056, 0.14, 'D6', 98),
        note(1, 0.078, 0.15, 'F6', 126),
        note(0, 0.080, 0.14, 'F6', 100),
      ],
      bends: [],
      ccs: [],
    },
    midiGain: 1.06,
    foley: (buf, sr) => {
      addBrassBellPing(buf, sr, 0.0, 0.22, 698.46, 0.62); // Warm F5 vintage brass hotel bell (rich F6/C7 partials!)
      addBrassLatchClick(buf, sr, 0.0, 0.30, 73);
    },
    foleyGain: 0.56,
    masterPreset: 'sfxMagicChime',
    targetPeak: 0.91,
  },

  // 6. shield-crack.wav (0.270s): Heavy Vintage Brass Diving-Helmet "CLANG-KRRACK!"
  {
    file: 'shield-crack.wav',
    durationSec: 0.270,
    sampleRate: SFX_SR,
    midi: {
      bpm: SFX_BPM,
      tpq: 480,
      totalBeats: sec(0.30),
      tailBeats: 0.25,
      channels: [
        { ch: 0, bank: 0, program: 14, volume: 118, pan: 64, reverb: 26, chorus: 0, expression: 127, name: 'Tubular Bells' },
        { ch: 1, bank: 0, program: 47, volume: 122, pan: 64, reverb: 22, chorus: 0, expression: 127, name: 'Timpani' },
        { ch: 9, bank: 128, program: 48, volume: 108, pan: 64, reverb: 22, chorus: 0, expression: 124, name: 'Orchestra Kit' },
      ],
      notes: [
        note(1, 0.000, 0.16, 'F2', 124),
        note(0, 0.002, 0.24, 'D5', 114),
        note(0, 0.008, 0.22, 'F5', 102),
        note(9, 0.000, 0.10, 38, 108), // sharp metal/snare crack
        note(9, 0.018, 0.14, 49, 76),  // metallic ring shimmer
      ],
      bends: [],
      ccs: [],
    },
    midiGain: 0.85,
    foley: (buf, sr) => {
      addDivingHelmetClang(buf, sr, 0.0, 0.26, 0.95, 71);
    },
    foleyGain: 0.98,
    masterPreset: 'sfxImpact',
    targetPeak: 0.91,
  },

  // 7. wrong-wobble.wav (0.220s): Polite comical empty-trapdoor clunk + dry plunger Trombone "bwoop" (D4 -> Bb3)
  {
    file: 'wrong-wobble.wav',
    durationSec: 0.220,
    sampleRate: SFX_SR,
    midi: (() => {
      const bends = [];
      // Smooth plunger droop from D4 down 4 semitones to Bb3 (pitchBendRange = 5)
      addBendRamp(bends, 0, sec(0.018), sec(0.165), 300, -6554, 18, 'easeIn');
      return {
        bpm: SFX_BPM,
        tpq: 480,
        totalBeats: sec(0.24),
        tailBeats: 0.15,
        channels: [
          { ch: 0, bank: 0, program: 57, volume: 118, pan: 64, reverb: 18, chorus: 0, expression: 125, pitchBendRange: 5, name: 'Trombone' },
          { ch: 1, bank: 0, program: 59, volume: 96, pan: 64, reverb: 16, chorus: 0, expression: 120, pitchBendRange: 5, name: 'Muted Trumpet' },
        ],
        notes: [
          note(0, 0.004, 0.175, 'D4', 114),
          note(1, 0.006, 0.155, 'D4', 86),
        ],
        bends: [
          ...bends,
          ...bends.map((b) => ({ ...b, ch: 1 })),
        ],
        ccs: [],
      };
    })(),
    midiGain: 0.98,
    foley: (buf, sr) => {
      // Hollow walnut trapdoor clunk at t=0
      addWoodKnock(buf, sr, 0.0, 0.82, 510, 83);
      addBrassLatchClick(buf, sr, 0.004, 0.25, 85);
    },
    foleyGain: 0.72,
    masterPreset: 'sfxBrassFanfare',
    targetPeak: 0.88,
  },

  // 8. bomb-boom.wav (0.380s): Crimson Cherry-Bomb Ram "KA-BLAM!"
  {
    file: 'bomb-boom.wav',
    durationSec: 0.380,
    sampleRate: SFX_SR,
    midi: (() => {
      const bends = [];
      // Cheeky descending cartoon brass splat (Eb4 -> A3, -6 semitones with range 7)
      addBendRamp(bends, 2, sec(0.035), sec(0.30), 0, -7020, 20, 'easeOut');
      return {
        bpm: SFX_BPM,
        tpq: 480,
        totalBeats: sec(0.40),
        tailBeats: 0.25,
        channels: [
          { ch: 0, bank: 0, program: 47, volume: 124, pan: 64, reverb: 26, chorus: 0, expression: 127, name: 'Timpani' },
          { ch: 1, bank: 0, program: 58, volume: 118, pan: 64, reverb: 22, chorus: 0, expression: 124, name: 'Tuba' },
          { ch: 2, bank: 0, program: 57, volume: 110, pan: 64, reverb: 26, chorus: 0, expression: 122, pitchBendRange: 7, name: 'Trombone' },
          { ch: 9, bank: 128, program: 48, volume: 122, pan: 64, reverb: 28, chorus: 0, expression: 127, name: 'Orchestra Kit' },
        ],
        notes: [
          // KA-BLAM! right after 15ms comic fuse crackle
          note(0, 0.015, 0.22, 'F2', 127),
          note(0, 0.060, 0.20, 'C2', 112),
          note(9, 0.015, 0.24, 36, 127), // orchestral bass drum
          note(9, 0.015, 0.16, 38, 120), // crisp comic snare bang
          note(9, 0.018, 0.28, 49, 108), // theatrical crash snap
          note(2, 0.025, 0.29, 'Eb4', 112), // cheeky descending trombone splat
          note(1, 0.020, 0.14, 'F2', 114),
          note(1, 0.145, 0.18, 'C2', 108), // tuba low boink finish
        ],
        bends,
        ccs: [],
      };
    })(),
    midiGain: 0.90,
    foley: (buf, sr) => {
      addCartoonBombBlast(buf, sr, 0.0, 0.36, 0.96, 89);
    },
    foleyGain: 0.96,
    masterPreset: 'sfxImpact',
    targetPeak: 0.92,
  },

  // 9. monster-attack.wav (0.600s): Broadway Vaudeville "Wah-Wah-Waaah!" (D4 -> Db4 -> C4 -> B3 droop)
  {
    file: 'monster-attack.wav',
    durationSec: 0.600,
    sampleRate: SFX_SR,
    midi: (() => {
      const bends = [];
      // Subtle nasal droop on notes 1-3, then big sad cartoon slide on final B3 -> Ab3!
      addBendRamp(bends, 0, sec(0.06), sec(0.115), 0, -900, 6, 'easeIn');
      bends.push({ ch: 0, beat: sec(0.122), value: 0 });
      addBendRamp(bends, 0, sec(0.185), sec(0.240), 0, -900, 6, 'easeIn');
      bends.push({ ch: 0, beat: sec(0.248), value: 0 });
      addBendRamp(bends, 0, sec(0.310), sec(0.365), 0, -900, 6, 'easeIn');
      bends.push({ ch: 0, beat: sec(0.372), value: 0 });
      // Iconic sad "waaaaah" pitch-bend droop + slight comic wobble on the last note!
      addBendRamp(bends, 0, sec(0.41), sec(0.56), 0, -4800, 18, 'smooth');
      const mtBends = bends.map((b) => ({ ...b, ch: 1 }));
      return {
        bpm: SFX_BPM,
        tpq: 480,
        totalBeats: sec(0.62),
        tailBeats: 0.25,
        channels: [
          { ch: 0, bank: 0, program: 57, volume: 120, pan: 64, reverb: 30, chorus: 0, expression: 127, pitchBendRange: 4, name: 'Trombone' },
          { ch: 1, bank: 0, program: 59, volume: 102, pan: 64, reverb: 30, chorus: 0, expression: 122, pitchBendRange: 4, name: 'Muted Trumpet' },
          { ch: 2, bank: 0, program: 58, volume: 112, pan: 64, reverb: 24, chorus: 0, expression: 124, name: 'Tuba' },
          { ch: 9, bank: 128, program: 40, volume: 92, pan: 64, reverb: 22, chorus: 0, expression: 118, name: 'Brush Kit' },
        ],
        notes: [
          // Wah (D4)
          note(0, 0.004, 0.115, 'D4', 114),
          note(1, 0.004, 0.110, 'D4', 94),
          note(2, 0.004, 0.110, 'D2', 106),
          // Wah (Db4)
          note(0, 0.128, 0.115, 'Db4', 110),
          note(1, 0.128, 0.110, 'Db4', 92),
          note(2, 0.128, 0.110, 'Db2', 102),
          // Wah (C4)
          note(0, 0.252, 0.115, 'C4', 108),
          note(1, 0.252, 0.110, 'C4', 90),
          note(2, 0.252, 0.110, 'C2', 100),
          // Waaaaah! (B3 drooping down)
          note(0, 0.376, 0.200, 'B3', 116),
          note(1, 0.376, 0.195, 'B3', 96),
          note(2, 0.376, 0.200, 'G1', 112),
          // Brush flop accent at start & final drop
          note(9, 0.000, 0.08, 38, 88),
          note(9, 0.376, 0.18, 40, 96),
        ],
        bends: [...bends, ...mtBends],
        ccs: [],
      };
    })(),
    midiGain: 1.0,
    foley: (buf, sr) => {
      // Crisp wooden stage curtain thud at t=0 + soft velvet flop at final beat
      addWoodKnock(buf, sr, 0.0, 0.52, 460, 97);
      addSweptNoise(buf, sr, 0.37, 0.16, 480, 1400, 1.3, 0.26, 99, 14, 'bandpass', 0.004);
    },
    foleyGain: 0.45,
    masterPreset: 'sfxBrassFanfare',
    targetPeak: 0.90,
  },

  // 10. level-up.wav (0.720s): Instant Wave Clear — Roaring 1930s Broadway Big Band Brass Fanfare!
  {
    file: 'level-up.wav',
    durationSec: 0.720,
    sampleRate: SFX_SR,
    midi: (() => {
      const bends = [];
      // Triumphant brass scoop into final F6/9 climax chord!
      addBendRamp(bends, 0, sec(0.255), sec(0.31), -2400, 0, 8, 'easeOut');
      addBendRamp(bends, 1, sec(0.255), sec(0.31), -2000, 0, 8, 'easeOut');
      return {
        bpm: SFX_BPM,
        tpq: 480,
        totalBeats: sec(0.76),
        tailBeats: 0.3,
        channels: [
          { ch: 0, bank: 0, program: 56, volume: 118, pan: 64, reverb: 32, chorus: 0, expression: 127, name: 'Trumpet' },
          { ch: 1, bank: 0, program: 61, volume: 112, pan: 64, reverb: 34, chorus: 0, expression: 125, name: 'Brass Section' },
          { ch: 2, bank: 0, program: 57, volume: 102, pan: 64, reverb: 30, chorus: 0, expression: 122, name: 'Trombone' },
          { ch: 3, bank: 0, program: 13, volume: 108, pan: 64, reverb: 26, chorus: 0, expression: 126, name: 'Xylophone' },
          { ch: 4, bank: 0, program: 71, volume: 96, pan: 64, reverb: 28, chorus: 0, expression: 120, name: 'Clarinet' },
          { ch: 9, bank: 128, program: 32, volume: 112, pan: 64, reverb: 26, chorus: 0, expression: 125, name: 'Jazz Kit' },
        ],
        notes: [
          // Crisp jazz snare pickup roll at t=0
          note(9, 0.000, 0.05, 38, 96),
          note(9, 0.045, 0.05, 38, 104),
          note(9, 0.090, 0.06, 38, 112),
          // Triumphant brass fanfare: C5 -> D5 -> F5 -> blazing F6/9!
          note(0, 0.015, 0.075, 'C5', 112),
          note(1, 0.015, 0.075, 'A4', 96),
          note(0, 0.095, 0.075, 'D5', 116),
          note(1, 0.095, 0.075, 'Bb4', 100),
          note(0, 0.175, 0.078, 'F5', 120),
          note(1, 0.175, 0.078, 'C5', 106),
          // Climax blazing F6/9 Broadway chord at 0.26s!
          note(0, 0.260, 0.42, 'F5', 124),
          note(0, 0.260, 0.42, 'A5', 112),
          note(1, 0.260, 0.42, 'C5', 112),
          note(1, 0.260, 0.42, 'D5', 108),
          note(1, 0.260, 0.42, 'G5', 108),
          note(2, 0.260, 0.42, 'F3', 114),
          note(2, 0.260, 0.42, 'C4', 104),
          note(9, 0.260, 0.14, 36, 116), // kick punch
          note(9, 0.260, 0.44, 49, 110), // shimmering jazz crash!
          // Rapid ascending Xylophone & Clarinet flourish!
          note(3, 0.270, 0.08, 'F5', 104),
          note(3, 0.310, 0.08, 'G5', 106),
          note(3, 0.350, 0.08, 'A5', 110),
          note(3, 0.390, 0.08, 'C6', 114),
          note(3, 0.430, 0.09, 'D6', 116),
          note(3, 0.470, 0.18, 'F6', 122),
          note(4, 0.270, 0.09, 'A5', 96),
          note(4, 0.340, 0.09, 'C6', 100),
          note(4, 0.410, 0.09, 'D6', 104),
          note(4, 0.470, 0.20, 'F6', 108),
        ],
        bends,
        ccs: [],
      };
    })(),
    midiGain: 1.0,
    foley: (buf, sr) => {
      addSlapstickSnap(buf, sr, 0.0, 0.45, 107);
      addBrassBellPing(buf, sr, 0.47, 0.24, 1396.91, 0.34);
    },
    foleyGain: 0.46,
    masterPreset: 'sfxBrassFanfare',
    targetPeak: 0.91,
  },

  // 11. frenzy-start.wav (0.580s): Golden Jazz Trumpet — hot swing bugle lick + brass stab + ride shimmer
  {
    file: 'frenzy-start.wav',
    durationSec: 0.580,
    sampleRate: SFX_SR,
    midi: (() => {
      const bends = [];
      // Sizzling hot jazz trumpet scoop up into soaring C6!
      addBendRamp(bends, 0, sec(0.220), sec(0.285), -3200, 0, 10, 'easeOut');
      // Playful jazz flare vibrato near end
      addBendRamp(bends, 0, sec(0.36), sec(0.41), 0, 520, 6, 'smooth');
      addBendRamp(bends, 0, sec(0.41), sec(0.46), 520, -320, 6, 'smooth');
      addBendRamp(bends, 0, sec(0.46), sec(0.51), -320, 260, 6, 'smooth');
      return {
        bpm: SFX_BPM,
        tpq: 480,
        totalBeats: sec(0.60),
        tailBeats: 0.25,
        channels: [
          { ch: 0, bank: 0, program: 56, volume: 122, pan: 64, reverb: 30, chorus: 0, expression: 127, name: 'Solo Trumpet' },
          { ch: 1, bank: 0, program: 61, volume: 108, pan: 64, reverb: 32, chorus: 0, expression: 124, name: 'Brass Section' },
          { ch: 2, bank: 0, program: 13, volume: 96, pan: 64, reverb: 24, chorus: 0, expression: 122, name: 'Xylophone' },
          { ch: 9, bank: 128, program: 32, volume: 108, pan: 64, reverb: 26, chorus: 0, expression: 124, name: 'Jazz Kit' },
        ],
        notes: [
          // Crisp jazz snare pickup
          note(9, 0.000, 0.05, 38, 102),
          note(9, 0.048, 0.05, 38, 108),
          // Hot jazz bugle call: C5 -> F5 -> A5 -> soaring C6!
          note(0, 0.012, 0.065, 'C5', 114),
          note(0, 0.080, 0.065, 'F5', 118),
          note(0, 0.148, 0.070, 'A5', 122),
          note(0, 0.225, 0.310, 'C6', 126),
          // Punching Brass Section F6/9 stab right on the C6 peak!
          note(1, 0.225, 0.26, 'A4', 108),
          note(1, 0.225, 0.26, 'C5', 110),
          note(1, 0.225, 0.26, 'D5', 106),
          note(1, 0.225, 0.26, 'G5', 106),
          // Golden ride & crash shimmer + xylophone glint
          note(9, 0.225, 0.30, 51, 108),
          note(9, 0.225, 0.32, 49, 92),
          note(2, 0.235, 0.09, 'A5', 102),
          note(2, 0.285, 0.09, 'C6', 108),
          note(2, 0.335, 0.16, 'F6', 114),
        ],
        bends,
        ccs: [],
      };
    })(),
    midiGain: 1.0,
    foley: (buf, sr) => {
      addWoodKnock(buf, sr, 0.0, 0.36, 940, 109);
      addBrassBellPing(buf, sr, 0.225, 0.28, 1396.91, 0.32);
    },
    foleyGain: 0.42,
    masterPreset: 'sfxBrassFanfare',
    targetPeak: 0.91,
  },

  // 12. item-freeze.wav (0.400s): Frosty Brass Hourglass — pocket-watch tick-STOP + Celesta/Glock/Harp F-Lydian cascade
  {
    file: 'item-freeze.wav',
    durationSec: 0.400,
    sampleRate: SFX_SR,
    midi: {
      bpm: SFX_BPM,
      tpq: 480,
      totalBeats: sec(0.42),
      tailBeats: 0.25,
      channels: [
        { ch: 0, bank: 0, program: 8, volume: 118, pan: 64, reverb: 38, chorus: 0, expression: 127, name: 'Celesta' },
        { ch: 1, bank: 0, program: 9, volume: 108, pan: 64, reverb: 36, chorus: 0, expression: 124, name: 'Glockenspiel' },
        { ch: 2, bank: 0, program: 46, volume: 104, pan: 64, reverb: 36, chorus: 0, expression: 122, name: 'Harp' },
      ],
      notes: [
        // Enchanted F-Lydian / Fmaj7#11 crystalline cascade starting with the pocket-watch STOP!
        note(2, 0.048, 0.26, 'F5', 104),
        note(0, 0.075, 0.26, 'A5', 112),
        note(2, 0.095, 0.25, 'C6', 108),
        note(0, 0.118, 0.24, 'E6', 116),
        note(1, 0.138, 0.23, 'G6', 110),
        note(0, 0.162, 0.22, 'B6', 114),
        note(1, 0.188, 0.20, 'C7', 116),
        note(0, 0.190, 0.20, 'F6', 108),
      ],
      bends: [],
      ccs: [],
    },
    midiGain: 1.15,
    foley: (buf, sr) => {
      addPocketWatchTickStop(buf, sr, 0.0, 0.39, 0.72, 101);
    },
    foleyGain: 0.78,
    masterPreset: 'sfxMagicChime',
    targetPeak: 0.89,
  },

  // 13. item-vortex.wav (0.440s): Magician's Black Silk Top Hat — velvet whoosh + Harp/Clarinet chromatic run + "TA-DA!"
  {
    file: 'item-vortex.wav',
    durationSec: 0.440,
    sampleRate: SFX_SR,
    midi: {
      bpm: SFX_BPM,
      tpq: 480,
      totalBeats: sec(0.46),
      tailBeats: 0.25,
      channels: [
        { ch: 0, bank: 0, program: 46, volume: 112, pan: 64, reverb: 34, chorus: 0, expression: 126, name: 'Harp' },
        { ch: 1, bank: 0, program: 71, volume: 108, pan: 64, reverb: 30, chorus: 0, expression: 124, name: 'Clarinet' },
        { ch: 2, bank: 0, program: 11, volume: 108, pan: 64, reverb: 36, chorus: 0, expression: 124, name: 'Vibraphone' },
        { ch: 3, bank: 0, program: 59, volume: 114, pan: 64, reverb: 30, chorus: 0, expression: 126, name: 'Muted Trumpet' },
        { ch: 4, bank: 0, program: 13, volume: 108, pan: 64, reverb: 24, chorus: 0, expression: 124, name: 'Xylophone' },
      ],
      notes: [
        // Whimsical ascending magic chromatic run (0.00 -> 0.28s)
        note(0, 0.000, 0.14, 'C5', 102),
        note(1, 0.018, 0.045, 'C5', 96),
        note(0, 0.032, 0.14, 'D5', 104),
        note(1, 0.052, 0.045, 'D5', 100),
        note(0, 0.066, 0.14, 'E5', 106),
        note(1, 0.086, 0.045, 'F5', 104),
        note(0, 0.102, 0.14, 'G5', 110),
        note(1, 0.122, 0.048, 'G#5', 106),
        note(0, 0.142, 0.15, 'A5', 112),
        note(1, 0.164, 0.050, 'B5', 110),
        note(0, 0.186, 0.16, 'C6', 116),
        note(1, 0.212, 0.060, 'D6', 114),
        // Mystical Vibraphone swirl shimmer
        note(2, 0.120, 0.28, 'A5', 96),
        note(2, 0.160, 0.26, 'Eb6', 92),
        // Crisp theatrical "TA-DA!" accent at 0.29s!
        note(3, 0.288, 0.135, 'F5', 118),
        note(3, 0.288, 0.135, 'A5', 108),
        note(4, 0.288, 0.135, 'F6', 120),
        note(2, 0.288, 0.145, 'C6', 110),
      ],
      bends: [],
      ccs: [],
    },
    midiGain: 0.94,
    foley: (buf, sr) => {
      // Crisp magician wand-tap on top-hat brim right at t=0 for <1ms tactile response!
      addWoodKnock(buf, sr, 0.0, 0.42, 1080, 111);
      addBrassLatchClick(buf, sr, 0.0, 0.36, 112);
      addVelvetWhoosh(buf, sr, 0.0, 0.42, 0.88, 113);
    },
    foleyGain: 0.86,
    masterPreset: 'sfxMagicChime',
    targetPeak: 0.90,
  },

  // 14. item-rainbow.wav (0.360s): Vintage Horseshoe Magnet — Tesla-coil ZAP + iron CLACK + Jazz Vibe/Glock spark chord
  {
    file: 'item-rainbow.wav',
    durationSec: 0.360,
    sampleRate: SFX_SR,
    midi: {
      bpm: SFX_BPM,
      tpq: 480,
      totalBeats: sec(0.38),
      tailBeats: 0.25,
      channels: [
        { ch: 0, bank: 0, program: 11, volume: 122, pan: 64, reverb: 30, chorus: 0, expression: 127, name: 'Vibraphone' },
        { ch: 1, bank: 0, program: 9, volume: 108, pan: 64, reverb: 30, chorus: 0, expression: 124, name: 'Glockenspiel' },
        { ch: 2, bank: 0, program: 13, volume: 108, pan: 64, reverb: 22, chorus: 0, expression: 124, name: 'Xylophone' },
      ],
      notes: [
        // Bright ascending electric jazz spark chord (Fmaj9#11 sparkle)
        note(2, 0.012, 0.11, 'F5', 114),
        note(0, 0.024, 0.26, 'A5', 118),
        note(1, 0.048, 0.25, 'C6', 110),
        note(0, 0.074, 0.24, 'E6', 120),
        note(1, 0.102, 0.23, 'G6', 114),
        note(0, 0.130, 0.21, 'A6', 120),
        note(2, 0.132, 0.16, 'F6', 114),
      ],
      bends: [],
      ccs: [],
    },
    midiGain: 1.08,
    foley: (buf, sr) => {
      addTeslaCoilZap(buf, sr, 0.0, 0.34, 0.88, 127);
    },
    foleyGain: 0.86,
    masterPreset: 'sfxMagicChime',
    targetPeak: 0.91,
  },

  // 15. counter-parry.wav (0.440s): Ornate Gilded Emerald Heart Shield — Broadway Harp gliss + French Horn/Vibe/Celesta Fmaj9 + TING!
  {
    file: 'counter-parry.wav',
    durationSec: 0.440,
    sampleRate: SFX_SR,
    midi: {
      bpm: SFX_BPM,
      tpq: 480,
      totalBeats: sec(0.46),
      tailBeats: 0.25,
      channels: [
        { ch: 0, bank: 0, program: 46, volume: 116, pan: 64, reverb: 36, chorus: 0, expression: 127, name: 'Harp' },
        { ch: 1, bank: 0, program: 60, volume: 114, pan: 64, reverb: 34, chorus: 0, expression: 125, name: 'French Horns' },
        { ch: 2, bank: 0, program: 11, volume: 110, pan: 64, reverb: 36, chorus: 0, expression: 124, name: 'Vibraphone' },
        { ch: 3, bank: 0, program: 8, volume: 110, pan: 64, reverb: 38, chorus: 0, expression: 124, name: 'Celesta' },
      ],
      notes: [
        // Lush rapid ascending Broadway Harp glissando (0.00 -> 0.13s)
        note(0, 0.000, 0.22, 'F4', 106),
        note(0, 0.016, 0.22, 'G4', 108),
        note(0, 0.032, 0.22, 'A4', 110),
        note(0, 0.048, 0.22, 'C5', 112),
        note(0, 0.064, 0.22, 'D5', 114),
        note(0, 0.080, 0.24, 'F5', 116),
        note(0, 0.096, 0.25, 'G5', 118),
        note(0, 0.112, 0.26, 'A5', 120),
        note(0, 0.128, 0.28, 'C6', 122),
        // Noble warm French Horn + Vibraphone + Celesta Fmaj9 sanctuary chord!
        note(1, 0.080, 0.34, 'F4', 110),
        note(1, 0.080, 0.34, 'A4', 108),
        note(1, 0.080, 0.34, 'C5', 110),
        note(2, 0.120, 0.30, 'E5', 110),
        note(2, 0.120, 0.30, 'G5', 112),
        note(3, 0.132, 0.29, 'A5', 114),
        note(3, 0.145, 0.28, 'C6', 116),
        note(3, 0.160, 0.26, 'F6', 118),
      ],
      bends: [],
      ccs: [],
    },
    midiGain: 1.0,
    foley: (buf, sr) => {
      // Bright golden emblem TING! at start + crystalline shimmer at apex
      addBrassBellPing(buf, sr, 0.0, 0.24, 1396.91, 0.44);
      addBrassBellPing(buf, sr, 0.135, 0.28, 2093.0, 0.34); // C7 golden crest ping
    },
    foleyGain: 0.56,
    masterPreset: 'sfxMagicChime',
    targetPeak: 0.90,
  },

  // 16. item-cannon.wav (0.340s): 1930s Vaudeville Confetti Stage Cannon — punchy cork-thump + slapstick pop + F5/A5/C6 brass stinger + sparkle tail
  {
    file: 'item-cannon.wav',
    durationSec: 0.340,
    sampleRate: SFX_SR,
    midi: (() => {
      const bends = [];
      // Quick celebratory brass scoop into the crisp F5+A5+C6 fanfare stinger
      addBendRamp(bends, 0, sec(0.012), sec(0.042), -1400, 0, 6, 'easeOut');
      return {
        bpm: SFX_BPM,
        tpq: 480,
        totalBeats: sec(0.36),
        tailBeats: 0.2,
        channels: [
          { ch: 0, bank: 0, program: 56, volume: 120, pan: 64, reverb: 28, chorus: 0, expression: 127, name: 'Solo Trumpet' },
          { ch: 1, bank: 0, program: 61, volume: 112, pan: 64, reverb: 30, chorus: 0, expression: 124, name: 'Brass Section' },
          { ch: 2, bank: 0, program: 9, volume: 108, pan: 64, reverb: 32, chorus: 0, expression: 124, name: 'Glockenspiel' },
          { ch: 3, bank: 0, program: 13, volume: 104, pan: 64, reverb: 24, chorus: 0, expression: 122, name: 'Xylophone' },
          { ch: 9, bank: 128, program: 32, volume: 108, pan: 64, reverb: 24, chorus: 0, expression: 124, name: 'Jazz Kit' },
        ],
        notes: [
          // Punchy vaudeville cannon thump + crisp rim/snare burst at t=0
          note(9, 0.000, 0.09, 36, 118),
          note(9, 0.000, 0.07, 38, 112),
          note(9, 0.014, 0.24, 49, 86),
          // Crisp Concert F Major brass stinger chord (F5 + A5 + C6)
          note(0, 0.012, 0.21, 'F5', 120),
          note(0, 0.012, 0.21, 'A5', 114),
          note(0, 0.012, 0.21, 'C6', 122),
          note(1, 0.014, 0.20, 'F5', 108),
          note(1, 0.014, 0.20, 'A5', 106),
          note(1, 0.014, 0.20, 'C6', 110),
          // Bright celebratory confetti sparkle tail
          note(3, 0.032, 0.08, 'C6', 104),
          note(2, 0.056, 0.16, 'F6', 112),
          note(3, 0.074, 0.09, 'F6', 108),
          note(2, 0.096, 0.16, 'A6', 114),
          note(2, 0.138, 0.17, 'C7', 118),
        ],
        bends,
        ccs: [],
      };
    })(),
    midiGain: 0.96,
    foley: (buf, sr) => {
      // Punchy cannon cork-thump + slapstick confetti pop at t=0
      addCorkPop(buf, sr, 0.0, 0.94, 240, 980, 137);
      addSlapstickSnap(buf, sr, 0.0, 0.68, 139);
      // Airy confetti flutter burst + bright F6 celebratory bell tail
      addSweptNoise(buf, sr, 0.014, 0.19, 1800, 6800, 1.3, 0.34, 141, 14, 'bandpass', 0.002);
      addBrassBellPing(buf, sr, 0.085, 0.23, 1396.91, 0.36);
    },
    foleyGain: 0.84,
    masterPreset: 'sfxBrassFanfare',
    targetPeak: 0.91,
  },
];
