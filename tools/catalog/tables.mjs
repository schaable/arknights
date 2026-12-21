import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const catalogDirectory = fileURLToPath(new URL('./', import.meta.url));
export const tableNames = ['story_review_table', 'story_review_meta_table', 'story_table', 'character_table',
  'uniequip_table', 'roguelike_topic_table', 'story_variables'];
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// No network, implicit source refresh, or dependence on /tmp. External directories
// must contain exactly the locked bytes; a source update needs a reviewed new lock.
export async function readTables(directory, { lock, base = catalogDirectory } = {}) {
  lock ||= JSON.parse(await readFile(resolve(base, 'source-lock.json'), 'utf8'));
  if (lock.v !== 1) throw new Error('Unsupported source lock');
  const tables = {};
  for (const name of tableNames) {
    const entry = lock.files[name];
    if (!entry) throw new Error(`Missing source lock: ${name}`);
    let bytes;
    if (directory) bytes = await readFile(resolve(directory, name + '.json'));
    else {
      const archive = await readFile(resolve(base, entry.archive));
      if (sha256(archive) !== entry.archiveSha256) throw new Error(`Archive checksum mismatch: ${name}`);
      bytes = gunzipSync(archive);
    }
    if (bytes.length !== entry.bytes || sha256(bytes) !== entry.sha256) throw new Error(`Source checksum mismatch: ${name}`);
    tables[name] = JSON.parse(bytes.toString('utf8'));
  }
  return tables;
}

export async function restoreTables(directory) {
  // Validate the entire snapshot before creating any output.
  await readTables();
  const lock = JSON.parse(await readFile(resolve(catalogDirectory, 'source-lock.json'), 'utf8'));
  await mkdir(directory);
  for (const name of tableNames) {
    const bytes = gunzipSync(await readFile(resolve(catalogDirectory, lock.files[name].archive)));
    await writeFile(resolve(directory, name + '.json'), bytes, { flag: 'wx' });
  }
}
