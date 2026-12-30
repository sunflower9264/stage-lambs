import { execFile } from 'node:child_process';
import { access, readdir, readFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const PROJECT_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIST_ROOT = join(PROJECT_ROOT, 'dist');
const DOCTOR_SCRIPT = join(PROJECT_ROOT, '.agents', 'skills', 'toy', 'scripts', 'toy_doctor.py');
const ICON_PATH = join(PROJECT_ROOT, 'toy-assets', 'icon.png');
const POSTER_CANDIDATES = [
  join(PROJECT_ROOT, 'toy-assets', 'poster.png'),
  join(PROJECT_ROOT, 'toy-assets', 'poster.jpg'),
  join(PROJECT_ROOT, 'toy-assets', 'poster.jpeg'),
];

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const FORBIDDEN_EXACT_NAMES = new Set([
  'sw.js',
  'manifest.webmanifest',
  'toy.yaml',
  'icon-512.png',
]);
const FORBIDDEN_HASHED_ICON_RE = /^icon-512\.[a-f0-9]+\.png$/i;

async function pathExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function listFilesRecursive(dir, prefix = '') {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFilesRecursive(full, rel)));
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
  return files;
}

function isForbiddenDistFile(relPath) {
  const name = basename(relPath);
  if (FORBIDDEN_EXACT_NAMES.has(name)) return true;
  if (FORBIDDEN_HASHED_ICON_RE.test(name)) return true;
  if (name.endsWith('.test.js') || name.endsWith('.md')) return true;
  return false;
}

async function verifySquarePng(filePath) {
  let buffer;
  try {
    buffer = await readFile(filePath);
  } catch {
    throw new Error(`Missing required icon: ${filePath}`);
  }
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error(`Invalid PNG signature: ${filePath}`);
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width <= 0 || height <= 0 || width !== height) {
    throw new Error(`Icon must be a square PNG, got ${width}x${height}: ${filePath}`);
  }
  return { width, height };
}

async function resolvePosterPath() {
  for (const candidate of POSTER_CANDIDATES) {
    if (await pathExists(candidate)) return candidate;
  }
  return null;
}

async function runDoctor(posterPath) {
  const args = [
    DOCTOR_SCRIPT,
    DIST_ROOT,
    '--slug',
    'stage-lambs',
    '--require-root-index',
    '--json',
  ];
  if (posterPath) {
    args.push('--poster', posterPath);
  }

  let stdout;
  try {
    ({ stdout } = await execFileAsync('python3', args, { cwd: PROJECT_ROOT }));
  } catch (error) {
    stdout = error.stdout;
    if (!stdout) {
      throw new Error(`toy_doctor.py failed to run: ${error.stderr || error.message}`);
    }
  }

  let report;
  try {
    report = JSON.parse(stdout);
  } catch (error) {
    throw new Error(`Failed to parse toy_doctor.py JSON output: ${error.message}\n${stdout}`);
  }
  return report;
}

async function main() {
  const failures = [];

  if (!(await pathExists(DIST_ROOT))) {
    console.error('toy-check FAIL: dist/ directory does not exist. Run `npm run build` first.');
    process.exit(1);
  }

  const posterPath = await resolvePosterPath();
  const report = await runDoctor(posterPath);

  if (!report.ok || !Array.isArray(report.findings) || report.findings.length > 0) {
    const findings = Array.isArray(report.findings) ? report.findings : [];
    for (const finding of findings) {
      failures.push(`[toy_doctor ${finding.severity}] ${finding.file}: ${finding.message}`);
    }
    if (findings.length === 0 && !report.ok) {
      failures.push('[toy_doctor] report.ok is false');
    }
  }

  let iconDims = null;
  try {
    iconDims = await verifySquarePng(ICON_PATH);
  } catch (error) {
    failures.push(`[icon] ${error.message}`);
  }

  const distFiles = await listFilesRecursive(DIST_ROOT);
  const forbidden = distFiles.filter(isForbiddenDistFile);
  for (const rel of forbidden) {
    failures.push(`[dist] forbidden file present: ${rel}`);
  }

  if (failures.length > 0) {
    console.error(`toy-check FAIL (${failures.length} issue(s)):`);
    for (const item of failures) {
      console.error(`  - ${item}`);
    }
    process.exit(1);
  }

  const posterNote = posterPath ? `${basename(posterPath)} checked` : 'poster pending';
  console.log(
    `toy-check PASS: 0 errors, 0 warnings, icon.png ${iconDims.width}x${iconDims.height} valid, dist clean (${distFiles.length} files, ${posterNote})`,
  );
}

await main();
