import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rename, readdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { readTables, sha256 } from '../catalog/tables.mjs';
import { seedRoutes } from '../catalog/identity.mjs';
import { createStorySources, sourceRepository, originalPath, spanishPath, upstreamStoryPath } from '../lib/story-source.mjs';
import { workspace, put, snapshot, revisionA, english, spanish } from './source-fixtures.mjs';
import { buildCatalog, PublicationError } from '../../vn/tools/catalog-projection.mjs';
import { validateOutputs, writeCatalog, servedDirectory } from '../../vn/tools/catalog-output.mjs';
import { operatorsFor, topicsFor, resolveRoute, routeFor, groupKey } from '../../vn/catalog.mjs';

const read = async (name) => JSON.parse(await readFile(new URL(name, import.meta.url)));
const publish = { translation: 'translated', intent: 'publish', review: 'pending' };

test('the public projection preserves every released pair, game order and frozen hash without exposing hidden sources', async () => {
  const inventory = await read('../catalog/inventory.json'), routes = await read('../catalog/routes.json');
  const publication = await read('../catalog/publication.json'), published = await read('../catalog/published.json');
  const served = await read('../../vn/data/catalog.json');
  const variables = (await readTables()).story_variables;
  const original = structuredClone(publication);
  const result = await buildCatalog(inventory, routes, variables, { publication, published });
  const { catalog, legacy, audio, report } = result;
  validateOutputs(result, { routes, variables, report });
  assert.deepEqual(publication, original);
  assert.equal(inventory.groups.length, 998);
  assert.equal(inventory.categories.length, 6);
  assert.equal(Object.keys(report.entries).length, 2670);
  // A preview may add stories before the accepted release is advanced.
  // Require the exact selection, in inventory order, including its parent records.
  const expected = inventory.groups.map((g) => ({ ...g, stories: g.stories.filter((s) =>
    publication.stories[s.id]?.intent === 'publish') })).filter((g) => g.stories.length);
  const membership = (groups) => groups.map((g) => [groupKey(g), g.stories.map((s) => s.id)]);
  assert.deepEqual(membership(catalog.groups), membership(expected));
  assert.deepEqual(catalog.categories, inventory.categories.filter((c) => expected.some((g) => g.category === c.id)));
  assert.deepEqual(catalog.operators, inventory.operators.filter((o) => expected.some((g) => g.operatorId === o.id)));
  assert.deepEqual(catalog.topics, inventory.topics.filter((t) => expected.some((g) => g.topicId === t.id)));
  const stories = catalog.groups.flatMap((g) => g.stories);
  const accepted = new Set(Object.values(published.groups).flat());
  assert.ok(accepted.size >= 153, 'retain the original bilingual release');
  const retained = membership(catalog.groups).map(([id, keys]) => [id, keys.filter((key) => accepted.has(key))]);
  assert.deepEqual(Object.fromEntries(retained.filter(([, keys]) => keys.length)), published.groups);
  assert.deepEqual(catalog, served);
  assert.deepEqual(legacy, await read('../../vn/data/legacy-routes.json'));
  assert.deepEqual(audio, await read('../../vn/data/audio.json'));
  assert.equal(Object.keys(legacy.aliases).length, 2670);
  assert.equal(Object.values(legacy.aliases).filter(Boolean).length, stories.length);
  for (const [hash, route] of Object.entries(legacy.aliases)) {
    const key = routes.legacy[hash].story;
    const resolved = resolveRoute(hash, catalog, legacy.aliases);
    assert.equal(resolved.kind, route ? 'story' : 'unavailable');
    if (route) assert.equal(resolved.story.id, key);
    else assert.equal(publication.stories[key]?.intent === 'publish', false);
  }
  assert.equal(resolveRoute(legacy.aliases['#main&main_6&20'], catalog).story.id, 'obt/main/level_main_06-12_end');
  assert.equal(resolveRoute(legacy.aliases['#main&main_6&21'], catalog).story.id, 'obt/main/level_st_06-02');
  for (const story of stories) {
    assert.equal(story.review, publication.stories[story.id].review ?? 'pending', story.id);
    assert.equal(report.entries[story.id].review, story.review);
  }
});

