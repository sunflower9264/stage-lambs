/**
 * Standard MIDI File (Format 1) encoder from declarative MidiScoreIR.
 * Pure Node.js, deterministic event ordering, supports Bank Select,
 * GM Program Change, CC automation, RPN Pitch Bend Range, and Pitch Bend ramps.
 */

const NOTE_OFFSETS = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

/**
 * Convert pitch name like "F5", "Bb3", "F#4", "Db4" (or MIDI number) to MIDI 0..127.
 */
export function noteToMidi(note) {
  if (typeof note === 'number') {
    if (!Number.isInteger(note) || note < 0 || note > 127) {
      throw new RangeError(`Invalid MIDI pitch: ${note}`);
    }
    return note;
  }
  const match = /^([A-Ga-g])([#b]?)(-?\d+)$/.exec(String(note).trim());
  if (!match) {
    throw new Error(`Invalid note name: ${note}`);
  }
  const [, letter, accidental, octStr] = match;
  const base = NOTE_OFFSETS[letter.toUpperCase()];
  const acc = accidental === '#' ? 1 : accidental === 'b' ? -1 : 0;
  const octave = Number.parseInt(octStr, 10);
  const midi = (octave + 1) * 12 + base + acc;
  if (midi < 0 || midi > 127) {
    throw new RangeError(`MIDI pitch out of range for ${note}: ${midi}`);
  }
  return midi;
}

/**
 * Convert straight-grid beat position to 1930s swing timing.
 * Downbeats stay locked; off-beat 8ths (k + 0.5) shift to (k + ratio).
 */
export function swingBeat(beat, ratio = 0.66) {
  const whole = Math.floor(beat);
  const frac = beat - whole;
  if (frac <= 0.5) {
    return whole + (frac / 0.5) * ratio;
  }
  return whole + ratio + ((frac - 0.5) / 0.5) * (1 - ratio);
}

/**
 * Append a smooth pitch-bend ramp to a bends array.
 * Values are signed in [-8192, 8191], where 0 is center pitch.
 */
export function addBendRamp(
  bends,
  ch,
  startBeat,
  endBeat,
  fromVal,
  toVal,
  steps = 16,
  curve = 'linear',
) {
  const count = Math.max(2, steps);
  for (let i = 0; i <= count; i += 1) {
    const t = i / count;
    let shaped = t;
    if (curve === 'easeIn') shaped = t * t;
    else if (curve === 'easeOut') shaped = 1 - (1 - t) * (1 - t);
    else if (curve === 'smooth') shaped = 0.5 - 0.5 * Math.cos(Math.PI * t);
    const beat = startBeat + (endBeat - startBeat) * t;
    const value = Math.round(fromVal + (toVal - fromVal) * shaped);
    bends.push({ ch, beat, value: clampBend(value) });
  }
}

function clamp7(value) {
  return Math.max(0, Math.min(127, Math.round(value)));
}

function clampBend(value) {
  return Math.max(-8192, Math.min(8191, Math.round(value)));
}

function encodeVlq(value) {
  let v = Math.max(0, Math.round(value));
  const bytes = [v & 0x7f];
  v >>>= 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  return bytes;
}

function makeTrackChunk(bytes) {
  const header = Buffer.alloc(8);
  header.write('MTrk', 0, 4, 'ascii');
  header.writeUInt32BE(bytes.length, 4);
  return Buffer.concat([header, Buffer.from(bytes)]);
}

/**
 * Validate a MidiScoreIR object at the module boundary.
 */
export function validateMidiScoreIR(score) {
  if (!score || typeof score !== 'object') {
    throw new TypeError('MidiScoreIR must be an object');
  }
  if (!Number.isFinite(score.bpm) || score.bpm <= 0) {
    throw new RangeError(`Invalid BPM: ${score.bpm}`);
  }
  if (!Number.isFinite(score.totalBeats) || score.totalBeats <= 0) {
    throw new RangeError(`Invalid totalBeats: ${score.totalBeats}`);
  }
  if (!Array.isArray(score.channels) || score.channels.length === 0) {
    throw new TypeError('MidiScoreIR.channels must be a non-empty array');
  }
  if (!Array.isArray(score.notes)) {
    throw new TypeError('MidiScoreIR.notes must be an array');
  }
  for (const spec of score.channels) {
    if (!Number.isInteger(spec.ch) || spec.ch < 0 || spec.ch > 15) {
      throw new RangeError(`Invalid MIDI channel: ${spec.ch}`);
    }
    if (!Number.isInteger(spec.program) || spec.program < 0 || spec.program > 127) {
      throw new RangeError(`Invalid MIDI program on ch ${spec.ch}: ${spec.program}`);
    }
  }
}

/**
 * Encode a MidiScoreIR into a Standard MIDI File (Format 1) Buffer.
 */
export function encodeMidi(score) {
  validateMidiScoreIR(score);

  const tpq = score.tpq ?? 480;
  const tailBeats = score.tailBeats ?? 0;
  const totalTicks = Math.max(1, Math.round((score.totalBeats + tailBeats) * tpq));
  const usPerBeat = Math.round(60_000_000 / score.bpm);

  // Track 0: tempo + 4/4 time signature + exact end-of-track marker
  const metaBytes = [
    ...encodeVlq(0),
    0xff, 0x51, 0x03,
    (usPerBeat >>> 16) & 0xff,
    (usPerBeat >>> 8) & 0xff,
    usPerBeat & 0xff,
    ...encodeVlq(0),
    0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08,
    ...encodeVlq(totalTicks),
    0xff, 0x2f, 0x00,
  ];

  const tracks = [makeTrackChunk(metaBytes)];

  const bendsByCh = new Map();
  for (const b of score.bends ?? []) {
    if (!bendsByCh.has(b.ch)) bendsByCh.set(b.ch, []);
    bendsByCh.get(b.ch).push(b);
  }

  const ccsByCh = new Map();
  for (const c of score.ccs ?? []) {
    if (!ccsByCh.has(c.ch)) ccsByCh.set(c.ch, []);
    ccsByCh.get(c.ch).push(c);
  }

  const notesByCh = new Map();
  for (const n of score.notes) {
    if (!notesByCh.has(n.ch)) notesByCh.set(n.ch, []);
    notesByCh.get(n.ch).push(n);
  }

  for (const spec of score.channels) {
    const ch = spec.ch;
    const events = [];
    let seq = 0;

    const pushEvent = (tick, priority, data) => {
      events.push({ tick: Math.max(0, Math.round(tick)), priority, seq: seq++, data });
    };

    if (spec.name) {
      const nameBuf = Buffer.from(String(spec.name), 'ascii');
      pushEvent(0, 0, [0xff, 0x03, ...encodeVlq(nameBuf.length), ...nameBuf]);
    }

    // Bank select + Program Change (GM ch 9 automatically targets SoundFont bank 128 in FluidSynth)
    const bankMsb = ch === 9 ? 0 : clamp7(spec.bank ?? 0);
    const bankLsb = clamp7(spec.bankLsb ?? 0);
    pushEvent(0, 1, [0xb0 | ch, 0x00, bankMsb]);
    pushEvent(0, 1, [0xb0 | ch, 0x20, bankLsb]);
    pushEvent(0, 2, [0xc0 | ch, clamp7(spec.program)]);

    pushEvent(0, 3, [0xb0 | ch, 7, clamp7(spec.volume ?? 100)]);
    pushEvent(0, 3, [0xb0 | ch, 10, clamp7(spec.pan ?? 64)]);
    pushEvent(0, 3, [0xb0 | ch, 91, clamp7(spec.reverb ?? 30)]);
    pushEvent(0, 3, [0xb0 | ch, 93, clamp7(spec.chorus ?? 0)]);
    pushEvent(0, 3, [0xb0 | ch, 11, clamp7(spec.expression ?? 127)]);

    // Pitch bend sensitivity (RPN 0,0) when non-default
    if (spec.pitchBendRange !== undefined && spec.pitchBendRange !== 2) {
      const semi = clamp7(spec.pitchBendRange);
      pushEvent(0, 3, [0xb0 | ch, 101, 0]);
      pushEvent(0, 3, [0xb0 | ch, 100, 0]);
      pushEvent(0, 3, [0xb0 | ch, 6, semi]);
      pushEvent(0, 3, [0xb0 | ch, 38, 0]);
      pushEvent(0, 3, [0xb0 | ch, 101, 127]);
      pushEvent(0, 3, [0xb0 | ch, 100, 127]);
    }

    pushEvent(0, 4, [0xe0 | ch, 0x00, 0x40]);

    for (const c of ccsByCh.get(ch) ?? []) {
      pushEvent(c.beat * tpq, 5, [0xb0 | ch, clamp7(c.cc), clamp7(c.value)]);
    }

    for (const b of bendsByCh.get(ch) ?? []) {
      const raw = clampBend(b.value) + 8192;
      pushEvent(b.beat * tpq, 6, [0xe0 | ch, raw & 0x7f, (raw >>> 7) & 0x7f]);
    }

    for (const n of notesByCh.get(ch) ?? []) {
      const pitch = noteToMidi(n.pitch);
      const vel = Math.max(1, clamp7(n.vel));
      const startTick = Math.max(0, Math.round(n.beat * tpq));
      const endTick = Math.max(startTick + 1, Math.round((n.beat + n.dur) * tpq));

      if (typeof n.bend === 'number') {
        const raw = clampBend(n.bend) + 8192;
        pushEvent(startTick, 6, [0xe0 | ch, raw & 0x7f, (raw >>> 7) & 0x7f]);
      }
      // NoteOff (priority 7) before NoteOn (priority 8) on the same tick avoids stuck overlaps
      pushEvent(startTick, 8, [0x90 | ch, pitch, vel]);
      pushEvent(endTick, 7, [0x80 | ch, pitch, 0]);
    }

    events.sort((a, b) => (a.tick - b.tick) || (a.priority - b.priority) || (a.seq - b.seq));

    const trackBytes = [];
    let lastTick = 0;
    for (const ev of events) {
      const delta = Math.max(0, ev.tick - lastTick);
      trackBytes.push(...encodeVlq(delta), ...ev.data);
      lastTick = ev.tick;
    }

    const endDelta = Math.max(0, totalTicks - lastTick);
    trackBytes.push(...encodeVlq(endDelta), 0xff, 0x2f, 0x00);
    tracks.push(makeTrackChunk(trackBytes));
  }

  const mthd = Buffer.alloc(14);
  mthd.write('MThd', 0, 4, 'ascii');
  mthd.writeUInt32BE(6, 4);
  mthd.writeUInt16BE(1, 8);
  mthd.writeUInt16BE(tracks.length, 10);
  mthd.writeUInt16BE(tpq, 12);

  return Buffer.concat([mthd, ...tracks]);
}
