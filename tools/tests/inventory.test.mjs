import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { routeFor, resolveRoute, operatorsFor, topicsFor, isOperatorCategory } from '../../vn/catalog.mjs';
import { routeAllocator, validateRoutes } from '../catalog/identity.mjs';
import { validateInventory, retainMissing, inventoryChanges } from '../catalog/inventory.mjs';
import { readTables, tableNames, sha256 } from '../catalog/tables.mjs';
import { auditCoverage, localSources } from '../catalog/coverage.mjs';
import { normalizeTables } from '../catalog/normalize.mjs';
import { buildCatalog } from '../../vn/tools/catalog-projection.mjs';
const read = async (name) => JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'));
const catalog = await read('../catalog/inventory.json');
const routes = await read('../catalog/routes.json');
const tables = await readTables();
const covers = await read('../../vn/tools/cover-assets.json');

test('released inventory, source identities and every legacy alias are preserved', async () => {
  validateInventory(catalog, routes);
  assert.equal(catalog.groups.length, 998);
  assert.equal(Object.keys(catalog.sources).length, 2670);
  assert.equal(catalog.categories.length, 6);
  const chapters = catalog.groups.filter((g) => g.category === 'main');
  assert.equal(chapters.length, 18);
  assert.deepEqual(chapters.map((g) => g.chapter), [...chapters.map((g) => g.chapter)].sort((a, b) => a - b));
  assert.equal(Object.keys(routes.legacy).length, 2670);
  assert.deepEqual(routes.legacy['#main&main_6&20'], { group: 'main:main_6', story: 'obt/main/level_main_06-12_end' });
  assert.deepEqual(routes.legacy['#main&main_6&21'], { group: 'main:main_6', story: 'obt/main/level_st_06-02' });
  assert.deepEqual(catalog.topics.map((t) => t.id), ['rogue_0', 'rogue_1', 'rogue_2', 'rogue_3', 'rogue_4', 'rogue_5']);
  for (const source of Object.values(catalog.sources)) for (const ref of source.references) {
    const value = ref.pointer.slice(1).split('/').map((s) => s.replaceAll('~1', '/').replaceAll('~0', '~'))
      .reduce((value, key) => value?.[key], tables[ref.table]);
    assert.notEqual(value, undefined, `${ref.table}:${ref.pointer}`);
  }
});

test('full development projection keeps every story and published audio with aliases in the registry alone', async () => {
  const built = await buildCatalog(catalog, routes, tables.story_variables, {
    full: true, publication: await read('../catalog/publication.json'), published: await read('../catalog/published.json'),
  });
  assert.deepEqual(built.catalog.categories, catalog.categories);
  assert.deepEqual(built.catalog.groups.map((g) => [g.id, g.stories.map((s) => s.id)]),
    catalog.groups.map((g) => [g.id, g.stories.map((s) => s.id)]));
  for (const g of built.catalog.groups) for (const story of g.stories) {
    assert.equal(Object.hasOwn(story, 'classicHash'), false);
    const group = g.category + ':' + g.id;
    const { classicHash } = routes.groups[group].stories[story.id];
    assert.deepEqual(routes.legacy[classicHash], { group, story: story.id });
  }
  assert.deepEqual(built.audio, await read('../../vn/data/audio.json'));
});

test('upstream title/order changes cannot reassign historical routes or numeric bookmarks', () => {
  const changed = structuredClone(tables);
  const main = changed.story_review_table.main_6;
  main.name = 'Changed title';
  main.infoUnlockDatas.forEach((s, index) => { s.storySort = -index; s.storyName = 'Changed story title'; });
  const before = JSON.stringify(routes);
  const normalized = normalizeTables(changed, routes, covers);
  const group = normalized.catalog.groups.find((g) => g.id === 'main_6');
  assert.notDeepEqual(group.stories.map((s) => s.id), catalog.groups.find((g) => g.id === 'main_6').stories.map((s) => s.id));
  assert.equal(group.slug, routes.groups['main:main_6'].slug);
  for (const story of group.stories) assert.equal(story.slug, routes.groups['main:main_6'].stories[story.id].slug);
  for (const [hash, target] of Object.entries(routes.legacy)) assert.deepEqual(normalized.routes.legacy[hash], target);
  assert.equal(JSON.stringify(routes), before, 'normalization cannot mutate maintained reservations');
});

test('unpublished route reservations survive collisions and unsafe aliases are rejected', () => {
  const allocator = routeAllocator(routes);
  const hidden = catalog.groups.find((g) => g.category === 'operator-records');
  assert.notEqual(allocator.group(hidden.category, 'new-group', hidden.slug).slug, hidden.slug);
  assert.notEqual(allocator.operator('char_test', hidden.slug).slug, hidden.slug);
  const group = catalog.groups.find((g) => g.id === 'main_6');
  const first = group.stories[0];
  assert.throws(() => allocator.story('main', 'main_6', 'new-story', first.slug, '#main&main_6&20'), /alias conflict/);
  const added = allocator.story('main', 'main_6', 'new-story', first.slug);
  assert.notEqual(added.slug, first.slug);
  assert.deepEqual(allocator.story('main', 'main_6', 'new-story', 'changed title'), added);
  validateRoutes(allocator.routes);
  const broken = structuredClone(routes);
  broken.legacy['#main&main_6&20'].story = first.id;
  assert.throws(() => validateRoutes(broken), /Retargeted/);
});

