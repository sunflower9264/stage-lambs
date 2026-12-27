/**
 * 1930s Broadway Vaudeville / Fleischer / Cuphead Big Band Jazz Soundtrack
 * Title: "Curtain Up at the Jazz Box" (Concert F Major, 150 BPM, 16 Bars, A-A'-B-A'')
 * Produces two aligned MidiScoreIR stems:
 *   1) mainScore  — 12-part Broadway pit orchestra (Muted Trumpet, Clarinet, Stride Grand + Honky Tonk,
 *                   Walking Upright Bass, Brass Section, Trombone, Xylophone, Banjo, Jazz Kit, Alto/Tenor Sax)
 *   2) brushScore — subtle velvety 1930s Brush Kit layer blended into the stereo theater bus
 */

import { addBendRamp, noteToMidi, swingBeat } from './midi-writer.mjs';

export const BGM_BPM = 150;
export const BGM_BARS = 16;
export const BGM_BEATS_PER_BAR = 4;
export const BGM_TOTAL_BEATS = BGM_BARS * BGM_BEATS_PER_BAR; // 64 beats = 25.600s exact
export const BGM_TAIL_BEATS = 8; // 2 bars natural decay tail wrapped seamlessly onto bars 1-2
export const BGM_BRUSH_BLEND = 0.18;

// Channel map for the main pit orchestra
const CH = {
  TRUMPET: 0,    // 000-059 Muted Trumpet (lead)
  CLARINET: 1,   // 000-071 Clarinet (counter & B-section star)
  PIANO: 2,      // 000-000 Yamaha Grand Piano (left-hand stride + comp)
  HONKY: 3,      // 000-003 Honky Tonk (vaudeville layer)
  BASS: 4,       // 000-032 Acoustic Upright Bass (walking 4-beat)
  BRASS: 5,      // 000-061 Brass Section (big band stabs & shout chorus)
  TROMBONE: 6,   // 000-057 Trombone (tailgate punches & fills)
  XYLOPHONE: 7,  // 000-013 Xylophone (ragtime sparkle & B-section runs)
  BANJO: 8,      // 000-105 Banjo (crisp 4-beat Dixieland pocket)
  DRUMS: 9,      // 128-032 Jazz Drum Kit
  ALTO_SAX: 10,  // 000-065 Alto Sax (warm reed pads & shout support)
  TENOR_SAX: 11, // 000-066 Tenor Sax (rich tenor reed harmony)
};

// Authoritative harmonic chart: 16 bars, 1 entry per 2 beats (half-bar) except Bar 16 (1 entry per beat).
// Each chord gives: stride bass (root, alt), mid piano voicing, banjo closed voicing, horn voicing.
const CHORDS = {
  F6: {
    strideBass: ['F2', 'C2'],
    pianoMid: ['A3', 'C4', 'D4', 'F4'],
    banjo: ['C4', 'D4', 'F4', 'A4'],
    brass: ['A4', 'C5', 'D5', 'F5'],
    trombone: 'D4',
    reeds: ['D4', 'A4'],
  },
  F7_A: {
    strideBass: ['A2', 'F2'],
    pianoMid: ['A3', 'C4', 'Eb4', 'F4'],
    banjo: ['C4', 'Eb4', 'F4', 'A4'],
    brass: ['A4', 'C5', 'Eb5', 'F5'],
    trombone: 'Eb4',
    reeds: ['Eb4', 'A4'],
  },
  F_C: {
    strideBass: ['C2', 'F2'],
    pianoMid: ['A3', 'C4', 'D4', 'F4'],
    banjo: ['C4', 'F4', 'A4'],
    brass: ['A4', 'C5', 'F5'],
    trombone: 'C4',
    reeds: ['C4', 'A4'],
  },
  D7: {
    strideBass: ['D2', 'A1'],
    pianoMid: ['F#3', 'A3', 'C4', 'D4'],
    banjo: ['C4', 'D4', 'F#4', 'A4'],
    brass: ['F#4', 'A4', 'C5', 'E5'],
    trombone: 'C4',
    reeds: ['C4', 'F#4'],
  },
  Gm7: {
    strideBass: ['G2', 'D2'],
    pianoMid: ['G3', 'Bb3', 'D4', 'F4'],
    banjo: ['Bb3', 'D4', 'F4', 'G4'],
    brass: ['Bb4', 'D5', 'F5', 'A5'],
    trombone: 'D4',
    reeds: ['D4', 'Bb4'],
  },
  C7: {
    strideBass: ['C2', 'G1'],
    pianoMid: ['Bb3', 'C4', 'E4', 'G4'],
    banjo: ['Bb3', 'E4', 'G4', 'C5'],
    brass: ['Bb4', 'D5', 'E5', 'G5'],
    trombone: 'E4',
    reeds: ['E4', 'Bb4'],
  },
  C7sharp5: {
    strideBass: ['C2', 'G1'],
    pianoMid: ['Bb3', 'D4', 'E4', 'G#4'],
    banjo: ['Bb3', 'E4', 'G#4', 'C5'],
    brass: ['Bb4', 'D5', 'E5', 'G#5'],
    trombone: 'E4',
    reeds: ['E4', 'G#4'],
  },
  C7b9: {
    strideBass: ['C2', 'G1'],
    pianoMid: ['Bb3', 'Db4', 'E4', 'G4'],
    banjo: ['Bb3', 'Db4', 'E4', 'G4'],
    brass: ['Bb4', 'Db5', 'E5', 'G5'],
    trombone: 'E4',
    reeds: ['E4', 'Bb4'],
  },
  Bb6: {
    strideBass: ['Bb1', 'F2'],
    pianoMid: ['G3', 'Bb3', 'D4', 'F4'],
    banjo: ['Bb3', 'D4', 'G4', 'Bb4'],
    brass: ['G4', 'Bb4', 'D5', 'F5'],
    trombone: 'D4',
    reeds: ['D4', 'G4'],
  },
  Bdim7: {
    strideBass: ['B1', 'F2'],
    pianoMid: ['Ab3', 'B3', 'D4', 'F4'],
    banjo: ['B3', 'D4', 'F4', 'Ab4'],
    brass: ['Ab4', 'B4', 'D5', 'F5'],
    trombone: 'D4',
    reeds: ['D4', 'Ab4'],
  },
  A7: {
    strideBass: ['A1', 'E2'],
    pianoMid: ['G3', 'A3', 'C#4', 'E4'],
    banjo: ['C#4', 'E4', 'G4', 'A4'],
    brass: ['G4', 'B4', 'C#5', 'E5'],
    trombone: 'C#4',
    reeds: ['C#4', 'G4'],
  },
  Dm7: {
    strideBass: ['D2', 'A1'],
    pianoMid: ['F3', 'A3', 'C4', 'E4'],
    banjo: ['C4', 'D4', 'F4', 'A4'],
    brass: ['F4', 'A4', 'C5', 'E5'],
    trombone: 'C4',
    reeds: ['C4', 'F4'],
  },
  G7: {
    strideBass: ['G1', 'D2'],
    pianoMid: ['F3', 'G3', 'B3', 'D4'],
    banjo: ['B3', 'D4', 'F4', 'G4'],
    brass: ['F4', 'A4', 'B4', 'D5'],
    trombone: 'B3',
    reeds: ['B3', 'F4'],
  },
};

