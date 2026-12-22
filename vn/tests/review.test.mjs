import test from 'node:test';
import assert from 'node:assert/strict';
import { createReviewStore, exportReviews, REVIEW_KEY, reviewContext, reviewId, ReviewConflict } from '../review-data.mjs';
import { loadStory } from '../loader.mjs';
import { parseScript, buildTimeline } from '../script.mjs';

const story = { id: 'obt/main/level_main_00-01_beg', title: 'Example', code: '0-1' };
const es = '[Header]\r\n\r\n[name="Amiya"]   Hola, {@nickname}.  \r\n[Decision(options="Sí;No",values="a;b")]\r\nFin.';
const en = es.replace('Hola', 'Hello').replace('Sí;No', 'Yes;No').replace('Fin.', 'End.');
const step = buildTimeline(parseScript(es))[0];
const context = reviewContext({ story, step, sources: { es, en }, sourceUrl: 'https://example.test/pinned.txt' });
const note = { ...context, comment: 'Revisar esta frase.', proposal: 'Hola.' };
function memory() {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: (key) => data.delete(key) };
}

test('review identities match the classic reader and snapshots retain exact source whitespace/placeholders', () => {
  assert.equal(context.id, JSON.stringify([story.id, 'free', [3]]));
  assert.deepEqual(context.story, { key: story.id, name: 'Example', code: '0-1' });
  assert.deepEqual(context.lines, [3]); assert.equal(context.speaker, 'Amiya');
  assert.equal(context.spanish, '   Hola, {@nickname}.  ');
  assert.equal(context.english, '   Hello, {@nickname}.  ');
  assert.equal(context.sourceError, null);
});

test('choice notes preserve the complete options field and do not include choice IDs in translated text', () => {
  const choice = buildTimeline(parseScript(es)).at(-1);
  const review = reviewContext({ story, step: choice, sources: { es, en }, sourceUrl: '/en.txt' });
  assert.equal(review.id, reviewId(story.id, 'options', [4]));
  assert.equal(review.field, 'options'); assert.equal(review.speaker, 'Doctor');
  assert.equal(review.spanish, 'Sí;No'); assert.equal(review.english, 'Yes;No');
});

test('missing English stays explicit; English-only stories and ending screens cannot create Spanish notes', () => {
  const review = reviewContext({ story, step, sources: { es }, sourceUrl: '/en.txt' });
  assert.equal(review.english, null); assert.ok(review.sourceError);
  assert.equal(reviewContext({ story, step, sources: { en } }), null);
  assert.equal(reviewContext({ story, step: { kind: 'end' }, sources: { es, en } }), null);
});

test('classic notes and other tabs survive edits and scoped deletes; clear does not touch progress', () => {
  const storage = memory(), a = createReviewStore(storage), b = createReviewStore(storage);
  const legacy = { ...note, id: reviewId('another/story', 'text', [20, 21]), story: { key: 'another/story', name: 'Legacy' },
    field: 'text', lines: [20, 21], legacyExtra: 'preserve' };
  storage.setItem(REVIEW_KEY, JSON.stringify([legacy]));
  storage.setItem('arknights.vn.v2', 'progress');
  a.save(note);
  b.save({ ...legacy, comment: 'Edited elsewhere' });
  a.save({ ...note, proposal: 'Updated proposal' });
  assert.equal(a.read().length, 2);
  assert.deepEqual(a.read().find((n) => n.id === legacy.id), { ...legacy, comment: 'Edited elsewhere' });
  b.remove(note.id); assert.deepEqual(a.read(), [{ ...legacy, comment: 'Edited elsewhere' }]);
  a.clear(); assert.equal(storage.getItem(REVIEW_KEY), null);
  assert.equal(storage.getItem('arknights.vn.v2'), 'progress');
});

test('a stale editor cannot overwrite a concurrent edit, resurrect a deletion or replace a new note', () => {
  const storage = memory(), a = createReviewStore(storage), b = createReviewStore(storage);
  a.save(note, null);
  const original = b.read()[0];
  const edited = { ...original, proposal: 'Second draft' };
  b.save(edited, original);
  assert.throws(() => a.save(note, original), ReviewConflict);
  assert.throws(() => a.remove(note.id, original), ReviewConflict);
  assert.throws(() => a.save(note, null), ReviewConflict);
  assert.deepEqual(a.read(), [edited]);
  b.remove(note.id, edited);
  assert.throws(() => a.save(note, edited), ReviewConflict);
  assert.deepEqual(a.read(), []);
});

