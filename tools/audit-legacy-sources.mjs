#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { readdir, readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { sha256 } from './catalog/tables.mjs';
import { projectRoot, sourceRepository, gitSourceURL, upstreamStoryPath } from './lib/story-source.mjs';

const { values: args } = parseArgs({ options: { revision: { type: 'string' }, output: { type: 'string' }, date: { type: 'string' }, root: { type: 'string' } } });
if (!/^[a-f0-9]{40}$/.test(args.revision || '') || !args.output || !/^\d{4}-\d{2}-\d{2}$/.test(args.date || '')) throw new Error('Usage: node tools/audit-legacy-sources.mjs --revision=<commit> --date=YYYY-MM-DD --output=<report.json> [--root=<workspace>]');
const root = resolve(args.root || projectRoot), output = resolve(args.output);
const inventory = JSON.parse(await readFile(resolve(root, 'tools/catalog/inventory.json'), 'utf8'));
const files = [];
for (const [language, upstream] of [['en_US', 'en'], ['ja_JP', 'jp'], ['ko_KR', 'kr']]) {
  const base = `gamedata/${language}/story`;
  for (const name of (await readdir(resolve(root, base), { recursive: true })).filter((name) => name.endsWith('.txt')).sort()) {
    const key = name.slice(0, -4), path = `${base}/${name}`, bytes = await readFile(resolve(root, path));
    files.push({ key, language, path, sha256: sha256(bytes), bytes: bytes.length, originalRevision: null,
      sourceRole: language === 'en_US' ? 'English source candidate; explicit import required' : 'Context only; never an English replacement',
      consumers: inventory.groups.filter((g) => g.stories.some((s) => s.id === key)).map((g) => ({ category: g.category, collection: g.id, story: key })),
      consumerStatus: inventory.sources[key] ? 'maintained story' : 'not listed in maintained collections; retain as auxiliary source',
      comparison: { repository: sourceRepository, revision: args.revision, path: upstreamStoryPath(key, upstream) } });
  }
}
// Bounded requests; failures remain evidence, never equivalent to a 404 or match.
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (next < files.length) {
    const entry = files[next++], source = { kind: 'git', ...entry.comparison };
    entry.comparison.url = gitSourceURL(source);
    try {
      const response = await fetch(entry.comparison.url, { signal: AbortSignal.timeout(45000) });
      entry.comparison.httpStatus = response.status;
      if (response.ok) {
        const bytes = Buffer.from(await response.arrayBuffer());
        entry.comparison.sha256 = sha256(bytes);
        entry.comparison.status = entry.comparison.sha256 === entry.sha256 ? 'identical' : 'different';
        if (entry.comparison.status === 'different') {
          const archive = `compared/${args.revision}/${entry.language}/${entry.key}.txt`;
          await mkdir(dirname(resolve(dirname(output), archive)), { recursive: true });
          await writeFile(resolve(dirname(output), archive), bytes);
          entry.comparison.archive = archive;
        }
      } else entry.comparison.status = response.status === 404 ? 'missing-at-revision' : 'http-error';
    } catch (error) { entry.comparison.status = 'request-failed'; entry.comparison.error = error.message; }
  }
}));
for (const entry of files) entry.identicalLocalCopies = files.filter((other) => other.path !== entry.path && other.sha256 === entry.sha256).map((other) => other.path);
const summary = files.reduce((counts, entry) => { const status = entry.comparison.status; counts[status] = (counts[status] || 0) + 1; return counts; }, {});
const report = { v: 1, audited: args.date, comparedRevision: args.revision, files, summary,
  notes: ['Original acquisition revisions are unknown; an equality check at the comparison revision does not reconstruct original acquisition history.',
    'All local files remain in place. Missing/different English is retained as a source candidate; JP/KR are context only.',
    '404 is scoped to the recorded repository/revision/path. Request failures do not establish absence.',
    'Differing upstream bytes, when any, are archived relative to this manifest.',
    'Eight auxiliary keys per language are outside maintained collections: two act13mini sub-scenes and six act24side training scenes. Their PopupDialog/dialogHead and training presentation need separate validation; no consuming collection entry is invented.'] };
await mkdir(dirname(output), { recursive: true });
await writeFile(output + '.tmp', JSON.stringify(report, null, 2) + '\n');
await rename(output + '.tmp', output);
console.log(JSON.stringify({ files: files.length, summary, output }, null, 2));