async function fixture(t) {
  const root = await workspace();
  t.after(() => rm(root, { recursive: true, force: true }));
  const story = (id, index) => ({ id, slug: id, title: id, classicHash: '#mini&event&' + index });
  const inventory = { v: 1, baseline: { generated: '2026-12-17' }, source: 'fixture',
    categories: [{ id: 'vignettes' }, { id: 'empty' }], topics: [], operators: [],
    groups: [{ id: 'event', category: 'vignettes', slug: 'event', stories: ['hidden', 'scene', 'draft', 'blocked'].map(story) }],
    sources: {} };
  const publication = { v: 1, stories: { scene: { ...publish } } };
  const published = { v: 1, groups: {} };
  const variables = { sample: 'Sound_Beta_2/Music/sample', unused: 'Sound_Beta_2/Enemy/unused' };
  const provenance = { v: 2, files: {} };
  const add = async (id, en = english, es = spanish) => {
    await put(root, originalPath(id), en);
    await put(root, spanishPath(id), es);
    provenance.files[id] = { format: 'avg', sha256: sha256(en),
      source: { kind: 'git', repository: sourceRepository, revision: revisionA, path: upstreamStoryPath(id) } };
  };
  await add('scene');
  const build = async () => {
    const routes = seedRoutes(inventory);
    for (const group of inventory.groups) for (const s of group.stories) {
      inventory.sources[s.id] ??= { kind: 'story-file', expectedFormat: 'avg', path: upstreamStoryPath(s.id) };
    }
    await put(root, 'vn/sources/provenance.json', provenance);
    const result = await buildCatalog(inventory, routes, variables, { publication, published, sources: createStorySources({ root }) });
    validateOutputs(result, { routes, variables, report: result.report });
    return { result, routes };
  };
  return { root, inventory, publication, published, variables, provenance, add, build };
}

test('requested publication reports every failing key, source path and physical line when available', async (t) => {
  const { root, build, add, publication, provenance, inventory } = await fixture(t);
  await rm(resolve(root, originalPath('scene')));
  const cases = [
    ['missing-es', 'source', 'es'], ['bad-hash', 'source', 'en'], ['unpinned', 'source', 'en'],
    ['unknown-command', 'unsupported', 'es', 2], ['unsupported-en', 'unsupported', 'en', 1],
    ['misaligned', 'alignment', 'es', 1], ['placeholder', 'alignment', 'es', 1],
    ['choice', 'alignment', 'es', 2], ['bad-audio', 'audio', 'en', 1],
    ['module', 'format'], ['chat', 'format'], ['not-translated', 'publication'],
  ];
  for (const [key] of cases) {
    inventory.groups[0].stories.push({ id: key, slug: key });
    publication.stories[key] = { ...publish };
    await add(key);
  }
  await rm(resolve(root, spanishPath('missing-es')));
  await put(root, originalPath('bad-hash'), 'drift');
  delete provenance.files.unpinned;
  await put(root, spanishPath('unknown-command'), 'Hola\n[Unknown()]');
  await add('unsupported-en', '[ShowItem(image="test",is_module=1)]\nHello');
  await put(root, spanishPath('misaligned'), '[Delay(time=1)]\n' + spanish);
  await put(root, spanishPath('placeholder'), spanish.replace('{@nickname}', 'Doctor'));
  await put(root, spanishPath('choice'), spanish.replace('Sí;No', 'Sí'));
  await add('bad-audio', '[PlayMusic(key="$absent")]\nHello', '[PlayMusic(key="$absent")]\nHola');
  inventory.sources.module = { kind: 'table-prose', expectedFormat: 'module-prose' };
  inventory.sources.chat = { kind: 'story-file', expectedFormat: 'avg-or-prose-unverified' };
  publication.stories['not-translated'].translation = 'draft';
  await assert.rejects(build(), (error) => {
    assert.ok(error instanceof PublicationError);
    assert.match(error.message, /scene \(vn\/sources\/en\/scene.txt\)/);
    for (const [key, code, language, line] of cases) {
      const found = error.report.errors.find((e) => e.key === key && e.code === code && e.language === language);
      assert.ok(found?.location && found.detail, key + ' ' + JSON.stringify(error.report.entries[key]));
      if (line) assert.equal(found.line, line);
    }
    return true;
  });
});

