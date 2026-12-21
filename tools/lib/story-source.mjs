import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTables, sha256 } from '../catalog/tables.mjs';

export const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
export const sourceRepository = 'ArknightsAssets/ArknightsGamedata';
export class SourceError extends Error {
  constructor(code, key, detail) { super(`${key}: ${detail}`); this.code = code; this.key = key; }
}
export function storyKey(key) {
  if (typeof key !== 'string' || key.length > 512 || !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(key)) {
    throw new SourceError('key', String(key), 'invalid canonical story key (no extension or traversal)');
  }
  return key;
}
export const originalPath = (key) => `vn/sources/en/${storyKey(key)}.txt`;
export const spanishPath = (key) => `gamedata/es_ES/story/${storyKey(key)}.txt`;
export const runtimeSourceURL = (key, language) => language === 'en'
  ? `./sources/en/${storyKey(key)}.txt` : `../gamedata/es_ES/story/${storyKey(key)}.txt`;
export const upstreamStoryPath = (key, language = 'en') => {
  if (!['en', 'jp', 'kr'].includes(language)) throw new Error(`Unsupported source language: ${language}`);
  return `${language}/gamedata/story/${storyKey(key)}.txt`;
};
export function gitSourceURL(source) {
  if (source?.kind !== 'git' || !/^[a-f0-9]{40}$/.test(source.revision)
    || !/^[\w.-]+\/[\w.-]+$/.test(source.repository) || typeof source.path !== 'string'
    || source.path.split('/').some((part) => !part || part === '.' || part === '..')) throw new Error('Invalid immutable Git source identity');
  return `https://raw.githubusercontent.com/${source.repository}/${source.revision}/${source.path.split('/').map(encodeURIComponent).join('/')}`;
}
export function decodeSource(bytes, key) {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { throw new SourceError('encoding', key, 'source is not valid UTF-8'); }
}
export function normalizeProvenance(value, onlyKey) {
  if (!value || !value.files || typeof value.files !== 'object' || Array.isArray(value.files) || ![undefined, 1, 2].includes(value.v)) throw new Error('Invalid English provenance');
  const files = {};
  // Whole-manifest operations (including sync) still validate every record.
  // Reading one published story must not depend on an unrelated draft's record.
  const keys = onlyKey === undefined ? Object.keys(value.files) : Object.hasOwn(value.files, onlyKey) ? [onlyKey] : [];
  for (const key of keys) {
    storyKey(key);
    const record = value.files[key];
    const entry = value.v === 2 ? structuredClone(record) : { format: 'avg', sha256: record,
      source: { kind: 'git', repository: value.repository, revision: value.revision, path: upstreamStoryPath(key) } };
    if (!entry || !/^[a-f0-9]{64}$/.test(entry.sha256) || entry.format !== 'avg') throw new SourceError('provenance', key, 'invalid source hash or format');
    if (entry.source?.kind === 'git') {
      gitSourceURL(entry.source);
      if (entry.source.path !== upstreamStoryPath(key)) throw new SourceError('provenance', key, 'English source path does not match story key');
    } else if (entry.source?.kind === 'legacy') {
      if (entry.source.path !== `gamedata/en_US/story/${key}.txt` || entry.source.sha256 !== entry.sha256) throw new SourceError('provenance', key, 'invalid legacy English identity');
    } else throw new SourceError('provenance', key, 'unknown source kind');
    files[key] = entry;
  }
  return { v: 2, files };
}
export async function readProvenance(root = projectRoot, { allowMissing = false } = {}) {
  let bytes;
  try { bytes = await readFile(resolve(root, 'vn/sources/provenance.json')); }
  catch (error) { if (error.code === 'ENOENT' && allowMissing) return { raw: null, manifest: { v: 2, files: {} } }; throw error; }
  return { raw: bytes, manifest: normalizeProvenance(JSON.parse(bytes.toString('utf8'))) };
}

