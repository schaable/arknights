import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { projectRoot, originalPath, spanishPath } from '../lib/story-source.mjs';
import { releaseFiles, siteHashes } from '../lib/release.mjs';

const run = promisify(execFile);
const catalog = JSON.parse(await readFile(join(projectRoot, 'vn/data/catalog.json')));

test('release only includes local covers referenced by published collections, operators and topics', () => {
  const data = structuredClone(catalog);
  const local = (path) => ({ provider: 'local', path });
  data.groups[0].cover = local('generated/future.png');
  data.topics.push({ cover: local('topic.png') });
  data.operators.push({ cover: local('operator.png') });
  const files = releaseFiles(data);
  for (const name of ['generated/future.png', 'topic.png', 'operator.png']) assert.ok(files.has('vn/assets/covers/' + name));
  for (const name of ['../tools/secret.png', 'sources.json', '/private.png', 'generated/../draft.png', ['array.png']]) {
    data.groups[0].cover = local(name);
    assert.throws(() => releaseFiles(data), /Invalid local cover/);
  }
  data.groups[0].cover = null;
  data.groups[0].stories[0].vn = false;
  assert.throws(() => releaseFiles(data), /Unpublished story/);
});

test('package is reproducible, complete and refuses to overwrite unrelated or modified files', async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), 'vn-release-'));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const output = join(tmp, 'release'), site = join(output, 'site');
  const build = (dir = output) => run(process.execPath, ['tools/package-reader.mjs', '--output-dir=' + dir], { cwd: projectRoot });
  await build();
  const manifest = () => readFile(join(output, 'manifest.json'), 'utf8');
  const first = await manifest();
  const files = await siteHashes(site);
  assert.deepEqual(files, JSON.parse(first).files);
  for (const name of ['index.html', '.nojekyll', 'favicon.ico', 'LICENSE', 'NOTICE.txt', 'vn/index.html',
    'vn/reader.css', 'vn/app.mjs', 'vn/data/catalog.json', 'vn/data/audio.json', 'vn/data/legacy-routes.json']) assert.ok(files[name], name);
  const stories = catalog.groups.flatMap((group) => group.stories);
  assert.equal(Object.keys(files).filter((name) => name.endsWith('.txt') && name !== 'NOTICE.txt').length, 2 * stories.length);
  for (const { id, source } of stories) {
    assert.equal(files[originalPath(id)], source.hashes.en);
    assert.equal(files[spanishPath(id)], source.hashes.es);
  }
  for (const file of Object.keys(files)) {
    assert.doesNotMatch(file, /(^|\/)(tools|tests|design|\.claude|node_modules|\.git|\.github)\/|\.md$|provenance\.json/);
    if (file.endsWith('.mjs')) {
      const code = await readFile(join(site, file), 'utf8');
      for (const [, dependency] of code.matchAll(/from ['"]\.\/([^'"]+)['"]/g)) assert.ok(files['vn/' + dependency], dependency);
    }
  }
  await build();
  assert.equal(await manifest(), first);
  await assert.rejects(build(''), /nonempty output directory/);
  await assert.rejects(build(site), /Use a new output directory/);
  await mkdir(join(site, 'local'));
  await assert.rejects(build(), /Unexpected empty directory/);
  await writeFile(join(site, 'local', 'notes.txt'), 'keep');
  await assert.rejects(build(), /modified reader package/);
  assert.equal(await readFile(join(site, 'local', 'notes.txt'), 'utf8'), 'keep');
  assert.equal(await manifest(), first);
});
