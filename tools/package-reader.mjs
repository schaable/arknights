// Generate into a private staging directory so a failed build leaves the site intact.
import { execFileSync } from 'node:child_process';
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { projectRoot } from './lib/story-source.mjs';
import { sha256 } from './catalog/tables.mjs';
import { releaseFiles, siteHashes } from './lib/release.mjs';

const { values } = parseArgs({ options: { 'output-dir': { type: 'string', default: 'dist' } } });
if (!values['output-dir']) throw new Error('Expected a nonempty output directory');
const output = resolve(values['output-dir']);
const stage = output + '.building';
const next = join(stage, 'next'), site = join(next, 'site'), previous = join(stage, 'previous');
const readJSON = async (path) => JSON.parse(await readFile(path, 'utf8'));

async function checkExisting() {
  const current = await lstat(output).catch((error) => { if (error.code !== 'ENOENT') throw error; });
  if (!current) return false;
  if (!current.isDirectory() || !isDeepStrictEqual((await readdir(output)).sort(), ['manifest.json', 'site'])
    || !(await lstat(join(output, 'manifest.json'))).isFile()) {
    throw new Error('Use a new output directory or an unmodified reader package: ' + output);
  }
  const manifest = await readJSON(join(output, 'manifest.json'));
  if (manifest.format !== 'vn-reader-v1' || !isDeepStrictEqual(manifest.files, await siteHashes(join(output, 'site')))) {
    throw new Error('Refusing to replace a modified reader package: ' + output);
  }
  return true;
}

await mkdir(dirname(output), { recursive: true });
await mkdir(stage);
let backedUp = false;
try {
  const replace = await checkExisting();
  const data = join(site, 'vn/data');
  execFileSync(process.execPath, ['vn/tools/build-catalog.mjs', '--public', '--output-dir=' + data],
    { cwd: projectRoot, stdio: 'inherit' });
  const catalog = await readJSON(join(data, 'catalog.json'));
  const files = releaseFiles(catalog);
  const expected = {};
  for (const [name, sourceHash] of files) {
    const input = resolve(projectRoot, name);
    if (await realpath(input) !== input) throw new Error('Refusing linked input: ' + name);
    const bytes = await readFile(input);
    expected[name] = sha256(bytes);
    if (sourceHash && expected[name] !== sourceHash) throw new Error('Changed source: ' + name);
    const target = join(site, name);
    if (name.startsWith('vn/data/')) {
      if (!bytes.equals(await readFile(target))) throw new Error('Stale ' + name + '. Run npm run catalog and review the changes.');
    } else {
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, bytes, { flag: 'wx' });
    }
  }
  const hashes = await siteHashes(site);
  if (!isDeepStrictEqual(hashes, expected)) throw new Error('Staged files do not match the allowlist');
  const manifest = { format: 'vn-reader-v1', files: hashes };
  await writeFile(join(next, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  if (replace) {
    await rename(output, previous);
    backedUp = true;
  }
  try { await rename(next, output); }
  catch (error) {
    if (backedUp) await rename(previous, output);
    backedUp = false;
    throw error;
  }
  backedUp = false;
  console.log('Packaged ' + files.size + ' files in ' + join(output, 'site'));
} finally {
  // Preserve the backup for manual recovery if restoration itself failed.
  if (!backedUp) await rm(stage, { recursive: true, force: true });
}
