/**
 * CLI orchestrator for generating & verifying the 1930s Broadway Vaudeville audio suite
 * of 戏羊羊 (STAGE LAMBS).
 *
 * Usage:
 *   npm run generate:audio             # render all 16 WAVs (1 BGM + 15 SFX) + QA table
 *   node scripts/generate-audio.mjs --only-bgm
 *   node scripts/generate-audio.mjs --only-sfx
 *   node scripts/generate-audio.mjs --only=bomb-boom
 *   node scripts/generate-audio.mjs --only-new
 *   node scripts/generate-audio.mjs --verify
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildJazzBgmScores } from './audio/jazz-bgm-score.mjs';
import { SFX_CATALOG } from './audio/sfx-catalog.mjs';
import { analyzeWav, MASTERING_PRESETS, renderBgm, renderSfx } from './audio/render-pipeline.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = resolve(ROOT, 'public/audio');
const BGM_FILE = 'stage-lambs-bgm.wav';
const FIRST_SCREEN_LIMIT_BYTES = 1_572_864; // 1.5 MiB hard budget (art + 15 SFX WAVs)
const SFX_BUDGET_LIMIT_BYTES = 500_000;
const NEW_SFX_FILES = new Set(['bomb-boom.wav', 'item-vortex.wav', 'item-freeze.wav', 'item-rainbow.wav', 'gimmick-crit.wav']);

function parseCliArgs(argv) {
  const args = new Set(argv);
  const onlyArg = argv.find((a) => a.startsWith('--only='));
  return {
    onlyBgm: args.has('--only-bgm'),
    onlySfx: args.has('--only-sfx'),
    onlyNew: args.has('--only-new'),
    verifyOnly: args.has('--verify'),
    onlyName: onlyArg ? onlyArg.slice('--only='.length).replace(/\.wav$/i, '') : null,
  };
}

function measureFirstScreenArtBytes() {
  const mainPath = resolve(ROOT, 'src/main.js');
  if (!existsSync(mainPath)) return 0;
  const content = readFileSync(mainPath, 'utf8');
  const blockMatch = /const\s+GAME_RESOURCES\s*=\s*\[([\s\S]*?)\];/.exec(content);
  if (!blockMatch) return 0;
  const artMatches = [...blockMatch[1].matchAll(/'(art\/[^']+)'/g)];
  let total = 0;
  for (const m of artMatches) {
    const abs = resolve(ROOT, 'public', m[1]);
    if (existsSync(abs)) total += statSync(abs).size;
  }
  return total;
}

function pad(str, width, right = false) {
  const s = String(str);
  return right ? s.padStart(width) : s.padEnd(width);
}

function printQaReport(metricsList, artBytes) {
  const header = [
    pad('File', 30),
    pad('SR', 6, true),
    pad('Ch', 3, true),
    pad('Dur(s)', 7, true),
    pad('Bytes', 9, true),
    pad('Peak(dB)', 9, true),
    pad('RMS(dB)', 8, true),
    pad('Atk(ms)', 8, true),
    pad('Clip', 5, true),
    pad('SeamDelta', 10, true),
  ].join(' | ');

  console.log('\n' + header);
  console.log('-'.repeat(header.length));

  let sfxBytesTotal = 0;
  let sfxDurTotal = 0;
  let bgmMetric = null;
  const failures = [];

  for (const m of metricsList) {
    const isBgm = m.file === BGM_FILE;
    if (isBgm) {
      bgmMetric = m;
    } else {
      sfxBytesTotal += m.bytes;
      sfxDurTotal += m.durationSec;
    }

    const row = [
      pad(m.file, 30),
      pad(m.sampleRate, 6, true),
      pad(m.channels, 3, true),
      pad(m.durationSec.toFixed(3), 7, true),
      pad(m.bytes, 9, true),
      pad(m.peakDbfs.toFixed(2), 9, true),
      pad(m.rmsDbfs.toFixed(2), 8, true),
      pad(m.attackMs.toFixed(2), 8, true),
      pad(m.clippedSamples, 5, true),
      pad(m.loopSeamDelta === null ? '-' : m.loopSeamDelta.toFixed(6), 10, true),
    ].join(' | ');
    console.log(row);

    if (m.clippedSamples > 0) {
      failures.push(`${m.file}: ${m.clippedSamples} clipped samples`);
    }
    if (m.peakDbfs > -0.4 || m.peakDbfs < -3.0) {
      failures.push(`${m.file}: peakDbfs ${m.peakDbfs.toFixed(2)} out of [-3.0, -0.4]`);
    }
    if (isBgm) {
      if (m.sampleRate !== 24_000 || m.channels !== 2) {
        failures.push(`${m.file}: expected 24000 Hz stereo, got ${m.sampleRate} Hz ${m.channels}ch`);
      }
      if (m.frames !== 614_400) {
        failures.push(`${m.file}: expected 614400 frames (25.600s), got ${m.frames}`);
      }
      if (m.loopSeamDelta === null || m.loopSeamDelta >= 0.005) {
        failures.push(`${m.file}: loopSeamDelta ${m.loopSeamDelta} >= 0.005`);
      }
    } else {
      if (m.sampleRate !== 44_100 || m.channels !== 1) {
        failures.push(`${m.file}: expected 44100 Hz mono, got ${m.sampleRate} Hz ${m.channels}ch`);
      }
      if (m.attackMs > 2.5) {
        failures.push(`${m.file}: attack latency ${m.attackMs.toFixed(2)}ms exceeds 2.5ms`);
      }
    }
  }

  console.log('-'.repeat(header.length));
  if (bgmMetric) {
    console.log(`BGM SHA-256 : ${bgmMetric.sha256}`);
    console.log(`BGM Size    : ${bgmMetric.bytes.toLocaleString('en-US')} B (${(bgmMetric.bytes / 1024).toFixed(1)} KiB) [deferred]`);
  }

  const sfxMetrics = metricsList.filter((m) => m.file !== BGM_FILE);
  if (sfxMetrics.length === SFX_CATALOG.length) {
    const firstScreenTotal = artBytes + sfxBytesTotal;
    const margin = FIRST_SCREEN_LIMIT_BYTES - firstScreenTotal;
    console.log(`SFX Total   : ${sfxMetrics.length} files, ${sfxDurTotal.toFixed(3)}s, ${sfxBytesTotal.toLocaleString('en-US')} B (limit <= ${SFX_BUDGET_LIMIT_BYTES.toLocaleString('en-US')} B)`);
    console.log(`Art (26)    : ${artBytes.toLocaleString('en-US')} B`);
    console.log(`First-Screen: ${firstScreenTotal.toLocaleString('en-US')} B / ${FIRST_SCREEN_LIMIT_BYTES.toLocaleString('en-US')} B (safety margin: +${margin.toLocaleString('en-US')} B / +${(margin / 1024).toFixed(1)} KiB)`);

    if (sfxBytesTotal > SFX_BUDGET_LIMIT_BYTES) {
      failures.push(`SFX total ${sfxBytesTotal} B exceeds ${SFX_BUDGET_LIMIT_BYTES} B budget`);
    }
    if (firstScreenTotal > FIRST_SCREEN_LIMIT_BYTES) {
      failures.push(`First-screen total ${firstScreenTotal} B exceeds ${FIRST_SCREEN_LIMIT_BYTES} B limit`);
    }
  }

  if (failures.length > 0) {
    console.error('\nQA GATE FAILURES:');
    for (const f of failures) console.error(`  - ${f}`);
    process.exitCode = 1;
  } else {
    console.log('\nALL AUDIO QA GATES PASSED.');
  }
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  mkdirSync(OUT_DIR, { recursive: true });

  const allSfxFiles = SFX_CATALOG.map((c) => c.file);
  const allTargets = [BGM_FILE, ...allSfxFiles];

  let renderTargets = [];
  if (!opts.verifyOnly) {
    if (opts.onlyName) {
      const targetFile = `${opts.onlyName}.wav`;
      if (!allTargets.includes(targetFile)) {
        throw new Error(`Unknown audio cue "${opts.onlyName}". Valid targets: ${allTargets.map((f) => f.replace('.wav', '')).join(', ')}`);
      }
      renderTargets = [targetFile];
    } else if (opts.onlyBgm) {
      renderTargets = [BGM_FILE];
    } else if (opts.onlySfx) {
      renderTargets = [...allSfxFiles];
    } else if (opts.onlyNew) {
      renderTargets = allSfxFiles.filter((f) => NEW_SFX_FILES.has(f));
    } else {
      renderTargets = [...allTargets];
    }

    const tmpDir = mkdtempSync(join(tmpdir(), 'jazz-box-audio-'));
    try {
      const specByFile = new Map(SFX_CATALOG.map((s) => [s.file, s]));
      for (const file of renderTargets) {
        const outPath = resolve(OUT_DIR, file);
        if (file === BGM_FILE) {
          console.log(`Rendering BGM: ${file} ...`);
          const { mainScore, brushScore, brushGain } = buildJazzBgmScores();
          renderBgm({
            mainScore,
            brushScore,
            brushGain,
            outPath,
            tmpDir,
            preset: MASTERING_PRESETS.bgmTheater,
          });
        } else {
          const spec = specByFile.get(file);
          console.log(`Rendering SFX: ${file} (${spec.durationSec.toFixed(3)}s) ...`);
          renderSfx(spec, outPath, tmpDir);
        }
      }
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  const inspectFiles = opts.verifyOnly || (!opts.onlyBgm && !opts.onlySfx && !opts.onlyNew && !opts.onlyName)
    ? allTargets
    : renderTargets;

  const missing = inspectFiles.filter((f) => !existsSync(resolve(OUT_DIR, f)));
  if (missing.length > 0) {
    throw new Error(`Missing WAV file(s) in ${OUT_DIR}: ${missing.join(', ')}`);
  }

  const metrics = inspectFiles.map((f) => analyzeWav(resolve(OUT_DIR, f), { isLoop: f === BGM_FILE }));
  const artBytes = measureFirstScreenArtBytes();
  printQaReport(metrics, artBytes);
}

main();
