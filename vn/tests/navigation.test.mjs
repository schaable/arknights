import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readerCatalog, routeFor, resolveRoute, groupKey, groupStats } from '../catalog.mjs';
import { createProgressStore, STORAGE_KEY, LEGACY_KEY, normalizeStore, cleanPreferences } from '../storage.mjs';
import { parseScript, buildTimeline, validateProgress } from '../script.mjs';
import { scriptSignature } from '../compatibility.mjs';
import { recentGroups, resumeStory } from '../library.mjs';
const catalog = JSON.parse(await readFile(new URL('../data/catalog.json', import.meta.url)));
const audio = JSON.parse(await readFile(new URL('../data/audio.json', import.meta.url)));
const group = (id) => catalog.groups.find((g) => g.id === id);
const prologue = group('main_0').stories[0];
const memory = () => {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
};
const progress = (line, read = false) => ({ line, read, answers: {}, updated: line * 1000 });

test('volume preferences default for existing saves, validate values, and preserve story progress', () => {
  for (const volume of [undefined, null, '30', NaN, Infinity]) assert.equal(cleanPreferences({ volume }).volume, 55);
  for (const [volume, expected] of [[0, 0], [100, 100], [-10, 0], [120, 100], [32.7, 33]]) {
    assert.equal(cleanPreferences({ volume }).volume, expected);
  }
  const storage = memory();
  storage.setItem(LEGACY_KEY, JSON.stringify({ v: 1, preferences: { sound: true } }));
  const store = createProgressStore(storage, catalog);
  assert.equal(store.snapshot().preferences.volume, 55);
  store.save(group('main_0'), prologue, progress(42));
  const before = store.snapshot().groups;
  store.preferences({ ...store.snapshot().preferences, volume: 0 });
  const restored = createProgressStore(storage, catalog).snapshot();
  assert.equal(restored.preferences.volume, 0);
  assert.equal(restored.preferences.sound, true);
  assert.deepEqual(restored.groups, before);
});

test('Auto speed defaults for older saves and persists validated rates without changing progress', () => {
  for (const autoSpeed of [undefined, null, '2', 0, -1, 4, NaN, Infinity]) {
    assert.equal(cleanPreferences({ autoSpeed }).autoSpeed, 1);
  }
  const storage = memory();
  storage.setItem(LEGACY_KEY, JSON.stringify({ v: 1, preferences: { speed: 25 } }));
  const store = createProgressStore(storage, catalog);
  assert.equal(store.snapshot().preferences.autoSpeed, 1);
  store.save(group('main_0'), prologue, progress(42));
  store.save(group('main_1'), group('main_1').stories[0], progress(12));
  const before = store.snapshot().groups;
  for (const autoSpeed of [0.5, 1, 1.5, 2, 3]) {
    store.preferences({ ...store.snapshot().preferences, autoSpeed });
    const restored = createProgressStore(storage, catalog).snapshot();
    assert.equal(restored.preferences.autoSpeed, autoSpeed);
    assert.equal(restored.preferences.speed, 25, 'typing speed remains independent');
    assert.deepEqual(restored.groups, before);
  }
});

test('the public catalog only offers translated stories in the published order', () => {
  assert.deepEqual(catalog.categories.map((c) => c.id).sort(), [...new Set(catalog.groups.map((g) => g.category))].sort());
  assert.equal(group('main_0').stories[1].slug, 'prologue-2');
  assert.equal(group('main_1').stories[0].slug, '1-1-before');
  assert.ok(catalog.groups.every((g) => g.stories.length && g.stories.every((s) => !s.classicHash && s.vn && s.spanish)));
  assert.deepEqual(readerCatalog(catalog), catalog);
});

test('legacy progress migrates once, keeps preferences, and never destroys the v1 backup', () => {
  const storage = memory();
  const legacy = { v: 1, preferences: { language: 'en', speed: 0, nickname: 'Test', motion: true },
    stories: { [prologue.id]: { ...progress(157), answers: { 151: '1' } } } };
  storage.setItem(LEGACY_KEY, JSON.stringify(legacy));
  const store = createProgressStore(storage, catalog);
  assert.equal(store.group(group('main_0')).resume, prologue.id);
  assert.equal(store.group(group('main_0')).stories[prologue.id].line, 157);
  assert.equal(store.snapshot().preferences.language, 'en');
  assert.equal(storage.getItem(LEGACY_KEY), JSON.stringify(legacy));
  store.save(group('main_0'), prologue, progress(160));
  assert.equal(createProgressStore(storage, catalog).group(group('main_0')).stories[prologue.id].line, 160);
});

