import { routeAllocator, slugify, validateRoutes } from './identity.mjs';
import { storyOverrides } from '../../vn/story-overrides.mjs';

// Pure normalization of the complete table inventory. Runtime availability and
// source validation are a separate projection; existing reservations survive
// missing upstream entries and must never come from the filtered public catalog.
export function normalizeTables(tables, routes, { covers, modulePortraitFallbacks }) {
  const allocator = routeAllocator(routes);
  const [review, meta, table, operators, modules, rogue] = [
    'story_review_table', 'story_review_meta_table', 'story_table', 'character_table',
    'uniequip_table', 'roguelike_topic_table',
  ].map((name) => tables[name]);
  const categories = [
    ['main', 'main', 'Main Story', 'Historia principal'],
    ['side-stories', 'side', 'Side Stories', 'Historias secundarias'],
    ['vignettes', 'mini', 'Vignettes', 'Viñetas'],
    ['operator-records', 'record', 'Operator Records', 'Archivos de operador'],
    ['operator-modules', 'module', 'Operator Modules', 'Módulos de operador'],
    ['integrated-strategies', 'rogue', 'Integrated Strategies', 'Estrategias integradas'],
  ].map(([id, classic, en, es]) => ({ id, classic, name: { en, es } }));
  // Summons share their operator's short name; use only playable character IDs.
  const operatorIds = Object.fromEntries(Object.keys(operators).filter((id) => id.startsWith('char_')).map((id) => [id.split('_')[2], id]));

  const operatorCover = (id) => id ? { provider: 'arkdata',
    path: `torappu/dynamicassets/arts/charavatars/${id}${id === 'char_002_amiya' ? '_2' : ''}.png` } : undefined;
  const groups = [];
  function add(id, classic, title, entries, cover = covers[id], { operatorId, topicId } = {}) {
    const category = categories.find((c) => c.classic === classic).id;
    const chapter = classic === 'main' ? Number(id.split('_')[1]) : undefined;
    const { slug } = allocator.group(category, id, classic === 'main' ? `chapter-${chapter}` : slugify(title) || slugify(id));
    const stories = [];
    // Match the classic reader's stable sort, including intro/archive entries
    // without storySort. Its numeric fallback URLs depend on this ordering.
    entries.sort((a, b) => a.storySort - b.storySort);
    for (const [index, entry] of entries.entries()) {
      const key = entry.storyTxt;
      if (!key) throw new Error(`Missing storyTxt in ${id}`);
      const phase = /Before Operation/.test(entry.avgTag) ? 'before' : /After Operation/.test(entry.avgTag) ? 'after' : '';
      const name = entry.storyName || entry.storyCode || key.split('/').at(-1);
      const route = allocator.story(category, id, key, storyOverrides[key]?.slug ||
        slugify(entry.storyCode ? `${entry.storyCode}-${phase || name}` : name) || slugify(key.split('/').at(-1)),
        `#${classic}&${id}&${index}`);
      stories.push({ id: key, slug: route.slug, title: name, code: entry.storyCode || '', phase });
    }
    groups.push({ id, category, slug, title, ...(chapter !== undefined ? { chapter } : {}),
      ...(operatorId ? { operatorId } : {}), ...(topicId ? { topicId } : {}), ...(cover ? { cover } : {}), stories });
  }
  for (const group of Object.values(review)) {
    const id = group.id;
    const entries = [...group.infoUnlockDatas];
    const extra = meta.actArchiveData?.components?.[id]?.avg?.avgs || {};
    for (const item of Object.values(extra).sort((a, b) => (a.avgSortId || 0) - (b.avgSortId || 0))) {
      const avg = meta.actArchiveResData.avgs[item.avgId];
      entries.push({ storyTxt: avg.contentPath, storyName: avg.desc, storyCode: avg.desc });
    }
    const main = id.startsWith('main_');
    const intro = entries[0]?.storyTxt.replace(/[^/]+$/, main ? `${id}_zone_enter` : `level_${id}_entry`);
    if (intro && table[intro]) entries.unshift({ storyTxt: intro, storyName: 'Introduction', storyCode: 'PV' });
    const type = main ? 'main' : id.startsWith('story_') ? 'record' : group.entryType.startsWith('MINI_') ? 'mini' : 'side';
    const operatorId = type === 'record' ? operatorIds[id.split('_')[1]] : undefined;
    if (type === 'record' && !operatorId) throw new Error(`Unknown operator for ${id}`);
    const operator = operators[operatorId];
    const title = operator ? `${operator.name || operator.appellation} · ${group.name}` : group.name;
    add(id, type, title, entries, operator ? operatorCover(operatorId) : covers[id], { operatorId });
  }
  for (const id of Object.values(modules.charEquip).flatMap((ids) => ids.slice(1))) {
    const item = modules.equipDict[id], operator = operators[item.charId];
    if (!operator) continue;
    add(id, 'module', `${operator.name || operator.appellation} · ${item.uniEquipName}`, [
      { storyName: item.uniEquipName, storyTxt: id },
    ], modulePortraitFallbacks.includes(item.uniEquipIcon.toLowerCase()) ? operatorCover(item.charId)
      : { provider: 'arkdata', path: `torappu/dynamicassets/arts/ui/uniequipimg/${item.uniEquipIcon.toLowerCase()}.png` }, { operatorId: item.charId });
  }
  add('rogue_0', 'rogue', "Ceobe's Fungimist", [
    { storyName: 'Entry', storyTxt: 'activities/act12d6/level_act12d6_entry' },
    ...['迷尘幻梦', '茫然行者', '归于荒野'].map((title, i) => ({ storyName: title, storyTxt: `activities/act12d6/level_act12d6_ending_${i + 1}` })),
  ], covers.rogue_0, { topicId: 'rogue_0' });
  for (const [id, topic] of Object.entries(rogue.topics)) {
    const number = id.split('_')[1], detail = rogue.details[id];
    const entries = [{ storyName: 'Entry', storyTxt: `obt/roguelike/ro${number}/level_rogue${number}_entry` }];
    const endbook = detail.archiveComp.endbook.endbook;
    if (!Object.keys(endbook).length) {
      for (const [key, ending] of Object.entries(detail.endings)) entries.push({ storyName: ending.name,
        storyTxt: `obt/roguelike/ro${number}/level_rogue${number}_ending_${key.split('_').at(-1)}` });
    } else for (const ending of Object.values(endbook)) {
      entries.push({ storyName: ending.title, storyTxt: ending.avgId.toLowerCase() });
      for (const part of Object.values(ending.clientEndbookItemDatas)) entries.push({
        storyName: `${ending.title} - ${part.endbookName}`, storyTxt: part.textId.toLowerCase(),
      });
    }
    add(id, 'rogue', topic.name, entries, covers[id], { topicId: id });
    for (const [index, [key, squad]] of Object.entries(detail.monthSquad).entries()) {
      const chat = detail.archiveComp.chat.chat[squad.chatId];
      const entries = Object.values(chat.clientChatItemData || chat.chatItemList).map((part) => ({
        storyName: `Floor ${part.chatFloor ?? part.floor}`, storyTxt: part.chatStoryId.toLowerCase(),
      }));
      add(`${id}_${key}`, 'rogue', `${topic.name} · Squad ${index + 1} — ${squad.teamName}`, entries, covers[id], { topicId: id });
    }
  }
  groups.sort((a, b) => categories.findIndex((c) => c.id === a.category) - categories.findIndex((c) => c.id === b.category)
    || (a.category === 'main' ? a.chapter - b.chapter : a.title.localeCompare(b.title, 'en')));
  const operatorIndex = [...new Set(groups.map((g) => g.operatorId).filter(Boolean))].sort().map((id) => {
    const name = operators[id].name || operators[id].appellation;
    const { slug } = allocator.operator(id, name);
    return { id, name, slug, cover: operatorCover(id) };
  }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
  validateRoutes(allocator.routes);
  return { catalog: { categories, operators: operatorIndex, groups }, routes: allocator.routes };
}