test('missing upstream groups and stories retain their complete maintained records', () => {
  const candidate = structuredClone(catalog);
  const removed = candidate.groups.pop();
  const story = candidate.groups[0].stories.pop();
  const changes = inventoryChanges(catalog, candidate);
  assert.ok(changes.missingUpstream.includes(story.id));
  const retained = retainMissing(catalog, candidate);
  assert.deepEqual(retained.groups.find((g) => g.id === removed.id), removed);
  assert.deepEqual(retained.groups[0].stories.find((s) => s.id === story.id), story);
  validateInventory(retained, routes);
});

test('coverage reports real omissions, table prose and internal IDs without invented sources', async () => {
  const local = await localSources(new URL('../../', import.meta.url).pathname);
  // Coverage records availability at inventory capture. Later pins are verified
  // against provenance separately and do not change the original table snapshot.
  const pinned = Object.keys(catalog.sources).filter((key) => catalog.sources[key].english === 'pinned-local');
  for (const key of pinned) assert.ok(local.pinned.includes(key), 'missing baseline original: ' + key);
  const coverage = auditCoverage(catalog, tables, { ...local, pinned });
  assert.deepEqual(coverage.sourceRecords, catalog.sources);
  delete coverage.sourceRecords;
  assert.deepEqual(coverage, await read('../catalog/coverage.json'));
  assert.ok(coverage.omitted.some((s) => s.key === 'obt/guide/beg/1a_guide_1to2'));
  assert.ok(coverage.internalReferences.some((r) => r.value === 'text_scene_1'));
  assert.ok(!coverage.omitted.some((s) => s.key === 'text_scene_1' || s.key.startsWith('act13side_avg_')));
  const module = catalog.sources.uniequip_002_folivo;
  assert.equal(module.kind, 'table-prose');
  assert.equal(module.rawSha256, sha256(tables.uniequip_table.equipDict.uniequip_002_folivo.uniEquipDesc));
  assert.ok(Object.values(catalog.sources).some((s) => s.english === 'legacy-local-candidate'));
  const normalized = normalizeTables(tables, routes, covers);
  const changes = inventoryChanges(catalog, normalized.catalog);
  assert.ok(changes.added.length > 0, 'newer captured tables are a candidate update, not the released inventory');
  assert.deepEqual(changes.missingUpstream, []);
});