test('chapter and event saves are independent, browsing is read-only, restart is local', () => {
  const storage = memory(), store = createProgressStore(storage, catalog);
  const groups = ['main_0', 'main_1', 'act10d5', 'act9d0', 'act4d0'].map(group);
  groups.forEach((g, i) => store.save(g, g.stories[0], progress(i + 10, true)));
  const first = groups[0], second = first.stories[1];
  store.save(first, second, progress(42));
  assert.equal(store.group(first).resume, second.id);
  assert.equal(store.group(first).stories[prologue.id].line, 10);
  const bytes = storage.getItem(STORAGE_KEY);
  groups.forEach((g) => store.group(g)); store.snapshot();
  assert.equal(storage.getItem(STORAGE_KEY), bytes, 'browsing must not change saves');
  store.save(first, second, progress(1));
  assert.equal(store.group(first).stories[prologue.id].read, true);
  groups.slice(1).forEach((g, i) => assert.equal(store.group(g).stories[g.stories[0].id].line, i + 11));
  const stats = groupStats(first, store.group(first));
  assert.equal(stats.read, 1); assert.equal(stats.total, 14);
  const reloaded = createProgressStore(storage, catalog);
  assert.equal(reloaded.group(first).stories[second.id].line, 1);
});

test('saves merge other tabs; malformed/blocked storage stays usable', () => {
  const storage = memory(), a = createProgressStore(storage, catalog), b = createProgressStore(storage, catalog);
  a.save(group('main_0'), prologue, progress(10));
  b.save(group('main_1'), group('main_1').stories[0], progress(20));
  assert.equal(a.snapshot().groups[groupKey(group('main_1'))].stories[group('main_1').stories[0].id].line, 20);
  storage.setItem(STORAGE_KEY, '{oops');
  assert.deepEqual(createProgressStore(storage, catalog).snapshot().groups, {});
  const blocked = createProgressStore(undefined, catalog);
  assert.equal(blocked.save(group('main_0'), prologue, progress(10)), false);
  assert.equal(blocked.group(group('main_0')).stories[prologue.id].line, 10);
  const dirty = normalizeStore({ v: 2, preferences: { speed: -1 }, groups: { [groupKey(group('main_0'))]: {
    resume: 'nonexistent', stories: { [prologue.id]: { line: -5 }, '../invalid': progress(5) },
  } } }, catalog);
  assert.deepEqual(dirty.groups, {}); assert.equal(dirty.preferences.speed, 45);
});

test('a filtered catalog only exposes live bookmarks and preserves hidden records across tabs', () => {
  const storage = memory(), full = createProgressStore(storage, catalog);
  const g = group('main_0'), [visible, hidden] = g.stories, other = group('main_1');
  const partial = { ...g, stories: [visible] };
  const filtered = { categories: catalog.categories, groups: [partial] };
  const bookmark = { ...progress(157), answers: { 143: '2' }, structure: 'b'.repeat(64) };
  full.save(g, hidden, bookmark);
  full.save(other, other.stories[0], progress(200));
  const original = full.snapshot().groups;
  const tab = createProgressStore(storage, filtered);
  assert.deepEqual(tab.snapshot().groups, original);
  assert.deepEqual(recentGroups(filtered, tab), []);
  assert.deepEqual(tab.group(g).stories, {});
  assert.equal(tab.group(other).resume, null);
  assert.equal(resolveRoute(routeFor(g.category, g, hidden), filtered).kind, 'missing');
  assert.equal(tab.save(g, hidden, progress(1)), false);
  assert.equal(tab.setRead(other, other.stories[0], false), false);
  assert.equal(tab.preferences({ language: 'en' }), true);
  assert.deepEqual(full.snapshot().groups, original, 'preferences preserve hidden resume targets and timestamps');
  tab.save(partial, visible, progress(25));
  full.save(g, hidden, { ...bookmark, updated: 900000 });
  full.preferences({ volume: 7 });
  tab.preferences({ language: 'es' });
  assert.equal(tab.snapshot().preferences.volume, 7);
  assert.equal(tab.group(partial).resume, visible.id);
  assert.equal(tab.group(partial).updated, 25000);
  assert.deepEqual(recentGroups(filtered, tab), [partial]);
  const reloaded = createProgressStore(storage, catalog);
  assert.equal(reloaded.group(g).resume, hidden.id);
  assert.deepEqual(reloaded.group(g).stories[hidden.id], { ...bookmark, updated: 900000 });
  assert.deepEqual(reloaded.group(g).stories[visible.id], progress(25));
  assert.deepEqual(reloaded.group(other), original[groupKey(other)]);
});

