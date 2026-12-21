import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm, rename, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { planEnglishSync, applyEnglishSync, recoverEnglishSync } from '../lib/english-sync.mjs';
import { createStorySources, readProvenance } from '../lib/story-source.mjs';
import { sha256 } from '../catalog/tables.mjs';
import { workspace, put, snapshot, english, revisionA, revisionB } from './source-fixtures.mjs';

test('actual sync CLI defaults to a scoped preview and the Python wrapper forwards explicit apply', async () => {
  const root = await workspace(), run = promisify(execFile);
  const cli = fileURLToPath(new URL('../../vn/tools/sync-english.mjs', import.meta.url));
  const wrapper = fileURLToPath(new URL('../../vn/tools/sync-english.py', import.meta.url));
  try {
    await assert.rejects(run(process.execPath, [cli, '--root=' + root]), (error) => /no implicit bulk refresh/.test(error.stderr));
    const before = await snapshot(root, ['vn/sources/en/scene.txt', 'vn/sources/provenance.json']);
    const migrated = await run(process.execPath, [cli, '--root=' + root, '--migrate-provenance']);
    assert.match(migrated.stdout, /Dry-run/);
    assert.deepEqual(await snapshot(root, Object.keys(before)), before);
    await put(root, 'gamedata/en_US/story/old_scene.txt', english);
    await put(root, 'tools/source-archive/legacy.json', { v: 1, files: [{ key: 'old_scene', language: 'en_US', path: 'gamedata/en_US/story/old_scene.txt', sha256: sha256(english), originalRevision: null }] });
    const command = ['--root=' + root, '--keys=old_scene', '--from-legacy'];
    const preview = await run(process.execPath, [cli, ...command, '--report=' + resolve(root, 'report.json')]);
    assert.match(preview.stdout, /Dry-run/);
    assert.equal(JSON.parse(await readFile(resolve(root, 'report.json'))).entries[0].action, 'add');
    await assert.rejects(readFile(resolve(root, 'vn/sources/en/old_scene.txt')), { code: 'ENOENT' });
    await run('python3', [wrapper, ...command, '--apply']);
    assert.equal((await createStorySources({ root }).english('old_scene')).text, english);
    assert.equal((await snapshot(root, ['vn/sources/en/scene.txt']))['vn/sources/en/scene.txt'], before['vn/sources/en/scene.txt']);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('scoped additions and mixed revisions preserve every unselected original and dry-runs write nothing', async () => {
  const root = await workspace();
  try {
    const protectedFiles = ['vn/sources/en/scene.txt', 'gamedata/es_ES/story/scene.txt'];
    const before = await snapshot(root, [...protectedFiles, 'vn/sources/provenance.json']);
    const requests = [], fetcher = async (url) => { requests.push(url); return new Response(english.replace('Hello', 'New')); };
    const plan = await planEnglishSync({ root, keys: ['new_scene'], revision: revisionB, fetcher });
    assert.equal(requests.length, 1);
    assert.ok(requests[0].endsWith('/en/gamedata/story/new_scene.txt'));
    assert.deepEqual(await snapshot(root, [...protectedFiles, 'vn/sources/provenance.json']), before);
    await applyEnglishSync(plan);
    const manifest = (await readProvenance(root)).manifest;
    assert.equal(manifest.v, 2);
    assert.equal(manifest.files.scene.source.revision, revisionA);
    assert.equal(manifest.files.new_scene.source.revision, revisionB);
    for (const file of protectedFiles) assert.equal((await snapshot(root, [file]))[file], before[file]);
    assert.equal((await createStorySources({ root }).english('new_scene')).text, english.replace('Hello', 'New'));
    assert.ok(!(await readdir(resolve(root, 'vn/sources'))).some((name) => name.startsWith('.sync-')));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('branch names resolve once and source-format, unselected drift and invalid download guards fail closed', async () => {
  const root = await workspace();
  try {
    const requests = [];
    const plan = await planEnglishSync({ root, keys: ['new_a', 'new_b'], revision: 'reviewed-ref', fetcher: async (url) => {
      requests.push(url);
      return new Response(url.includes('api.github.com') ? JSON.stringify({ sha: revisionB }) : english);
    } });
    assert.equal(requests.filter((url) => url.includes('api.github.com')).length, 1);
    assert.ok(requests.slice(1).every((url) => url.includes('/' + revisionB + '/')));
    assert.equal(plan.changes.length, 2);
    for (const bytes of ['', '<html>upstream error</html>', new Uint8Array([255])]) {
      await assert.rejects(planEnglishSync({ root, keys: ['new_a'], revision: revisionB, fetcher: async () => new Response(bytes) }), /empty or HTML|not valid UTF-8/);
    }
    await assert.rejects(planEnglishSync({ root, keys: ['uniequip_test'], revision: revisionB }), /source-format adapter/);
    await put(root, 'tools/catalog/inventory.json', { sources: { chat: { expectedFormat: 'avg-or-prose-unverified', kind: 'story-file' } } });
    await assert.rejects(planEnglishSync({ root, keys: ['chat'], revision: revisionB }), /source-format adapter/);
    await put(root, 'vn/sources/en/scene.txt', 'unselected drift');
    await assert.rejects(planEnglishSync({ root, keys: ['new_a'], revision: revisionB }), /existing pinned bytes/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('recovery restores a partial write but refuses to overwrite later edits', async () => {
  const root = await workspace();
  try {
    const before = await readFile(resolve(root, 'vn/sources/provenance.json'));
    const plan = await planEnglishSync({ root, keys: ['scene', 'new_scene'], revision: revisionB, refresh: true, fetcher: async () => new Response(english.replace('Hello', 'Changed')) });
    const stage = resolve(root, 'vn/sources/.sync-interrupted');
    await put(root, 'vn/sources/.sync-lock', stage + '\n');
    await put(root, 'vn/sources/.sync-interrupted/0.old', english);
    await put(root, 'vn/sources/.sync-interrupted/journal.json', { v: 1, root,
      beforeManifest: before.toString('base64'), afterManifest: JSON.stringify(plan.manifest, null, 2) + '\n',
      files: plan.changes.map((entry, index) => ({ path: entry.path, before: entry.before === null ? null : sha256(entry.before), after: sha256(entry.bytes), backup: entry.before === null ? null : `${index}.old` })) });
    for (const entry of plan.changes) await put(root, entry.path, entry.bytes);
    await put(root, 'vn/sources/en/scene.txt', 'later edit');
    await assert.rejects(recoverEnglishSync(root, stage), /Source changed since interruption/);
    assert.equal(await readFile(resolve(root, 'vn/sources/en/scene.txt'), 'utf8'), 'later edit');
    await put(root, 'vn/sources/en/scene.txt', plan.changes[0].bytes);
    await recoverEnglishSync(root, stage);
    assert.deepEqual(await readFile(resolve(root, 'vn/sources/provenance.json')), before);
    assert.equal(await readFile(resolve(root, 'vn/sources/en/scene.txt'), 'utf8'), english);
    await assert.rejects(readFile(resolve(root, 'vn/sources/en/new_scene.txt')), { code: 'ENOENT' });
    await assert.rejects(readFile(resolve(root, 'vn/sources/.sync-lock')), { code: 'ENOENT' });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('refresh requires explicit intent and refuses edits made after the plan', async () => {
  const root = await workspace();
  try {
    const fetcher = async () => new Response(english.replace('Hello', 'Changed'));
    const plan = await planEnglishSync({ root, keys: ['scene'], revision: revisionB, fetcher });
    assert.equal(plan.report.entries[0].blocked, true);
    await assert.rejects(applyEnglishSync(plan), /--refresh/);
    const allowed = await planEnglishSync({ root, keys: ['scene'], revision: revisionB, refresh: true, fetcher });
    await put(root, 'vn/sources/en/scene.txt', 'concurrent edit');
    await assert.rejects(applyEnglishSync(allowed), /changed after planning/);
    assert.equal(await readFile(resolve(root, 'vn/sources/en/scene.txt'), 'utf8'), 'concurrent edit');
    await put(root, 'vn/sources/en/scene.txt', english);
    await applyEnglishSync(allowed);
    assert.equal((await createStorySources({ root }).english('scene')).record.source.revision, revisionB);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('failed downloads and mid-write errors retain the previous files and exact provenance', async () => {
  const root = await workspace();
  try {
    const files = ['vn/sources/provenance.json', 'vn/sources/en/scene.txt'];
    const before = await snapshot(root, files);
    await assert.rejects(planEnglishSync({ root, keys: ['scene', 'missing'], revision: revisionB, refresh: true,
      fetcher: async (url) => url.includes('/missing.txt') ? new Response('', { status: 404 }) : new Response(english) }), /HTTP 404/);
    assert.deepEqual(await snapshot(root, files), before);
    const plan = await planEnglishSync({ root, keys: ['scene', 'new_scene'], revision: revisionB, refresh: true, fetcher: async () => new Response(english.replace('Hello', 'Changed')) });
    await assert.rejects(applyEnglishSync(plan, { renameFile: async (from, to) => {
      if (to.endsWith('provenance.json')) throw new Error('Injected manifest write failure');
      return rename(from, to);
    } }), /Injected/);
    assert.deepEqual(await snapshot(root, files), before);
    await assert.rejects(readFile(resolve(root, 'vn/sources/en/new_scene.txt')), { code: 'ENOENT' });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('v1 provenance migration changes only metadata; legacy English imports are explicit', async () => {
  const root = await workspace();
  try {
    const bytes = await readFile(resolve(root, 'vn/sources/en/scene.txt'));
    await applyEnglishSync(await planEnglishSync({ root, migrateOnly: true }));
    assert.deepEqual(await readFile(resolve(root, 'vn/sources/en/scene.txt')), bytes);
    assert.equal((await readProvenance(root)).manifest.files.scene.source.revision, revisionA);
    await put(root, 'gamedata/en_US/story/old_scene.txt', english);
    await put(root, 'tools/source-archive/legacy.json', { v: 1, files: [{ key: 'old_scene', language: 'en_US', path: 'gamedata/en_US/story/old_scene.txt', sha256: sha256(english), originalRevision: null }] });
    await assert.rejects(createStorySources({ root }).english('old_scene'), /no pinned English/);
    const candidate = await createStorySources({ root }).legacy('old_scene');
    assert.equal(candidate.publishable, false);
    await applyEnglishSync(await planEnglishSync({ root, keys: ['old_scene'], fromLegacy: true }));
    const pinned = await createStorySources({ root }).english('old_scene');
    assert.equal(pinned.source.kind, 'legacy');
    assert.equal(pinned.source.originalRevision, null);
    assert.equal(pinned.text, english);
  } finally { await rm(root, { recursive: true, force: true }); }
});
