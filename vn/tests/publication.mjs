// Exercise a new operator record using synthetic content in a disposable copy.
// Run separately from npm test so the candidate can run the entire unit suite.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyEnglishSync, planEnglishSync } from '../../tools/lib/english-sync.mjs';
import { normalizeProvenance, projectRoot, spanishPath } from '../../tools/lib/story-source.mjs';
import { groupKey, routeFor } from '../catalog.mjs';

const english = `[Image(image="bg_0_babel")]
[PlayMusic(key="$babel_loop")]
[name="Amiya"] Test signal received, {@nickname}.
[Decision(options="Test the green light;Test the blue light",values="7;9")]
[Predicate(references="7")]
The green light is working.
[Predicate(references="9")]
The blue light is working.
[Predicate(references="7;9")]
Test sequence complete.
`;
const options = 'Probar la luz verde;Probar la luz azul';
const responses = ['La luz verde funciona.', 'La luz azul funciona.'];
const root = await mkdtemp(join(tmpdir(), 'vn-publication-'));
const read = async (file) => JSON.parse(await readFile(join(root, file), 'utf8'));
const write = (file, data) => writeFile(join(root, file), JSON.stringify(data, null, 2) + '\n');
const env = { ...process.env };
delete env.ANTHROPIC_API_KEY;
const run = (...args) => execFileSync(process.execPath, args, { cwd: root, env, encoding: 'utf8' });

async function prepare() {
  for (const path of ['tools', 'vn', 'gamedata', 'index.html', 'favicon.ico', '.nojekyll', 'LICENSE', 'NOTICE.txt']) {
    await cp(join(projectRoot, path), join(root, path), { recursive: true, dereference: true });
  }
  const inventory = await read('tools/catalog/inventory.json');
  const publication = await read('tools/catalog/publication.json');
  const baseline = await read('vn/data/catalog.json');
  const aliases = await read('vn/data/legacy-routes.json');
  const pins = normalizeProvenance(await read('vn/sources/provenance.json'));
  const available = ({ id }) => !pins.files[id] && !publication.stories[id] && inventory.sources[id].expectedFormat === 'avg';
  const group = inventory.groups.find((g) => g.category === 'operator-records' && g.stories.some(available));
  const story = group.stories.find(available), key = story.id;
  const selection = '--keys=' + key;
  const plan = await planEnglishSync({ root, keys: [key], revision: 'a'.repeat(40),
    fetcher: async (url) => {
      assert.ok(url.endsWith('/' + inventory.sources[key].path));
      return new Response(english);
    } });
  assert.deepEqual(plan.report.entries[0].issues, []);
  await applyEnglishSync(plan);
  const updated = normalizeProvenance(await read('vn/sources/provenance.json'));
  assert.equal(updated.files[key].sha256, plan.report.entries[0].record.sha256);
  delete updated.files[key];
  assert.deepEqual(updated, pins);

  const build = (...args) => run('vn/tools/build-catalog.mjs', ...args);
  publication.stories[key] = { translation: 'draft', intent: 'hold', review: 'unknown' };
  await write('tools/catalog/publication.json', publication);
  const draft = JSON.parse(build('--report', '--output-dir=preview'));
  assert.ok(draft.entries[key].blockers.some((issue) => issue.language === 'es' && issue.code === 'source'));
  assert.deepEqual(await read('preview/catalog.json'), baseline);

  const glossary = await read('tools/glossary.es.json');
  glossary.overrides[key + '::s4'] = { source: 'Test sequence complete.', translation: 'Prueba terminada.' };
  const incomplete = structuredClone(glossary);
  incomplete.doNotTranslate = incomplete.doNotTranslate.filter((name) => name !== 'Theresa');
  delete incomplete.terms.Medic;
  await write('tools/glossary.es.json', incomplete);
  run('tools/seed-glossary.mjs', '--curated-only');
  const synced = await read('tools/glossary.es.json');
  assert.deepEqual(synced.doNotTranslate.sort(), glossary.doNotTranslate.sort());
  assert.deepEqual(synced, glossary);
  assert.match(run('tools/seed-glossary.mjs', '--curated-only'), /Added 0 curated names and 0 terms/);
  const translate = (...args) => run('tools/translate.mjs', selection, ...args);
  translate('--export=batch.json');
  run('tools/to-readable.mjs', 'batch.json', 'readable.json');
  assert.deepEqual(Object.keys(await read('readable.json')), ['Test signal received, {TOK0}.',
    'Test the green light;Test the blue light', 'The green light is working.', 'The blue light is working.']);
  await write('translations.json', ['Señal de prueba recibida, {TOK0}.', options, ...responses]);
  run('tools/merge-tm.mjs', 'batch.json', 'translations.json');
  translate('--export=remaining.json');
  assert.deepEqual(await read('remaining.json'), {});
  translate('--apply');
  run('tools/verify-es.mjs', selection);
  translate('--check');
  assert.match(await readFile(join(root, spanishPath(key)), 'utf8'), /Señal de prueba recibida, \{@nickname\}\./);
  build('--full', '--output-dir=full');
  const held = (await read('full/catalog.json')).groups.flatMap((g) => g.stories).find((s) => s.id === key);
  assert.ok(held.spanish && !held.vn);
  build('--output-dir=preview');
  assert.deepEqual(await read('preview/catalog.json'), baseline);
  console.log('Pinned and reconstructed a synthetic operator record. Both incomplete and ready drafts stayed hidden.');

  publication.stories[key] = { translation: 'translated', intent: 'publish', review: 'pending' };
  await write('tools/catalog/publication.json', publication);
  build();
  const catalog = await read('vn/data/catalog.json');
  const added = catalog.groups.flatMap((g) => g.stories).find((s) => s.id === key);
  const retained = catalog.groups.map((g) => ({ ...g, stories: g.stories.filter((s) => s.id !== key) }))
    .filter((g) => g.stories.length);
  assert.deepEqual(retained, baseline.groups);
  assert.equal(added.review, 'pending');
  assert.deepEqual(added.source.cover, ['image', 'bg_0_babel']);
  assert.ok(added.source.sounds.includes('babel_loop'));
  const routes = await read('tools/catalog/routes.json');
  const hash = routes.groups[groupKey(group)].stories[key].classicHash;
  assert.equal(aliases.aliases[hash], null);
  aliases.aliases[hash] = routeFor(group.category, group, story);
  assert.deepEqual(await read('vn/data/legacy-routes.json'), aliases);
  await writeFile(join(root, 'vn/COMMANDS.md'), run('vn/tools/audit-commands.mjs'));
  execFileSync(process.execPath, ['--test', 'tools/tests/*.test.mjs', 'vn/tests/*.test.mjs'],
    { cwd: root, env, stdio: 'inherit' });
  console.log(run('tools/verify-published.mjs').trim().split('\n').at(-1));
  console.log(run('tools/package-reader.mjs').trim().split('\n').at(-1));
  return { group, story, hash, operator: catalog.operators.find((o) => o.id === group.operatorId) };
}

