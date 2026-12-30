import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { buildProject, contentFingerprint } from './build.mjs';

async function createFixtureProject() {
  const root = await mkdtemp(join(tmpdir(), 'stage-lambs-build-'));
  const publicRoot = join(root, 'public');
  const srcRoot = join(root, 'src');

  await mkdir(join(publicRoot, 'art', 'bg'), { recursive: true });
  await mkdir(join(publicRoot, 'art', 'ui'), { recursive: true });
  await mkdir(join(publicRoot, 'audio'), { recursive: true });
  await mkdir(join(srcRoot, 'game'), { recursive: true });

  await writeFile(join(publicRoot, 'art', 'icon-192.png'), Buffer.from('png-icon-bytes'));
  await writeFile(join(publicRoot, 'art', 'bg', 'stage-bg.webp'), Buffer.from('webp-bg-bytes'));
  await writeFile(join(publicRoot, 'art', 'ui', 'loading-crest.webp'), Buffer.from('webp-crest-bytes'));
  await writeFile(join(publicRoot, 'audio', 'tap.wav'), Buffer.from('wav-tap-bytes'));
  await writeFile(join(publicRoot, 'art', '.DS_Store'), Buffer.from('junk'));
  await writeFile(join(publicRoot, 'art', 'sw.js'), Buffer.from('ignored'));

  await writeFile(
    join(srcRoot, 'styles.css'),
    [
      ':root { --bg: url("../art/bg/stage-bg.webp"); }',
      ".crest { background: url('../art/ui/loading-crest.webp') center no-repeat; }",
      '.inline { background: url("data:image/png;base64,AAAA"); }',
    ].join('\n'),
  );

  await writeFile(
    join(srcRoot, 'assetUrl.js'),
    [
      'export const ASSET_MANIFEST = Object.freeze({});',
      'export function resolveAssetUrl(path) {',
      '  return ASSET_MANIFEST[path] ?? path;',
      '}',
      '',
    ].join('\n'),
  );

  await writeFile(
    join(srcRoot, 'game', 'leaf.js'),
    'export const LEAF_VALUE = 1;\n',
  );

  await writeFile(
    join(srcRoot, 'game', 'sibling.js'),
    'export const SIBLING_VALUE = 42;\n',
  );

  await writeFile(
    join(srcRoot, 'game', 'middle.js'),
    "export { LEAF_VALUE } from './leaf.js';\n",
  );

  await writeFile(
    join(srcRoot, 'game', 'leaf.test.js'),
    'throw new Error("test file must not be emitted");\n',
  );

  await writeFile(
    join(srcRoot, 'main.js'),
    [
      "import { resolveAssetUrl } from './assetUrl.js';",
      "import { LEAF_VALUE } from './game/middle.js';",
      "import { SIBLING_VALUE } from './game/sibling.js';",
      "console.log(resolveAssetUrl('art/bg/stage-bg.webp'), LEAF_VALUE, SIBLING_VALUE);",
      '',
    ].join('\n'),
  );

  await writeFile(
    join(root, 'index.html'),
    [
      '<!doctype html>',
      '<html lang="zh-CN">',
      '<head>',
      '  <title>Fixture</title>',
      '  <link rel="icon" href="art/icon-192.png">',
      '  <link rel="stylesheet" href="./src/styles.css">',
      '  <link rel="preload" as="image" href="art/bg/stage-bg.webp">',
      '  <link rel="preload" as="image" href="art/ui/loading-crest.webp">',
      '</head>',
      '<body>',
      '  <script src="https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js" defer></script>',
      '  <script type="module" src="./src/main.js"></script>',
      '</body>',
      '</html>',
      '',
    ].join('\n'),
  );

  return {
    root,
    distRoot: join(root, 'dist'),
    publicRoot,
  };
}

test('contentFingerprint is deterministic and never returns all digits', () => {
  const sample = Buffer.from('stage-lambs-fingerprint-check');
  const fp1 = contentFingerprint(sample);
  const fp2 = contentFingerprint(sample);
  assert.equal(fp1, fp2);
  assert.match(fp1, /^[a-f0-9]{8}$/);
  assert.equal(/^\d+$/.test(fp1), false);

  // Find a buffer whose raw SHA-256 prefix is all digits and verify the guard.
  let allDigitInput = null;
  for (let i = 0; i < 100000; i += 1) {
    const candidate = Buffer.from(`probe-${i}`);
    const rawHex = createHash('sha256').update(candidate).digest('hex').slice(0, 8);
    if (/^\d+$/.test(rawHex)) {
      allDigitInput = { candidate, rawHex };
      break;
    }
  }
  assert.ok(allDigitInput, 'expected to find an all-digit sha256 prefix');
  const guarded = contentFingerprint(allDigitInput.candidate);
  assert.equal(guarded, `a${allDigitInput.rawHex.slice(1)}`);
  assert.equal(/^\d+$/.test(guarded), false);
});

