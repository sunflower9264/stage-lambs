#!/usr/bin/env node
/**
 * Thin Node CLI wrapper for scripts/process-art-assets.py and spriteManifest.js generation.
 *
 * Subcommands:
 *   cutout       <input> --output <file> [options]
 *   slice-sheet  <input> --cols <n> --rows <n> --output <file> [options]
 *   resize-webp  <input> --width <w> --height <h> --output <file> [options]
 *   verify       <path-or-dir> [options]
 *   self-test
 *   manifest     [--meta-dir art-src/meta] [--out src/game/render/spriteManifest.js] [--dry-run]
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PYTHON_SCRIPT = path.join(__dirname, 'process-art-assets.py');

const PYTHON_SUBCOMMANDS = new Set(['cutout', 'slice-sheet', 'resize-webp', 'verify', 'self-test']);

function parseFlag(args, name, fallback = null) {
  const idx = args.indexOf(name);
  if (idx === -1 || idx + 1 >= args.length) return fallback;
  return args[idx + 1];
}

function normalizeManifestPath(rawPath, key) {
  const fallback = `art/sprites/${key}.webp`;
  if (!rawPath) return fallback;
  let normalized = String(rawPath).replace(/\\/g, '/').trim();
  const publicIdx = normalized.indexOf('public/');
  if (publicIdx !== -1) {
    normalized = normalized.slice(publicIdx + 'public/'.length);
  }
  const processedIdx = normalized.indexOf('art-src/processed/');
  if (processedIdx !== -1) {
    normalized = `art/${normalized.slice(processedIdx + 'art-src/processed/'.length)}`;
  }
  normalized = normalized.replace(/^\.\//, '').replace(/^\/+/, '');
  if (normalized.startsWith('art-src/')) {
    const subMatch = normalized.match(/(?:^|\/)((?:sprites|ui|bg)\/[^/]+)$/);
    normalized = subMatch ? `art/${subMatch[1]}` : fallback;
  }
  if (/^art\/[^/]+$/.test(normalized)) {
    normalized = `art/sprites/${normalized.slice('art/'.length)}`;
  }
  return normalized || fallback;
}

function generateSpriteManifest(args) {
  const metaDir = path.resolve(ROOT_DIR, parseFlag(args, '--meta-dir', 'art-src/meta'));
  const outFile = path.resolve(ROOT_DIR, parseFlag(args, '--out', 'src/game/render/spriteManifest.js'));
  const dryRun = args.includes('--dry-run');

  if (!fs.existsSync(metaDir)) {
    console.error(`ERROR: metadata directory not found: ${metaDir}`);
    return 1;
  }

  const jsonFiles = fs
    .readdirSync(metaDir)
    .filter((name) => name.endsWith('.json'))
    .sort();

  if (jsonFiles.length === 0) {
    console.error(`ERROR: no .json metadata files found in ${metaDir}`);
    return 1;
  }

  const DEFAULT_CLIPS = {
    'target-sheep-action': {
      appear: [0],
      urgent: [1],
      swell: [2],
      retreat: [3],
    },
  };

  const sheets = {};
  let cellSize = 256;
  for (const file of jsonFiles) {
    const raw = JSON.parse(fs.readFileSync(path.join(metaDir, file), 'utf8'));
    const key = raw.sheetKey || path.basename(file, '.json');
    const fps = raw.fps ?? 12;
    const duration = Math.max(16, Math.round(1000 / Math.max(1, fps)));
    const frameWidth = raw.cellWidth ?? raw.frameWidth ?? 256;
    const frameHeight = raw.cellHeight ?? raw.frameHeight ?? frameWidth;
    cellSize = frameWidth;
    const relPath = normalizeManifestPath(raw.path, key);
    const clips = raw.clips ?? DEFAULT_CLIPS[key];
    const loop = raw.loop ?? !clips;
    const anchorY =
      (raw.align === 'anchor-stabilize' || raw.align === 'bottom-center') && Number.isFinite(raw.padding)
        ? Number(((frameHeight - raw.padding) / frameHeight).toFixed(4))
        : undefined;
    const entry = {
      path: relPath,
      width: raw.width,
      height: raw.height,
      cols: raw.cols,
      rows: raw.rows,
      frameCount: raw.frameCount ?? (raw.frames || []).length,
      frameWidth,
      frameHeight,
      fps,
      loop,
      ...(anchorY !== undefined ? { anchorY } : {}),
      ...(clips ? { clips } : {}),
      ...(raw.continuity ? { continuity: raw.continuity } : {}),
      frames: (raw.frames || []).map((f) => ({
        x: f.x,
        y: f.y,
        w: f.w,
        h: f.h,
        duration: Number.isFinite(f.duration) ? f.duration : duration,
      })),
    };
    sheets[key] = entry;
  }

  const textures = {
    'stage-bg': { path: 'art/bg/stage-bg.webp', width: 720, height: 1280 },
    'board-frame': { path: 'art/ui/board-frame.webp', width: 668, height: 804 },
    'slot-hole': { path: 'art/ui/slot-hole.webp', width: 192, height: 192 },
    'skill-freeze': { path: 'art/sprites/skill-freeze.webp', width: 192, height: 192 },
    'skill-vortex': { path: 'art/sprites/skill-vortex.webp', width: 192, height: 192 },
    'skill-magnet': { path: 'art/sprites/skill-magnet.webp', width: 192, height: 192 },
    'skill-rush': { path: 'art/sprites/skill-rush.webp', width: 192, height: 192 },
    'skill-guard': { path: 'art/sprites/skill-guard.webp', width: 192, height: 192 },
  };

  const manifest = {
    version: 1,
    style: 'jazz-box-pop-1930s',
    cellSize,
    sheets,
    textures,
  };

  const source = [
    '/**',
    ' * Auto-generated by scripts/process-art-assets.mjs manifest. Do not edit by hand.',
    ' * Exact pixel-aligned frame rectangles for 1930s Fleischer / Broadway Theater assets.',
    ' */',
    `export const SPRITE_MANIFEST = ${JSON.stringify(manifest, null, 2)};`,
    '',
    'export function normalizeFrameRect(raw) {',
    '  if (!raw || typeof raw !== \'object\') return null;',
    '  const x = raw.x ?? raw.sx ?? 0;',
    '  const y = raw.y ?? raw.sy ?? 0;',
    '  const w = raw.w ?? raw.sw ?? raw.width ?? 0;',
    '  const h = raw.h ?? raw.sh ?? raw.height ?? 0;',
    '  if (w <= 0 || h <= 0) return null;',
    '  return { x, y, w, h };',
    '}',
    '',
    'export function getSheetFrames(sheetKey, manifest = SPRITE_MANIFEST) {',
    '  const sheet = manifest?.sheets?.[sheetKey];',
    '  if (!sheet || !Array.isArray(sheet.frames) || sheet.frames.length === 0) return [];',
    '  const defaultDuration = Math.max(16, Math.round(1000 / Math.max(1, sheet.fps ?? 12)));',
    '  const out = [];',
    '  for (let i = 0; i < sheet.frames.length; i += 1) {',
    '    const raw = sheet.frames[i];',
    '    const rect = normalizeFrameRect(raw);',
    '    if (!rect) continue;',
    '    const duration = Number.isFinite(raw?.duration) ? Math.max(1, raw.duration) : defaultDuration;',
    '    out.push({ key: sheetKey, index: i, frame: rect, duration });',
    '  }',
    '  return out;',
    '}',
    '',
    'export function getActionClipFrames(sheetKey, clipName, manifest = SPRITE_MANIFEST) {',
    '  const sheet = manifest?.sheets?.[sheetKey];',
    '  const indices = sheet?.clips?.[clipName];',
    '  if (!sheet || !Array.isArray(indices) || indices.length === 0) return [];',
    '  const all = getSheetFrames(sheetKey, manifest);',
    '  const out = [];',
    '  for (const idx of indices) {',
    '    if (all[idx]) out.push(all[idx]);',
    '  }',
    '  return out;',
    '}',
    '',
  ].join('\n');

  if (dryRun) {
    console.log(source);
    return 0;
  }

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, source, 'utf8');
  console.log(`manifest OK: wrote ${Object.keys(sheets).length} sheets -> ${path.relative(ROOT_DIR, outFile)}`);
  return 0;
}