test('v1 migration holds unknown story IDs until publication and leaves the backup unchanged', () => {
  const storage = memory(), g = group('main_0'), hidden = group('main_1').stories[0];
  const legacy = { v: 1, stories: { [prologue.id]: progress(7), [hidden.id]: progress(15) } };
  const bytes = JSON.stringify(legacy);
  storage.setItem(LEGACY_KEY, bytes);
  const filtered = createProgressStore(storage, { groups: [g] });
  assert.deepEqual(filtered.snapshot().legacyStories, { [hidden.id]: progress(15) });
  filtered.save(g, prologue, progress(11));
  const restored = createProgressStore(storage, catalog);
  assert.deepEqual(restored.group(group('main_1')).stories[hidden.id], progress(15));
  assert.equal(restored.group(g).stories[prologue.id].line, 11);
  assert.equal(restored.snapshot().legacyStories, undefined);
  restored.setRead(group('main_1'), hidden, false);
  assert.deepEqual(createProgressStore(storage, catalog).group(group('main_1')).stories[hidden.id], { read: false, updated: 15000 });
  assert.equal(storage.getItem(LEGACY_KEY), bytes);
});

test('unknown groups with old manual marks retain null resume and timestamps across writes', () => {
  const storage = memory(), g = group('main_0');
  const unknown = { resume: null, updated: 42, stories: { 'future/story': { read: true, updated: 21 } } };
  storage.setItem(STORAGE_KEY, JSON.stringify({ v: 2, groups: { 'future:collection': unknown } }));
  const tab = createProgressStore(storage, catalog);
  assert.equal(tab.save(g, prologue, progress(3)), true);
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)).groups['future:collection'], unknown);
});

test('a damaged v1 backup stays untouched and a later malformed v2 update preserves the in-memory position', () => {
  const g = group('main_0'), storage = memory();
  storage.setItem(LEGACY_KEY, '{"v":1,"stories":[]}');
  const legacy = createProgressStore(storage, catalog);
  assert.equal(legacy.save(g, prologue, progress(10)), false);
  assert.equal(storage.getItem(STORAGE_KEY), null);
  assert.equal(storage.getItem(LEGACY_KEY), '{"v":1,"stories":[]}');
  const damaged = '{"v":2,"groups":{"other:group":{"stories":{"invalid":{"line":0}}}}}';
  storage.setItem(STORAGE_KEY, '{"v":2,"groups":{}}');
  const tab = createProgressStore(storage, catalog);
  assert.equal(tab.save(g, prologue, progress(10)), true);
  storage.setItem(STORAGE_KEY, damaged);
  assert.equal(tab.preferences({ speed: 0 }), false);
  assert.deepEqual(tab.group(g).stories[prologue.id], progress(10));
  assert.equal(storage.getItem(STORAGE_KEY), damaged);
});

