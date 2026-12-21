// Verify the exact publication selection without writing scripts or using a model.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { projectRoot, originalPath, spanishPath } from './lib/story-source.mjs';
import { sha256 } from './catalog/tables.mjs';

const read = (name) => readFile(resolve(projectRoot, name));
const publication = JSON.parse(await read('tools/catalog/publication.json'));
const keys = Object.keys(publication.stories).filter((id) => publication.stories[id].intent === 'publish');
const prior = JSON.parse(await read('tools/source-archive/translation-reconstruction.json'));
if (!keys.length) throw new Error('No stories requested for publication');
const exceptions = new Map(prior.blocked.map((entry) => [entry.key, entry]));
const normal = keys.filter((key) => !exceptions.has(key));

function run(tool, selection, flags = []) {
  // Bound command-line lengths even as the library grows.
  for (let i = 0; i < selection.length; i += 100) {
    execFileSync(process.execPath, [tool, ...flags, '--keys=' + selection.slice(i, i + 100).join(',')],
      { cwd: projectRoot, stdio: 'inherit' });
  }
}
run('tools/verify-es.mjs', keys);
run('tools/translate.mjs', normal, ['--check']);

// An old difference is allowed only for the same two files and same diagnostic.
// A repaired reconstruction passes normally, even if the archive is unchanged.
let blocked = 0;
for (const key of keys.filter((key) => exceptions.has(key))) {
  const result = spawnSync(process.execPath, ['tools/translate.mjs', '--check', '--keys=' + key],
    { cwd: projectRoot, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status === 0) continue;
  const previous = exceptions.get(key);
  if (result.status !== 1 || result.stderr.trim() !== previous.detail
    || sha256(await read(originalPath(key))) !== previous.sourceSha256
    || sha256(await read(spanishPath(key))) !== previous.spanishSha256) {
    throw new Error('Unexpected reconstruction failure for ' + key + '\n' + result.stderr);
  }
  console.warn('Known reconstruction difference: ' + previous.detail);
  blocked++;
}
console.log('Verified ' + keys.length + ' published pairs. TM matches: ' + (keys.length - blocked)
  + '. Previously recorded differences: ' + blocked + '.');