test('drafts and blocked sources stay out of the release, even when technically playable or malformed', async (t) => {
  const { build, add, publication, provenance } = await fixture(t);
  await add('draft', '[PlaySound(key="$unused")]\nHello', '[PlaySound(key="$unused")]\nHola');
  await add('blocked');
  await add('hidden');
  provenance.files.blocked.source.revision = 'master';
  publication.stories.draft = { ...publish, translation: 'draft', intent: 'hold' };
  publication.stories.blocked = { ...publish, intent: 'blocked', reason: 'Await source review' };
  const { result: { catalog, audio, legacy, report } } = await build();
  assert.deepEqual(catalog.categories, [{ id: 'vignettes' }]);
  assert.deepEqual(catalog.groups[0].stories.map((s) => s.id), ['scene']);
  assert.equal(Object.hasOwn(catalog.groups[0].stories[0], 'classicHash'), false);
  assert.equal(legacy.aliases['#mini&event&0'], null);
  assert.equal(legacy.aliases['#mini&event&1'], '#/vignettes/event/scene');
  assert.equal(report.entries.hidden.eligible, null);
  assert.equal(report.entries.hidden.review, undefined);
  assert.equal(report.entries.draft.review, undefined);
  assert.equal(catalog.groups[0].stories[0].review, 'pending');
  assert.equal(report.entries.draft.eligible, true);
  assert.equal(report.entries.blocked.eligible, false);
  assert.deepEqual(report.entries.blocked.blockers.map((b) => b.code), ['source', 'blocked']);
  assert.deepEqual(audio, {});
  assert.deepEqual(report.errors, []);
  delete publication.stories.blocked.reason;
  assert.equal((await build()).result.report.entries.blocked.intent, 'blocked');
});

test('missing publication intent, changed membership and dangling requests fail the release guard', async (t) => {
  const { build, published, publication, inventory } = await fixture(t);
  published.groups['vignettes:event'] = ['scene'];
  delete publication.stories.scene;
  await assert.rejects(build(), /Previously published story/);
  publication.stories.scene = { ...publish, intent: 'hold' };
  await assert.rejects(build(), /Previously published story/);
  publication.stories.scene = { ...publish };
  inventory.groups[0].id = 'different';
  await assert.rejects(build(), /disappear from vignettes:event/);
  inventory.groups[0].id = 'event';
  publication.stories.unknown = { ...publish };
  await assert.rejects(build(), /unknown .*No valid matching inventory/);
});

test('publication rejects retired review states', async (t) => {
  const { build, publication } = await fixture(t);
  for (const review of ['approved', 'unknown']) {
    publication.stories.scene.review = review;
    await assert.rejects(build(), /Invalid translation, intent or review state/);
  }
});

test('new translations default to pending and corrections preserve scene review', async (t) => {
  const { add, build, publication } = await fixture(t);
  const scene = publication.stories.scene;
  delete scene.review;
  assert.equal((await build()).result.catalog.groups[0].stories[0].review, 'pending');
  scene.review = 'reviewed';
  const recorded = structuredClone(scene);
  assert.equal((await build()).result.catalog.groups[0].stories[0].review, 'reviewed');
  for (const [en, es] of [[english, spanish.replace('Hola', 'Buenas')], [english.replace('Hello', 'Hi'), spanish]]) {
    await add('scene', en, es);
    const { result } = await build();
    const story = result.catalog.groups[0].stories[0];
    assert.equal(story.review, 'reviewed');
    assert.equal(result.report.entries.scene.review, 'reviewed');
    assert.deepEqual(story.source.hashes, { en: sha256(en), es: sha256(es) });
    assert.deepEqual(publication.stories.scene, recorded);
  }
});

