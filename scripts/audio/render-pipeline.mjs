/**
 * FluidSynth + FFmpeg theater mastering render pipeline, canonical WAV I/O, and QA metrics.
 * All temporary intermediates are created inside the caller's os.tmpdir() workspace and cleaned up.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { encodeMidi } from './midi-writer.mjs';

export const SOUNDFONT_PATH = '/usr/share/sounds/sf2/FluidR3_GM.sf2';
export const RENDER_SR = 44_100;

/**
 * Declarative theater mastering presets conforming to MasteringPreset:
 * { name, sampleRate, channels, highpassHz, lowpassHz, eqFilters, compArgs, targetPeakDb, fadeInMs, fadeOutMs }
 */
export const MASTERING_PRESETS = {
  bgmTheater: {
    name: 'bgmTheater',
    sampleRate: 24_000,
    channels: 2,
    highpassHz: 66,
    lowpassHz: 11_200,
    eqFilters: [
      'equalizer=f=130:t=q:w=1.1:g=0.9',   // tight warm upright bass without boom
      'equalizer=f=420:t=q:w=1.1:g=1.2',   // lush stride piano & trombone stage body
      'equalizer=f=2400:t=q:w=1.2:g=1.8',  // crisp muted trumpet & clarinet charm
      'equalizer=f=6200:t=q:w=1.0:g=1.1',  // silky cymbal & xylophone sheen
    ],
    compArgs: 'acompressor=threshold=-16dB:ratio=2.5:attack=8:release=120:makeup=2.25,alimiter=limit=0.88:attack=3:release=55:level=disabled',
    targetPeakDb: -0.9,
    fadeInMs: 0,
    fadeOutMs: 0,
  },
  sfxCrispPerc: {
    name: 'sfxCrispPerc',
    sampleRate: 44_100,
    channels: 1,
    highpassHz: 85,
    lowpassHz: 13_800,
    eqFilters: [
      'equalizer=f=760:t=q:w=1.2:g=1.6',
      'equalizer=f=3100:t=q:w=1.1:g=2.0',
    ],
    compArgs: 'acompressor=threshold=-14dB:ratio=2.2:attack=2:release=45:makeup=1.5',
    targetPeakDb: -0.9,
    fadeInMs: 0.4,
    fadeOutMs: 14,
  },
  sfxBrassFanfare: {
    name: 'sfxBrassFanfare',
    sampleRate: 44_100,
    channels: 1,
    highpassHz: 68,
    lowpassHz: 12_800,
    eqFilters: [
      'equalizer=f=240:t=q:w=1.1:g=1.6',
      'equalizer=f=2550:t=q:w=1.1:g=2.2',
      'equalizer=f=6400:t=q:w=1.1:g=1.0',
    ],
    compArgs: 'acompressor=threshold=-15dB:ratio=2.6:attack=4:release=70:makeup=2.0',
    targetPeakDb: -0.9,
    fadeInMs: 0.8,
    fadeOutMs: 22,
  },
  sfxImpact: {
    name: 'sfxImpact',
    sampleRate: 44_100,
    channels: 1,
    highpassHz: 42,
    lowpassHz: 13_500,
    eqFilters: [
      'equalizer=f=115:t=q:w=1.1:g=2.4',
      'equalizer=f=1450:t=q:w=1.2:g=1.4',
      'equalizer=f=3600:t=q:w=1.1:g=2.2',
    ],
    compArgs: 'acompressor=threshold=-13dB:ratio=3.2:attack=2:release=55:makeup=2.4',
    targetPeakDb: -0.8,
    fadeInMs: 0.4,
    fadeOutMs: 20,
  },
  sfxMagicChime: {
    name: 'sfxMagicChime',
    sampleRate: 44_100,
    channels: 1,
    highpassHz: 75,
    lowpassHz: 14_800,
    eqFilters: [
      'equalizer=f=340:t=q:w=1.1:g=1.2',
      'equalizer=f=4100:t=q:w=1.1:g=2.2',
      'equalizer=f=8200:t=q:w=1.0:g=1.2',
    ],
    compArgs: 'acompressor=threshold=-15dB:ratio=2.2:attack=3:release=60:makeup=1.8',
    targetPeakDb: -0.9,
    fadeInMs: 0.6,
    fadeOutMs: 24,
  },
};