// One resolver per operation: caches immutable metadata, never fetches or refreshes.
// Legacy material is exposed separately as a candidate, never a silent fallback.
export function createStorySources({ root = projectRoot } = {}) {
  let provenance, inventory, tables, legacy;
  const json = async (path) => JSON.parse(await readFile(resolve(root, path), 'utf8'));
  const getInventory = () => inventory ||= json('tools/catalog/inventory.json');
  const getTables = () => tables ||= readTables(undefined, { base: resolve(root, 'tools/catalog') });
  const getProvenance = () => provenance ||= json('vn/sources/provenance.json');
  const getLegacy = () => legacy ||= json('tools/source-archive/legacy.json');
  async function local(path, key) {
    let bytes;
    try { bytes = await readFile(resolve(root, path)); }
    catch (error) { if (error.code === 'ENOENT') throw new SourceError('missing', key, `missing ${path}`); throw error; }
    return { key, path, bytes, text: decodeSource(bytes, key), sha256: sha256(bytes) };
  }
  return {
    root, inventory: getInventory, tables: getTables, provenance: async () => normalizeProvenance(await getProvenance()),
    async selectKeys({ keys, scope, defaultScopes } = {}) {
      let result;
      if (keys !== undefined && keys !== null) {
        result = (Array.isArray(keys) ? keys : keys.split(',')).map((key) => key.trim());
        if (result.some((key) => !key)) throw new SourceError('scope', 'selection', 'empty requested key');
      } else {
        const scopes = scope ? [scope] : defaultScopes;
        if (!scopes?.length || scopes.some((value) => !/^[a-zA-Z0-9_]+$/.test(value))) throw new SourceError('scope', 'selection', 'provide --keys or a valid --scope');
        const [data, captured] = await Promise.all([getInventory(), getTables()]);
        const known = new Set([...Object.keys(data.sources), ...Object.keys(captured.story_table)]);
        result = [...known].filter((key) => scopes.some((value) => key.includes(`/level_${value}-`))).sort();
      }
      result = [...new Set(result.map(storyKey))];
      if (!result.length) throw new SourceError('scope', 'selection', 'no story keys matched; verification cannot pass an empty scope');
      return result;
    },
    async english(key) {
      storyKey(key);
      if (key.startsWith('uniequip_')) throw new SourceError('format', key, 'module table prose requires the module-prose adapter; no AVG file is implied');
      let record;
      try {
        const { files } = normalizeProvenance(await getProvenance(), key);
        if (Object.hasOwn(files, key)) record = files[key];
      } catch (error) {
        throw new SourceError('provenance', key, 'invalid English provenance: ' + error.message);
      }
      if (!record) throw new SourceError('unpinned', key, 'no pinned English identity; sync this exact key or inspect its legacy/source-format blocker');
      const data = await local(originalPath(key), key);
      if (data.sha256 !== record.sha256) throw new SourceError('drift', key, 'pinned English checksum mismatch; refresh requires explicit review');
      return { ...data, format: record.format, record, source: record.source, url: runtimeSourceURL(key, 'en') };
    },
    async spanish(key) { return { ...await local(spanishPath(key), key), format: 'avg', url: runtimeSourceURL(key, 'es') }; },
    async legacy(key, language = 'en_US') {
      storyKey(key);
      if (!['en_US', 'ja_JP', 'ko_KR'].includes(language)) throw new SourceError('language', key, 'unsupported legacy language');
      const record = (await getLegacy()).files.find((record) => record.key === key && record.language === language);
      if (!record) throw new SourceError('missing', key, `no audited ${language} legacy candidate`);
      const data = await local(record.path, key);
      if (data.sha256 !== record.sha256) throw new SourceError('drift', key, 'legacy candidate checksum mismatch');
      return { ...data, format: 'avg-candidate', language, record, publishable: false };
    },
    async module(key) {
      const { moduleProse } = await import('./source-adapters.mjs');
      return moduleProse(key, await getTables(), await json('tools/catalog/source-lock.json'));
    },
    async integratedStrategies(key) {
      const { isSourceContract } = await import('./source-adapters.mjs');
      return isSourceContract(key, await getInventory(), await getTables(), await json('tools/catalog/source-lock.json'));
    },
  };
}