test('a future operator record and a squad with unpublished parent use the same publication and navigation pipeline', async (t) => {
  const { inventory, publication, build, add } = await fixture(t);
  const category = 'integrated-strategies';
  const parent = { id: 'season', slug: 'season-title', topicId: 'season', category, stories: [{ id: 'entry', slug: 'intro' }] };
  const squad = { id: 'team', slug: 'squad', category, topicId: 'season', stories: [{ id: 'chat_avg', slug: 'chat' }] };
  const operator = { id: 'char_test', slug: 'operator', name: 'Test' };
  const record = { id: 'record', slug: 'archive', category: 'operator-records', operatorId: operator.id,
    stories: [{ id: 'record_avg', slug: 'story' }] };
  inventory.categories.push({ id: category }, { id: record.category });
  inventory.topics.push({ id: parent.id, name: 'Season', slug: parent.slug }, { id: 'unused', slug: 'unused' });
  inventory.operators.push(operator, { id: 'other', slug: 'other-operator' });
  inventory.groups.push(parent, squad, record);
  for (const key of ['record_avg', 'chat_avg']) {
    await add(key, '[PlaySound(key="$sample")]\nHello', '[PlaySound(key="$sample")]\nHola');
    publication.stories[key] = { ...publish };
  }
  const { result: { catalog, audio } } = await build();
  assert.deepEqual(catalog.groups.map((g) => g.id), ['event', 'team', 'record']);
  assert.deepEqual(catalog.operators, [operator]);
  assert.deepEqual(catalog.topics, [inventory.topics[0]]);
  assert.deepEqual(audio, { sample: 'Sound_Beta_2/Music/sample' });
  const [topic] = topicsFor(catalog);
  assert.equal(resolveRoute(routeFor(category, topic), catalog).kind, 'topic');
  assert.deepEqual(topic.groups.map((g) => g.id), ['team']);
  assert.equal(resolveRoute(routeFor(category, parent, parent.stories[0]), catalog).kind, 'missing');
  assert.equal(resolveRoute(routeFor(category, squad, squad.stories[0]), catalog).topic.name, 'Season');
  assert.equal(operatorsFor(catalog, record.category)[0].groups[0].id, record.id);
  assert.equal(resolveRoute(routeFor(record.category, operator), catalog).kind, 'operator');
});

test('invalid audio destinations and direct-path traversal cannot reach runtime metadata', async (t) => {
  const { build, add, variables } = await fixture(t);
  variables.sample = 'https://example.invalid/untrusted.mp3';
  for (const key of ['$sample', 'Sound_Beta_2/../bad', '']) {
    await add('scene', '[PlayMusic(key="' + key + '")]\nHello', '[PlayMusic(key="' + key + '")]\nHola');
    await assert.rejects(build(), /audio key|sound mapping/);
  }
});

test('staging rejects inconsistent sets and rolls back a failed replacement without touching unrelated files', async (t) => {
  const { build, root, variables, add } = await fixture(t);
  const output = resolve(root, 'candidate');
  const { result, routes } = await build();
  const options = { routes, variables };
  await writeCatalog(output, result, options);
  const names = ['audio.json', 'catalog.json', 'legacy-routes.json'];
  const before = await snapshot(output, names);
  await add('scene', '[PlaySound(key="$sample")]\nHello', '[PlaySound(key="$sample")]\nHola');
  const updated = (await build()).result;
  const broken = structuredClone(updated);
  broken.legacy.aliases['#mini&event&1'] = null;
  await assert.rejects(writeCatalog(output, broken, options), /Incorrect legacy/);
  assert.deepEqual(await snapshot(output, names), before);
  await assert.rejects(writeCatalog(output, { ...updated, audio: {} }, options), /Invalid audio/);
  assert.deepEqual(await snapshot(output, names), before);
  await assert.rejects(writeCatalog(output, updated, { ...options, renameDirectory: async (from, to) => {
    if (from.endsWith('/next')) throw new Error('Injected failure during promotion');
    return rename(from, to);
  } }), /Injected failure/);
  assert.deepEqual(await snapshot(output, names), before);
  await writeCatalog(output, updated, options);
  assert.deepEqual(JSON.parse(await readFile(resolve(output, 'audio.json'))), updated.audio);
  assert.deepEqual((await readdir(output)).sort(), names);
  await put(output, 'other.txt', 'preserve');
  await assert.rejects(writeCatalog(output, updated, options), /unrelated files/);
  assert.equal(await readFile(resolve(output, 'other.txt'), 'utf8'), 'preserve');
  await assert.rejects(writeCatalog(servedDirectory, updated, {
    ...options, full: true, renameDirectory: () => assert.fail('Development data must never replace the public catalog'),
  }), /separate directory/);
});