test('source locks reject changed compressed and restored inputs before normalization', async () => {
  const directory = await mkdtemp(resolve(tmpdir(), 'inventory-lock-'));
  try {
    await mkdir(resolve(directory, 'snapshots'));
    const raw = Buffer.from('{}\n'), compressed = gzipSync(raw);
    await writeFile(resolve(directory, 'snapshots/table.gz'), compressed);
    const lock = { v: 1, files: Object.fromEntries(tableNames.map((name) => [name, {
      archive: 'snapshots/table.gz', archiveSha256: sha256(compressed), sha256: sha256(raw), bytes: raw.length,
    }])) };
    assert.equal(Object.keys(await readTables(undefined, { lock, base: directory })).length, 7);
    await writeFile(resolve(directory, 'snapshots/table.gz'), 'corrupt');
    await assert.rejects(readTables(undefined, { lock, base: directory }), /Archive checksum mismatch/);
    await writeFile(resolve(directory, 'story_review_table.json'), '{"changed":true}');
    await assert.rejects(readTables(directory, { lock, base: directory }), /Source checksum mismatch/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('catalog routes round-trip uniquely for all categories, collections and stories', () => {
  const routes = new Set();
  for (const category of catalog.categories) {
    assert.equal(resolveRoute(routeFor(category), catalog).kind, 'category');
    assert.ok(catalog.groups.some((g) => g.category === category.id));
    for (const operator of operatorsFor(catalog, category)) {
      const url = routeFor(category, operator);
      assert.equal(routes.has(url), false, url); routes.add(url);
      const route = resolveRoute(url, catalog);
      assert.equal(route.kind, 'operator');
      assert.equal(route.operator.id, operator.id);
      assert.ok(route.operator.groups.every((g) => g.category === category.id && g.operatorId === operator.id));
      assert.equal(resolveRoute(url + '/unknown', catalog).kind, 'missing');
    }
  }
  for (const g of catalog.groups) {
    const url = routeFor(g.category, g);
    assert.equal(routes.has(url), false); routes.add(url);
    assert.equal(resolveRoute(url, catalog).group.id, g.id);
    for (const story of g.stories) {
      const path = routeFor(g.category, g, story);
      assert.equal(routes.has(path), false, path); routes.add(path);
      const route = resolveRoute(path, catalog);
      assert.equal(route.story.id, story.id);
      assert.equal(route.kind, story.vn ? 'story' : 'unavailable');
    }
  }
  for (const url of ['#/unknown', '#/%E0%A4%A', '#/main/invalid', '#/main/chapter-0/invalid', '#/main/chapter-0/prologue-1/extra', '#main&main_0&0']) {
    assert.equal(resolveRoute(url, catalog).kind, 'missing', url);
  }
  assert.equal(resolveRoute('', catalog).kind, 'home');
  assert.equal(resolveRoute('#/', catalog).kind, 'home');
  assert.equal(resolveRoute('#/vignettes/children-of-ursus/habits', catalog).story.id, 'activities/act10d5/level_act10d5_st01');
});

test('IS topics contain each collection once, in topic/squad order, with existing story routes', () => {
  const topics = topicsFor(catalog);
  const groups = catalog.groups.filter((g) => g.category === 'integrated-strategies');
  assert.equal(topics.length, 6);
  assert.deepEqual(topics.map((topic) => topic.id), ['rogue_0', 'rogue_1', 'rogue_2', 'rogue_3', 'rogue_4', 'rogue_5']);
  assert.deepEqual(topics.flatMap((topic) => topic.groups.map((g) => g.id)).sort(), groups.map((g) => g.id).sort());
  assert.deepEqual(topicsFor(catalog, 'main'), []);
  for (const topic of topics) {
    const main = topic.groups[0];
    assert.equal(main.id, topic.id);
    assert.deepEqual(topic.cover, main.cover);
    assert.equal(resolveRoute(routeFor(main.category, topic), catalog).kind, 'topic');
    assert.deepEqual(topic.groups.slice(1).map((g) => g.id),
      topic.groups.slice(1).map((_, index) => `${topic.id}_month_team_${index + 1}`));
    for (const g of topic.groups) {
      assert.equal(g.topicId, topic.id);
      assert.equal(resolveRoute(routeFor(g.category, g), catalog).topic.id, topic.id);
      for (const story of g.stories) {
        const route = resolveRoute(routeFor(g.category, g, story), catalog);
        assert.equal(route.topic.id, topic.id);
        assert.equal(route.group.id, g.id);
        assert.equal(route.story.id, story.id);
      }
    }
  }
  const future = structuredClone(catalog);
  const squad = future.groups.find((g) => g.id === 'rogue_1_month_team_1');
  squad.stories[0].vn = true;
  const route = resolveRoute(routeFor(squad.category, squad, squad.stories[0]), future);
  assert.equal(route.kind, 'story');
  assert.equal(route.topic.id, 'rogue_1');
  assert.equal(resolveRoute('#/integrated-strategies/phantom-crimson-solitaire/unknown', catalog).kind, 'missing');
});

test('operator pages cover every archive/module exactly once using playable operator identities', () => {
  const ids = new Set(catalog.operators.map((o) => o.id));
  assert.equal(ids.size, catalog.operators.length);
  for (const category of catalog.categories) {
    const operators = operatorsFor(catalog, category);
    if (!isOperatorCategory(category)) { assert.deepEqual(operators, []); continue; }
    const groups = catalog.groups.filter((g) => g.category === category.id);
    assert.deepEqual(operators.flatMap((o) => o.groups.map((g) => g.id)).sort(), groups.map((g) => g.id).sort());
    for (const operator of operators) {
      assert.ok(operator.id.startsWith('char_'));
      assert.ok(operator.cover?.path.includes(operator.id));
      assert.ok(operator.groups.length);
      for (const g of operator.groups) {
        assert.ok(g.title.startsWith(operator.name + ' · '));
        assert.equal(resolveRoute(routeFor(category, g), catalog).operator.id, operator.id);
        for (const story of g.stories) assert.equal(resolveRoute(routeFor(category, g, story), catalog).operator.id, operator.id);
      }
    }
  }
  const ami = operatorsFor(catalog, 'operator-modules').find((o) => o.name === 'Amiya');
  assert.deepEqual(ami.groups.map((g) => g.id).sort(), ['uniequip_002_amiya', 'uniequip_002_amiya2', 'uniequip_002_amiya3']);
  assert.equal(resolveRoute('#/operator-records/magallan', catalog).operator.id, 'char_248_mgllan');
  assert.equal(resolveRoute('#/operator-records/soaring-dragon-a-cycle-of-life/cycle-of-life', catalog).story.id, 'obt/memory/story_mgllan_1_1');
  assert.equal(resolveRoute('#/operator-records/blazing-sun-starting-point', catalog).operator.name, 'Nearl the Radiant Knight');
  assert.equal(resolveRoute('#/main/magallan', catalog).kind, 'missing');
  for (const category of ['operator-records', 'operator-modules']) {
    const available = new Set(operatorsFor(catalog, category).map((o) => o.id));
    const absent = catalog.operators.find((o) => !available.has(o.id));
    assert.equal(resolveRoute(routeFor(category, absent), catalog).kind, 'missing');
  }
});

