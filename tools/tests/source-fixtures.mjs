import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { tableNames, sha256 } from '../catalog/tables.mjs';
import { sourceRepository } from '../lib/story-source.mjs';
export const revisionA = 'a'.repeat(40), revisionB = 'b'.repeat(40);
export const english = '[name="Amiya"] Hello {@nickname}.\r\n[Decision(options="Yes;No",values="1;2")]\r\n[Predicate(references="1;2")]\r\n End.\r\n';
export const spanish = english.replace('Hello', 'Hola').replace('Yes;No', 'Sí;No').replace('End.', 'Fin.');
export async function put(root, path, value) {
  await mkdir(dirname(resolve(root, path)), { recursive: true });
  await writeFile(resolve(root, path), typeof value === 'object' && !Buffer.isBuffer(value) ? JSON.stringify(value, null, 2) + '\n' : value);
}
export async function workspace() {
  const root = await mkdtemp(resolve(tmpdir(), 'vn-source-test-'));
  await put(root, 'vn/sources/provenance.json', { repository: sourceRepository, revision: revisionA, files: { scene: sha256(english) } });
  await put(root, 'vn/sources/en/scene.txt', english);
  await put(root, 'gamedata/es_ES/story/scene.txt', spanish);
  await put(root, 'tools/catalog/inventory.json', { v: 1, groups: [], sources: { scene: { kind: 'story-file', expectedFormat: 'avg' } } });
  const raw = Buffer.from('{}'), archive = gzipSync(raw);
  await put(root, 'tools/catalog/snapshots/empty.gz', archive);
  await put(root, 'tools/catalog/source-lock.json', { v: 1, files: Object.fromEntries(tableNames.map((name) => [name, {
    archive: 'snapshots/empty.gz', archiveSha256: sha256(archive), sha256: sha256(raw), bytes: raw.length,
  }])) });
  await put(root, 'tools/glossary.es.json', { doNotTranslate: ['Amiya'], terms: {}, overrides: {} });
  await put(root, 'tools/tm.es.json', { 'Hello \u00000\u0000.': 'Hola \u00000\u0000.', 'Yes;No': 'Sí;No', 'End.': 'Fin.' });
  await put(root, 'no-network.mjs', "globalThis.fetch = async () => { throw new Error('Unexpected network request'); };\n");
  return root;
}
export async function snapshot(root, files) {
  return Object.fromEntries(await Promise.all(files.map(async (path) => [path, (await readFile(resolve(root, path))).toString('base64')])));
}
