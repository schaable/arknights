#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createStorySources, projectRoot } from '../../tools/lib/story-source.mjs';
import { planEnglishSync, applyEnglishSync, recoverEnglishSync } from '../../tools/lib/english-sync.mjs';

const { values: args } = parseArgs({ options: {
  keys: { type: 'string' }, all: { type: 'boolean' }, revision: { type: 'string' },
  'from-legacy': { type: 'boolean' }, refresh: { type: 'boolean' }, apply: { type: 'boolean' },
  'migrate-provenance': { type: 'boolean' }, report: { type: 'string' }, root: { type: 'string' },
  recover: { type: 'string' }, help: { type: 'boolean' },
} });
if (args.help) {
  console.log('Usage: node vn/tools/sync-english.mjs (--keys=k1,k2 | --all) (--revision=<commit/ref> | --from-legacy) [--refresh] [--apply] [--report=<file>]\nDefault is a dry-run. Existing identities require --refresh.\nMetadata only: --migrate-provenance [--apply]\nInterrupted write: --recover=<journal-directory> --apply\nIsolated workspace: --root=<directory>');
} else {
  const root = resolve(args.root || projectRoot);
  const selection = [args.keys !== undefined, !!args.all, !!args['migrate-provenance'], !!args.recover].filter(Boolean).length;
  if (selection !== 1) throw new Error('Select exactly one of --keys, --all, --migrate-provenance or --recover; no implicit bulk refresh');
  if ((args.recover || args['migrate-provenance']) && (args.revision || args['from-legacy'] || args.refresh)) throw new Error('Metadata/recovery operations cannot also refresh sources');
  if (args.recover) {
    if (!args.apply) throw new Error('Inspect the recovery journal, then use --recover=<directory> --apply');
    await recoverEnglishSync(root, args.recover);
    console.log('Restored the pre-sync snapshot from the recovery journal.');
  } else {
    let keys = [];
    if (args.keys !== undefined) keys = await createStorySources({ root }).selectKeys({ keys: args.keys });
    if (args.all) {
      keys = (await readdir(resolve(root, 'gamedata/es_ES/story'), { recursive: true })).filter((p) => p.endsWith('.txt')).map((p) => p.slice(0, -4)).sort();
      if (!keys.length) throw new Error('--all found no local Spanish scripts');
    }
    const plan = await planEnglishSync({ root, keys, revision: args.revision, fromLegacy: !!args['from-legacy'],
      refresh: !!args.refresh, migrateOnly: !!args['migrate-provenance'] });
    if (args.report) await writeFile(args.report, JSON.stringify(plan.report, null, 2) + '\n');
    for (const entry of plan.report.entries) console.log(`${entry.blocked ? 'REFRESH REQUIRED' : entry.action.toUpperCase()} ${entry.key}: ${entry.previous?.sha256 || '(new)'} -> ${entry.record.sha256}${entry.issues.length ? `; ${entry.issues.length} compatibility blocker(s)` : ''}`);
    if (args.apply) { await applyEnglishSync(plan); console.log(`Applied ${keys.length} selected sources; provenance v2. Existing unselected originals were not refreshed.`); }
    else console.log(`Dry-run: ${keys.length} selected sources; provenance migration: ${plan.report.provenanceMigration}. No files changed${args.report ? ' except the requested report' : ''}.`);
  }
}
