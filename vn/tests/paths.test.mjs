import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readerCatalog, resolveRoute, routeFor } from '../catalog.mjs';
import { vnURL } from '../paths.mjs';
import { runtimeSourceURL, originalPath, spanishPath } from '../../tools/lib/story-source.mjs';

const catalog = JSON.parse(await readFile(new URL('../data/catalog.json', import.meta.url)));
const { aliases } = JSON.parse(await readFile(new URL('../data/legacy-routes.json', import.meta.url)));

test('every generated source URL resolves from the VN module directory at both site paths', () => {
  for (const group of catalog.groups) for (const { id, source } of group.stories) {
    for (const [language, file] of [['en', originalPath(id)], ['es', spanishPath(id)]]) {
      const path = source.languages[language];
      assert.equal(path, runtimeSourceURL(id, language));
      assert.equal(vnURL(path), new URL('../../' + file, import.meta.url).href);
      for (const site of ['https://example.test/', 'https://example.test/arknights/']) {
        assert.equal(vnURL(path, site + 'vn/'), site + file);
      }
    }
  }
});

test('a partial chapter retains its original order and frozen indices when a sibling is withheld', () => {
  const chapter = catalog.groups.find((group) => group.id === 'main_0');
  const [first, second, third] = chapter.stories;
  const unlisted = { ...second, spanish: false, source: { languages: { en: 'https://example.test/unpublished' } } };
  const subset = readerCatalog({ ...catalog, groups: [
    { ...chapter, stories: [first, unlisted, third] },
    { category: 'vignettes', id: 'empty', stories: [unlisted] },
  ] });
  assert.deepEqual(subset.categories.map((category) => category.id), ['main']);
  assert.deepEqual(subset.groups[0].stories, [first, third]);
  assert.equal(resolveRoute('#main&main_0&1', subset, aliases).kind, 'unavailable');
  assert.equal(resolveRoute('#main&main_0&2', subset, aliases).story.id, third.id);
  assert.equal(resolveRoute(routeFor('main', chapter, second), subset, aliases).kind, 'missing');
});

test('unknown, malformed and non-local alias targets have no playable destination', () => {
  for (const target of [null, '', '/external', 'https://example.test/', '#main&main_0&0', '#/main', '#/main/%ZZ']) {
    const route = resolveRoute('#old&entry&1', catalog, { '#old&entry&1': target });
    assert.ok(['unavailable', 'missing'].includes(route.kind));
    assert.equal(route.story, undefined);
  }
  assert.equal(resolveRoute('#main&main_7&0', catalog, aliases).kind, 'unavailable');
  assert.equal(resolveRoute('#main&main_0&9999', catalog, aliases).kind, 'missing');
});
