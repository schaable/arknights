// Normal builds publish only eligible scenes. A full inventory projection is
// available for development in a separate directory.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { catalogDirectory, readTables } from '../../tools/catalog/tables.mjs';
import { buildCatalog } from './catalog-projection.mjs';
import { servedDirectory, writeCatalog } from './catalog-output.mjs';

const { values: args, positionals } = parseArgs({ allowPositionals: true, options: {
  public: { type: 'boolean' }, full: { type: 'boolean' }, 'output-dir': { type: 'string' }, report: { type: 'boolean' },
} });
const full = !!args.full;
if (positionals.length > 1 || args['output-dir'] === '' || (full && (args.public || !args['output-dir']))) {
  throw new Error('Usage: node vn/tools/build-catalog.mjs [locked-table-directory] [--public | --full --output-dir=<directory>] [--report]');
}
const output = resolve(args['output-dir'] ?? servedDirectory);
const read = async (name) => JSON.parse(await readFile(resolve(catalogDirectory, name + '.json'), 'utf8'));
try {
  const [inventory, routes, publication, published, tables] = await Promise.all([
    read('inventory'), read('routes'), read('publication'), read('published'), readTables(positionals[0]),
  ]);
  const variables = tables.story_variables;
  const result = await buildCatalog(inventory, routes, variables, { publication, published, full });
  await writeCatalog(output, result, { routes, variables, full });
  const { catalog, audio } = result;
  const all = catalog.groups.flatMap((g) => g.stories);
  if (args.report) console.log(JSON.stringify(result.report, null, 2));
  const summary = args.report ? console.error : console.log;
  summary(catalog.categories.length + ' categories, ' + catalog.groups.length + ' collections, ' + all.length +
    ' stories, ' + all.filter((s) => s.vn).length + ' VN, ' + Object.keys(audio).length + ' sounds. Output: ' + output);
} catch (error) {
  if (args.report && error.report) console.log(JSON.stringify(error.report, null, 2));
  console.error(error.message);
  process.exitCode = 1;
}
