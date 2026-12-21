// Deterministic reader-usability check for migration steps. Real local text and
// storage; remote media is replaced by a small fixture image (no media QA claim).
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { root, basePath, createServer, launch, repository } = require('./fixtures/reader.cjs');
const { unpublishedBookmark } = require('./fixtures/catalog.cjs');
const mounts = process.env.VN_BASE_PATH ? [basePath] : [basePath, '/'];
const server = createServer(mounts);
const output = process.env.VN_SCREENSHOTS || '/tmp/arknights-vn-migration';
const candidate = process.env.VN_CANDIDATE_DATA;
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jM1sAAAAASUVORK5CYII=', 'base64');

(async () => {
  const fixture = JSON.parse(await fs.readFile(path.join(__dirname, 'fixtures/migration-storage.json')));
  const catalog = JSON.parse(await fs.readFile(path.join(root, 'vn/data/catalog.json')));
  const progressKey = 'arknights.vn.v2', reviewKey = 'arknights.translationReviews.v1';
  const initial = fixture.storage[progressKey];
  const [, unpublished] = JSON.parse(await fs.readFile(path.join(__dirname, 'fixtures/legacy-reviews.json')));
  fixture.storage[reviewKey].push(unpublished);
  const chapter1 = catalog.groups.find((group) => group.id === 'main_1');
  const inventory = JSON.parse(await fs.readFile(path.join(repository, 'tools/catalog/inventory.json')));
  await fs.mkdir(output, { recursive: true });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser = await launch();
    async function isolatedContext(base, preview) {
      const localStorage = Object.entries(fixture.storage).map(([name, value]) => ({ name, value: JSON.stringify(value) }));
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 },
        storageState: { cookies: [], origins: [{ origin, localStorage }] } });
      await context.route('**/*', (route) => {
        if (route.request().url().startsWith(origin + '/')) return route.continue();
        if (route.request().resourceType() === 'image') return route.fulfill({ contentType: 'image/png', body: pixel });
        return route.abort();
      });
      if (preview) for (const name of ['catalog.json', 'audio.json', 'legacy-routes.json']) {
        await context.route(origin + base + 'vn/data/' + name, (route) =>
          route.fulfill({ path: path.join(candidate, name), contentType: 'application/json' }));
      }
      return context;
    }
    for (const base of mounts) for (const preview of candidate ? [false, true] : [false]) {
      const context = await isolatedContext(base, preview);
      const errors = [], missing = [];
      const requests = [];
      context.on('request', (request) => {
        const url = new URL(request.url());
        if (url.origin === origin) {
          requests.push(url.pathname);
          if (!url.pathname.startsWith(base) || /^\/(js|css)\//.test(url.pathname.slice(base.length - 1))) errors.push(url.href);
        } else if (request.resourceType() !== 'image') errors.push(url.href);
      });
      context.on('page', (tab) => tab.on('pageerror', (error) => errors.push(error.message)));
      context.on('response', (response) => { if (response.url().startsWith(origin) && response.status() >= 400) missing.push(response.url()); });
      context.setDefaultTimeout(15000);
      const page = await context.newPage();
      if (process.env.VN_DEBUG) {
        page.on('request', (request) => console.log('Request', request.url()));
        page.on('requestfailed', (request) => console.log('Request failed', request.url(), request.failure()));
        page.on('response', (response) => console.log('Response', response.status(), response.url()));
      }
      const data = preview ? candidate : path.join(root, 'vn/data');
      const current = preview ? JSON.parse(await fs.readFile(path.join(data, 'catalog.json'))) : catalog;
      const categories = current.categories.map((c) => c.id);
      const unavailable = await unpublishedBookmark(data);
      const hidden = inventory.groups.find((g) => g.category === 'operator-modules'
        && !current.groups.some((published) => published.id === g.id));
      const checkHome = async () => {
        await page.locator('.category-card').first().waitFor();
        const cards = await page.locator('.category-card').evaluateAll((links) => links.map((a) => a.hash));
        assert.deepEqual(cards, categories.map((id) => '#/' + id));
        assert.equal(await page.locator('a:not([href^="#/"])').count(), 0);
        assert.doesNotMatch(await page.locator('body').textContent(), /lector clásico|classic reader/i);
      };
      await page.goto(origin + base, { waitUntil: 'domcontentloaded' });
      await checkHome();
      assert.equal(await page.locator('link[rel=icon]').evaluate((link) => link.href), origin + base + 'favicon.ico');
      await page.screenshot({ path: path.join(output, 'library.png'), fullPage: true });
      const stored = (key) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), key);
      const saved = () => stored(progressKey);
      assert.deepEqual(await saved(), initial, 'browsing does not rewrite saves');
      await page.locator('.category-card[href="#/main"]').click();
      await page.locator('.collection-title[href="#/main/chapter-0"]').click();
      await page.locator('.story-title[href="#/main/chapter-0/prologue-1"]').click();
      await page.locator('#begin:not(:disabled)').click();
      await page.locator('#review-controls:visible').waitFor();
      assert.equal(await page.locator('.controls').getAttribute('aria-label'), 'Controles de lectura');
      assert.equal(await page.locator('#review-count').innerText(), '3');
      await page.locator('#review-note').click();
      const oldNote = fixture.storage[reviewKey][0];
      assert.equal(await page.locator('#review-spanish').textContent(), oldNote.spanish);
      assert.equal(await page.locator('#review-english').textContent(), oldNote.english);
      assert.equal(await page.locator('#review-comment').inputValue(), oldNote.comment);
      const edited = { ...oldNote, comment: 'Updated in the VN' };
      await page.locator('#review-comment').fill(edited.comment);
      await page.locator('#review-save').click();
      await page.locator('#review-toggle').click();
      assert.equal(await page.locator('#text').getAttribute('lang'), 'en');
      await page.locator('#review-toggle').click();
      for (let i = 0; i < 100 && !(await page.locator('#choices button').count()); i++) await page.locator('#next').click();
      assert.ok(await page.locator('#choices button').count() > 0);
      await page.locator('#choices button').last().click();
      const beforeLanguage = await saved();
      const storyKey = Object.keys(initial.groups['main:main_0'].stories)[0];
      const bookmark = ({ updated, ...value }) => value;
      assert.ok(Object.keys(beforeLanguage.groups['main:main_0'].stories[storyKey].answers).length);
      // A second VN tab changes a different chapter and a different preference.
      const second = await context.newPage();
      await second.goto(origin + base + '#/main/chapter-1', { waitUntil: 'domcontentloaded' });
      await second.locator('.story-mark-read').first().click();
      await second.locator('#volume').evaluate((input) => {
        input.value = '70';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await page.bringToFront();
      await page.locator('#language').selectOption('en');
      assert.equal(await page.locator('.controls').getAttribute('aria-label'), 'Reader controls');
      // Rendering another language legitimately updates the current reading
      // timestamp; its position, selected branch and fingerprint must survive.
      assert.deepEqual(bookmark((await saved()).groups['main:main_0'].stories[storyKey]),
        bookmark(beforeLanguage.groups['main:main_0'].stories[storyKey]));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('#begin:not(:disabled)').click();
      assert.equal(await page.locator('#language').inputValue(), 'en');
      assert.equal(await page.locator('#stage').getAttribute('data-line'), String(beforeLanguage.groups['main:main_0'].stories[storyKey].line));
      const restored = await saved();
      assert.deepEqual(bookmark(restored.groups['main:main_0'].stories[storyKey]),
        bookmark(beforeLanguage.groups['main:main_0'].stories[storyKey]));
      assert.deepEqual(restored.preferences, { ...initial.preferences, language: 'en', volume: 70 });
      assert.deepEqual(restored.groups['main:main_1'].stories[chapter1.stories[0].id], { read: true });
      for (const [key, value] of Object.entries(initial.groups)) if (key !== 'main:main_0') assert.deepEqual(restored.groups[key], value);
      assert.deepEqual(await stored(reviewKey), [...fixture.storage[reviewKey].slice(1), edited]);
      assert.deepEqual(await stored('arknights.vn.v1'), fixture.storage['arknights.vn.v1']);
      assert.equal(await page.locator('#text').getAttribute('lang'), 'en');
      await page.locator('#review-toggle').click();
      assert.equal(await page.locator('#text').getAttribute('lang'), 'es');
      // Follow the actual URL saved by a new note and compare the physical source.
      await page.locator('#review-note').click();
      await page.locator('#review-comment').fill('Check the source URL');
      await page.locator('#review-save').click();
      const notes = await stored(reviewKey), note = notes.at(-1);
      const english = base + 'vn/sources/en/' + storyKey + '.txt';
      assert.equal(note.sourceUrl, origin + english);
      for (const resource of ['vn/app.mjs', 'vn/reader.css', 'vn/data/catalog.json', 'vn/data/audio.json',
        'gamedata/es_ES/story/' + storyKey + '.txt', 'vn/sources/en/' + storyKey + '.txt']) {
        assert.ok(requests.includes(base + resource), resource);
      }
      const pinned = await page.evaluate(async (url) => (await fetch(url)).text(), note.sourceUrl);
      assert.equal(note.english, pinned.split(/\r?\n/)[note.lines[0] - 1].replace(/^\[[^\]]+\]/, ''));
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      const screenshot = (preview ? 'candidate-' : '') + (base !== '/' ? 'project-subpath.png' : 'root-path.png');
      await page.screenshot({ path: path.join(output, screenshot), fullPage: true });
      await page.goto(origin + base + '#/', { waitUntil: 'domcontentloaded' });
      await checkHome();
      for (const { id } of inventory.categories.filter((c) => !categories.includes(c.id))) {
        assert.equal(await page.locator('a[href^="#/' + id + '"]').count(), 0);
      }
      const query = '?from=old%20reader&version=1';
      const prologue = '#/main/chapter-0/prologue-1';
      for (const entry of ['vn/', 'vn/index.html']) {
        await page.goto(origin + base + entry + query + prologue);
        await page.locator('#begin:not(:disabled)').click();
        assert.equal(page.url(), origin + base + query + prologue);
        assert.equal(await page.locator('#language').inputValue(), 'en');
        assert.equal(await page.locator('#nickname').inputValue(), initial.preferences.nickname);
        assert.equal(await page.locator('#stage').getAttribute('data-line'), String(note.lines[0]));
        assert.deepEqual(bookmark((await saved()).groups['main:main_0'].stories[storyKey]),
          bookmark(restored.groups['main:main_0'].stories[storyKey]));
        assert.deepEqual(await stored(reviewKey), notes);
        await page.goBack();
        await checkHome();
        assert.equal(page.url(), origin + base + '#/', 'Back skips the redirect');
        await page.goForward();
        await page.locator('#player:visible').waitFor();
        assert.equal(page.url(), origin + base + query + prologue);
        await page.goto(origin + base + '#/');
        await checkHome();
      }
      for (const [entry, index, slug, id] of [
        ['', 20, '6-14-after', 'obt/main/level_main_06-12_end'],
        ['vn/index.html', 21, '6-13-no-light-without-fire', 'obt/main/level_st_06-02'],
      ]) {
        await page.goto(origin + base + entry + query + '#main&main_6&' + index);
        await page.locator('#begin:not(:disabled)').waitFor();
        const canonical = origin + base + query + '#/main/chapter-6/' + slug;
        assert.equal(page.url(), canonical);
        assert.equal(await page.locator('#player').getAttribute('data-story'), id);
        await page.reload();
        await page.locator('#begin:not(:disabled)').waitFor();
        assert.equal(page.url(), canonical);
        assert.equal(await page.locator('#player').getAttribute('data-story'), id);
        if (index === 21) {
          await page.locator('#begin').click();
          const historical = initial.groups['main:main_6'].stories[id];
          assert.equal(await page.locator('#stage').getAttribute('data-line'), String(historical.line));
          assert.deepEqual(bookmark((await saved()).groups['main:main_6'].stories[id]), bookmark(historical));
        }
      }
      await page.goto(origin + base + '#/');
      await checkHome();
      const afterExit = await saved();
      const scriptCount = () => requests.filter((path) => path.endsWith('.txt')).length;
      const before = scriptCount();
      for (const hash of [unavailable, '#/operator-modules/' + hidden.slug + '/' + hidden.stories[0].slug,
        '#/main/%ZZ', '#main&main_6&not-an-index', '#https://example.test/', '#/unknown']) {
        await page.goto(origin + base + hash);
        await page.locator('.back-link').waitFor();
        assert.equal(await page.locator('#player').isVisible(), false);
        assert.equal(await page.locator('.back-link').getAttribute('href'), '#/');
        assert.match(await page.locator('.library-heading h2').innerText(), hash === unavailable ? /unavailable/ : /couldn’t find/);
        await page.locator('.back-link').click();
        await checkHome();
      }
      assert.equal(scriptCount(), before, 'unpublished and malformed bookmarks never request scripts');
      assert.deepEqual(await saved(), afterExit);
      assert.deepEqual(await stored(reviewKey), notes);
      assert.deepEqual(errors, []);
      assert.deepEqual(missing, []);
      await context.close();
      console.log(`${preview ? 'Candidate' : 'Served'} passed at ${base}: redirects, query/hash, aliases, history, bilingual choice/resume, two tabs, old and new notes, hidden data, mobile and request paths.`);
    }
    const base = mounts.at(-1);
    const context = await isolatedContext(base, !!candidate);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    // A stale catalog can still list an English-only sibling. It must not
    // appear in a selector, story count, bookmark, or next-story link.
    const chapter = catalog.groups.find((group) => group.id === 'main_0');
    const [first, withheld, third] = chapter.stories;
    const partial = { ...chapter, stories: [first,
      { ...withheld, vn: false, spanish: false, source: { languages: { en: 'https://example.test/hidden.txt' } } }, third] };
    const attempted = [];
    page.on('request', (request) => { if (request.url().endsWith('.txt')) attempted.push(request.url()); });
    await page.route('**/vn/data/catalog.json', (route) => route.fulfill({ json: { ...catalog, groups: [partial] } }));
    await page.goto(origin + base + '#main&main_0&1');
    await page.locator('.back-link').waitFor();
    assert.deepEqual(attempted, []);
    await page.locator('.back-link').click();
    await page.locator('.category-card').first().waitFor();
    assert.equal(await page.locator('.category-card').count(), 1);
    await page.goto(origin + base + '#/main/chapter-0');
    await page.locator('.story-row').first().waitFor();
    assert.equal(await page.locator('.story-row').count(), 2);
    assert.match(await page.locator('.library-heading p').innerText(), /^0\/2 /);
    await page.locator('.story-mark-read').first().click();
    const thirdRoute = '#/main/chapter-0/' + third.slug;
    assert.equal(await page.locator('.collection-resume').getAttribute('href'), thirdRoute);
    await page.locator('.story-title').first().click();
    await page.locator('#ending:visible').waitFor();
    assert.equal(await page.locator('#ending-next').getAttribute('href'), thirdRoute);
    assert.equal(await page.locator('#next-story').getAttribute('href'), thirdRoute);
    assert.deepEqual(await page.locator('#story-select option').evaluateAll((options) => options.map((option) => option.value)),
      ['#/main/chapter-0/' + first.slug, thirdRoute]);
    await page.locator('#ending-next').click();
    await page.locator('#begin:not(:disabled)').waitFor();
    assert.equal(await page.locator('#next-story').isVisible(), false);
    assert.equal(await page.locator('#previous-story').getAttribute('href'), '#/main/chapter-0/' + first.slug);
    assert.ok(attempted.every((url) => url.startsWith(origin) && !url.includes(withheld.id)));
    await page.unroute('**/vn/data/catalog.json');
    await page.goto(origin + base + '#/');
    await page.locator('.category-card').first().waitFor();
    console.log('The partial collection skipped its unpublished sibling in counts, resume, selectors, navigation and ending links.');
    await page.evaluate((key) => localStorage.setItem(key, '{broken'), progressKey);
    await page.reload();
    await page.locator('.category-card').first().waitFor();
    await page.goto(origin + base + '#/main/chapter-0');
    await page.locator('.story-mark-read').first().click();
    assert.match(await page.locator('.library-status').innerText(), /No se pudo guardar/);
    assert.equal(await page.locator('.story-mark-read').first().innerText(), 'Marcar como no leída');
    await page.locator('.story-mark-read').first().click();
    await page.locator('.story-title').first().click();
    await page.locator('#begin:not(:disabled)').click();
    await page.locator('#review-controls:visible').waitFor();
    await page.locator('#language').selectOption('en');
    assert.equal(await page.locator('#text').getAttribute('lang'), 'en');
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), progressKey), '{broken');
    await context.close();
    console.log('Unreadable progress stayed intact while manual marks and bilingual playback remained usable.');
  } finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
  }
})().catch((error) => { console.error(error); process.exitCode = 1; server.close(); });
