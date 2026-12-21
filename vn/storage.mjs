import { groupKey } from './catalog.mjs';
export const STORAGE_KEY = 'arknights.vn.v2';
export const LEGACY_KEY = 'arknights.vn.v1';
const object = (v) => v && typeof v === 'object' && !Array.isArray(v);
const integer = (v) => Number.isSafeInteger(v) && v >= 0 ? v : 0;
export function cleanPreferences(value = {}) {
  return { language: value?.language === 'en' ? 'en' : 'es',
    sound: value?.sound === true,
    volume: Number.isFinite(value?.volume) ? Math.max(0, Math.min(100, Math.round(value.volume))) : 55,
    nickname: typeof value?.nickname === 'string' ? value.nickname.slice(0, 32) : '',
    speed: [0, 25, 45].includes(value?.speed) ? value.speed : 45,
    autoSpeed: [0.5, 1, 1.5, 2, 3].includes(value?.autoSpeed) ? value.autoSpeed : 1,
    ...(typeof value?.motion === 'boolean' ? { motion: value.motion } : {}) };
}
const validTime = (value) => value === undefined || integer(value) === value;
const storyId = (id) => /^[\w-]+(?:\/[\w-]+)*$/.test(id) && !Object.hasOwn(Object.prototype, id);
function cleanStory(value) {
  if (!object(value) || !validTime(value.updated)
    || (value.read !== undefined && typeof value.read !== 'boolean')) return null;
  // Manual read/unread marks have no position or branch answers.
  if (value.line === undefined) {
    return typeof value.read === 'boolean' && value.answers === undefined && value.structure === undefined ? { ...value } : null;
  }
  if (!Number.isSafeInteger(value.line) || value.line < 1) return null;
  if (value.structure !== undefined && (typeof value.structure !== 'string' || !/^[a-f0-9]{64}$/.test(value.structure))) return null;
  const { answers = {} } = value;
  if (!object(answers) || Object.entries(answers).some(([line, answer]) =>
    !/^\d+$/.test(line) || typeof answer !== 'string' || answer.length >= 100)) return null;
  return { ...value, answers: { ...answers }, read: value.read === true, updated: integer(value.updated) };
}
function savedResume(stories, resume) {
  if (typeof resume === 'string' && Object.hasOwn(stories, resume)) return resume;
  return Object.keys(stories).filter((id) => stories[id].updated !== undefined)
    .sort((a, b) => stories[b].updated - stories[a].updated)[0] || null;
}
function cleanStories(value, invalid) {
  const stories = {};
  if (!object(value)) { invalid(); return stories; }
  for (const [id, record] of Object.entries(value)) {
    const clean = cleanStory(record);
    if (!storyId(id) || !clean) invalid();
    else stories[id] = clean;
  }
  return stories;
}

// Validate the stored schema independently of today's published catalog. A
// partially readable save can still be used in memory, but must not be rewritten.
export function normalizeStore(value, catalog = { groups: [] }, invalid = () => {}) {
  const preferences = cleanPreferences(value?.preferences);
  const result = { v: 2, preferences, groups: {} };
  if (value?.v !== 2 || !object(value.groups)) { invalid(); return result; }
  if (value.preferences !== undefined && (!object(value.preferences)
    || Object.entries(value.preferences).some(([key, setting]) => preferences[key] !== setting))) invalid();
  for (const [key, saved] of Object.entries(value.groups)) {
    if (!/^[\w-]+:[\w-]+$/.test(key) || !object(saved) || !object(saved.stories)) { invalid(); continue; }
    const stories = cleanStories(saved.stories, invalid);
    if (!Object.keys(stories).length && Object.keys(saved.stories).length) continue;
    if (!validTime(saved.updated) || (saved.resume != null &&
      (typeof saved.resume !== 'string' || !Object.hasOwn(stories, saved.resume)))) invalid();
    result.groups[key] = {
      ...saved, stories, updated: integer(saved.updated), resume: saved.resume === null ? null : savedResume(stories, saved.resume),
    };
  }
  // v1 only knew story IDs. Hold unassigned bookmarks until their collection
  // returns, without re-importing the backup over newer v2 marks.
  if (value.legacyStories !== undefined) {
    const pending = cleanStories(value.legacyStories, invalid);
    for (const group of catalog.groups) {
      const key = groupKey(group);
      for (const { id } of group.stories) {
        if (!Object.hasOwn(pending, id)) continue;
        const saved = result.groups[key] ||= { stories: {}, updated: 0 };
        saved.stories[id] ??= pending[id];
        delete pending[id];
      }
      const saved = result.groups[key];
      if (saved && saved.resume === undefined) saved.resume = savedResume(saved.stories);
    }
    if (Object.keys(pending).length) result.legacyStories = pending;
  }
  return result;
}
export function migrateLegacy(legacy, catalog, invalid = () => {}) {
  if (legacy?.v !== 1) { invalid(); return normalizeStore(null); }
  return normalizeStore({ v: 2, preferences: legacy.preferences, groups: {}, legacyStories: legacy.stories }, catalog, invalid);
}

