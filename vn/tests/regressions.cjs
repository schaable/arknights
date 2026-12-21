// Exercise the original bilingual scripts at the tricky physical lines, including
// the stored answer IDs hidden behind identical labels.
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { root, basePath, createServer, launch } = require('./fixtures/reader.cjs');

const server = createServer();
async function check() {
  const read = (file) => readFile(path.join(root, file), 'utf8');
  const { parseScript } = await import(pathToFileURL(path.join(root, 'vn/script.mjs')));
  const { routeFor, groupKey } = await import(pathToFileURL(path.join(root, 'vn/catalog.mjs')));
  const { groups } = JSON.parse(await read('vn/data/catalog.json'));
  const chapter = groups.find((group) => group.id === 'main_6');
  const event = groups.find((group) => group.id === 'act9d0');
  assert.deepEqual(event.stories.map((s) => s.code), ['DM-1', 'DM-1', 'DM-2', 'DM-2', 'DM-3', 'DM-5',
    'DM-6', 'DM-6', 'DM-7', 'DM-7', 'DM-8', 'DM-8', 'DM-ST-1']);
  assert.deepEqual(event.stories.slice(4, 6).map((s) => s.id), ['activities/act9d0/level_act9d0_03_beg',
    'activities/act9d0/level_act9d0_03_end']);

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + basePath;
  const browser = await launch();
  try {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    await context.route(/^https:\/\//, (route) => route.abort());
    const page = await context.newPage(), errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.setDefaultTimeout(10000);
    await page.goto(base);
    await page.locator('.category-card').first().waitFor();
    const at = (line) => page.waitForFunction((line) => document.querySelector('#stage').dataset.line === String(line)
      && document.querySelector('#stage').getAttribute('aria-busy') === 'false', line);
    const start = async (line) => {
      await page.locator('#begin:not(:disabled)').click();
      await at(line);
    };
    const choices = page.locator('#choices button');
    const open = async (group, story, line) => {
      const es = parseScript(await read('gamedata/es_ES/story/' + story.id + '.txt'));
      const en = parseScript(await read('vn/sources/en/' + story.id + '.txt'));
      const answers = Object.fromEntries(es.filter((c) => c.command === 'decision' && c.line < line)
        .map((c) => [c.line, c.args.values.split(';')[0]]));
      const key = groupKey(group);
      const progress = { line, answers, structure: story.source.structure, updated: 1, read: false };
      const seed = { v: 2, preferences: { language: 'es', speed: 0, motion: true }, groups: {
        [key]: { updated: 1, resume: story.id, stories: { [story.id]: progress } },
      } };
      // Start with a fresh document so a prior story cannot overwrite the fixture.
      await page.goto(base + 'index.html');
      await page.locator('.category-card').first().waitFor();
      await page.evaluate((seed) => localStorage.setItem('arknights.vn.v2', JSON.stringify(seed)), seed);
      await page.goto(base + routeFor(group.category, group, story));
      await start(line);
      const saved = () => page.evaluate(({ key, id }) =>
        JSON.parse(localStorage.getItem('arknights.vn.v2')).groups[key].stories[id], { key, id: story.id });
      return { es: es.find((c) => c.line === line), en: en.find((c) => c.line === line), saved };
    };

    const before = (code) => chapter.stories.find((s) => s.code === code && s.phase === 'before');
    const single = await open(chapter, before('6-2'), 198);
    assert.equal(single.es.args.values, '1;2;3');
    assert.equal(await choices.count(), 1);
    await choices.first().click();
    await at(201);
    assert.equal((await single.saved()).answers[198], '1');
    const flight = await open(chapter, before('6-8'), 23);
    assert.equal(await page.locator('#text').textContent(), flight.es.text);
    const yeti = chapter.stories.find((s) => s.id.endsWith('06-13_beg'));
    await open(chapter, yeti, 82);
    assert.equal(await page.locator('#speaker').textContent(), 'Señor Yeti #1');
    await page.locator('#review-toggle').click();
    assert.equal(await page.locator('#speaker').textContent(), 'Mr. Yeti #1');

    const candy = chapter.stories.find((s) => s.code === '6-13');
    for (const [index, next] of [194, 196, 198].entries()) {
      const { saved } = await open(chapter, candy, 192);
      assert.deepEqual(await choices.allTextContents(), Array(3).fill('(Comer el caramelo)'));
      await page.locator('#language').selectOption('en');
      assert.deepEqual(await choices.allTextContents(), Array(3).fill('(Eat the candy)'));
      await choices.nth(index).click();
      await at(next);
      await page.reload();
      await start(next);
      assert.equal((await saved()).answers[192], String(index + 1));
    }
    console.log('Chapter 6 passed: 6-2, 6-8, numbered Yeti, all three 6-13 candy answers and reloads.');

    const scout = event.stories.find((s) => s.code === 'DM-7' && s.phase === 'before');
    for (const line of [16, 23, 34, 38]) {
      const { es, en, saved } = await open(event, scout, line);
      for (const [language, label, source] of [['es', 'Interlocutor', es], ['en', 'Speaker', en]]) {
        await page.locator('#language').selectOption(language);
        assert.equal(await page.locator('#speaker').textContent(), label);
        assert.deepEqual(await choices.allTextContents(), source.args.options.split(';'));
        await page.locator('#history').click();
        assert.equal(await page.locator('.history-choice strong').last().textContent(), label);
        await page.locator('#history-dialog .close').click();
      }
      await page.locator('#review-note').click();
      await page.locator('#review-comment').fill('Check line ' + line);
      await page.locator('#review-save').click();
      const note = await page.evaluate((line) => JSON.parse(localStorage.getItem('arknights.translationReviews.v1'))
        .find((note) => note.lines[0] === line), line);
      assert.equal(note.speaker, 'Scout');
      assert.equal(note.id, JSON.stringify([scout.id, 'options', [line]]));
      assert.equal(note.spanish, es.args.options);
      assert.equal(note.english, en.args.options);
      assert.equal(note.sourceUrl, base + 'vn/sources/en/' + scout.id + '.txt');
      await choices.last().click();
      await page.waitForFunction((line) => document.querySelector('#stage').dataset.line !== String(line), line);
      const progress = await saved();
      await page.reload();
      await start(progress.line);
      assert.equal((await saved()).answers[line], es.args.values.split(';').at(-1));
    }
    assert.deepEqual(errors, []);
    console.log('Darknights passed: 13 scenes, DM-3/5 mapping, four anonymous DM-7 choices, history, Scout notes and saved alternatives.');
  } finally { await browser.close(); }
}

check().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
