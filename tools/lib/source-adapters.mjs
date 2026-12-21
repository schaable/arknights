import { sha256 } from '../catalog/tables.mjs';
import { storyKey, SourceError } from './story-source.mjs';

const pointerPart = (key) => String(key).replaceAll('~', '~0').replaceAll('/', '~1');

// Structured prose, never synthesized AVG. Unknown markup and square brackets
// stay text tokens; a future renderer must insert text with textContent, not HTML.
export function proseTokens(text) {
  const tokens = [], pattern = /<\/?(?:b|i|u)>|\r\n|\r|\n/g;
  let start = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > start) tokens.push({ type: 'text', value: text.slice(start, match.index), start, end: match.index });
    const value = match[0], end = match.index + value.length;
    tokens.push(value.startsWith('<') ? { type: value.startsWith('</') ? 'close' : 'open', tag: value.replace(/[<>/]/g, ''), value, start: match.index, end }
      : { type: 'break', value, start: match.index, end });
    start = end;
  }
  if (start < text.length) tokens.push({ type: 'text', value: text.slice(start), start, end: text.length });
  return tokens;
}

export function moduleProse(key, tables, lock) {
  storyKey(key);
  const module = tables.uniequip_table?.equipDict?.[key];
  if (!module || typeof module.uniEquipDesc !== 'string' || typeof module.uniEquipIcon !== 'string') throw new SourceError('format', key, 'missing module description/artwork field');
  const pointer = `/equipDict/${pointerPart(key)}/uniEquipDesc`, entry = lock.files.uniequip_table;
  const source = { kind: 'table-field', repository: lock.repository, revision: entry.revision,
    path: entry.upstreamPath, tableSha256: entry.sha256, pointer, sha256: sha256(module.uniEquipDesc) };
  return { v: 1, key, format: 'module-prose', adapter: 'module-prose@1', source,
    // One stable field unit: paragraphs/newlines remain exact source text. Future
    // subdivision must version the adapter instead of silently renumbering units.
    units: [{ id: `${key}#${pointer}`, text: module.uniEquipDesc, sourceSha256: source.sha256,
      location: { kind: 'json-field', pointer }, tokens: proseTokens(module.uniEquipDesc) }],
    presentation: { background: { kind: 'background', id: 'bg_room_2', origin: 'preserved-classic-module-presentation' },
      item: { kind: 'module', id: module.uniEquipIcon, pointer: `/equipDict/${pointerPart(key)}/uniEquipIcon`,
        path: `torappu/dynamicassets/arts/ui/uniequipimg/${module.uniEquipIcon.toLowerCase()}.png` } },
    publication: { eligible: false, blockers: ['module-prose-renderer', 'module-artwork-variants', 'bilingual-prose-review'] } };
}

export function alignProseTranslation(source, translation) {
  if (translation.adapter !== source.adapter || translation.sourceSha256 !== source.source.sha256
    || translation.units?.length !== source.units.length) throw new SourceError('alignment', source.key, 'prose source/adapter changed');
  return source.units.map((unit, index) => {
    const translated = translation.units[index];
    if (translated.id !== unit.id || translated.sourceSha256 !== unit.sourceSha256 || typeof translated.text !== 'string'
      || !translated.text.trim()) throw new SourceError('alignment', source.key, 'missing or retargeted prose unit');
    const markup = (text) => proseTokens(text).filter((token) => token.type !== 'text').map((token) => token.value);
    const placeholders = (text) => [...text.matchAll(/\{[^}]*\}|\\[nrt]|<[^>]*>/g)].map((match) => match[0]).sort();
    if (JSON.stringify(markup(unit.text)) !== JSON.stringify(markup(translated.text))
      || JSON.stringify(placeholders(unit.text)) !== JSON.stringify(placeholders(translated.text))) throw new SourceError('alignment', source.key, 'prose markup/newlines/placeholders changed');
    return { id: unit.id, location: unit.location, sourceSha256: unit.sourceSha256,
      english: unit.text, spanish: translated.text, tokens: proseTokens(translated.text) };
  });
}

export function isSourceContract(key, inventory, tables, lock) {
  storyKey(key);
  const group = inventory.groups.find((g) => g.category === 'integrated-strategies' && g.stories.some((s) => s.id === key));
  if (!group) throw new SourceError('format', key, 'not an inventoried Integrated Strategies story');
  const entry = lock.files.roguelike_topic_table, topic = group.topicId;
  let kind = 'is-avg', background = null;
  const detail = tables.roguelike_topic_table.details[topic];
  for (const [id, ending] of Object.entries(detail?.archiveComp?.endbook?.endbook || {})) {
    if (Object.values(ending.clientEndbookItemDatas).some((part) => part.textId.toLowerCase() === key)) {
      kind = 'is-endbook-prose';
      background = { kind: 'roguebackground', id: ending.cgId,
        pointer: `/details/${pointerPart(topic)}/archiveComp/endbook/endbook/${pointerPart(id)}/cgId` };
    }
  }
  if (group.id !== topic) {
    kind = 'is-chat';
    background = { kind: 'roguebackground', id: `pic_${topic}_1`,
      pointer: `/topics/${pointerPart(topic)}`, rule: 'pic_<topicId>_1 (preserved classic monthly-chat presentation)' };
  }
  return { v: 1, key, kind, expectedFormat: inventory.sources[key].expectedFormat,
    source: { kind: 'story-file', path: inventory.sources[key].path, references: inventory.sources[key].references },
    presentation: { background, sourceTable: { path: entry.upstreamPath, revision: entry.revision, sha256: entry.sha256 } },
    blockers: kind === 'is-avg' ? ['pin-and-inspect-English', 'bilingual-publication-validation']
      : ['pin-and-inspect-English', kind === 'is-chat' ? 'chat-format-adapter-and-review-locations' : 'raw-prose-units-and-review-locations', 'roguebackground-rendering', 'bilingual-publication-validation'] };
}