test('unreadable progress is never replaced, including when a v1 backup exists or corruption appears later', () => {
  const g = group('main_0');
  const invalidStory = (story) => JSON.stringify({ v: 2, groups: { 'future:group': { stories: { unknown: story } } } });
  for (const bytes of ['', 'null', '{broken', '{}', '{"v":3,"groups":{}}', '{"v":2,"groups":[]}',
    '{"v":2,"groups":{"future:key":{}}}', '{"v":2,"groups":{},"preferences":{"volume":"oops"}}',
    invalidStory({ line: -1 }), invalidStory({ line: 3, answers: { 1: 2 } }),
    invalidStory({ line: 3, structure: 'bad' }), invalidStory({ read: true, updated: -1 })]) {
    const storage = memory();
    storage.setItem(LEGACY_KEY, JSON.stringify({ v: 1, stories: { [prologue.id]: progress(10) } }));
    storage.setItem(STORAGE_KEY, bytes);
    const store = createProgressStore(storage, catalog);
    assert.equal(store.save(g, prologue, progress(25)), false, bytes);
    assert.equal(store.preferences({ language: 'en' }), false);
    assert.equal(store.snapshot().preferences.language, 'en');
    assert.deepEqual(store.group(g).stories[prologue.id], progress(25));
    assert.equal(storage.getItem(STORAGE_KEY), bytes);
  }
  const storage = memory(), tab = createProgressStore(storage, catalog);
  tab.save(g, prologue, progress(12));
  storage.setItem(STORAGE_KEY, 'bad');
  assert.equal(tab.setRead(g, prologue, true), false);
  assert.equal(storage.getItem(STORAGE_KEY), 'bad');
  let writes = 0;
  const denied = createProgressStore({ getItem() { throw new Error('Denied'); }, setItem() { writes++; } }, catalog);
  assert.equal(denied.preferences({ language: 'en' }), false);
  assert.equal(writes, 0);
});

test('quota failure keeps local changes in memory and a retry preserves unrelated saves', () => {
  const storage = memory(), g = group('main_0'), other = group('main_1');
  const tab = createProgressStore(storage, catalog), second = createProgressStore(storage, catalog);
  const write = storage.setItem;
  storage.setItem = () => { throw new Error('Quota'); };
  assert.equal(tab.save(g, prologue, progress(10)), false);
  assert.equal(tab.save(g, g.stories[1], progress(20)), false);
  assert.equal(tab.save(g, prologue, progress(34)), false);
  assert.equal(tab.preferences({ nickname: 'In memory' }), false);
  assert.equal(tab.snapshot().preferences.nickname, 'In memory');
  assert.equal(tab.group(g).stories[prologue.id].line, 34);
  storage.setItem = write;
  second.save(other, other.stories[0], progress(2));
  assert.equal(tab.preferences({ language: 'en' }), true);
  const restored = second.snapshot();
  assert.deepEqual(restored.groups[groupKey(other)].stories[other.stories[0].id], progress(2));
  assert.deepEqual(restored.groups[groupKey(g)].stories[prologue.id], progress(34));
  assert.equal(restored.groups[groupKey(g)].resume, prologue.id);
  assert.equal(restored.preferences.nickname, 'In memory');
});

test('continue reading keeps only the latest active collection per category without reviving older bookmarks', () => {
  const sample = { categories: catalog.categories, groups: catalog.categories.flatMap((category, index) => [0, 1].map((number) => ({
    category: category.id, id: `${index}-${number}`, stories: [{ id: `${index}-${number}`, vn: true }],
  }))) };
  const storage = memory(), store = createProgressStore(storage, sample);
  sample.groups.forEach((g, index) => store.save(g, g.stories[0], progress(index + 1)));
  const expected = sample.groups.filter((_, index) => index % 2 === 1).reverse();
  assert.deepEqual(recentGroups(sample, store), expected);
  store.setRead(sample.groups[0], sample.groups[0].stories[0], true);
  assert.deepEqual(recentGroups(sample, store), expected.filter((g) => g.category !== sample.groups[0].category), 'completing the latest collection hides that section');
  const unavailable = sample.groups.at(-1);
  unavailable.stories[0].vn = false;
  assert.deepEqual(recentGroups(sample, store), expected.filter((g) => ![sample.groups[0].category, unavailable.category].includes(g.category)), 'an unavailable position does not revive an older collection');
  assert.equal(Object.keys(store.snapshot().groups).length, sample.groups.length, 'older bookmarks remain saved');
});

