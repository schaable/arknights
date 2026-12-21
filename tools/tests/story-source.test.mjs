import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createStorySources, normalizeProvenance, projectRoot, originalPath, storyKey } from '../lib/story-source.mjs';
import { localSources } from '../catalog/coverage.mjs';
import { sourceMetadata } from '../../vn/tools/source-metadata.mjs';
import { extractSegments } from '../lib/avg-parse.mjs';
import { workspace, put, snapshot, english, spanish } from './source-fixtures.mjs';
const run = promisify(execFile);

test('pinned resolution preserves original bytes, physical lines and translation offsets', async () => {
  const root = await workspace();
  try {
    const sources = createStorySources({ root }), source = await sources.english('scene');
    assert.equal(source.text, english);
    assert.deepEqual(source.bytes, Buffer.from(english));
    assert.equal((await sources.spanish('scene')).text, spanish);
    assert.deepEqual(extractSegments(source.text), extractSegments(english));
    const metadata = await sourceMetadata('scene', {}, sources);
    assert.deepEqual(metadata.compatible, ['es', 'en']);
    assert.equal(metadata.hashes.en, source.sha256);
    assert.equal(metadata.languages.en, source.url);
    assert.equal(metadata.aligned, true);
    await put(root, originalPath('scene'), english + 'drift');
    await assert.rejects(sources.english('scene'), /checksum mismatch/);
    assert.ok((await sourceMetadata('scene', {}, sources)).issues.some((issue) => issue.language === 'en' && issue.code === 'source'));
    await assert.rejects(sources.english('unknown'), /no pinned English/);
    await assert.rejects(sources.english('uniequip_test'), /table prose/);
    for (const key of ['../secret', 'scene.txt', '/scene', 'a//b', 'a\\b']) assert.throws(() => storyKey(key), /invalid/);
    await assert.rejects(sources.selectKeys({ keys: '' }), /empty/);
    await assert.rejects(sources.selectKeys({ scope: 'does_not_exist' }), /no story keys matched/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('translation export and TM reconstruction use pinned English offline without writing sources', async () => {
  const root = await workspace();
  const cli = fileURLToPath(new URL('../translate.mjs', import.meta.url));
  const files = ['vn/sources/en/scene.txt', 'vn/sources/provenance.json', 'gamedata/es_ES/story/scene.txt', 'tools/tm.es.json', 'tools/glossary.es.json'];
  try {
    const before = await snapshot(root, files);
    const command = ['--import', resolve(root, 'no-network.mjs'), cli, '--root=' + root, '--keys=scene'];
    const checked = await run(process.execPath, [...command, '--check']);
    assert.match(checked.stdout, /MATCH scene/);
    await run(process.execPath, [...command, '--export', resolve(root, 'gaps.json')]);
    assert.deepEqual(JSON.parse(await readFile(resolve(root, 'gaps.json'), 'utf8')), {});
    assert.deepEqual(await snapshot(root, files), before);
    await put(root, 'tools/tm.es.json', {});
    await assert.rejects(run(process.execPath, [...command, '--check']), (error) => /never calls a translation API/.test(error.stderr));
    await put(root, 'tools/glossary.es.json', { overrides: { 'scene::s0': { source: 'stale original', translation: 'Texto' } } });
    await assert.rejects(run(process.execPath, [...command, '--export', resolve(root, 'bad.json')]), (error) => /override source no longer matches/.test(error.stderr));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('all maintained English originals and runtime metadata share the same per-file identity', async () => {
  const sources = createStorySources(), manifest = normalizeProvenance(JSON.parse(await readFile(resolve(projectRoot, 'vn/sources/provenance.json'))));
  const catalog = JSON.parse(await readFile(resolve(projectRoot, 'vn/data/catalog.json')));
  const translated = catalog.groups.flatMap((g) => g.stories).filter((s) => s.vn);
  const pinned = (await localSources(projectRoot)).pinned;
  assert.deepEqual(pinned.sort(), Object.keys(manifest.files).sort());
  const published = new Set(translated.map((s) => s.id));
  for (const key of pinned) if (!published.has(key)) await sources.english(key);
  for (const story of translated) {
    const original = await sources.english(story.id);
    assert.equal(original.sha256, manifest.files[story.id].sha256);
    assert.equal(original.sha256, story.source.hashes.en);
    assert.equal(original.url, story.source.languages.en);
  }
});
