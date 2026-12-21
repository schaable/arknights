import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTables, catalogDirectory } from './tables.mjs';
import { normalizeTables } from './normalize.mjs';
import { inventoryChanges, retainMissing, validateInventory } from './inventory.mjs';
import { auditCoverage, localSources } from './coverage.mjs';

const args = process.argv.slice(2);
if (args.length !== 1 || !args[0].startsWith('--output-dir=')) throw new Error('Usage: node tools/catalog/prepare-inventory.mjs --output-dir=<new-candidate-directory>');
const output = resolve(args[0].slice('--output-dir='.length));
const root = fileURLToPath(new URL('../../', import.meta.url));
const read = async (name) => JSON.parse(await readFile(resolve(catalogDirectory, name + '.json'), 'utf8'));
const previous = await read('inventory'), routes = await read('routes'), tables = await readTables();
validateInventory(previous, routes);
const covers = JSON.parse(await readFile(resolve(root, 'vn/tools/cover-assets.json'), 'utf8'));
const normalized = normalizeTables(tables, routes, covers);
const changes = inventoryChanges(previous, normalized.catalog);
changes.missingCovers = normalized.catalog.groups.filter((g) => !g.cover).map((g) => `${g.category}:${g.id}`);
const candidate = { ...previous, ...retainMissing(previous, normalized.catalog) };
candidate.topics = candidate.groups.filter((g) => g.id === g.topicId)
  .map((g) => ({ id: g.id, slug: g.slug, name: g.title, cover: g.cover }))
  .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
const coverage = auditCoverage(candidate, tables, await localSources(root));
candidate.sources = coverage.sourceRecords;
for (const key of changes.missingUpstream) candidate.sources[key] = previous.sources[key];
delete coverage.sourceRecords;
validateInventory(candidate, normalized.routes);
// Exclusive directory creation prevents accidental mutation of maintained data.
await mkdir(output);
for (const [name, value] of Object.entries({ inventory: candidate, routes: normalized.routes, coverage, changes })) {
  await writeFile(resolve(output, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}
console.log(`${candidate.groups.length} collections; ${changes.added.length} additions, ${changes.missingUpstream.length} missing upstream retained. Review ${output}/changes.json before adopting any source update.`);