test('manual completion survives reload and continues to the next story without inventing its progress', () => {
  const storage = memory(), store = createProgressStore(storage, catalog), g = group('main_0');
  assert.equal(store.setRead(g, prologue, true), true);
  const restored = createProgressStore(storage, catalog);
  assert.deepEqual(restored.group(g).stories[prologue.id], { read: true });
  assert.equal(restored.group(g).resume, prologue.id);
  assert.equal(resumeStory(g, restored.group(g)), g.stories[1]);
  assert.equal(restored.group(g).stories[g.stories[1].id], undefined);
  assert.equal(groupStats(g, restored.group(g)).read, 1);
  assert.deepEqual(recentGroups(catalog, restored), [g]);
  restored.setRead(g, prologue, false);
  assert.deepEqual(createProgressStore(storage, catalog).snapshot().groups, {});
  assert.equal(restored.save(g, prologue, { read: true }), false, 'position saves still require a valid line');
});

test('continuation advances after completion and stops at the chapter boundary', () => {
  const storage = memory(), store = createProgressStore(storage, catalog);
  const first = group('main_0'), latest = group('main_1'), story = latest.stories[0];
  store.save(first, prologue, progress(10));
  store.save(latest, story, progress(20));
  assert.deepEqual(recentGroups(catalog, store), [latest]);
  assert.equal(resumeStory(latest, store.group(latest)), story);

  store.setRead(latest, story, true);
  assert.equal(resumeStory(latest, store.group(latest)), latest.stories[1]);
  assert.deepEqual(recentGroups(catalog, store), [latest]);
  store.setRead(latest, story, false);
  assert.equal(resumeStory(latest, store.group(latest)), undefined, 'a reset has no position to continue');
  assert.deepEqual(recentGroups(catalog, store), [], 'a reset must not revive an older chapter');

  store.save(latest, story, progress(30, true));
  const restored = createProgressStore(storage, catalog);
  assert.equal(resumeStory(latest, restored.group(latest)), latest.stories[1], 'normal completion with a saved position also advances');
  assert.deepEqual(recentGroups(catalog, restored), [latest]);
  restored.setRead(latest, latest.stories.at(-1), true);
  assert.equal(resumeStory(latest, restored.group(latest)), undefined, 'the last story has no successor even if earlier stories are unread');
  assert.deepEqual(recentGroups(catalog, restored), []);
  restored.save(latest, story, progress(40));
  assert.deepEqual(recentGroups(catalog, restored), [latest], 'rereading restores the resume link');
  assert.equal(resumeStory(latest, restored.group(latest)), story);
});

test('continuation handles old manual marks and skips read or unpublished successors', () => {
  const g = group('main_0');
  const saved = { resume: null, stories: { [prologue.id]: { read: true } } };
  const before = structuredClone(saved);
  assert.equal(resumeStory(g, saved), g.stories[1], 'old manual marks need no migration');
  assert.deepEqual(saved, before, 'resolving continuation never writes progress');
  saved.resume = prologue.id;
  saved.stories[g.stories[1].id] = { read: true };
  assert.equal(resumeStory(g, saved), g.stories[2]);
  const future = structuredClone(g);
  future.stories[2].vn = false;
  const projected = readerCatalog({ ...catalog, groups: [future] });
  assert.equal(resumeStory(projected.groups[0], saved), future.stories[3]);
  assert.deepEqual(projected.categories.map((category) => category.id), ['main']);
  assert.equal(resolveRoute(routeFor(g.category, g, future.stories[2]), projected).kind, 'missing');
  for (const story of g.stories) saved.stories[story.id] = { read: true };
  assert.equal(resumeStory(g, saved), undefined, 'a completed chapter has no continuation');
});

test('undoing a new completion restores the same existing bookmark immediately and after reload', () => {
  const storage = memory(), store = createProgressStore(storage, catalog), g = group('main_0');
  store.save(g, prologue, progress(10));
  store.setRead(g, g.stories[2], true);
  assert.equal(resumeStory(g, store.group(g)), g.stories[3]);
  store.setRead(g, g.stories[2], false);
  assert.equal(resumeStory(g, store.group(g)), prologue);
  assert.deepEqual(store.group(g), createProgressStore(storage, catalog).group(g));
});