function runPythonSubcommand(argv) {
  const pythonBin = process.env.PYTHON || 'python3';
  const result = spawnSync(pythonBin, [PYTHON_SCRIPT, ...argv], {
    stdio: 'inherit',
    cwd: process.cwd(),
  });
  if (result.error) {
    console.error(`ERROR: failed to execute ${pythonBin}: ${result.error.message}`);
    return 1;
  }
  return result.status ?? 1;
}

function printUsage() {
  console.log(
    [
      'Usage: node scripts/process-art-assets.mjs <command> [args...]',
      '',
      'Commands:',
      '  cutout       Remove solid chroma-key background with edge despill',
      '  slice-sheet  Slice grid sprite sheet into packed WebP + JSON + #1c222e contact sheet',
      '  resize-webp  Crop/resize images to WebP or PNG (optional --cutout)',
      '  verify       Verify assets for key leaks, white borders, clipping, and sizes',
      '  manifest     Generate src/game/render/spriteManifest.js from sheet metadata JSON',
      '  self-test    Run synthetic end-to-end verification tests',
    ].join('\n'),
  );
}

const argv = process.argv.slice(2);
const command = argv[0];

if (!command || command === '--help' || command === '-h') {
  printUsage();
  process.exit(command ? 0 : 1);
}

if (command === 'manifest') {
  process.exit(generateSpriteManifest(argv.slice(1)));
}

if (PYTHON_SUBCOMMANDS.has(command)) {
  process.exit(runPythonSubcommand(argv));
}

console.error(`ERROR: unknown command '${command}'`);
printUsage();
process.exit(1);
