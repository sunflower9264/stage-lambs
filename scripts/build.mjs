import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_PROJECT_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MAX_INDEX_HTML_BYTES = 1024 * 1024;

const SKIPPED_PUBLIC_FILES = new Set([
  '.DS_Store',
  'sw.js',
  'manifest.webmanifest',
  'toy.yaml',
]);

const CSS_URL_RE = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;
const HTML_ATTR_RE = /(\b(?:href|src)\s*=\s*)(['"])([^'"]+)\2/gi;
const JS_SPECIFIER_RE = new RegExp(
  [
    String.raw`\/\/[^\n]*`,
    String.raw`\/\*[\s\S]*?\*\/`,
    String.raw`((?:^|[\n;])[ \t]*import\s+[^;'"]+?from\s*)(['"])(\.\.?\/[^'"]+)\2`,
    String.raw`((?:^|[\n;])[ \t]*export\s+(?:\*(?:\s+as\s+[$\w]+)?|\{[^}]*\})\s*from\s*)(['"])(\.\.?\/[^'"]+)\2`,
    String.raw`((?:^|[\n;])[ \t]*import\s*)(['"])(\.\.?\/[^'"]+)\2`,
  ].join('|'),
  'g',
);

export function contentFingerprint(buffer) {
  const hex = createHash('sha256').update(buffer).digest('hex').slice(0, 8);
  return /^\d+$/.test(hex) ? `a${hex.slice(1)}` : hex;
}

function fingerprintedName(posixRelPath, fp) {
  const dir = posix.dirname(posixRelPath);
  const ext = posix.extname(posixRelPath);
  const stem = posix.basename(posixRelPath, ext);
  const fileName = `${stem}.${fp}${ext}`;
  return dir === '.' ? fileName : `${dir}/${fileName}`;
}

function isExternalOrSpecialUrl(url) {
  const trimmed = url.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  return (
    trimmed.startsWith('#')
    || lower.startsWith('http://')
    || lower.startsWith('https://')
    || lower.startsWith('//')
    || lower.startsWith('data:')
    || lower.startsWith('blob:')
    || lower.startsWith('mailto:')
    || lower.startsWith('tel:')
    || lower.startsWith('javascript:')
  );
}

function splitUrlSuffix(rawUrl) {
  const match = rawUrl.match(/^([^?#]*)(.*)$/);
  return { pathPart: match[1], suffix: match[2] };
}

async function collectFiles(rootDir, prefixPosix, filter) {
  let entries;
  try {
    entries = await readdir(rootDir, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }

  const results = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = join(rootDir, entry.name);
    const relPosix = prefixPosix ? `${prefixPosix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      const nested = await collectFiles(fullPath, relPosix, filter);
      results.push(...nested);
    } else if (entry.isFile() && filter(entry.name, relPosix)) {
      results.push({ fullPath, relPosix });
    }
  }
  return results;
}

async function writeHashedFile(distRoot, relPosix, data) {
  const targetPath = join(distRoot, ...relPosix.split('/'));
  await mkdir(resolve(targetPath, '..'), { recursive: true });
  await writeFile(targetPath, data);
}

function parseRelativeSpecifiers(source) {
  const specifiers = [];
  JS_SPECIFIER_RE.lastIndex = 0;
  let match;
  while ((match = JS_SPECIFIER_RE.exec(source)) !== null) {
    const spec = match[3] ?? match[6] ?? match[9];
    if (spec) specifiers.push(spec);
  }
  return specifiers;
}

function rewriteRelativeSpecifiers(source, fromRelPosix, jsMap) {
  const fromDir = posix.dirname(fromRelPosix);
  JS_SPECIFIER_RE.lastIndex = 0;
  return source.replace(
    JS_SPECIFIER_RE,
    (full, p1, q1, s1, p2, q2, s2, p3, q3, s3) => {
      const prefix = p1 ?? p2 ?? p3;
      const quote = q1 ?? q2 ?? q3;
      const spec = s1 ?? s2 ?? s3;
      if (!spec) return full;

      const targetRel = posix.normalize(posix.join(fromDir, spec));
      const hashedTarget = jsMap.get(targetRel);
      if (!hashedTarget) {
        throw new Error(`Missing JS module dependency in ${fromRelPosix}: ${spec} (resolved: ${targetRel})`);
      }
      const relHashed = posix.relative(fromDir, hashedTarget);
      const normalized = relHashed.startsWith('.') ? relHashed : `./${relHashed}`;
      return `${prefix}${quote}${normalized}${quote}`;
    },
  );
}

function topoSortModules(moduleList, depsByModule) {
  const state = new Map(); // 0/undefined = unvisited, 1 = visiting, 2 = visited
  const order = [];

  function visit(rel, stack) {
    const current = state.get(rel);
    if (current === 2) return;
    if (current === 1) {
      const cycleStart = stack.indexOf(rel);
      const cycle = [...stack.slice(cycleStart), rel].join(' -> ');
      throw new Error(`Circular JS module dependency detected: ${cycle}`);
    }
    state.set(rel, 1);
    stack.push(rel);
    for (const dep of depsByModule.get(rel)) {
      if (!depsByModule.has(dep)) {
        throw new Error(`Missing JS module dependency in ${rel}: ${dep}`);
      }
      visit(dep, stack);
    }
    stack.pop();
    state.set(rel, 2);
    order.push(rel);
  }

  for (const rel of moduleList) {
    visit(rel, []);
  }
  return order;
}

export async function buildProject({
  projectRoot = DEFAULT_PROJECT_ROOT,
  distRoot = resolve(projectRoot, 'dist'),
  publicRoot = resolve(projectRoot, 'public'),
} = {}) {
  await rm(distRoot, { recursive: true, force: true });
  await mkdir(distRoot, { recursive: true });

  // Pass 1: public/art/** and public/audio/**
  const assetFiles = [];
  for (const bucket of ['art', 'audio']) {
    const found = await collectFiles(
      join(publicRoot, bucket),
      bucket,
      (name) => !SKIPPED_PUBLIC_FILES.has(name),
    );
    assetFiles.push(...found);
  }
  assetFiles.sort((a, b) => a.relPosix.localeCompare(b.relPosix));

  const assetMap = {};
  for (const file of assetFiles) {
    const buffer = await readFile(file.fullPath);
    const fp = contentFingerprint(buffer);
    const hashedRel = fingerprintedName(file.relPosix, fp);
    await writeHashedFile(distRoot, hashedRel, buffer);
    assetMap[file.relPosix] = hashedRel;
  }

  // Pass 2: src/styles.css
  const cssSourcePath = join(projectRoot, 'src', 'styles.css');
  const cssRaw = await readFile(cssSourcePath, 'utf8');
  const cssRewritten = cssRaw.replace(CSS_URL_RE, (full, quote, rawUrl) => {
    const trimmed = rawUrl.trim();
    if (isExternalOrSpecialUrl(trimmed)) return full;
    if (trimmed.startsWith('/')) {
      throw new Error(`Root-relative CSS url() is forbidden in src/styles.css: ${trimmed}`);
    }
    const { pathPart, suffix } = splitUrlSuffix(trimmed);
    const resolved = posix.normalize(posix.join('src', pathPart));
    const hashedTarget = assetMap[resolved];
    if (!hashedTarget) {
      throw new Error(`Missing CSS url() asset in src/styles.css: ${trimmed} (resolved: ${resolved})`);
    }
    const relFromSrc = posix.relative('src', hashedTarget);
    return `url(${quote}${relFromSrc}${suffix}${quote})`;
  });
  const cssBuffer = Buffer.from(cssRewritten, 'utf8');
  const cssHashedRel = fingerprintedName('src/styles.css', contentFingerprint(cssBuffer));
  await writeHashedFile(distRoot, cssHashedRel, cssBuffer);

  // Pass 3: src/**/*.js (excluding *.test.js and *.md)
  const jsFiles = await collectFiles(
    join(projectRoot, 'src'),
    'src',
    (name) => name.endsWith('.js') && !name.endsWith('.test.js'),
  );
  jsFiles.sort((a, b) => a.relPosix.localeCompare(b.relPosix));

  const sourceByModule = new Map();
  const depsByModule = new Map();
  for (const file of jsFiles) {
    const text = await readFile(file.fullPath, 'utf8');
    sourceByModule.set(file.relPosix, text);
    const fromDir = posix.dirname(file.relPosix);
    const deps = parseRelativeSpecifiers(text).map((spec) => posix.normalize(posix.join(fromDir, spec)));
    depsByModule.set(file.relPosix, deps);
  }

  const topoOrder = topoSortModules(
    jsFiles.map((file) => file.relPosix),
    depsByModule,
  );

  const jsMap = new Map();
  const serializedAssetMap = JSON.stringify(assetMap);
  for (const relPosix of topoOrder) {
    let text = sourceByModule.get(relPosix);
    if (relPosix === 'src/assetUrl.js') {
      if (!text.includes('Object.freeze({})')) {
        throw new Error('src/assetUrl.js must contain Object.freeze({}) for manifest injection');
      }
      text = text.replace('Object.freeze({})', `Object.freeze(${serializedAssetMap})`);
    }
    const rewritten = rewriteRelativeSpecifiers(text, relPosix, jsMap);
    const jsBuffer = Buffer.from(rewritten, 'utf8');
    const hashedRel = fingerprintedName(relPosix, contentFingerprint(jsBuffer));
    await writeHashedFile(distRoot, hashedRel, jsBuffer);
    jsMap.set(relPosix, hashedRel);
  }

  // Pass 4: index.html
  const indexRaw = await readFile(join(projectRoot, 'index.html'), 'utf8');
  const indexRewritten = indexRaw.replace(HTML_ATTR_RE, (full, prefix, quote, rawUrl) => {
    const trimmed = rawUrl.trim();
    if (isExternalOrSpecialUrl(trimmed)) return full;
    if (trimmed.startsWith('/')) {
      throw new Error(`Root-relative local URL is forbidden in index.html: ${trimmed}`);
    }
    const { pathPart, suffix } = splitUrlSuffix(trimmed);
    const normalized = posix.normalize(pathPart);
    const hashedTarget = assetMap[normalized]
      ?? (normalized === 'src/styles.css' ? cssHashedRel : undefined)
      ?? jsMap.get(normalized);
    if (!hashedTarget) {
      throw new Error(`Missing local asset referenced in index.html: ${trimmed} (resolved: ${normalized})`);
    }
    const outPath = trimmed.startsWith('./') ? `./${hashedTarget}` : hashedTarget;
    return `${prefix}${quote}${outPath}${suffix}${quote}`;
  });

  const indexBuffer = Buffer.from(indexRewritten, 'utf8');
  if (indexBuffer.byteLength >= MAX_INDEX_HTML_BYTES) {
    throw new Error(`dist/index.html exceeds 1MB limit (${indexBuffer.byteLength} bytes)`);
  }
  await writeHashedFile(distRoot, 'index.html', indexBuffer);

  return {
    assetMap,
    cssFile: cssHashedRel,
    jsMap: Object.fromEntries(jsMap),
    indexBytes: indexBuffer.byteLength,
  };
}

const isDirectRun = Boolean(
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url),
);

if (isDirectRun) {
  const result = await buildProject();
  console.log(
    `Built dist/ (${Object.keys(result.assetMap).length} assets, ${Object.keys(result.jsMap).length} JS modules, 1 CSS, index.html ${result.indexBytes} B)`,
  );
}
