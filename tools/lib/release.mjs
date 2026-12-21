import { lstat, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { originalPath, spanishPath } from './story-source.mjs';
import { sha256 } from '../catalog/tables.mjs';

// Keep the release independent of directory contents. New runtime entry points
// and assets must be reviewed before they can ship.
const runtime = [
  'index.html', 'favicon.ico', '.nojekyll', 'LICENSE', 'NOTICE.txt',
  'vn/index.html', 'vn/reader.css', 'vn/data/catalog.json', 'vn/data/audio.json', 'vn/data/legacy-routes.json',
  ...['app', 'assets', 'catalog', 'characters', 'compatibility', 'covers', 'fullscreen', 'i18n', 'library',
    'loader', 'paths', 'portraits', 'reader', 'review-data', 'review', 'script', 'storage', 'story-overrides']
    .map((name) => 'vn/' + name + '.mjs'),
];

export function releaseFiles(catalog) {
  const files = new Map(runtime.map((file) => [file, null]));
  for (const { cover } of [...catalog.groups, ...catalog.topics, ...catalog.operators]) {
    if (cover?.provider !== 'local') continue;
    if (typeof cover.path !== 'string' || !/^(?:generated\/)?[\w-]+\.png$/.test(cover.path)) {
      throw new Error('Invalid local cover: ' + cover.path);
    }
    files.set('vn/assets/covers/' + cover.path, null);
  }
  for (const { stories } of catalog.groups) for (const { id, source, vn, spanish } of stories) {
    if (!vn || !spanish || !source?.hashes?.es || !source.hashes.en) throw new Error('Unpublished story: ' + id);
    files.set(spanishPath(id), source.hashes.es);
    files.set(originalPath(id), source.hashes.en);
  }
  return files;
}

// The manifest sits outside the public directory. Reject extra files and links,
// including leftovers from a previous, larger publication.
export async function siteHashes(site) {
  const entries = [];
  async function walk(folder) {
    if (!(await lstat(join(site, folder))).isDirectory()) throw new Error('Invalid directory: ' + folder);
    const children = await readdir(join(site, folder), { withFileTypes: true });
    if (!children.length) throw new Error('Unexpected empty directory: ' + folder);
    for (const item of children) {
      const name = folder + item.name;
      if (item.isDirectory()) await walk(name + '/');
      else if (item.isFile()) entries.push(name);
      else throw new Error('Invalid release entry: ' + name);
    }
  }
  await walk('');
  const hashes = [];
  for (const name of entries.sort()) hashes.push([name, sha256(await readFile(join(site, name)))]);
  return Object.fromEntries(hashes);
}