export function createProgressStore(storage, catalog) {
  const visible = new Map(catalog.groups.map((group) => [groupKey(group), new Set(group.stories.map((s) => s.id))]));
  // On quota failure keep one pending change per story or preference. A retry
  // can then merge with another tab's writes without replaying every page turn.
  const pending = new Map();
  let data = normalizeStore(null), writable = true, lastRead;
  const protect = () => { writable = false; };
  const write = () => {
    if (!writable) return false;
    try {
      const bytes = JSON.stringify(data);
      storage.setItem(STORAGE_KEY, bytes);
      lastRead = bytes;
      pending.clear();
      return true;
    } catch { return false; }
  };
  const refresh = () => {
    if (!writable) return;
    try {
      const bytes = storage.getItem(STORAGE_KEY) ?? null;
      if (bytes === lastRead) return;
      const initial = lastRead === undefined;
      const legacy = bytes === null && initial ? storage.getItem(LEGACY_KEY) : null;
      lastRead = bytes;
      if (legacy != null) {
        data = migrateLegacy(JSON.parse(legacy), catalog, protect);
        write();
      } else {
        const latest = bytes === null ? normalizeStore(null) : normalizeStore(JSON.parse(bytes), catalog, protect);
        if (!initial && !writable) return; // Keep this tab's last usable state.
        data = latest;
        for (const apply of pending.values()) apply(data);
      }
    } catch { protect(); }
  };
  function change(key, apply) {
    apply(data);
    if (!writable) return;
    pending.delete(key); // Keep retries in order when revisiting a story.
    pending.set(key, apply);
  }
  function updateStory(key, id, record, updated) {
    change(key + ':' + id, (state) => {
      const saved = state.groups[key] ||= { stories: {}, resume: null, updated: 0 };
      if (record) saved.stories[id] = record;
      else delete saved.stories[id];
      if (updated !== undefined) {
        saved.resume = id;
        saved.updated = updated;
      }
      if (!Object.keys(saved.stories).length) delete state.groups[key];
      else saved.resume = savedResume(saved.stories, saved.resume);
    });
    return write();
  }
  refresh();
  return {
    snapshot() { refresh(); return structuredClone(data); },
    // Only published IDs can drive navigation, counts or a new write.
    group(group) {
      const key = groupKey(group), saved = data.groups[key], ids = visible.get(key);
      if (!saved || !ids) return { stories: {}, resume: null };
      const stories = Object.fromEntries(Object.entries(saved.stories).filter(([id]) => ids.has(id)));
      const resume = saved.resume === null ? null : savedResume(stories, saved.resume);
      const updated = resume === saved.resume ? saved.updated : stories[resume]?.updated || 0;
      return structuredClone({ stories, resume, updated });
    },
    save(group, story, progress) {
      const key = groupKey(group), clean = cleanStory(progress);
      if (!visible.get(key)?.has(story.id) || !clean?.line) return false;
      refresh();
      return updateStory(key, story.id, clean, clean.updated);
    },
    setRead(group, story, read) {
      const key = groupKey(group);
      if (typeof read !== 'boolean' || !visible.get(key)?.has(story.id)) return false;
      refresh();
      const previous = data.groups[key]?.stories[story.id];
      const mark = previous?.updated !== undefined ? { read, updated: previous.updated } : read ? { read } : null;
      return updateStory(key, story.id, mark, read ? Date.now() : undefined);
    },
    preferences(changes) {
      refresh();
      const clean = cleanPreferences({ ...data.preferences, ...changes });
      for (const key of Object.keys(changes)) if (Object.hasOwn(clean, key)) {
        change(key, (state) => { state.preferences[key] = clean[key]; });
      }
      return write();
    },
  };
}