test('buildProject hashes art/audio/CSS/JS topologically, injects ASSET_MANIFEST, and rewrites index.html', async (t) => {
  const fixture = await createFixtureProject();
  t.after(() => rm(fixture.root, { recursive: true, force: true }));

  const result = await buildProject({
    projectRoot: fixture.root,
    distRoot: fixture.distRoot,
    publicRoot: fixture.publicRoot,
  });

  // Art & audio hashed, dotfiles & sw.js excluded
  assert.equal(Object.keys(result.assetMap).length, 4);
  assert.match(result.assetMap['art/bg/stage-bg.webp'], /^art\/bg\/stage-bg\.[a-f0-9]{8}\.webp$/);
  assert.match(result.assetMap['audio/tap.wav'], /^audio\/tap\.[a-f0-9]{8}\.wav$/);
  assert.equal(result.assetMap['art/.DS_Store'], undefined);
  assert.equal(result.assetMap['art/sw.js'], undefined);

  // Test files excluded from JS build
  assert.equal(result.jsMap['src/game/leaf.test.js'], undefined);

  // CSS rewritten with hashed art URLs and data: preserved
  assert.match(result.cssFile, /^src\/styles\.[a-f0-9]{8}\.css$/);
  const builtCss = await readFile(join(fixture.distRoot, result.cssFile), 'utf8');
  assert.ok(builtCss.includes(`../${result.assetMap['art/bg/stage-bg.webp']}`));
  assert.ok(builtCss.includes(`../${result.assetMap['art/ui/loading-crest.webp']}`));
  assert.ok(builtCss.includes('url("data:image/png;base64,AAAA")'));

  // assetUrl.<fp>.js has ASSET_MANIFEST injected
  const assetUrlFile = result.jsMap['src/assetUrl.js'];
  assert.match(assetUrlFile, /^src\/assetUrl\.[a-f0-9]{8}\.js$/);
  const builtAssetUrl = await readFile(join(fixture.distRoot, assetUrlFile), 'utf8');
  assert.ok(builtAssetUrl.includes(result.assetMap['art/bg/stage-bg.webp']));
  assert.ok(builtAssetUrl.includes(result.assetMap['audio/tap.wav']));

  // Topological JS import rewriting
  const builtMiddle = await readFile(join(fixture.distRoot, result.jsMap['src/game/middle.js']), 'utf8');
  const leafBase = result.jsMap['src/game/leaf.js'].split('/').pop();
  assert.ok(builtMiddle.includes(`'./${leafBase}'`));

  const builtMain = await readFile(join(fixture.distRoot, result.jsMap['src/main.js']), 'utf8');
  assert.ok(builtMain.includes(`'./${assetUrlFile.split('/').pop()}'`));
  assert.ok(builtMain.includes(`'./game/${result.jsMap['src/game/middle.js'].split('/').pop()}'`));
  assert.ok(builtMain.includes(`'./game/${result.jsMap['src/game/sibling.js'].split('/').pop()}'`));

  // index.html rewritten, external SDK URL preserved
  const builtHtml = await readFile(join(fixture.distRoot, 'index.html'), 'utf8');
  assert.ok(builtHtml.includes(`href="${result.assetMap['art/icon-192.png']}"`));
  assert.ok(builtHtml.includes(`href="./${result.cssFile}"`));
  assert.ok(builtHtml.includes(`href="${result.assetMap['art/bg/stage-bg.webp']}"`));
  assert.ok(builtHtml.includes(`src="./${result.jsMap['src/main.js']}"`));
  assert.ok(builtHtml.includes('src="https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js"'));
});

test('buildProject is deterministic across consecutive runs', async (t) => {
  const fixture = await createFixtureProject();
  t.after(() => rm(fixture.root, { recursive: true, force: true }));

  const first = await buildProject({
    projectRoot: fixture.root,
    distRoot: fixture.distRoot,
    publicRoot: fixture.publicRoot,
  });
  const second = await buildProject({
    projectRoot: fixture.root,
    distRoot: fixture.distRoot,
    publicRoot: fixture.publicRoot,
  });

  assert.deepEqual(second.assetMap, first.assetMap);
  assert.equal(second.cssFile, first.cssFile);
  assert.deepEqual(second.jsMap, first.jsMap);
  assert.equal(second.indexBytes, first.indexBytes);
});

test('modifying a leaf JS file only changes that leaf and its importers', async (t) => {
  const fixture = await createFixtureProject();
  t.after(() => rm(fixture.root, { recursive: true, force: true }));

  const before = await buildProject({
    projectRoot: fixture.root,
    distRoot: fixture.distRoot,
    publicRoot: fixture.publicRoot,
  });

  await writeFile(join(fixture.root, 'src', 'game', 'leaf.js'), 'export const LEAF_VALUE = 2;\n');

  const after = await buildProject({
    projectRoot: fixture.root,
    distRoot: fixture.distRoot,
    publicRoot: fixture.publicRoot,
  });

  // Changed: leaf -> middle -> main
  assert.notEqual(after.jsMap['src/game/leaf.js'], before.jsMap['src/game/leaf.js']);
  assert.notEqual(after.jsMap['src/game/middle.js'], before.jsMap['src/game/middle.js']);
  assert.notEqual(after.jsMap['src/main.js'], before.jsMap['src/main.js']);

  // Unchanged: art, audio, CSS, sibling JS, assetUrl JS
  assert.deepEqual(after.assetMap, before.assetMap);
  assert.equal(after.cssFile, before.cssFile);
  assert.equal(after.jsMap['src/game/sibling.js'], before.jsMap['src/game/sibling.js']);
  assert.equal(after.jsMap['src/assetUrl.js'], before.jsMap['src/assetUrl.js']);
});

test('missing CSS url() reference throws a build error', async (t) => {
  const fixture = await createFixtureProject();
  t.after(() => rm(fixture.root, { recursive: true, force: true }));

  await writeFile(
    join(fixture.root, 'src', 'styles.css'),
    '.broken { background: url("../art/ui/does-not-exist.webp"); }\n',
  );

  await assert.rejects(
    () =>
      buildProject({
        projectRoot: fixture.root,
        distRoot: fixture.distRoot,
        publicRoot: fixture.publicRoot,
      }),
    /Missing CSS url\(\) asset/,
  );
});
