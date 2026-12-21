import { readFile, writeFile, mkdir, mkdtemp, rename, rm, open } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { sha256 } from '../catalog/tables.mjs';
import { inspectScript } from '../../vn/compatibility.mjs';
import { createStorySources, projectRoot, sourceRepository, storyKey, originalPath, upstreamStoryPath,
  gitSourceURL, readProvenance, decodeSource, SourceError } from './story-source.mjs';

const raw = async (path) => {
  try { return await readFile(path); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
};
const digest = (bytes) => bytes === null ? null : sha256(bytes);
export async function resolveRevision(revision, fetcher = fetch) {
  if (!revision) throw new Error('An explicit --revision is required');
  if (/^[a-f0-9]{40}$/.test(revision)) return revision;
  const response = await fetcher(`https://api.github.com/repos/${sourceRepository}/commits/${encodeURIComponent(revision)}`, { signal: AbortSignal.timeout(45000) });
  if (!response.ok) throw new Error(`Cannot resolve source revision: HTTP ${response.status}`);
  const result = await response.json();
  if (!/^[a-f0-9]{40}$/.test(result.sha)) throw new Error('Revision lookup did not return an immutable commit');
  return result.sha;
}

export async function planEnglishSync({ root = projectRoot, keys, revision, fromLegacy = false, refresh = false,
  fetcher = fetch, migrateOnly = false } = {}) {
  root = resolve(root);
  const baseline = await readProvenance(root, { allowMissing: true });
  const sources = createStorySources({ root });
  const manifest = structuredClone(baseline.manifest);
  const changes = [];
  // Do not normalize corrupt provenance into a new apparently valid snapshot.
  for (const [key, entry] of Object.entries(manifest.files)) {
    if (digest(await raw(resolve(root, originalPath(key)))) !== entry.sha256) throw new SourceError('drift', key, 'existing pinned bytes do not match provenance');
  }
  if (!migrateOnly && (!keys?.length || (fromLegacy && revision))) throw new Error('Select keys and either a Git revision or --from-legacy');
  const commit = migrateOnly || fromLegacy ? null : await resolveRevision(revision, fetcher);
  const inventory = migrateOnly ? null : await sources.inventory();
  for (const key of [...new Set(keys || [])].map(storyKey)) {
    const definition = inventory.sources[key];
    if (key.startsWith('uniequip_') || definition?.kind === 'table-prose'
      || (definition && definition.expectedFormat !== 'avg')) throw new SourceError('format', key, 'source-format adapter validation is required before AVG pinning');
    const old = manifest.files[key] || null;
    const path = originalPath(key), before = await raw(resolve(root, path));
    if (!old && before !== null) throw new SourceError('unpinned', key, 'unregistered local original exists; inspect it before importing');
    let bytes, source;
    if (fromLegacy) {
      const legacy = await sources.legacy(key, 'en_US');
      bytes = legacy.bytes;
      source = { kind: 'legacy', path: legacy.path, sha256: legacy.sha256, originalRevision: legacy.record.originalRevision };
    } else {
      source = { kind: 'git', repository: sourceRepository, revision: commit, path: upstreamStoryPath(key) };
      const response = await fetcher(gitSourceURL(source), { signal: AbortSignal.timeout(45000) });
      if (!response.ok) throw new SourceError('fetch', key, `English download failed: HTTP ${response.status}`);
      bytes = Buffer.from(await response.arrayBuffer());
    }
    const text = decodeSource(bytes, key);
    if (!text.trim() || /<!doctype\s+html|<html[\s>]/i.test(text)) throw new SourceError('format', key, 'download is empty or HTML, not an English script');
    // Unsupported commands may be pinned for development, but are explicitly
    // reported and remain ineligible for publication until the renderer supports them.
    const issues = inspectScript(text).issues;
    const record = { format: 'avg', sha256: sha256(bytes), source };
    const changed = JSON.stringify(old) !== JSON.stringify(record);
    const action = !old ? 'add' : changed ? 'refresh' : 'unchanged';
    const blocked = action === 'refresh' && !refresh;
    changes.push({ key, path, before, bytes, previous: old, record, action, blocked, issues });
    manifest.files[key] = record;
  }
  return { root, beforeManifest: baseline.raw, manifest, changes,
    report: { v: 1, revision: commit, fromLegacy, migrateOnly, entries: changes.map(({ before, bytes, ...entry }) => entry),
      provenanceMigration: baseline.raw ? JSON.parse(baseline.raw).v !== 2 : false } };
}

export async function applyEnglishSync(plan, { renameFile = rename } = {}) {
  if (plan.changes.some((entry) => entry.blocked)) throw new Error('Existing source identity would change; inspect the drift report and explicitly use --refresh');
  const directory = resolve(plan.root, 'vn/sources');
  await mkdir(directory, { recursive: true });
  const lockPath = resolve(directory, '.sync-lock');
  let lock;
  try { lock = await open(lockPath, 'wx'); }
  catch (error) { if (error.code === 'EEXIST') throw new Error('A sync is active or was interrupted; inspect .sync-lock and recover its journal before retrying'); throw error; }
  let stage, preserveRecovery = false;
  try {
    if (digest(await raw(resolve(directory, 'provenance.json'))) !== digest(plan.beforeManifest)) throw new Error('Provenance changed after planning; run a new dry-run');
    for (const change of plan.changes) if (digest(await raw(resolve(plan.root, change.path))) !== digest(change.before)) throw new SourceError('drift', change.key, 'original changed after planning');
    stage = await mkdtemp(resolve(directory, '.sync-'));
    const changed = plan.changes.filter((entry) => entry.action !== 'unchanged');
    const journal = { v: 1, root: plan.root, beforeManifest: plan.beforeManifest?.toString('base64') ?? null,
      afterManifest: JSON.stringify(plan.manifest, null, 2) + '\n', files: [] };
    for (const [index, change] of changed.entries()) {
      await writeFile(resolve(stage, `${index}.new`), change.bytes);
      if (change.before !== null) await writeFile(resolve(stage, `${index}.old`), change.before);
      journal.files.push({ path: change.path, before: digest(change.before), after: digest(change.bytes), backup: change.before === null ? null : `${index}.old` });
    }
    await writeFile(resolve(stage, 'journal.json'), JSON.stringify(journal, null, 2) + '\n');
    await lock.writeFile(stage + '\n');
    await writeFile(resolve(stage, 'provenance.new'), journal.afterManifest);
    try {
      for (const [index, change] of changed.entries()) {
        const destination = resolve(plan.root, change.path);
        await mkdir(dirname(destination), { recursive: true });
        await renameFile(resolve(stage, `${index}.new`), destination);
      }
      await renameFile(resolve(stage, 'provenance.new'), resolve(directory, 'provenance.json'));
    } catch (error) {
      try { await restoreJournal(stage, plan.root); }
      catch (recoveryError) { preserveRecovery = true; throw new AggregateError([error, recoveryError], `Sync failed; recovery data retained at ${stage}`); }
      throw error;
    }
  } finally {
    await lock.close();
    if (!preserveRecovery) {
      if (stage) await rm(stage, { recursive: true, force: true });
      await rm(lockPath, { force: true });
    }
  }
}

async function restoreJournal(stage, root) {
  const journal = JSON.parse(await readFile(resolve(stage, 'journal.json'), 'utf8'));
  if (journal.v !== 1 || journal.root !== root) throw new Error('Recovery journal belongs to a different workspace');
  const path = resolve(root, 'vn/sources/provenance.json');
  const current = digest(await raw(path)), before = journal.beforeManifest === null ? null : Buffer.from(journal.beforeManifest, 'base64');
  if (![digest(before), sha256(journal.afterManifest)].includes(current)) throw new Error('Provenance changed since interruption; refusing stale recovery');
  for (const entry of journal.files) {
    if (!entry.path.startsWith('vn/sources/en/') || entry.path.includes('..')) throw new Error('Invalid recovery path');
    if (![entry.before, entry.after].includes(digest(await raw(resolve(root, entry.path))))) throw new Error(`Source changed since interruption: ${entry.path}`);
    if (entry.backup && digest(await raw(resolve(stage, entry.backup))) !== entry.before) throw new Error('Recovery backup checksum mismatch');
  }
  for (const entry of journal.files) {
    if (entry.backup) await writeFile(resolve(root, entry.path), await readFile(resolve(stage, entry.backup)));
    else await rm(resolve(root, entry.path), { force: true });
  }
  if (before === null) await rm(path, { force: true });
  else await writeFile(path, before);
}

export async function recoverEnglishSync(root, stage) {
  root = resolve(root); stage = resolve(stage);
  const directory = resolve(root, 'vn/sources');
  if (dirname(stage) !== directory || !stage.startsWith(resolve(directory, '.sync-'))) throw new Error('Recovery path must be a .sync-* directory in vn/sources');
  const lockPath = resolve(directory, '.sync-lock');
  if ((await readFile(lockPath, 'utf8')).trim() !== stage) throw new Error('Recovery journal does not match the sync lock');
  await restoreJournal(stage, root);
  await rm(stage, { recursive: true });
  await rm(lockPath);
}
