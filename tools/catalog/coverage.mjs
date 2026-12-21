import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { sha256, tableNames } from './tables.mjs';

const escapePointer = (key) => String(key).replaceAll('~', '~0').replaceAll('/', '~1');
const referenceFields = new Set(['storyTxt', 'contentPath', 'avgId', 'textId', 'chatStoryId']);

export async function localSources(root) {
  const files = async (directory) => {
    try { return (await readdir(resolve(root, directory), { recursive: true })).filter((p) => p.endsWith('.txt'))
      .map((p) => p.replaceAll('\\', '/').slice(0, -4)); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  };
  const result = { pinned: await files('vn/sources/en') };
  for (const language of ['en_US', 'ja_JP', 'ko_KR']) result[language] = await files(`gamedata/${language}/story`);
  return result;
}

// Record references even when the current builder omits their story. The generic
// prose-field census is an audit aid, not a claim that all game descriptions are VN.
export function auditCoverage(inventory, tables, local = {}) {
  const represented = new Map(inventory.groups.flatMap((g) => g.stories.map((s) => [s.id, g.category])));
  const references = new Map(), census = {}, sourceRecords = {}, internalReferences = [];
  const add = (key, table, pointer, field) => {
    if (typeof key !== 'string' || !key.trim()) return;
    key = key.toLowerCase();
    const list = references.get(key) || [];
    list.push({ table, pointer, field }); references.set(key, list);
  };
  for (const table of tableNames) {
    census[table] = { referenceCount: 0, proseFields: {} };
    const walk = (value, pointer = '') => {
      if (!value || typeof value !== 'object') return;
      for (const [key, child] of Object.entries(value)) {
        const location = pointer + '/' + escapePointer(key);
        if (referenceFields.has(key) && typeof child === 'string' && child) {
          // Archive avgId and endingDetailList textId can be table-local IDs,
          // not gamedata/story paths. Never invent a .txt source for those IDs.
          const archive = table === 'story_review_meta_table' && key === 'avgId'
            ? tables.story_review_meta_table.actArchiveResData?.avgs?.[child] : null;
          if (archive?.contentPath) add(archive.contentPath, table, location, 'archive-resource-id');
          else if (child.includes('/') || child.startsWith('uniequip_')) add(child, table, location, key);
          else internalReferences.push({ table, pointer: location, field: key, value: child });
          census[table].referenceCount++;
        }
        if (typeof child === 'string' && child && /(?:text|desc|description|story|content)$/i.test(key) && !referenceFields.has(key)) {
          const field = census[table].proseFields[key] ||= { count: 0, examples: [] };
          field.count++;
          if (field.examples.length < 3) field.examples.push(location);
        }
        walk(child, location);
      }
    };
    walk(tables[table]);
  }
  for (const key of Object.keys(tables.story_table)) add(key, 'story_table', '/' + escapePointer(key), 'story-table-entry');
  for (const [key, module] of Object.entries(tables.uniequip_table.equipDict)) {
    if (module.uniEquipDesc) add(key, 'uniequip_table', `/equipDict/${escapePointer(key)}/uniEquipDesc`, 'module-prose');
  }
  const describe = (key) => {
    const refs = references.get(key) || [];
    const module = tables.uniequip_table.equipDict[key];
    const prose = refs.some((r) => ['textId', 'chatStoryId'].includes(r.field));
    const pinned = (local.pinned || []).includes(key);
    const legacy = ['en_US', 'ja_JP', 'ko_KR'].filter((language) => (local[language] || []).includes(key));
    return {
      kind: module ? 'table-prose' : 'story-file',
      expectedFormat: module ? 'module-prose' : tables.story_table[key]?.videoResource ? 'video'
        : prose ? 'avg-or-prose-unverified' : 'avg',
      ...(module ? { table: 'uniequip_table', pointer: `/equipDict/${escapePointer(key)}/uniEquipDesc`,
        rawSha256: sha256(module.uniEquipDesc || ''), artwork: module.uniEquipIcon,
        artworkPointer: `/equipDict/${escapePointer(key)}/uniEquipIcon` } : { path: `en/gamedata/story/${key}.txt` }),
      references: refs,
      english: pinned ? 'pinned-local' : module ? 'table-field-present' : legacy.includes('en_US') ? 'legacy-local-candidate' : 'not-fetched',
      legacyLanguages: legacy,
      ...(refs.length ? {} : { provenanceGap: 'No matching reference in captured tables; retain released inventory identity.' }),
    };
  };
  for (const key of represented.keys()) sourceRecords[key] = describe(key);
  const omitted = [...references.keys()].filter((key) => !represented.has(key)).sort().map((key) => ({ key, ...describe(key) }));
  const categories = inventory.categories.map((category) => {
    const groups = inventory.groups.filter((g) => g.category === category.id);
    const stories = groups.flatMap((g) => g.stories);
    const formats = {};
    for (const story of stories) {
      const format = sourceRecords[story.id].expectedFormat;
      formats[format] = (formats[format] || 0) + 1;
    }
    return { id: category.id, collections: groups.length, stories: stories.length, formats,
      pinnedEnglish: stories.filter((s) => sourceRecords[s.id].english === 'pinned-local').length,
      legacyEnglishCandidates: stories.filter((s) => sourceRecords[s.id].english === 'legacy-local-candidate').length,
      unverifiedEnglishFiles: stories.filter((s) => sourceRecords[s.id].english === 'not-fetched').length };
  });
  return { v: 1, sourceLock: 'source-lock.json', categories, tables: census, sourceRecords, omitted, internalReferences,
    limits: ['Coverage is of seven captured tables, not every game table or every upstream script.',
      'AVG is an expected format until inspected; table textId/chatStoryId sources require format inspection.',
      'not-fetched does not mean missing upstream. Legacy English is a candidate, not an approved replacement.',
      'Generic description fields include gameplay/profile text; the census preserves locations for a later scope decision.'],
    backlog: [
      { id: 'module-adapter', example: 'uniequip_002_folivo', source: 'uniequip_table:/equipDict/uniequip_002_folivo/uniEquipDesc',
        missing: 'Stable prose units, bilingual alignment, raw-source review references, escaping and module artwork variants.',
        completion: 'S02 adapter contract and representative fixture; publication remains gated until supported.' },
      { id: 'is-text-and-backgrounds', source: 'roguelike_topic_table:/details/*/archiveComp/{endbook,chat}',
        missing: 'Inspect file formats and preserve cgId / storyBackground presentation metadata from classic extraction.',
        completion: 'Fixture for endbook text and monthly chat including raw locations, artwork and branch behavior.' },
      { id: 'unlisted-story-references', source: 'coverage.json:omitted',
        missing: 'Classify tutorial, archive, training, default-module and other omitted references before adding categories or routes.',
        completion: 'Every omitted key has a scoped disposition; additions preserve current IDs and aliases.' },
      { id: 'is-encounter-prose', source: 'roguelike_topic_table:/details/*/{choiceScenes,choices,shopDialogData}',
        missing: 'Narrative encounter/shop text is not represented by the ending/chat-only builder.',
        completion: 'Define story scope, stable source units and a representative encounter fixture before publication.' },
      { id: 'other-story-tables', source: 'Tables outside source-lock.json',
        missing: 'This audit does not establish complete game-story coverage beyond the seven inputs.',
        completion: 'Inventory future narrative table types explicitly; profile/gameplay fields require a scope decision.' },
    ],
  };
}