test('malformed or denied storage is never silently replaced', () => {
  for (const bytes of ['', 'null', 'not JSON', '{}', '[{}]', JSON.stringify([note, note]),
    ...[{ lines: [-1] }, { sourceUrl: 42 }, { id: 'wrong' }, { english: {} }].map((changes) => JSON.stringify([{ ...note, ...changes }]))]) {
    const storage = memory(); storage.setItem(REVIEW_KEY, bytes);
    const store = createReviewStore(storage);
    for (const action of [() => store.read(), () => store.save(note), () => store.remove(note.id), () => store.clear()]) assert.throws(action);
    assert.equal(storage.getItem(REVIEW_KEY), bytes);
  }
  const denied = createReviewStore({ getItem() { throw new Error('Blocked'); } });
  assert.throws(() => denied.save(note), /Blocked/);
  const storage = memory(); storage.setItem(REVIEW_KEY, JSON.stringify([note]));
  storage.setItem = () => { throw new Error('Quota'); };
  assert.throws(() => createReviewStore(storage).save({ ...note, comment: 'Changed' }), /Quota/);
  assert.deepEqual(createReviewStore(storage).read(), [note]);
});

test('compact reports group notes by scene, sort physical lines and leave saved snapshots intact', () => {
  const end = { ...story, id: story.id.replace('_beg', '_end') };
  const later = { ...note, lines: [9], english: null, sourceError: 'Unavailable', comment: 'First\r\nSecond', proposal: '' };
  const after = { ...note, story: { ...note.story, key: end.id }, comment: '', proposal: 'Uno\nDos' };
  const notes = [after, later, note], saved = structuredClone(notes);
  const report = exportReviews(notes, [{ title: 'Prologue', stories: [story, end] }]);
  assert.equal(report, [
    '# Revisión de traducción — Prologue', '',
    '## 0-1 · Antes del combate · `obt/main/level_main_00-01_beg`', '',
    '- L3 · Amiya · «Hola, {@nickname}.» · Revisar esta frase. · Propuesta «Hola.»',
    '- L9 · Amiya · «Hola, {@nickname}.» · Original no disponible · First', '  Second', '',
    '## 0-1 · Después del combate · `obt/main/level_main_00-01_end`', '',
    '- L3 · Amiya · «Hola, {@nickname}.» · Propuesta «Uno', '  Dos»', '',
  ].join('\n'));
  assert.deepEqual(notes, saved);
});

test('mixed reports keep unpublished scenes and multiline fields without assuming a collection', () => {
  const legacy = { ...note, story: { key: 'another/story', name: 'Legacy' }, field: 'text', lines: [20, 21],
    spanish: ' Primera línea.\nSegunda línea. ', comment: 'Revisar.', proposal: '' };
  const report = exportReviews([note, legacy], [{ title: 'Prologue', stories: [story] }]);
  assert.ok(report.startsWith('# Revisión de traducción\n\n## Legacy · `another/story`\n\n'));
  assert.ok(report.includes('- L20, L21 · Amiya · text · «Primera línea.\n  Segunda línea.» · Revisar.'));
  assert.ok(report.includes(story.id));
  assert.doesNotMatch(report, /https:|Hello| · free · /);
});

test('the loader exposes only structurally compatible raw sources for review', async () => {
  const source = { format: 'avg', languages: { es: '/es.txt', en: '/en.txt' } };
  const fetcher = (english) => async (url) => new Response(url.endsWith('/es.txt') ? es : url.endsWith('/en.txt') ? english : '{"test":"test"}');
  const loaded = await loadStory(source, { fetcher: fetcher(en) });
  assert.deepEqual(loaded.sources, { es, en });
  const mismatch = await loadStory(source, { fetcher: fetcher('[Delay(time=0)]\n' + en) });
  assert.deepEqual(mismatch.sources, { es });
  assert.equal(mismatch.problems[0].error.code, 'alignment');
});