test('read toggles update the continuation point and reset only this story position and branches', () => {
  const storage = memory(), a = createProgressStore(storage, catalog), b = createProgressStore(storage, catalog);
  const g = group('main_0'), sibling = g.stories[1], other = group('main_1');
  const saved = { ...progress(157), answers: { 143: '2' }, structure: 'a'.repeat(64) };
  a.save(g, prologue, saved); a.save(g, sibling, progress(200));
  b.save(other, other.stories[0], progress(300));
  a.setRead(g, prologue, true);
  assert.deepEqual(a.group(g).stories[prologue.id], { read: true, updated: saved.updated });
  assert.equal(a.group(g).resume, prologue.id);
  assert.equal(resumeStory(g, a.group(g)), sibling);
  assert.ok(a.group(g).updated > 200000);
  assert.equal(a.group(other).stories[other.stories[0].id].line, 300);
  b.setRead(g, prologue, false); a.snapshot();
  assert.deepEqual(a.group(g).stories[prologue.id], { read: false, updated: saved.updated });
  assert.equal(a.group(g).stories[sibling.id].line, 200);
  assert.equal(a.setRead(other, prologue, true), false);
});

test('manual read opens the ending without invented choices; unread opens the beginning', async () => {
  const commands = parseScript(await readFile(new URL(`../../gamedata/es_ES/story/${prologue.id}.txt`, import.meta.url), 'utf8'));
  const store = createProgressStore(memory(), catalog), g = group('main_0');
  store.save(g, prologue, { ...progress(157), answers: { 143: '2' } });
  store.setRead(g, prologue, true);
  const completed = validateProgress(commands, store.group(g).stories[prologue.id]);
  assert.equal(completed.timeline[completed.index].kind, 'end');
  assert.deepEqual(completed.answers, {});
  assert.equal(completed.timeline.filter((step) => step.kind === 'choice').length, 0);
  assert.equal(store.snapshot().groups[groupKey(g)].resume, prologue.id);
  store.setRead(g, prologue, false);
  const reset = validateProgress(commands, store.group(g).stories[prologue.id]);
  assert.equal(reset.index, 0);
  assert.equal(reset.timeline[0].line, buildTimeline(commands)[0].line);
  assert.deepEqual(reset.answers, {});
});

test('manual marks persist for side stories and denied storage retains the mark for this tab', () => {
  const g = group('act9d0'), story = g.stories[0];
  const storage = memory(), store = createProgressStore(storage, catalog);
  assert.equal(store.setRead(g, story, true), true);
  assert.equal(createProgressStore(storage, catalog).group(g).stories[story.id].read, true);
  assert.equal(resumeStory(g, store.group(g)), g.stories[g.stories.indexOf(story) + 1]);
  const blocked = createProgressStore(undefined, catalog);
  assert.equal(blocked.setRead(g, story, true), false);
  assert.equal(blocked.snapshot().groups[groupKey(g)].stories[story.id].read, true);
  assert.equal(blocked.setRead(g, story, false), false);
  assert.deepEqual(blocked.snapshot().groups, {});
});

for (const story of catalog.groups.flatMap((g) => g.stories).filter((s) => s.vn)) test(`bilingual full playback and audio coverage: ${story.id}`, async () => {
  const key = story.id;
  const [es, en] = await Promise.all([
    readFile(new URL(`../../gamedata/es_ES/story/${key}.txt`, import.meta.url), 'utf8'),
    readFile(new URL('../' + story.source.languages.en, import.meta.url), 'utf8'),
  ]);
  const scripts = [es, en].map(parseScript);
  assert.equal(scriptSignature(scripts[0]), scriptSignature(scripts[1]));
  const answers = Object.fromEntries(scripts[0].filter((s) => s.command === 'decision').map((s) => [s.line, s.args.values.split(';')[0]]));
  const timelines = scripts.map((script) => buildTimeline(script, answers));
  assert.equal(timelines[0].at(-1).kind, 'end');
  assert.deepEqual(timelines[0].map((s) => s.state), timelines[1].map((s) => s.state));
  const sample = timelines[0][Math.floor(timelines[0].length / 2)];
  const saved = validateProgress(scripts[1], { line: sample.line, answers });
  assert.equal(saved.timeline[saved.index].line, sample.line);
  for (const match of es.matchAll(/(?:key|intro)="\$([^"]+)"/g)) assert.ok(audio[match[1]], match[1]);
  for (const step of timelines[0]) for (const name of step.state.characters) assert.equal(name, name.trim());
});