function safeUnlink(filePath) {
  try {
    unlinkSync(filePath);
  } catch {
  }
}

/**
 * Chunk-aware WAV reader supporting 16-bit PCM (format 1) and 32-bit IEEE float (format 3).
 */
export function readWavFloat(filePath) {
  const buf = readFileSync(filePath);
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`Invalid WAV header: ${filePath}`);
  }

  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;

    if (chunkId === 'fmt ') {
      audioFormat = buf.readUInt16LE(bodyStart);
      channels = buf.readUInt16LE(bodyStart + 2);
      sampleRate = buf.readUInt32LE(bodyStart + 4);
      bitsPerSample = buf.readUInt16LE(bodyStart + 14);
      if (audioFormat === 0xfffe && chunkSize >= 40) {
        audioFormat = buf.readUInt16LE(bodyStart + 24);
      }
    } else if (chunkId === 'data') {
      dataOffset = bodyStart;
      dataSize = Math.min(chunkSize, buf.length - bodyStart);
      break;
    }

    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || channels === 0 || sampleRate === 0) {
    throw new Error(`Incomplete WAV chunks in ${filePath}`);
  }

  const bytesPerSample = bitsPerSample / 8;
  const frameSize = bytesPerSample * channels;
  const frames = Math.floor(dataSize / frameSize);
  const data = Array.from({ length: channels }, () => new Float64Array(frames));

  if (audioFormat === 1 && bitsPerSample === 16) {
    for (let i = 0; i < frames; i += 1) {
      const base = dataOffset + i * frameSize;
      for (let ch = 0; ch < channels; ch += 1) {
        data[ch][i] = buf.readInt16LE(base + ch * 2) / 32768;
      }
    }
  } else if (audioFormat === 3 && bitsPerSample === 32) {
    for (let i = 0; i < frames; i += 1) {
      const base = dataOffset + i * frameSize;
      for (let ch = 0; ch < channels; ch += 1) {
        data[ch][i] = buf.readFloatLE(base + ch * 4);
      }
    }
  } else {
    throw new Error(`Unsupported WAV format=${audioFormat} bits=${bitsPerSample} in ${filePath}`);
  }

  return { sampleRate, channels, frames, bitsPerSample, audioFormat, data };
}

/**
 * Write a temporary 32-bit IEEE float WAV for lossless FFmpeg mastering input.
 */
function writeWavFloat32(filePath, channelsData, sampleRate) {
  const channels = channelsData.length;
  const frames = channelsData[0].length;
  const bytesPerSample = 4;
  const dataSize = frames * channels * bytesPerSample;
  const out = Buffer.alloc(44 + dataSize);

  out.write('RIFF', 0, 4, 'ascii');
  out.writeUInt32LE(36 + dataSize, 4);
  out.write('WAVE', 8, 4, 'ascii');
  out.write('fmt ', 12, 4, 'ascii');
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(3, 20); // IEEE Float
  out.writeUInt16LE(channels, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * channels * bytesPerSample, 28);
  out.writeUInt16LE(channels * bytesPerSample, 32);
  out.writeUInt16LE(32, 34);
  out.write('data', 36, 4, 'ascii');
  out.writeUInt32LE(dataSize, 40);

  let pos = 44;
  for (let i = 0; i < frames; i += 1) {
    for (let ch = 0; ch < channels; ch += 1) {
      out.writeFloatLE(channelsData[ch][i], pos);
      pos += 4;
    }
  }
  writeFileSync(filePath, out);
}

/**
 * Write canonical 44-byte header 16-bit PCM WAV (zero metadata bloat, deterministic).
 */
