import { validateInventory } from '../../tools/catalog/inventory.mjs';
import { groupId } from '../../tools/catalog/identity.mjs';
import { createStorySources, originalPath, spanishPath } from '../../tools/lib/story-source.mjs';
import { routeFor } from '../catalog.mjs';
import { sourceMetadata, mappedSound } from './source-metadata.mjs';

const unlisted = { translation: 'untranslated', intent: 'hold', review: 'unknown' };
const statePath = (key) => 'tools/catalog/publication.json#stories/' + key;
const publicationIssue = (key, detail) => ({ code: 'publication', location: statePath(key), detail });

export class PublicationError extends Error {
  constructor(report) {
    super(report.errors.map(({ key, location, line, detail }) =>
      key + ' (' + location + (line ? ':' + line : '') + '): ' + detail).join('\n'));
    this.report = report;
  }
}

function checkState(key, state) {
  if (!['translated', 'draft', 'untranslated'].includes(state?.translation)
    || !['publish', 'hold', 'blocked'].includes(state?.intent)
    || !['approved', 'reviewed', 'pending', 'unknown'].includes(state?.review)) {
    return publicationIssue(key, 'Invalid translation, intent or review state');
  }
}

function locate(key, issue) {
  const provenance = ['unpinned', 'provenance'].includes(issue.reason);
  const location = provenance ? 'vn/sources/provenance.json' : issue.language === 'en' ? originalPath(key) : spanishPath(key);
  return { ...issue, location };
}

// The last release is independent of editable intent and of generated files.
// Check membership as well as identity, since saves belong to a collection.
function guardRelease(published, selected, report) {
  const seen = new Set();
  for (const [group, keys] of Object.entries(published.groups)) {
    if (!Array.isArray(keys)) throw new Error('Invalid published group: ' + group);
    for (const key of keys) {
      if (seen.has(key)) throw new Error('Duplicate released story: ' + key);
      seen.add(key);
      if (selected.get(key)?.group !== group) report.errors.push({ key, code: 'regression',
        location: 'tools/catalog/published.json#groups/' + group,
        detail: 'Previously published story would disappear from ' + group + '. Check inventory, publication intent and source validation.' });
    }
  }
}

export function legacyRoutes(routes, selected) {
  // Keep known unavailable hashes distinct from unknown hashes without shipping
  // the corresponding unpublished story keys, source URLs or collection data.
  return { v: 1, aliases: Object.fromEntries(Object.entries(routes.legacy).map(([hash, target]) => {
    const entry = selected.get(target.story);
    return [hash, entry?.group === target.group ? entry.route : null];
  })) };
}

export async function buildCatalog(inventory, routes, variables, { publication, published, full = false,
  sources = createStorySources() }) {
  validateInventory(inventory, routes);
  if (publication?.v !== 1 || !publication.stories || typeof publication.stories !== 'object' || Array.isArray(publication.stories)) {
    throw new Error('Invalid tools/catalog/publication.json');
  }
  if (published?.v !== 1 || !published.groups || typeof published.groups !== 'object' || Array.isArray(published.groups)) {
    throw new Error('Invalid tools/catalog/published.json');
  }
  const groups = [], selected = new Map(), sounds = new Set();
  const report = { v: 1, entries: {}, errors: [] };
  for (const group of inventory.groups) {
    const id = groupId(group.category, group.id);
    const stories = [];
    for (const story of group.stories) {
      const key = story.id;
      const state = Object.hasOwn(publication.stories, key) ? publication.stories[key] : unlisted;
      const invalid = checkState(key, state);
      if (invalid) {
        report.entries[key] = { eligible: false, blockers: [invalid] };
        report.errors.push({ key, ...invalid });
        continue;
      }
      const { intent, translation } = state;
      const requested = intent === 'publish';
      const definition = inventory.sources[key];
      const blockers = [];
      let source, review = state.review;
      if (requested || translation !== 'untranslated') {
        if (definition.kind !== 'story-file' || definition.expectedFormat !== 'avg') {
          blockers.push({ code: 'format', location: 'tools/catalog/inventory.json#sources/' + key,
            detail: 'No bilingual publication adapter for ' + definition.expectedFormat });
        } else {
          source = await sourceMetadata(key, variables, sources);
          blockers.push(...source.issues.map((issue) => locate(key, issue)));
        }
      }
      const eligible = source ? source.compatible.includes('es') && source.compatible.includes('en')
        && source.aligned && !!source.structure && !blockers.length : blockers.length ? false : null;
      if (requested && translation !== 'translated') blockers.push(publicationIssue(key, 'A published translation must be marked translated'));
      if (intent === 'blocked') blockers.push({ ...publicationIssue(key, state.reason || 'Explicitly withheld from publication'), code: 'blocked' });
      if (requested && !eligible && !blockers.length) blockers.push(publicationIssue(key, 'Both language scripts must be compatible and aligned'));
      // Approval of a previous script cannot be transferred by a rebuild.
      const reviewChanged = ['approved', 'reviewed'].includes(review) && ['en', 'es'].some((lang) =>
        !source?.hashes[lang] || source.hashes[lang] !== state.reviewedHashes?.[lang]);
      if (reviewChanged) review = 'pending';
      const vn = requested && eligible && !blockers.length;
      report.entries[key] = { translation, intent, review, eligible, blockers,
        ...(reviewChanged ? { previousReview: state.review, reviewReason: 'Source hashes differ from the reviewed pair' } : {}) };
      if (requested && !vn) report.errors.push(...blockers.map((issue) => ({ key, ...issue })));
      if (vn) {
        selected.set(key, { group: id, route: routeFor(group.category, group, story) });
        for (const sound of source.sounds) sounds.add(sound);
      }
      if (vn || full) {
        // Old imports may still carry a hash. Only the route registry owns it.
        const { classicHash, ...record } = story;
        stories.push({ ...record, spanish: !!source?.languages.es, vn,
          ...(vn ? { source } : {}), ...(!full ? { review } : {}) });
      }
    }
    if (stories.length) groups.push({ ...group, stories });
  }
  for (const key of Object.keys(publication.stories)) {
    if (!Object.hasOwn(report.entries, key)) report.errors.push({ key, ...publicationIssue(key, 'No valid matching inventory entry') });
  }
  guardRelease(published, selected, report);
  if (report.errors.length) throw new PublicationError(report);

  const audio = Object.fromEntries([...sounds].sort().map((key) => [key, mappedSound(variables, key)]));
  const categories = new Set(groups.map((g) => g.category));
  const operators = new Set(groups.map((g) => g.operatorId));
  const topics = new Set(groups.map((g) => g.topicId));
  const catalog = { v: 1, generated: inventory.baseline.generated, source: inventory.source,
    categories: inventory.categories.filter((c) => full || categories.has(c.id)),
    operators: inventory.operators.filter((o) => full || operators.has(o.id)),
    ...(!full ? { topics: inventory.topics.filter((t) => topics.has(t.id)) } : {}), groups };
  return { catalog, audio, ...(!full ? { legacy: legacyRoutes(routes, selected) } : {}), report };
}
