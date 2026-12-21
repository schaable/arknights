import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createProgressStore, migrateLegacy } from '../storage.mjs';
import { createReviewStore, reviewId } from '../review-data.mjs';
import { parseScript, buildTimeline } from '../script.mjs';

const fixture = JSON.parse(await readFile(new URL('./fixtures/migration-storage.json', import.meta.url)));
const catalog = JSON.parse(await readFile(new URL('../data/catalog.json', import.meta.url)));

test('preservation fixtures restore valid published and unpublished progress without mutation', async () => {
  const data = new Map(Object.entries(fixture.storage).map(([key, value]) => [key, JSON.stringify(value)]));
  const storage = { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) };
  const progress = createProgressStore(storage, catalog);
  const seed = fixture.storage['arknights.vn.v2'];
  assert.deepEqual(progress.snapshot(), seed);
  progress.preferences(seed.preferences);
  assert.deepEqual(JSON.parse(data.get('arknights.vn.v2')), seed);
  const migrated = migrateLegacy(fixture.storage['arknights.vn.v1'], catalog);
  assert.deepEqual(migrated.groups['main:main_0'].stories, seed.groups['main:main_0'].stories);
  const key = 'obt/main/level_st_06-02', saved = seed.groups['main:main_6'].stories[key];
  const commands = parseScript(await readFile(new URL(`../../gamedata/es_ES/story/${key}.txt`, import.meta.url), 'utf8'));
  assert.ok(Object.keys(saved.answers).length);
  assert.ok(buildTimeline(commands, saved.answers).some((step) => step.line === saved.line));
  assert.ok(Object.keys(seed.groups).some((key) => key.startsWith('operator-modules:')));
  assert.ok(Object.keys(seed.groups).some((key) => key.startsWith('integrated-strategies:')));
});

test('legacy and VN review fixtures retain exact bilingual source fields and references', async () => {
  const notes = fixture.storage['arknights.translationReviews.v1'];
  const storage = { getItem: () => JSON.stringify(notes) };
  assert.deepEqual(createReviewStore(storage).read(), notes);
  for (const note of notes) {
    assert.equal(note.id, reviewId(note.story.key, note.field, note.lines));
    for (const [language, field, base] of [['es', 'spanish', '../../gamedata/es_ES/story/'], ['en', 'english', '../sources/en/']]) {
      const text = await readFile(new URL(`${base}${note.story.key}.txt`, import.meta.url), 'utf8');
      const raw = text.split(/\r?\n/)[note.lines[0] - 1];
      const value = note.field === 'options' ? /options\s*=\s*"([^"]*)"/i.exec(raw)[1] : /^(?:\[[^\]]+\])?(.*)$/.exec(raw)[1];
      assert.equal(note[field], value, `${language}: ${note.story.key}`);
    }
  }
  assert.equal(notes.find((note) => note.field === 'options').speaker, 'Scout');
});