export function writeWav16(filePath, channelsData, sampleRate) {
  const channels = channelsData.length;
  const frames = channelsData[0].length;
  const bytesPerSample = 2;
  const dataSize = frames * channels * bytesPerSample;
  const out = Buffer.alloc(44 + dataSize);

  out.write('RIFF', 0, 4, 'ascii');
  out.writeUInt32LE(36 + dataSize, 4);
  out.write('WAVE', 8, 4, 'ascii');
  out.write('fmt ', 12, 4, 'ascii');
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); // PCM
  out.writeUInt16LE(channels, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * channels * bytesPerSample, 28);
  out.writeUInt16LE(channels * bytesPerSample, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36, 4, 'ascii');
  out.writeUInt32LE(dataSize, 40);

  let pos = 44;
  for (let i = 0; i < frames; i += 1) {
    for (let ch = 0; ch < channels; ch += 1) {
      const clamped = Math.max(-0.9999, Math.min(0.9999, channelsData[ch][i]));
      out.writeInt16LE(Math.round(clamped * 32767), pos);
      pos += 2;
    }
  }
  writeFileSync(filePath, out);
}

function normalizeChannels(channelsData, targetPeak) {
  let maxAbs = 0;
  for (const ch of channelsData) {
    for (let i = 0; i < ch.length; i += 1) {
      const a = Math.abs(ch[i]);
      if (a > maxAbs) maxAbs = a;
    }
  }
  if (maxAbs < 1e-12) return channelsData;
  const scale = targetPeak / maxAbs;
  for (const ch of channelsData) {
    for (let i = 0; i < ch.length; i += 1) {
      ch[i] *= scale;
    }
  }
  return channelsData;
}

function applyFades(channelsData, sampleRate, fadeInMs, fadeOutMs) {
  const frames = channelsData[0].length;
  const inSamples = Math.min(frames, Math.floor((fadeInMs / 1000) * sampleRate));
  const outSamples = Math.min(frames, Math.floor((fadeOutMs / 1000) * sampleRate));

  for (const ch of channelsData) {
    for (let i = 0; i < inSamples; i += 1) {
      const t = i / Math.max(1, inSamples - 1);
      ch[i] *= 0.5 * (1 - Math.cos(Math.PI * t));
    }
    for (let i = 0; i < outSamples; i += 1) {
      const idx = frames - outSamples + i;
      const t = i / Math.max(1, outSamples - 1);
      ch[idx] *= 0.5 * (1 + Math.cos(Math.PI * t));
    }
  }
}

function buildFilterGraph(preset) {
  const parts = [];
  if (preset.highpassHz > 0) parts.push(`highpass=f=${preset.highpassHz}`);
  for (const eq of preset.eqFilters ?? []) parts.push(eq);
  if (preset.compArgs) parts.push(preset.compArgs);
  if (preset.lowpassHz > 0) parts.push(`lowpass=f=${preset.lowpassHz}`);
  return parts.join(',');
}

/**
 * Render a MidiScoreIR to 44100 Hz Stereo Float64Arrays via FluidSynth.
 */