test('review comparison translates numbered speaker titles and protects identifiers and choices', async (t) => {
  const source = { format: 'avg', languages: { es: '/es.txt', en: '/en.txt' } };
  const compare = (spanish, english) => loadStory(source, {
    fetcher: async (url) => new Response(url.endsWith('/es.txt') ? spanish : url.endsWith('/en.txt') ? english : '{"test":"test"}'),
  });
  const loaded = await compare('[name="Señor Yeti #1"] Hola, {@nickname}.', '[name="Mr. Yeti #1"] Hello, {@nickname}.');
  const review = reviewContext({ story, step: buildTimeline(loaded.scripts.es)[0], sources: loaded.sources, sourceUrl: '/en.txt' });
  assert.equal(review.speaker, 'Señor Yeti #1');
  assert.equal(review.spanish, ' Hola, {@nickname}.');
  assert.equal(review.english, ' Hello, {@nickname}.');

  for (const [name, spanish, english] of [
    ['character sprite', '[Character(name="char_017_homura_3#5")]', '[Character(name="char_017_homura_3#6")]'],
    ['bare resource', '[name="npc_foo#1"] Hola.', '[name="npc_foo#2"] Hello.'],
    ['prefixed resource', '[name="avg_foo"] Hola.', '[name="avg_bar"] Hello.'],
    ['dollar reference', '[name="$voice #1"] Hola.', '[name="$other #1"] Hello.'],
    ['expression suffix', '[name="sprite#1"] Hola.', '[name="sprite#2"] Hello.'],
    ['numbered character resource', '[Character(name="Señor Yeti #1")]', '[Character(name="Mr. Yeti #1")]'],
    ['branch values', '[Decision(options="Sí", values="1")]', '[Decision(options="Yes", values="2")]'],
  ]) await t.test(name, async () => {
    const mismatch = await compare(spanish + '\nFin.', english + '\nEnd.');
    assert.equal(mismatch.problems[0]?.error.code, 'alignment');
    assert.deepEqual(Object.keys(mismatch.sources), ['es']);
  });
});

test('new review references use the exact English request even when the source fails', async () => {
  const source = { format: 'avg', languages: { es: '../es.txt', en: './sources/en/story name.txt?v=1' } };
  const baseURL = 'https://example.test/project/vn/#/main/test';
  for (const status of [200, 503]) {
    let requested;
    const fetcher = async (url) => {
      if (url.includes('/sources/en/')) { requested = url; return new Response(en, { status }); }
      return new Response(url.endsWith('es.txt') ? es : '{"test":"test"}');
    };
    const loaded = await loadStory(source, { fetcher, baseURL });
    const review = reviewContext({ story, step, sources: loaded.sources, sourceUrl: loaded.sourceUrls.en });
    assert.equal(requested, 'https://example.test/project/vn/sources/en/story%20name.txt?v=1');
    assert.equal(review.sourceUrl, requested);
    assert.equal(review.english, status === 200 ? context.english : null);
  }
});

test('Darknights DM-7 choices belong to Scout and retain their source references', async () => {
  const { readFile } = await import('node:fs/promises');
  const id = 'activities/act9d0/level_act9d0_05_beg';
  const sources = {
    es: await readFile(new URL(`../../gamedata/es_ES/story/${id}.txt`, import.meta.url), 'utf8'),
    en: await readFile(new URL(`../sources/en/${id}.txt`, import.meta.url), 'utf8'),
  };
  const scout = { id, title: 'Cracked', code: 'DM-7' };
  const decisions = parseScript(sources.es).filter((c) => c.command === 'decision');
  assert.deepEqual(decisions.map((c) => c.line), [16, 23, 34, 38]);
  for (const command of decisions) {
    const review = reviewContext({ story: scout, step: { kind: 'choice', line: command.line }, sources, sourceUrl: '/pinned.txt' });
    assert.equal(review.speaker, 'Scout');
    assert.equal(review.id, reviewId(id, 'options', [command.line]));
    assert.equal(review.spanish, command.args.options);
    assert.equal(review.english, parseScript(sources.en).find((c) => c.line === command.line).args.options);
    if (command.line === 38) {
      assert.deepEqual(review.lines, [38]);
      assert.equal(review.spanish, '—Scout.;¿Acaso los mercenarios no usan nombres clave, Garcin?');
      assert.equal(review.english, "—Scout.;Don't mercenaries also use codenames, Garcin?");
      assert.equal(reviewContext({ story, step: { kind: 'choice', line: 38 }, sources }).speaker, 'Doctor');
    }
    const report = exportReviews([review]);
    assert.ok(report.includes(`## DM-7 · Antes del combate · \`${id}\``));
    assert.ok(report.includes(`- L${command.line} · Scout · options · «${command.args.options}»`));
  }
});
