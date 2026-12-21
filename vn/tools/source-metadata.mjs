import { createHash } from 'node:crypto';
import { createStorySources, SourceError } from '../../tools/lib/story-source.mjs';
import { inspectScript, scriptSignature } from '../compatibility.mjs';
import { storyOverrides } from '../story-overrides.mjs';
import { soundPath } from '../assets.mjs';

export function mappedSound(variables, key) {
  const path = soundPath(variables, key);
  return typeof path === 'string' && /^Sound_Beta_2(?:\/[a-z0-9_-]+)+$/i.test(path) ? path : null;
}

// Preserve the translation pipeline's protected tokens on their physical lines.
// This is stricter than the reader's saved-position signature, which omits text.
function translationIssue(en, es) {
  const tokens = (line) => JSON.stringify((line.match(/\{[^}]*\}|<\/?(?:color=[^>]*|color|b|i|u)>|\\[nrt]/gi) || []).sort());
  const a = en.split(/\r?\n/), b = es.split(/\r?\n/);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === undefined || b[i] === undefined || tokens(a[i]) !== tokens(b[i]) || /\0|\{TOK\d+\}/.test(b[i])) {
      return { language: 'es', code: 'alignment', line: i + 1, detail: 'Physical lines, markup or placeholders differ from English' };
    }
  }
}

export async function sourceMetadata(key, variables, sources = createStorySources()) {
  const languages = {}, inspections = {}, texts = {}, issues = [], hashes = {}, sounds = new Set();
  for (const language of ['es', 'en']) {
    let text, url, sha256;
    try { ({ text, url, sha256 } = await (language === 'es' ? sources.spanish(key) : sources.english(key))); }
    catch (error) {
      if (!(error instanceof SourceError) && error.code !== 'ENOENT') throw error;
      issues.push({ language, code: 'source', reason: error.code, detail: error.message });
      continue;
    }
    languages[language] = url;
    texts[language] = text;
    hashes[language] = sha256;
    const inspection = inspectScript(text);
    inspections[language] = inspection;
    for (const issue of inspection.issues) issues.push({ language, ...issue });
    for (const { command, args, line } of inspection.commands || []) {
      if (['playmusic', 'playsound'].includes(command) && !args.key?.trim()) {
        issues.push({ language, code: 'audio', line, detail: 'Missing audio key for ' + command });
      }
    }
    for (const sound of inspection.soundKeys || []) {
      if (mappedSound(variables, sound)) sounds.add(sound);
      else {
        const item = inspection.commands.find(({ command, args }) =>
          ['playmusic', 'playsound'].includes(command) && [args.key, args.intro].some((value) => value?.replace(/^\$/, '') === sound));
        issues.push({ language, code: 'audio', line: item.line, detail: `Missing or invalid sound mapping: ${sound}` });
      }
    }
  }
  const compatible = Object.entries(inspections).filter(([language, result]) =>
    !result.issues.length && !issues.some((i) => i.language === language && i.code === 'audio')).map(([language]) => language);
  if (compatible.length === 2 && scriptSignature(inspections.es.commands) !== scriptSignature(inspections.en.commands)) {
    const es = inspections.es.commands, en = inspections.en.commands;
    let index = 0;
    while (es[index] && en[index] && scriptSignature([es[index]]) === scriptSignature([en[index]])) index++;
    issues.push({ code: 'alignment', language: 'es', line: es[index]?.line ?? en[index].line,
      detail: `Command structure differs from pinned English at line ${en[index]?.line ?? 'EOF'}` });
  } else if (compatible.length === 2) {
    const issue = translationIssue(texts.en, texts.es);
    if (issue) issues.push(issue);
  }
  const aligned = compatible.length === 2 && !issues.some((issue) => issue.code === 'alignment');
  const cover = storyOverrides[key]?.cover || inspections.es?.cover || inspections.en?.cover || null;
  const canonical = compatible.includes('es') ? inspections.es.commands
    : compatible.includes('en') ? inspections.en.commands : null;
  const structure = canonical ? createHash('sha256').update(scriptSignature(canonical)).digest('hex') : null;
  return { format: 'avg', languages, hashes, structure, compatible, aligned, cover, sounds: [...sounds].sort(), issues };
}
