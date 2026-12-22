const fs = require('node:fs/promises');
const path = require('node:path');
const { repository } = require('./reader.cjs');

// Use real group identities and artwork for future-category UI tests. Stand in
// for unpublished scripts with an existing bilingual scene in the test only.
async function inventoryCatalog(root) {
  const { categories, operators, topics, groups } = JSON.parse(await fs.readFile(path.join(repository, 'tools/catalog/inventory.json')));
  const runtime = JSON.parse(await fs.readFile(path.join(root, 'vn/data/catalog.json')));
  const published = new Map(runtime.groups.flatMap((g) => g.stories.map((s) => [s.id, s])));
  const { format, languages, structure } = published.get('obt/guide/beg/0_welcome_to_guide').source;
  const source = { format, languages, structure };
  return { v: 1, categories, operators, topics,
    groups: groups.map((group) => ({ ...group, stories: group.stories.map((story) =>
      published.get(story.id) || { ...story, spanish: true, vn: true, source, review: 'pending' }) })) };
}

// Only the synthetic future catalog needs these unpublished local covers.
// Fixture routes are registered after testing the unmodified public catalog.
async function mountInventory(target, catalog) {
  await target.route('**/data/catalog.json', (route) => route.fulfill({ json: catalog }));
  const local = catalog.groups.filter((g) => g.cover?.provider === 'local').map((g) => g.cover.path);
  for (const file of new Set(local)) {
    if (!/^(?:generated\/)?[\w-]+\.png$/.test(file)) throw new Error('Invalid cover fixture: ' + file);
    const asset = 'vn/assets/covers/' + file;
    await target.route('**/' + asset, (route) => route.fulfill({ path: path.join(repository, asset) }));
  }
}

// A specific bookmark (for example, the start of Chapter 7) may become
// playable in the next publication. Exercise a genuinely withheld entry.
async function unpublishedBookmark(data) {
  const { aliases } = JSON.parse(await fs.readFile(path.join(data, 'legacy-routes.json')));
  const hash = Object.keys(aliases).find((key) => aliases[key] === null);
  if (!hash) throw new Error('No withheld entries remain. Supply an unpublished bookmark fixture.');
  return hash;
}

module.exports = { inventoryCatalog, mountInventory, unpublishedBookmark };