// Per-beat chord lookup (64 beats total)
const BEAT_CHORDS = [
  // Section A (Bars 1-4): | F6 | D7 | Gm7 | C7 C7#5 |
  'F6', 'F6', 'F6', 'F6',
  'D7', 'D7', 'D7', 'D7',
  'Gm7', 'Gm7', 'Gm7', 'Gm7',
  'C7', 'C7', 'C7', 'C7sharp5',
  // Section A' (Bars 5-8): | F6 F7/A | Bb6 Bdim7 | F/C D7 | Gm7 C7b9 |
  'F6', 'F6', 'F7_A', 'F7_A',
  'Bb6', 'Bb6', 'Bdim7', 'Bdim7',
  'F_C', 'F_C', 'D7', 'D7',
  'Gm7', 'Gm7', 'C7b9', 'C7b9',
  // Section B (Bars 9-12): | A7 | Dm7 | G7 | C7 C7#5 |
  'A7', 'A7', 'A7', 'A7',
  'Dm7', 'Dm7', 'Dm7', 'Dm7',
  'G7', 'G7', 'G7', 'G7',
  'C7', 'C7', 'C7sharp5', 'C7sharp5',
  // Section A'' (Bars 13-16): | F6 D7 | Gm7 C7 | Bb6 Bdim7 | F/C D7 Gm7 C7#5 |
  'F6', 'F6', 'D7', 'D7',
  'Gm7', 'Gm7', 'C7', 'C7',
  'Bb6', 'Bb6', 'Bdim7', 'Bdim7',
  'F_C', 'D7', 'Gm7', 'C7sharp5',
];

// Continuous 64-beat walking upright jazz bassline with half-step chromatic approach notes into every chord change
const WALKING_BASS = [
  // Bar 1 (F6) -> Eb2 -> D2
  'F2', 'A2', 'G2', 'Eb2',
  // Bar 2 (D7) -> Ab2 -> G2
  'D2', 'F#2', 'A2', 'Ab2',
  // Bar 3 (Gm7) -> Db2 -> C2
  'G2', 'Bb2', 'D2', 'Db2',
  // Bar 4 (C7 -> C7#5) -> E2 -> F2
  'C2', 'E2', 'G2', 'E2',
  // Bar 5 (F6 -> F7/A) -> A2 -> Bb2
  'F2', 'G2', 'Ab2', 'A2',
  // Bar 6 (Bb6 -> Bdim7) -> B1 -> C2
  'Bb1', 'D2', 'F2', 'B1',
  // Bar 7 (F/C -> D7) -> F#2 -> G2
  'C2', 'A2', 'D2', 'F#2',
  // Bar 8 (Gm7 -> C7b9) -> Bb1 -> A1
  'G2', 'D2', 'C2', 'Bb1',
  // Bar 9 (A7) -> Eb2 -> D2
  'A1', 'C#2', 'E2', 'Eb2',
  // Bar 10 (Dm7) -> Ab2 -> G2
  'D2', 'F2', 'A2', 'Ab2',
  // Bar 11 (G7) -> Db3 -> C3
  'G2', 'B2', 'D3', 'Db3',
  // Bar 12 (C7 -> C7#5) -> E2 -> F2
  'C3', 'G2', 'C2', 'E2',
  // Bar 13 (F6 -> D7) -> F#2 -> G2
  'F2', 'A2', 'D2', 'F#2',
  // Bar 14 (Gm7 -> C7) -> B1 -> Bb1
  'G2', 'Bb2', 'C2', 'B1',
  // Bar 15 (Bb6 -> Bdim7) -> B1 -> C2
  'Bb1', 'D2', 'F2', 'B1',
  // Bar 16 (F/C D7 Gm7 C7#5) -> E2 pickup -> F2
  'C2', 'D2', 'G2', 'C2',
];

function addSwungNote(notes, ch, straightBeat, durBeats, pitch, vel) {
  const b = swingBeat(straightBeat);
  notes.push({ ch, beat: b, dur: Math.max(0.06, durBeats), pitch: noteToMidi(pitch), vel });
}

function addRawNote(notes, ch, beat, durBeats, pitch, vel) {
  notes.push({ ch, beat, dur: Math.max(0.06, durBeats), pitch: noteToMidi(pitch), vel });
}

function addScoop(bends, ch, straightBeat, depth = -2600, span = 0.13) {
  const b = swingBeat(straightBeat);
  addBendRamp(bends, ch, Math.max(0, b - 0.01), b + span, depth, 0, 8, 'easeOut');
}

function addFall(bends, ch, straightBeat, durBeats, depth = -3400) {
  const b = swingBeat(straightBeat);
  addBendRamp(bends, ch, b + durBeats * 0.45, b + durBeats, 0, depth, 8, 'easeIn');
  bends.push({ ch, beat: b + durBeats + 0.02, value: 0 });
}

/**
 * Build the complete 16-bar 1930s Broadway Big Band Jazz MidiScoreIR + Brush Layer.
 */
