#!/usr/bin/env node
// Offline report from locked tables and the five checksum-verified IS samples.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createStorySources, projectRoot, decodeSource } from './lib/story-source.mjs';
import { sha256 } from './catalog/tables.mjs';
import { inspectScript } from '../vn/compatibility.mjs';

const sources = createStorySources(), inventory = await sources.inventory();
const archive = resolve(projectRoot, 'tools/source-archive');
const samples = JSON.parse(await readFile(resolve(archive, 'samples.json')));
const observations = {};
for (const sample of samples.files) {
  const bytes = await readFile(resolve(archive, sample.archive));
  if (sha256(bytes) !== sample.sha256 || bytes.length !== sample.bytes) throw new Error(`Sample checksum mismatch: ${sample.key}`);
  const text = decodeSource(bytes, sample.key);
  const taggedChat = /^\[Dialog\(head=/m.test(text), hasCommands = /^\[[A-Za-z]/m.test(text);
  observations[sample.key] = { sample: sample.archive, sha256: sample.sha256, source: sample.source,
    format: taggedChat ? 'is-portrait-dialogue' : hasCommands ? 'avg' : 'raw-prose',
    physicalLines: text.split(/\r\n|\r|\n/).length,
    findings: taggedChat
      ? ['Title/Div sections and Dialog(head, delay) require a dedicated chat adapter; preserve portrait IDs, timing, raw text and physical review lines.']
      : hasCommands ? ['Ordinary AVG sample; still requires selected-source pinning, a Spanish counterpart and complete publication validation.']
        : ['Raw prose has no AVG presentation commands; preserve physical lines and tokens, and obtain its background from the locked table contract.'],
    avgIssues: inspectScript(text).issues };
}
const contracts = {};
for (const group of inventory.groups.filter((g) => g.category === 'integrated-strategies')) {
  for (const story of group.stories) contracts[story.id] = await sources.integratedStrategies(story.id);
}
const moduleKeys = inventory.groups.filter((g) => g.category === 'operator-modules').flatMap((g) => g.stories.map((s) => s.id));
const report = { v: 1, inventorySha256: sha256(await readFile(resolve(projectRoot, 'tools/catalog/inventory.json'))),
  sampleManifest: 'samples.json',
  modules: { count: moduleKeys.length, adapter: 'module-prose@1', example: await sources.module(moduleKeys[0]),
    blockers: ['Implement structured bilingual prose loading/rendering and JSON-field review locations.',
      'Resolve module artwork from the module provider (not ordinary items); validate actual artwork and failure fallback.',
      'Add reviewed Spanish units, validate adapter/source hashes, markup and placeholders, then enable publication.'] },
  integratedStrategies: { counts: Object.fromEntries(['is-avg', 'is-endbook-prose', 'is-chat'].map((kind) => [kind, Object.values(contracts).filter((c) => c.kind === kind).length])),
    contracts, observations,
    limitation: 'Five samples establish format examples, not blanket validation of all keys. Table revision gaps remain explicit; sample revisions identify only the archived scripts.' } };
await writeFile(resolve(archive, 'formats.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ modules: moduleKeys.length, integratedStrategies: Object.keys(contracts).length, samples: samples.files.length, kinds: report.integratedStrategies.counts }));
