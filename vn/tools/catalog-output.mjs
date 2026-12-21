import { lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, basename, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { projectRoot, runtimeSourceURL } from '../../tools/lib/story-source.mjs';
import { isOperatorCategory, groupKey, routeFor, resolveRoute } from '../catalog.mjs';
import { mappedSound } from './source-metadata.mjs';

export const servedDirectory = resolve(projectRoot, 'vn/data');

// Check the parsed, staged files together. A valid JSON file from another build
// can still point to a different story, stale sound map or unavailable alias.
export function validateOutputs({ catalog, audio, legacy }, { routes, variables, report, full }) {
  const stories = new Map(), sounds = new Set();
  const categories = new Set(), operators = new Set(), topics = new Set();
  for (const group of catalog.groups) {
    if (!group.stories.length) throw new Error('Empty public collection: ' + groupKey(group));
    categories.add(group.category);
    if (isOperatorCategory(group.category)) {
      const operator = catalog.operators.find((o) => o.id === group.operatorId);
      if (!operator || resolveRoute(routeFor(group.category, operator), catalog).operator?.id !== group.operatorId) {
        throw new Error('Missing operator route: ' + groupKey(group));
      }
      operators.add(operator.id);
    }
    if (group.category === 'integrated-strategies' && !full) {
      const topic = catalog.topics.find((t) => t.id === group.topicId);
      const parent = routes.groups[group.category + ':' + group.topicId];
      if (!topic || topic.slug !== parent?.slug || resolveRoute(routeFor(group.category, topic), catalog).topic?.id !== group.topicId) {
        throw new Error('Missing or changed topic route: ' + groupKey(group));
      }
      topics.add(topic.id);
    }
    for (const story of group.stories) {
      if (full && !story.vn) continue;
      const route = routeFor(group.category, group, story);
      const resolved = resolveRoute(route, catalog);
      const { id, source } = story;
      const state = report.entries[id];
      if (stories.has(id) || resolved.kind !== 'story' || resolved.story.id !== id || !story.spanish
        || state?.intent !== 'publish' || !state.eligible || (!full && state.review !== story.review)
        || source?.format !== 'avg' || !source.aligned || source.issues.length || !/^[a-f0-9]{64}$/.test(source.structure)) {
        throw new Error('Invalid published story or route: ' + id + ' at ' + route);
      }
      for (const lang of ['es', 'en']) {
        if (!source.compatible.includes(lang) || source.languages[lang] !== runtimeSourceURL(id, lang)
          || !/^[a-f0-9]{64}$/.test(source.hashes[lang])) throw new Error('Invalid ' + lang + ' source metadata: ' + id);
      }
      stories.set(id, { group: groupKey(group), route });
      for (const sound of source.sounds) {
        const path = mappedSound(variables, sound);
        if (!path || audio[sound] !== path) throw new Error('Invalid audio.json mapping: ' + id + ' / ' + sound);
        sounds.add(sound);
      }
    }
  }
  for (const [id, entry] of Object.entries(report.entries)) {
    if (entry.intent === 'publish' && !stories.has(id)) throw new Error('Missing requested story in catalog.json: ' + id);
  }
  if (sounds.size !== Object.keys(audio).length) throw new Error('Unreferenced sound in audio.json');
  if (full) return;
  for (const [kind, ids] of Object.entries({ categories, operators, topics })) {
    if (catalog[kind].length !== ids.size || catalog[kind].some((entry) => !ids.delete(entry.id))) {
      throw new Error('Missing, duplicate or unused ' + kind + ' in catalog.json');
    }
  }
  if (legacy?.v !== 1 || Object.keys(legacy.aliases).length !== Object.keys(routes.legacy).length) {
    throw new Error('Incomplete legacy-routes.json');
  }
  for (const [hash, target] of Object.entries(routes.legacy)) {
    const entry = stories.get(target.story);
    if ((entry && entry.group !== target.group) || legacy.aliases[hash] !== (entry?.route ?? null)) {
      throw new Error('Incorrect legacy-routes.json target: ' + hash);
    }
  }
}

// Use a sibling on the same filesystem. The fixed staging name also excludes
// concurrent writers and preserves the last good directory after interruption.
export async function writeCatalog(output, result, { routes, variables, full = false, renameDirectory = rename }) {
  output = resolve(output);
  await mkdir(dirname(output), { recursive: true });
  const parent = await realpath(dirname(output));
  output = resolve(parent, basename(output));
  if (full && output === servedDirectory) throw new Error('Full catalog requires a separate directory outside the public reader');
  const stage = resolve(parent, '.' + basename(output) + '.catalog-build');
  const next = resolve(stage, 'next'), previous = resolve(stage, 'previous');
  await mkdir(stage);
  let backedUp = false;
  try {
    const files = { catalog: 'catalog.json', audio: 'audio.json', ...(!full ? { legacy: 'legacy-routes.json' } : {}) };
    const current = await lstat(output).catch((error) => { if (error.code !== 'ENOENT') throw error; });
    if (current) {
      if (!current.isDirectory()) throw new Error('Expected a dedicated catalog output directory: ' + output);
      const entries = await readdir(output, { withFileTypes: true });
      if (entries.some((entry) => !entry.isFile() || !Object.values(files).includes(entry.name))) {
        throw new Error('Refusing to replace unrelated files in ' + output);
      }
    }
    await mkdir(next);
    const parsed = {};
    for (const [key, name] of Object.entries(files)) {
      const path = resolve(next, name);
      await writeFile(path, JSON.stringify(result[key], null, key === 'audio' ? 2 : 0) + '\n');
      parsed[key] = JSON.parse(await readFile(path, 'utf8'));
      if (!isDeepStrictEqual(parsed[key], result[key])) throw new Error('Serialization changed ' + name);
    }
    validateOutputs(parsed, { routes, variables, report: result.report, full });
    if (current) {
      await renameDirectory(output, previous);
      backedUp = true;
    }
    try { await renameDirectory(next, output); }
    catch (error) {
      if (backedUp) {
        try { await renameDirectory(previous, output); }
        catch (rollback) { throw new AggregateError([error, rollback], 'Restore the previous catalog from ' + previous); }
        backedUp = false;
      }
      throw error;
    }
    backedUp = false;
  } finally {
    if (!backedUp) await rm(stage, { recursive: true, force: true });
  }
}