export function buildJazzBgmScores() {
  const notes = [];
  const bends = [];

  // ---------------------------------------------------------------------------
  // 1. WALKING ACOUSTIC UPRIGHT BASS (ch 4)
  // ---------------------------------------------------------------------------
  for (let beat = 0; beat < BGM_TOTAL_BEATS; beat += 1) {
    const bar = Math.floor(beat / 4);
    const inBar = beat % 4;
    const isSectionHit = inBar === 0 && (bar === 0 || bar === 4 || bar === 8 || bar === 12);
    const baseVel = isSectionHit ? 106 : inBar === 0 ? 100 : inBar === 2 ? 96 : 88;
    addRawNote(notes, CH.BASS, beat, 0.86, WALKING_BASS[beat], baseVel);

    // Subtle swung ghost pluck anticipations before key phrase turns (bars 4, 8, 12, 16)
    if (inBar === 3 && (bar === 3 || bar === 7 || bar === 11)) {
      addRawNote(notes, CH.BASS, beat + 0.66, 0.24, WALKING_BASS[(beat + 1) % 64], 70);
    }
  }
  // Signature swung E2 pickup at bar 16 beat 3.66 launching straight into bar 1 F2!
  addRawNote(notes, CH.BASS, 63.66, 0.24, 'E2', 90);

  // ---------------------------------------------------------------------------
  // 2. STRIDE PIANO (Yamaha Grand ch 2 + Honky Tonk shimmer ch 3)
  // ---------------------------------------------------------------------------
  for (let bar = 0; bar < BGM_BARS; bar += 1) {
    const barBeat = bar * 4;
    const inBridge = bar >= 8 && bar <= 11;
    const inFinale = bar >= 12;

    if (bar === 15) {
      // Bar 16 turnaround: crisp 1-beat Broadway chord punches on beats 0, 1, 2, 2.66
      const hits = [
        { b: 0, dur: 0.45, chord: 'F_C', vel: 94 },
        { b: 1, dur: 0.45, chord: 'D7', vel: 92 },
        { b: 2, dur: 0.42, chord: 'Gm7', vel: 94 },
        { b: 2.66, dur: 0.55, chord: 'C7sharp5', vel: 102 },
      ];
      for (const h of hits) {
        const c = CHORDS[h.chord];
        addRawNote(notes, CH.PIANO, barBeat + h.b, h.dur, c.strideBass[0], h.vel - 4);
        for (const p of c.pianoMid) {
          addRawNote(notes, CH.PIANO, barBeat + h.b, h.dur, p, h.vel);
          addRawNote(notes, CH.HONKY, barBeat + h.b, h.dur * 0.85, p, Math.round(h.vel * 0.85));
        }
      }
      continue;
    }

    for (let step = 0; step < 4; step += 1) {
      const b = barBeat + step;
      const chord = CHORDS[BEAT_CHORDS[b]];
      const accentBoost = inFinale ? 6 : inBridge ? -4 : 0;

      if (step === 0 || step === 2) {
        // Left-hand stride low bass + octave fifth
        const bassNote = step === 0 ? chord.strideBass[0] : chord.strideBass[1];
        const bassMidi = noteToMidi(bassNote);
        addRawNote(notes, CH.PIANO, b, 0.44, bassMidi, 88 + accentBoost);
        addRawNote(notes, CH.PIANO, b, 0.40, bassMidi + 12, 72 + accentBoost);
        addRawNote(notes, CH.HONKY, b, 0.36, bassMidi + 12, 62 + accentBoost);
      } else {
        // Left-hand mid-register juicy jazz chord chop on beats 2 & 4
        const vel = (step === 1 ? 82 : 78) + accentBoost;
        for (const p of chord.pianoMid) {
          addRawNote(notes, CH.PIANO, b, 0.36, p, vel);
          addRawNote(notes, CH.HONKY, b, 0.32, p, Math.round(vel * 0.84));
        }
      }

      // Syncopated right-hand swung comping anticipation on off-beat 2.66 or 4.66
      if ((step === 1 && bar % 2 === 0) || (step === 3 && bar % 2 === 1 && bar !== 14)) {
        const compVel = 70 + accentBoost;
        for (const p of chord.pianoMid.slice(1)) {
          addRawNote(notes, CH.PIANO, b + 0.66, 0.24, noteToMidi(p) + 12, compVel);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 3. DIXIELAND ACOUSTIC BANJO (ch 8) — light crisp 4-beat "chunk-chunk-chunk-chunk"
  // ---------------------------------------------------------------------------
  for (let beat = 0; beat < BGM_TOTAL_BEATS; beat += 1) {
    if (beat >= 63) continue; // leave beat 63.66 drum/bass turnaround open
    const inBar = beat % 4;
    const chord = CHORDS[BEAT_CHORDS[beat]];
    const vel = inBar === 1 || inBar === 3 ? 78 : 66;
    // Slight upward strum spread (4ms = 0.01 beat per string) for authentic acoustic strum!
    chord.banjo.forEach((p, idx) => {
      addRawNote(notes, CH.BANJO, beat + idx * 0.012, 0.22, p, vel - idx * 2);
    });
  }

  // ---------------------------------------------------------------------------
  // 4. LEAD MUTED TRUMPET (ch 0) — Memorable, hummable 1930s swing hook
  // ---------------------------------------------------------------------------
  const trumpetPhrase = [
    // --- Section A (Bars 1-4): "Curtain Up! The Sheep Troupe Strut" ---
    // Bar 1 (F6)
    { b: 0.0, dur: 0.42, p: 'C5', v: 88 },
    { b: 0.5, dur: 0.34, p: 'F5', v: 98, scoop: -2400 },
    { b: 1.0, dur: 0.36, p: 'A5', v: 96 },
    { b: 1.5, dur: 0.82, p: 'G5', v: 100 },
    { b: 2.5, dur: 0.32, p: 'F5', v: 92 },
    { b: 3.0, dur: 0.44, p: 'D5', v: 94 },
    // Bar 2 (D7) — cheeky peak then leaves space for Clarinet answer!
    { b: 4.0, dur: 0.36, p: 'D5', v: 90, scoop: -2200 },
    { b: 4.5, dur: 0.34, p: 'F#5', v: 98 },
    { b: 5.0, dur: 0.38, p: 'A5', v: 102 },
    { b: 5.5, dur: 0.88, p: 'C6', v: 104, scoop: -2600 },
    { b: 6.5, dur: 0.34, p: 'A5', v: 88, fall: -2400 },
    // Bar 3 (Gm7)
    { b: 8.0, dur: 0.40, p: 'Bb5', v: 98 },
    { b: 8.5, dur: 0.34, p: 'A5', v: 92 },
    { b: 9.0, dur: 0.78, p: 'G5', v: 96 },
    { b: 10.0, dur: 0.36, p: 'D5', v: 88 },
    { b: 10.5, dur: 0.34, p: 'F5', v: 94 },
    { b: 11.0, dur: 0.52, p: 'G5', v: 96 },
    // Bar 4 (C7 -> C7#5) — theatrical wink, beats 14-16 handed to Clarinet + Xylophone pickup
    { b: 12.0, dur: 0.42, p: 'A5', v: 100, scoop: -2200 },
    { b: 12.5, dur: 0.34, p: 'G5', v: 94 },
    { b: 13.0, dur: 0.52, p: 'E5', v: 96 },
    { b: 13.5, dur: 0.48, p: 'C5', v: 88, fall: -2600 },

    // --- Section A' (Bars 5-8): "Top Hat Showstopper" ---
    // Bar 5 (F6 -> F7/A)
    { b: 16.0, dur: 0.40, p: 'C5', v: 92 },
    { b: 16.5, dur: 0.34, p: 'F5', v: 100, scoop: -2400 },
    { b: 17.0, dur: 0.36, p: 'A5', v: 102 },
    { b: 17.5, dur: 0.76, p: 'C6', v: 105 },
    { b: 18.5, dur: 0.34, p: 'A5', v: 96 },
    { b: 19.0, dur: 0.46, p: 'F5', v: 94 },
    // Bar 6 (Bb6 -> Bdim7) — iconic Broadway showstopper climb!
    { b: 20.0, dur: 0.42, p: 'G5', v: 96 },
    { b: 20.5, dur: 0.34, p: 'Bb5', v: 102 },
    { b: 21.0, dur: 0.42, p: 'D6', v: 106, scoop: -2800 },
    { b: 21.5, dur: 0.78, p: 'B5', v: 102 },
    { b: 22.5, dur: 0.34, p: 'Ab5', v: 94 },
    { b: 23.0, dur: 0.52, p: 'F5', v: 92 },
    // Bar 7 (F/C -> D7)
    { b: 24.0, dur: 0.44, p: 'A5', v: 100 },
    { b: 24.5, dur: 0.34, p: 'G5', v: 94 },
    { b: 25.0, dur: 0.50, p: 'F5', v: 96 },
    { b: 26.0, dur: 0.38, p: 'F#5', v: 98, scoop: -2000 },
    { b: 26.5, dur: 0.36, p: 'A5', v: 102 },
    { b: 27.0, dur: 0.52, p: 'C6', v: 104 },
    // Bar 8 (Gm7 -> C7b9) — sassy Broadway cadence into Bridge!
    { b: 28.0, dur: 0.38, p: 'Bb5', v: 100 },
    { b: 28.5, dur: 0.34, p: 'G5', v: 94 },
    { b: 29.0, dur: 0.48, p: 'D5', v: 92 },
    { b: 30.0, dur: 0.44, p: 'E5', v: 96 },
    { b: 30.5, dur: 0.65, p: 'G5', v: 98, fall: -2600 },

    // --- Section B (Bars 9-12): Muted Trumpet steps back until Bar 12 triumphant re-entry ---
    { b: 44.0, dur: 0.34, p: 'G5', v: 92 },
    { b: 44.5, dur: 0.34, p: 'A5', v: 96 },
    { b: 45.0, dur: 0.36, p: 'Bb5', v: 100 },
    { b: 45.5, dur: 0.40, p: 'B5', v: 102 },
    { b: 46.0, dur: 0.42, p: 'C6', v: 106, scoop: -2400 },
    { b: 46.5, dur: 0.44, p: 'G#5', v: 100 },
    { b: 47.0, dur: 0.48, p: 'E5', v: 96 },
    { b: 47.5, dur: 0.32, p: 'C5', v: 92 },

    // --- Section A'' (Bars 13-16): "Grand Broadway Finale & Swinging Turnaround" ---
    // Bar 13 (F6 -> D7)
    { b: 48.0, dur: 0.40, p: 'F5', v: 102, scoop: -2400 },
    { b: 48.5, dur: 0.34, p: 'A5', v: 104 },
    { b: 49.0, dur: 0.56, p: 'C6', v: 106 },
    { b: 50.0, dur: 0.38, p: 'A5', v: 100 },
    { b: 50.5, dur: 0.34, p: 'F#5', v: 98 },
    { b: 51.0, dur: 0.50, p: 'C6', v: 104 },
    // Bar 14 (Gm7 -> C7)
    { b: 52.0, dur: 0.38, p: 'Bb5', v: 102 },
    { b: 52.5, dur: 0.34, p: 'A5', v: 96 },
    { b: 53.0, dur: 0.52, p: 'G5', v: 98 },
    { b: 54.0, dur: 0.38, p: 'E5', v: 96 },
    { b: 54.5, dur: 0.34, p: 'G5', v: 100 },
    { b: 55.0, dur: 0.54, p: 'Bb5', v: 104 },
    // Bar 15 (Bb6 -> Bdim7) — soaring peak!
    { b: 56.0, dur: 0.42, p: 'D6', v: 108, scoop: -2800 },
    { b: 56.5, dur: 0.34, p: 'C6', v: 102 },
    { b: 57.0, dur: 0.48, p: 'Bb5', v: 100 },
    { b: 58.0, dur: 0.40, p: 'B5', v: 104 },
    { b: 58.5, dur: 0.34, p: 'D6', v: 108 },
    { b: 59.0, dur: 0.52, p: 'F6', v: 108, fall: -2400 },
    // Bar 16 (F/C D7 Gm7 C7#5) — tight Broadway brass turnaround stabs!
    { b: 60.0, dur: 0.36, p: 'C6', v: 104 },
    { b: 61.0, dur: 0.36, p: 'C6', v: 102 },
    { b: 62.0, dur: 0.32, p: 'Bb5', v: 102 },
    { b: 62.5, dur: 0.48, p: 'G#5', v: 106, fall: -3000 },
  ];

  for (const n of trumpetPhrase) {
    addSwungNote(notes, CH.TRUMPET, n.b, n.dur, n.p, n.v);
    if (n.scoop) addScoop(bends, CH.TRUMPET, n.b, n.scoop);
    if (n.fall) addFall(bends, CH.TRUMPET, n.b, n.dur, n.fall);
  }

  // ---------------------------------------------------------------------------
  // 5. CLARINET (ch 1) — Nimble counter-melody in A/A', spotlight star in B, soaring harmony in A''
  // ---------------------------------------------------------------------------
  const clarinetLines = [
    // A: Bar 2 nimble staccato answer in beats 6.5-8.0
    { b: 6.5, dur: 0.22, p: 'D6', v: 86 },
    { b: 7.0, dur: 0.22, p: 'C6', v: 88 },
    { b: 7.25, dur: 0.20, p: 'B5', v: 84 },
    { b: 7.5, dur: 0.22, p: 'Bb5', v: 88 },
    { b: 7.75, dur: 0.20, p: 'A5', v: 86 },
    // A: Bar 4 cheeky ascending pickup into Bar 5
    { b: 14.0, dur: 0.24, p: 'C5', v: 84 },
    { b: 14.5, dur: 0.24, p: 'D5', v: 86 },
    { b: 15.0, dur: 0.24, p: 'E5', v: 90 },
    { b: 15.25, dur: 0.20, p: 'G5', v: 92 },
    { b: 15.5, dur: 0.24, p: 'A5', v: 94 },
    { b: 15.75, dur: 0.20, p: 'Bb5', v: 96 },

    // A': Playful harmonizing fills in bars 5-8
    { b: 19.0, dur: 0.22, p: 'C6', v: 84 },
    { b: 19.5, dur: 0.24, p: 'Eb6', v: 90 },
    { b: 23.0, dur: 0.22, p: 'B5', v: 86 },
    { b: 23.5, dur: 0.24, p: 'D6', v: 92 },
    { b: 27.0, dur: 0.22, p: 'F#5', v: 86 },
    { b: 27.5, dur: 0.24, p: 'A5', v: 90 },
    { b: 31.0, dur: 0.22, p: 'G5', v: 88 },
    { b: 31.25, dur: 0.20, p: 'Ab5', v: 90 },
    { b: 31.5, dur: 0.24, p: 'Bb5', v: 92 },

    // B (Bars 9-12): "The Magic Box Bridge" — whimsical 1930s Fleischer cartoon clarinet solo!
    // Bar 9 (A7) — slinky chromatic jazz weave
    { b: 32.0, dur: 0.34, p: 'A5', v: 96 },
    { b: 32.5, dur: 0.28, p: 'G5', v: 90 },
    { b: 33.0, dur: 0.34, p: 'E5', v: 92 },
    { b: 33.5, dur: 0.28, p: 'C#5', v: 90 },
    { b: 34.0, dur: 0.28, p: 'E5', v: 94 },
    { b: 34.5, dur: 0.28, p: 'G5', v: 98 },
    { b: 35.0, dur: 0.36, p: 'Bb5', v: 100 },
    { b: 35.5, dur: 0.28, p: 'G5', v: 92 },
    // Bar 10 (Dm7) — playful dancing bounce
    { b: 36.0, dur: 0.42, p: 'F5', v: 96 },
    { b: 36.5, dur: 0.28, p: 'A5', v: 94 },
    { b: 37.0, dur: 0.36, p: 'C6', v: 100 },
    { b: 37.5, dur: 0.56, p: 'D6', v: 102 },
    { b: 38.5, dur: 0.24, p: 'C6', v: 94 },
    { b: 39.0, dur: 0.24, p: 'A5', v: 90 },
    { b: 39.5, dur: 0.24, p: 'F5', v: 88 },
    // Bar 11 (G7) — cheeky Broadway chromatic climb
    { b: 40.0, dur: 0.34, p: 'G5', v: 96 },
    { b: 40.5, dur: 0.28, p: 'B5', v: 98 },
    { b: 41.0, dur: 0.34, p: 'D6', v: 102 },
    { b: 41.5, dur: 0.32, p: 'F6', v: 104 },
    { b: 42.0, dur: 0.26, p: 'E6', v: 98 },
    { b: 42.5, dur: 0.26, p: 'D6', v: 96 },
    { b: 43.0, dur: 0.26, p: 'B5', v: 94 },
    { b: 43.5, dur: 0.26, p: 'A5', v: 92 },
    // Bar 12 (C7 -> C7#5) — exuberant cascade locking with Trumpet re-entry!
    { b: 44.0, dur: 0.32, p: 'Bb5', v: 96 },
    { b: 44.5, dur: 0.32, p: 'C6', v: 98 },
    { b: 45.0, dur: 0.34, p: 'D6', v: 100 },
    { b: 45.5, dur: 0.36, p: 'Eb6', v: 102 },
    { b: 46.0, dur: 0.42, p: 'E6', v: 104 },
    { b: 46.5, dur: 0.42, p: 'C6', v: 98 },
    { b: 47.0, dur: 0.40, p: 'Bb5', v: 94 },

    // A'' (Bars 13-16): Soaring 3rd/6th counter-harmony over Trumpet!
    { b: 48.0, dur: 0.38, p: 'A5', v: 92 },
    { b: 48.5, dur: 0.32, p: 'C6', v: 96 },
    { b: 49.0, dur: 0.54, p: 'F6', v: 100 },
    { b: 50.0, dur: 0.36, p: 'C6', v: 94 },
    { b: 50.5, dur: 0.32, p: 'A5', v: 92 },
    { b: 51.0, dur: 0.48, p: 'D6', v: 98 },
    { b: 52.0, dur: 0.36, p: 'D6', v: 96 },
    { b: 52.5, dur: 0.32, p: 'C6', v: 92 },
    { b: 53.0, dur: 0.50, p: 'Bb5', v: 94 },
    { b: 54.0, dur: 0.36, p: 'G5', v: 92 },
    { b: 54.5, dur: 0.32, p: 'Bb5', v: 96 },
    { b: 55.0, dur: 0.50, p: 'E6', v: 100 },
    { b: 56.0, dur: 0.40, p: 'F6', v: 102 },
    { b: 56.5, dur: 0.32, p: 'E6', v: 96 },
    { b: 57.0, dur: 0.44, p: 'D6', v: 96 },
    { b: 58.0, dur: 0.38, p: 'D6', v: 100 },
    { b: 58.5, dur: 0.32, p: 'F6', v: 104 },
    { b: 59.0, dur: 0.48, p: 'Ab6', v: 102 },
    // Bar 16 turnaround punches
    { b: 60.0, dur: 0.34, p: 'F6', v: 100 },
    { b: 61.0, dur: 0.34, p: 'E6', v: 98 },
    { b: 62.0, dur: 0.30, p: 'D6', v: 98 },
    { b: 62.5, dur: 0.44, p: 'E6', v: 102 },
  ];

  for (const n of clarinetLines) {
    addSwungNote(notes, CH.CLARINET, n.b, n.dur, n.p, n.v);
  }

  // ---------------------------------------------------------------------------
  // 6. XYLOPHONE (ch 7) — Playful ragtime sparkle fills & whimsical B-section cartoon runs
  // ---------------------------------------------------------------------------
  const xyloFills = [
    // A: sparkle fills in bars 1, 2, 4
    { b: 3.5, dur: 0.16, p: 'A5', v: 82 },
    { b: 3.75, dur: 0.16, p: 'C6', v: 86 },
    { b: 7.0, dur: 0.15, p: 'F#6', v: 84 },
    { b: 7.25, dur: 0.15, p: 'E6', v: 82 },
    { b: 7.5, dur: 0.15, p: 'D6', v: 84 },
    { b: 7.75, dur: 0.15, p: 'C6', v: 86 },
    { b: 14.5, dur: 0.15, p: 'G5', v: 84 },
    { b: 15.0, dur: 0.15, p: 'A5', v: 88 },
    { b: 15.25, dur: 0.15, p: 'Bb5', v: 90 },
    { b: 15.5, dur: 0.15, p: 'C6', v: 94 },
    { b: 15.75, dur: 0.15, p: 'E6', v: 96 },

    // A': gleaming top-hat accents
    { b: 21.0, dur: 0.16, p: 'D6', v: 92 },
    { b: 21.5, dur: 0.16, p: 'F6', v: 94 },
    { b: 23.0, dur: 0.16, p: 'D6', v: 90 },
    { b: 23.5, dur: 0.16, p: 'F6', v: 92 },
    { b: 30.5, dur: 0.15, p: 'E6', v: 88 },
    { b: 31.0, dur: 0.15, p: 'Db6', v: 90 },
    { b: 31.5, dur: 0.15, p: 'Bb5', v: 92 },

    // B (Bars 9-12): Co-starring cartoon xylophone sparkle runs & arpeggios!
    // Bar 9 (A7) rapid glinting chromatic turn
    { b: 33.5, dur: 0.15, p: 'A5', v: 88 },
    { b: 34.0, dur: 0.15, p: 'B5', v: 90 },
    { b: 34.25, dur: 0.15, p: 'C#6', v: 92 },
    { b: 34.5, dur: 0.15, p: 'E6', v: 96 },
    { b: 35.0, dur: 0.15, p: 'G6', v: 98 },
    { b: 35.5, dur: 0.15, p: 'E6', v: 92 },
    // Bar 10 (Dm7) dancing ragtime cascade
    { b: 36.0, dur: 0.16, p: 'F6', v: 96 },
    { b: 36.5, dur: 0.16, p: 'D6', v: 90 },
    { b: 37.0, dur: 0.16, p: 'A5', v: 88 },
    { b: 38.0, dur: 0.15, p: 'D6', v: 92 },
    { b: 38.5, dur: 0.15, p: 'E6', v: 94 },
    { b: 39.0, dur: 0.15, p: 'F6', v: 98 },
    { b: 39.5, dur: 0.15, p: 'A6', v: 100 },
    // Bar 11 (G7) tumbling playful cartoon descent
    { b: 40.5, dur: 0.15, p: 'G6', v: 96 },
    { b: 41.0, dur: 0.15, p: 'F6', v: 94 },
    { b: 41.5, dur: 0.15, p: 'D6', v: 92 },
    { b: 42.0, dur: 0.15, p: 'B5', v: 90 },
    { b: 42.5, dur: 0.15, p: 'D6', v: 92 },
    { b: 43.0, dur: 0.15, p: 'F6', v: 96 },
    { b: 43.5, dur: 0.15, p: 'G6', v: 98 },
    // Bar 12 (C7#5) dramatic upward sparkle launch into Finale!
    { b: 46.0, dur: 0.15, p: 'C6', v: 94 },
    { b: 46.25, dur: 0.15, p: 'D6', v: 96 },
    { b: 46.5, dur: 0.15, p: 'E6', v: 98 },
    { b: 46.75, dur: 0.15, p: 'G#6', v: 100 },
    { b: 47.0, dur: 0.15, p: 'Bb6', v: 102 },
    { b: 47.5, dur: 0.18, p: 'C7', v: 104 },

    // A'' Bar 15 dazzling Broadway gliss-arpeggio into turnaround!
    { b: 56.0, dur: 0.15, p: 'Bb5', v: 92 },
    { b: 56.5, dur: 0.15, p: 'D6', v: 94 },
    { b: 57.0, dur: 0.15, p: 'F6', v: 96 },
    { b: 57.5, dur: 0.15, p: 'G6', v: 98 },
    { b: 58.0, dur: 0.15, p: 'Ab6', v: 100 },
    { b: 58.5, dur: 0.15, p: 'B6', v: 102 },
    { b: 59.0, dur: 0.18, p: 'D7', v: 104 },
    // Bar 16 turnaround sparkle
    { b: 60.0, dur: 0.16, p: 'C7', v: 100 },
    { b: 61.0, dur: 0.16, p: 'A6', v: 98 },
    { b: 62.0, dur: 0.16, p: 'G6', v: 98 },
    { b: 62.5, dur: 0.20, p: 'E6', v: 102 },
  ];

  for (const n of xyloFills) {
    addSwungNote(notes, CH.XYLOPHONE, n.b, n.dur, n.p, n.v);
  }

  // ---------------------------------------------------------------------------
  // 7. BRASS SECTION (ch 5) + TROMBONE (ch 6) — Punchy "ba-DAP!" riffs in A' & roaring shout chorus in A''
  // ---------------------------------------------------------------------------
  const addBrassPunch = (straightBeat, dur, chordKey, vel) => {
    const c = CHORDS[chordKey];
    for (const p of c.brass) {
      addSwungNote(notes, CH.BRASS, straightBeat, dur, p, vel);
    }
    addSwungNote(notes, CH.TROMBONE, straightBeat, dur + 0.06, c.trombone, vel + 4);
  };

  // A' (Bars 5-8): classic Big Band syncopated background riffs ("ba-DAP!")
  addBrassPunch(17.5, 0.24, 'F6', 86);
  addBrassPunch(18.0, 0.36, 'F7_A', 94);
  addBrassPunch(21.5, 0.24, 'Bb6', 88);
  addBrassPunch(22.0, 0.42, 'Bdim7', 96);
  addBrassPunch(25.5, 0.22, 'F_C', 86);
  addBrassPunch(26.0, 0.38, 'D7', 94);
  addBrassPunch(29.5, 0.24, 'Gm7', 88);
  addBrassPunch(30.5, 0.46, 'C7b9', 96);

  // B (Bar 12 beat 2-3): brass swell announcing the Grand Finale!
  addBrassPunch(46.0, 0.42, 'C7sharp5', 86);
  addBrassPunch(47.0, 0.32, 'C7sharp5', 94);
  addBrassPunch(47.5, 0.26, 'C7sharp5', 98);

  // A'' (Bars 13-16): Full Broadway Pit Orchestra Shout Chorus!
  addBrassPunch(48.0, 0.38, 'F6', 98);
  addBrassPunch(49.5, 0.28, 'F6', 92);
  addBrassPunch(50.5, 0.42, 'D7', 98);
  addBrassPunch(52.0, 0.38, 'Gm7', 96);
  addBrassPunch(53.5, 0.26, 'Gm7', 92);
  addBrassPunch(54.5, 0.44, 'C7', 98);
  addBrassPunch(56.0, 0.40, 'Bb6', 100);
  addBrassPunch(57.5, 0.28, 'Bb6', 94);
  addBrassPunch(58.0, 0.36, 'Bdim7', 100);
  addBrassPunch(59.0, 0.44, 'Bdim7', 104);
  // Bar 16 turnaround hits: beats 0, 1, 2, 2.5(swung)
  addBrassPunch(60.0, 0.34, 'F_C', 102);
  addBrassPunch(61.0, 0.34, 'D7', 100);
  addBrassPunch(62.0, 0.30, 'Gm7', 102);
  addBrassPunch(62.5, 0.48, 'C7sharp5', 106);

  // ---------------------------------------------------------------------------
  // 8. ALTO SAX (ch 10) + TENOR SAX (ch 11) — Warm swinging reed pads in B bridge & A'' shout chorus
  // ---------------------------------------------------------------------------
  const addReedPad = (straightBeat, dur, chordKey, vel) => {
    const [tenorNote, altoNote] = CHORDS[chordKey].reeds;
    addSwungNote(notes, CH.TENOR_SAX, straightBeat, dur, tenorNote, vel);
    addSwungNote(notes, CH.ALTO_SAX, straightBeat, dur, altoNote, vel + 2);
  };

  // B Bridge (Bars 9-12): velvety swung reed swells
  for (const [barBeat, chordKey] of [[32, 'A7'], [36, 'Dm7'], [40, 'G7'], [44, 'C7']]) {
    addReedPad(barBeat + 0.0, 1.45, chordKey, 80);
    addReedPad(barBeat + 2.0, 0.55, chordKey, 76);
    addReedPad(barBeat + 2.5, 1.10, barBeat === 44 ? 'C7sharp5' : chordKey, 84);
  }

  // A'' Shout Chorus (Bars 13-16): lush full-section sax backing
  addReedPad(48.0, 1.4, 'F6', 86);
  addReedPad(50.0, 1.4, 'D7', 86);
  addReedPad(52.0, 1.4, 'Gm7', 86);
  addReedPad(54.0, 1.4, 'C7', 88);
  addReedPad(56.0, 1.4, 'Bb6', 90);
  addReedPad(58.0, 1.4, 'Bdim7', 92);
  addReedPad(60.0, 0.42, 'F_C', 94);
  addReedPad(61.0, 0.42, 'D7', 92);
  addReedPad(62.0, 0.36, 'Gm7', 94);
  addReedPad(62.5, 0.52, 'C7sharp5', 96);

  // ---------------------------------------------------------------------------
  // 9. JAZZ DRUM KIT (ch 9, bank 128 prog 32) — Authentic swung ride, 2&4 hi-hat, feathered kick & fills
  // ---------------------------------------------------------------------------
  const KICK = 36;
  const RIM = 37;
  const SNARE = 38;
  const TOM_LOW = 41;
  const HAT_PEDAL = 44;
  const TOM_MID = 45;
  const TOM_HIGH = 48;
  const CRASH = 49;
  const RIDE = 51;

  for (let bar = 0; bar < BGM_BARS; bar += 1) {
    const barBeat = bar * 4;
    const inBridge = bar >= 8 && bar <= 11;
    const inFinale = bar >= 12;

    // Subtle theatrical crash on section downbeats (bars 1, 9, 13)
    if (bar === 0 || bar === 8 || bar === 12) {
      addRawNote(notes, CH.DRUMS, barBeat, 0.5, CRASH, bar === 12 ? 84 : 74);
    }

    // Standard swung Jazz Ride pattern (skip last 1.3 beats of Bar 16 for turnaround fill)
    for (let step = 0; step < 4; step += 1) {
      const b = barBeat + step;
      if (bar === 15 && step >= 3) continue;

      // Ride cymbal: "ding, ding-a, ding, ding-a"
      const rideVel = (step === 0 || step === 2 ? 78 : 84) + (inFinale ? 6 : 0);
      addRawNote(notes, CH.DRUMS, b, 0.25, RIDE, rideVel);
      if (step === 1 || step === 3) {
        addRawNote(notes, CH.DRUMS, b + 0.66, 0.20, RIDE, rideVel - 10);
      }

      // Pedal Hi-Hat chick strictly on beats 2 & 4
      if (step === 1 || step === 3) {
        addRawNote(notes, CH.DRUMS, b, 0.18, HAT_PEDAL, 78 + (inFinale ? 4 : 0));
      }

      // Light feathered Jazz Kick on 1 & 3 (punchier on section starts & finale)
      if (step === 0 || step === 2) {
        const kickVel = step === 0 ? (inFinale ? 88 : 80) : (inFinale ? 76 : 68);
        addRawNote(notes, CH.DRUMS, b, 0.25, KICK, kickVel);
      }
    }

    // Swung kick anticipation ("feather bomb") on beat 3.66 on odd bars
    if (bar % 2 === 1 && bar < 15) {
      addRawNote(notes, CH.DRUMS, barBeat + 3.66, 0.18, KICK, 66);
    }

    // Snare comping: crisp rim-clicks in B bridge, light interactive snare comps elsewhere
    if (inBridge && bar < 11) {
      addRawNote(notes, CH.DRUMS, barBeat + 1.66, 0.16, RIM, 76);
      addRawNote(notes, CH.DRUMS, barBeat + 3.0, 0.16, RIM, 72);
    } else if (bar < 15 && bar !== 3 && bar !== 7 && bar !== 11) {
      addRawNote(notes, CH.DRUMS, barBeat + 1.66, 0.16, SNARE, 54 + (inFinale ? 8 : 0));
      if (bar % 2 === 1) {
        addRawNote(notes, CH.DRUMS, barBeat + 3.0, 0.16, SNARE, 58 + (inFinale ? 8 : 0));
      }
    }

    // Swinging phrase-turn fills on Bars 4, 8, 12
    if (bar === 3) {
      addRawNote(notes, CH.DRUMS, barBeat + 2.66, 0.16, SNARE, 66);
      addRawNote(notes, CH.DRUMS, barBeat + 3.0, 0.16, SNARE, 76);
      addRawNote(notes, CH.DRUMS, barBeat + 3.33, 0.16, TOM_HIGH, 74);
      addRawNote(notes, CH.DRUMS, barBeat + 3.66, 0.18, SNARE, 84);
    } else if (bar === 7) {
      addRawNote(notes, CH.DRUMS, barBeat + 2.66, 0.16, SNARE, 70);
      addRawNote(notes, CH.DRUMS, barBeat + 3.0, 0.16, TOM_HIGH, 78);
      addRawNote(notes, CH.DRUMS, barBeat + 3.33, 0.16, TOM_MID, 76);
      addRawNote(notes, CH.DRUMS, barBeat + 3.66, 0.18, SNARE, 86);
    } else if (bar === 11) {
      // Rolling crescendo launching out of Bridge into Grand Finale!
      addRawNote(notes, CH.DRUMS, barBeat + 2.33, 0.14, SNARE, 68);
      addRawNote(notes, CH.DRUMS, barBeat + 2.66, 0.14, SNARE, 74);
      addRawNote(notes, CH.DRUMS, barBeat + 3.0, 0.14, SNARE, 82);
      addRawNote(notes, CH.DRUMS, barBeat + 3.33, 0.14, TOM_HIGH, 84);
      addRawNote(notes, CH.DRUMS, barBeat + 3.66, 0.18, SNARE, 94);
      addRawNote(notes, CH.DRUMS, barBeat + 3.66, 0.18, KICK, 82);
    } else if (bar === 15) {
      // Bar 16 Grand Swinging 2-Beat Turnaround Fill landing seamlessly on Bar 1 Beat 1!
      addRawNote(notes, CH.DRUMS, barBeat + 0.0, 0.2, SNARE, 78);
      addRawNote(notes, CH.DRUMS, barBeat + 1.0, 0.2, SNARE, 80);
      addRawNote(notes, CH.DRUMS, barBeat + 2.0, 0.2, SNARE, 84);
      addRawNote(notes, CH.DRUMS, barBeat + 2.66, 0.16, SNARE, 92);
      addRawNote(notes, CH.DRUMS, barBeat + 2.66, 0.18, KICK, 86);
      addRawNote(notes, CH.DRUMS, barBeat + 3.0, 0.16, TOM_HIGH, 88);
      addRawNote(notes, CH.DRUMS, barBeat + 3.33, 0.16, TOM_MID, 86);
      addRawNote(notes, CH.DRUMS, barBeat + 3.66, 0.18, TOM_LOW, 88);
      addRawNote(notes, CH.DRUMS, barBeat + 3.66, 0.18, SNARE, 90);
    }
  }

  const mainScore = {
    bpm: BGM_BPM,
    tpq: 480,
    totalBeats: BGM_TOTAL_BEATS,
    tailBeats: BGM_TAIL_BEATS,
    channels: [
      { ch: CH.TRUMPET, bank: 0, program: 59, volume: 96, pan: 52, reverb: 38, chorus: 0, expression: 120, name: 'Muted Trumpet' },
      { ch: CH.CLARINET, bank: 0, program: 71, volume: 88, pan: 84, reverb: 40, chorus: 0, expression: 118, name: 'Clarinet' },
      { ch: CH.PIANO, bank: 0, program: 0, volume: 84, pan: 36, reverb: 30, chorus: 0, expression: 115, name: 'Grand Piano' },
      { ch: CH.HONKY, bank: 0, program: 3, volume: 44, pan: 44, reverb: 26, chorus: 0, expression: 110, name: 'Honky Tonk' },
      { ch: CH.BASS, bank: 0, program: 32, volume: 106, pan: 64, reverb: 14, chorus: 0, expression: 120, name: 'Upright Bass' },
      { ch: CH.BRASS, bank: 0, program: 61, volume: 80, pan: 26, reverb: 42, chorus: 0, expression: 115, name: 'Brass Section' },
      { ch: CH.TROMBONE, bank: 0, program: 57, volume: 78, pan: 92, reverb: 38, chorus: 0, expression: 115, name: 'Trombone' },
      { ch: CH.XYLOPHONE, bank: 0, program: 13, volume: 84, pan: 98, reverb: 36, chorus: 0, expression: 118, name: 'Xylophone' },
      { ch: CH.BANJO, bank: 0, program: 105, volume: 44, pan: 92, reverb: 22, chorus: 0, expression: 108, name: 'Banjo' },
      { ch: CH.DRUMS, bank: 128, program: 32, volume: 94, pan: 64, reverb: 26, chorus: 0, expression: 118, name: 'Jazz Kit' },
      { ch: CH.ALTO_SAX, bank: 0, program: 65, volume: 74, pan: 28, reverb: 40, chorus: 0, expression: 114, name: 'Alto Sax' },
      { ch: CH.TENOR_SAX, bank: 0, program: 66, volume: 74, pan: 98, reverb: 40, chorus: 0, expression: 114, name: 'Tenor Sax' },
    ],
    notes,
    bends,
    ccs: [],
  };

  // ---------------------------------------------------------------------------
  // 10. OPTIONAL VELVETY 1930s BRUSH KIT LAYER (bank 128 prog 40)
  // ---------------------------------------------------------------------------
  const brushNotes = [];
  for (let bar = 0; bar < BGM_BARS; bar += 1) {
    const barBeat = bar * 4;
    for (let step = 0; step < 4; step += 1) {
      const b = barBeat + step;
      // Continuous swung brush swish (note 40 = brush swirl/slap, 38 = brush tap)
      addRawNote(brushNotes, 9, b, 0.45, step % 2 === 1 ? 40 : 38, step % 2 === 1 ? 82 : 66);
      if (step === 1 || step === 3) {
        addRawNote(brushNotes, 9, b + 0.66, 0.28, 38, 62);
      }
    }
  }

  const brushScore = {
    bpm: BGM_BPM,
    tpq: 480,
    totalBeats: BGM_TOTAL_BEATS,
    tailBeats: BGM_TAIL_BEATS,
    channels: [
      { ch: 9, bank: 128, program: 40, volume: 88, pan: 64, reverb: 28, chorus: 0, expression: 115, name: 'Brush Kit' },
    ],
    notes: brushNotes,
    bends: [],
    ccs: [],
  };

  return { mainScore, brushScore, brushGain: BGM_BRUSH_BLEND };
}