async function play({ group, story, hash, operator }) {
  process.env.VN_ARTIFACT = join(root, 'dist/site');
  process.env.VN_OFFLINE = '1';
  const { createServer, launch, stubMedia } = await import('./fixtures/reader.cjs');
  const browser = await launch();
  try {
    for (const [index, mount] of ['/', '/arknights/'].entries()) {
      const server = createServer([mount]);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const base = 'http://127.0.0.1:' + server.address().port + mount;
      try {
        const context = await browser.newContext();
        await stubMedia(context);
        const page = await context.newPage();
        page.setDefaultTimeout(10000);
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.goto(base);
        await page.locator('.category-card').first().waitFor();
        const state = (await read('vn/tests/fixtures/migration-storage.json')).storage['arknights.vn.v2'];
        state.preferences.nickname = 'Tester';
        await page.evaluate((data) => localStorage.setItem('arknights.vn.v2', JSON.stringify(data)), state);
        await page.reload();
        const parent = routeFor(group.category, operator);
        const route = routeFor(group.category, group, story);
        await page.locator('.category-card[href="#/operator-records"]').click();
        await page.locator('.collection-title[href="' + parent + '"]').click();
        const link = page.locator('.story-title[href="' + route + '"]');
        await page.locator('.story-row').filter({ has: link }).locator('.review-pending').waitFor();
        if (index) await page.goto(base + hash);
        else await link.click();
        await page.locator('#begin:not(:disabled)').click();
        assert.equal(page.url(), base + route);
        assert.equal(await page.locator('#text').textContent(), 'Señal de prueba recibida, Tester.');
        await page.locator('#next').click();
        const choices = page.locator('#choices button');
        assert.deepEqual(await choices.allTextContents(), options.split(';'));
        await page.locator('#review-toggle').click();
        assert.deepEqual(await choices.allTextContents(), ['Test the green light', 'Test the blue light']);
        await page.locator('#review-note').click();
        await page.locator('#review-comment').fill('Synthetic review');
        await page.locator('#review-save').click();
        const [note] = await page.evaluate(() => JSON.parse(localStorage.getItem('arknights.translationReviews.v1')));
        assert.equal(note.id, JSON.stringify([story.id, 'options', [4]]));
        assert.equal(note.english, 'Test the green light;Test the blue light');
        assert.equal(note.spanish, options);
        assert.equal(note.sourceUrl, base + 'vn/sources/en/' + story.id + '.txt');
        await choices.nth(index).click();
        await page.locator('#stage[data-line="' + (6 + index * 2) + '"]').waitFor();
        await page.reload();
        await page.locator('#begin:not(:disabled)').click();
        assert.equal(await page.locator('#text').textContent(), responses[index]);
        await page.locator('#next').click();
        assert.equal(await page.locator('#text').textContent(), 'Prueba terminada.');
        await page.locator('#next').click();
        await page.locator('#ending:visible').waitFor();
        assert.equal(await page.locator('#ending-collection').getAttribute('href'), parent);
        const { groups } = await page.evaluate(() => JSON.parse(localStorage.getItem('arknights.vn.v2')));
        assert.ok(groups[groupKey(group)].stories[story.id].read);
        for (const [id, save] of Object.entries(state.groups)) assert.deepEqual(groups[id], save);
        assert.deepEqual(errors, []);
        await context.close();
        console.log('Passed at ' + mount + ' with answer ' + [7, 9][index] + ', bilingual note, reload and operator return link.');
      } finally { server.close(); }
    }
  } finally { await browser.close(); }
}

try { await play(await prepare()); }
finally { await rm(root, { recursive: true, force: true }); }