export function renderMidiToStereoFloat(scoreIR, tmpDir, tag) {
  const midPath = join(tmpDir, `${tag}.mid`);
  const wavPath = join(tmpDir, `${tag}.raw.wav`);
  try {
    writeFileSync(midPath, encodeMidi(scoreIR));
    execFileSync(
      'fluidsynth',
      [
        '-ni',
        '-r', String(RENDER_SR),
        '-g', '0.7',
        '-R', '1',
        '-C', '0',
        '-F', wavPath,
        SOUNDFONT_PATH,
        midPath,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const parsed = readWavFloat(wavPath);
    if (parsed.channels === 1) {
      return [parsed.data[0], new Float64Array(parsed.data[0])];
    }
    return [parsed.data[0], parsed.data[1]];
  } finally {
    safeUnlink(midPath);
    safeUnlink(wavPath);
  }
}

/**
 * Run FFmpeg theater mastering chain on float buffers.
 * When `tiledLoop` is true, prepends & appends 2.0s of the loop so EQ, compression, and resampling
 * have identical filter state across the loop seam (eliminating edge clicks completely).
 */
function runFfmpegMaster(channelsData, inSr, preset, tmpDir, tag, { tiledLoop = false, targetFrames = 0 } = {}) {
  const inPath = join(tmpDir, `${tag}.in.wav`);
  const outPath = join(tmpDir, `${tag}.out.wav`);
  const padSec = tiledLoop ? 2.0 : 0;
  const padInFrames = Math.round(padSec * inSr);

  try {
    let feed = channelsData;
    if (tiledLoop) {
      const len = channelsData[0].length;
      feed = channelsData.map((ch) => {
        const tiled = new Float64Array(padInFrames + len + padInFrames);
        tiled.set(ch.subarray(len - padInFrames, len), 0);
        tiled.set(ch, padInFrames);
        tiled.set(ch.subarray(0, padInFrames), padInFrames + len);
        return tiled;
      });
    }

    writeWavFloat32(inPath, feed, inSr);
    const af = buildFilterGraph(preset);
    const args = [
      '-y',
      '-loglevel', 'error',
      '-i', inPath,
      ...(af ? ['-af', af] : []),
      '-ar', String(preset.sampleRate),
      '-ac', String(preset.channels),
      '-c:a', 'pcm_f32le',
      outPath,
    ];
    execFileSync('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const processed = readWavFloat(outPath);

    if (tiledLoop) {
      const padOutFrames = Math.round(padSec * preset.sampleRate);
      const count = targetFrames || Math.round((channelsData[0].length / inSr) * preset.sampleRate);
      return processed.data.map((ch) => {
        const slice = new Float64Array(count);
        const avail = Math.min(count, Math.max(0, ch.length - padOutFrames));
        slice.set(ch.subarray(padOutFrames, padOutFrames + avail), 0);
        return slice;
      });
    }

    return processed.data;
  } finally {
    safeUnlink(inPath);
    safeUnlink(outPath);
  }
}

/**
 * Render the 16-bar 1930s Broadway Big Band BGM with seamless 2-bar tail wrap and tiled theater mastering.
 */
export function renderBgm({ mainScore, brushScore, brushGain = 0.18, outPath, tmpDir, preset = MASTERING_PRESETS.bgmTheater }) {
  const mainStereo = renderMidiToStereoFloat(mainScore, tmpDir, 'bgm-main');
  const brushStereo = brushScore ? renderMidiToStereoFloat(brushScore, tmpDir, 'bgm-brush') : null;

  const durationSec = (mainScore.totalBeats * 60) / mainScore.bpm;
  const tailSec = ((mainScore.tailBeats ?? 8) * 60) / mainScore.bpm;
  const bodyFrames = Math.round(durationSec * RENDER_SR);
  const tailFrames = Math.round(tailSec * RENDER_SR);
  const totalNeeded = bodyFrames + tailFrames;

  // Mix main orchestra + velvety brush kit across body + tail
  const combined = [new Float64Array(totalNeeded), new Float64Array(totalNeeded)];
  for (let ch = 0; ch < 2; ch += 1) {
    const mLen = Math.min(totalNeeded, mainStereo[ch].length);
    for (let i = 0; i < mLen; i += 1) {
      combined[ch][i] += mainStereo[ch][i];
    }
    if (brushStereo) {
      const bLen = Math.min(totalNeeded, brushStereo[ch].length);
      for (let i = 0; i < bLen; i += 1) {
        combined[ch][i] += brushStereo[ch][i] * brushGain;
      }
    }
  }

  // Seamless tail wrap:
  // 1) Tiny 2ms body start de-click so body[0] = 0
  // 2) Add tail [bodyFrames .. bodyFrames + tailFrames) onto start [0 .. tailFrames)
  //    with smooth 200ms fade-out at the end of the 2-bar tail so no step occurs inside bar 2
  const declickFrames = Math.round(0.002 * RENDER_SR);
  const tailEndFade = Math.round(0.200 * RENDER_SR);
  const wrapped = [new Float64Array(bodyFrames), new Float64Array(bodyFrames)];

  for (let ch = 0; ch < 2; ch += 1) {
    const src = combined[ch];
    const dst = wrapped[ch];
    dst.set(src.subarray(0, bodyFrames), 0);

    // Smooth 2ms body start de-click before tail addition
    for (let i = 0; i < declickFrames; i += 1) {
      const t = i / Math.max(1, declickFrames - 1);
      dst[i] *= 0.5 * (1 - Math.cos(Math.PI * t));
    }

    // Wrap natural reverb/cymbal/brass tail back onto the loop head
    for (let i = 0; i < tailFrames && i < bodyFrames; i += 1) {
      let env = 1;
      const rem = tailFrames - i;
      if (rem < tailEndFade) {
        const t = 1 - rem / tailEndFade;
        env = 0.5 * (1 + Math.cos(Math.PI * t));
      }
      dst[i] += src[bodyFrames + i] * env;
    }
  }

  // Tiled FFmpeg mastering & resampling to exact 24000 Hz Stereo (614,400 frames)
  const targetOutFrames = Math.round(durationSec * preset.sampleRate);
  const mastered = runFfmpegMaster(wrapped, RENDER_SR, preset, tmpDir, 'bgm-master', {
    tiledLoop: true,
    targetFrames: targetOutFrames,
  });

  // Micro-smooth residual single-sample slope across the final 10ms (240 samples) so
  // ch[N-1] lands continuously on ch[0] with zero audible dip and loopSeamDelta < 0.0005.
  const seamWindow = Math.min(mastered[0].length, Math.round(0.010 * preset.sampleRate));
  for (let ch = 0; ch < mastered.length; ch += 1) {
    const arr = mastered[ch];
    const delta = arr[0] - arr[arr.length - 1];
    for (let i = 0; i < seamWindow; i += 1) {
      const t = i / Math.max(1, seamWindow - 1);
      const weight = 0.5 * (1 - Math.cos(Math.PI * t));
      arr[arr.length - seamWindow + i] += delta * weight;
    }
  }

  // Normalize stereo bus cleanly to target peak (-0.9 dBFS ~ 0.9016)
  const targetPeak = Math.pow(10, preset.targetPeakDb / 20);
  normalizeChannels(mastered, targetPeak);

  writeWav16(outPath, mastered, preset.sampleRate);
}

/**
 * Render a single SfxCueSpec (MIDI + custom Foley -> FFmpeg mastering -> canonical 16-bit Mono WAV).
 */
export function renderSfx(spec, outPath, tmpDir) {
  const preset = typeof spec.masterPreset === 'string'
    ? MASTERING_PRESETS[spec.masterPreset]
    : spec.masterPreset;
  if (!preset) {
    throw new Error(`Unknown masterPreset "${spec.masterPreset}" for ${spec.file}`);
  }

  const targetFrames = Math.round(spec.durationSec * spec.sampleRate);
  const padFrames = Math.round(0.05 * RENDER_SR);
  const workFrames = Math.max(targetFrames, Math.round(spec.durationSec * RENDER_SR)) + padFrames;
  const mixMono = new Float64Array(workFrames);

  if (spec.midi) {
    const midiGain = spec.midiGain ?? 1.0;
    const stereo = renderMidiToStereoFloat(spec.midi, tmpDir, `sfx-${spec.file}`);
    const len = Math.min(workFrames, stereo[0].length);
    for (let i = 0; i < len; i += 1) {
      mixMono[i] += 0.5 * (stereo[0][i] + stereo[1][i]) * midiGain;
    }
  }

  if (typeof spec.foley === 'function') {
    const foleyGain = spec.foleyGain ?? 1.0;
    const foleyBuf = new Float64Array(workFrames);
    spec.foley(foleyBuf, RENDER_SR);
    for (let i = 0; i < workFrames; i += 1) {
      mixMono[i] += foleyBuf[i] * foleyGain;
    }
  }

  const mastered = runFfmpegMaster([mixMono], RENDER_SR, preset, tmpDir, `sfx-${spec.file}-master`);
  const monoOut = new Float64Array(targetFrames);
  const copyLen = Math.min(targetFrames, mastered[0].length);
  monoOut.set(mastered[0].subarray(0, copyLen), 0);

  applyFades([monoOut], spec.sampleRate, preset.fadeInMs ?? 0.5, preset.fadeOutMs ?? 16);

  const peak = spec.targetPeak ?? Math.pow(10, preset.targetPeakDb / 20);
  normalizeChannels([monoOut], peak);

  writeWav16(outPath, [monoOut], spec.sampleRate);
}

/**
 * Inspect a written WAV file directly from disk and compute full acoustic QA metrics.
 */
export function analyzeWav(filePath, { isLoop = false } = {}) {
  const rawBytes = readFileSync(filePath);
  const sha256 = createHash('sha256').update(rawBytes).digest('hex');
  const bytes = rawBytes.length;
  const wav = readWavFloat(filePath);

  let peakLinear = 0;
  let sumSq = 0;
  let totalSamples = 0;
  let clippedSamples = 0;

  // Check raw PCM16 samples for exact clipping count (|sample| >= 32767)
  let offset = 12;
  let dataStart = 44;
  let dataLen = bytes - 44;
  while (offset + 8 <= rawBytes.length) {
    const id = rawBytes.toString('ascii', offset, offset + 4);
    const sz = rawBytes.readUInt32LE(offset + 4);
    if (id === 'data') {
      dataStart = offset + 8;
      dataLen = Math.min(sz, rawBytes.length - dataStart);
      break;
    }
    offset += 8 + sz + (sz % 2);
  }
  for (let p = dataStart; p + 1 < dataStart + dataLen; p += 2) {
    const s = rawBytes.readInt16LE(p);
    if (Math.abs(s) >= 32767) clippedSamples += 1;
  }

  for (let ch = 0; ch < wav.channels; ch += 1) {
    const arr = wav.data[ch];
    for (let i = 0; i < arr.length; i += 1) {
      const v = arr[i];
      const a = Math.abs(v);
      if (a > peakLinear) peakLinear = a;
      sumSq += v * v;
      totalSamples += 1;
    }
  }

  const rmsLinear = Math.sqrt(sumSq / Math.max(1, totalSamples));
  const peakDbfs = peakLinear > 1e-12 ? 20 * Math.log10(peakLinear) : -Infinity;
  const rmsDbfs = rmsLinear > 1e-12 ? 20 * Math.log10(rmsLinear) : -Infinity;

  // Attack latency: first frame reaching >= 5% of peak
  const thresh = peakLinear * 0.05;
  let firstHitFrame = wav.frames;
  for (let i = 0; i < wav.frames; i += 1) {
    let frameMax = 0;
    for (let ch = 0; ch < wav.channels; ch += 1) {
      const a = Math.abs(wav.data[ch][i]);
      if (a > frameMax) frameMax = a;
    }
    if (frameMax >= thresh) {
      firstHitFrame = i;
      break;
    }
  }
  const attackMs = (firstHitFrame / wav.sampleRate) * 1000;

  let loopSeamDelta = null;
  if (isLoop && wav.frames > 1) {
    let maxDelta = 0;
    for (let ch = 0; ch < wav.channels; ch += 1) {
      const arr = wav.data[ch];
      const d = Math.abs(arr[0] - arr[arr.length - 1]);
      if (d > maxDelta) maxDelta = d;
    }
    loopSeamDelta = maxDelta;
  }

  return {
    file: basename(filePath),
    sampleRate: wav.sampleRate,
    channels: wav.channels,
    frames: wav.frames,
    durationSec: wav.frames / wav.sampleRate,
    bytes,
    peakLinear,
    peakDbfs,
    rmsDbfs,
    clippedSamples,
    attackMs,
    loopSeamDelta,
    sha256,
  };
}
