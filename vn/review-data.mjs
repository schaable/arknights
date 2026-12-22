import { choiceSpeaker } from './story-overrides.mjs';

// Existing notes use this storage key and physical source lines for identity.
export const REVIEW_KEY = 'arknights.translationReviews.v1';
export const reviewId = (key, field, lines) => JSON.stringify([key, field, lines]);

export class ReviewConflict extends Error {}

function validNote(note) {
  return typeof note?.story?.key === 'string' && typeof note.field === 'string'
    && Array.isArray(note.lines) && note.lines.length > 0
    && note.lines.every((line) => Number.isSafeInteger(line) && line > 0)
    && note.id === reviewId(note.story.key, note.field, note.lines)
    && typeof note.spanish === 'string' && (note.english === null || typeof note.english === 'string')
    && typeof note.sourceUrl === 'string' && (note.sourceError == null || typeof note.sourceError === 'string')
    && typeof note.comment === 'string' && typeof note.proposal === 'string';
}

export function createReviewStore(storage) {
  const read = () => {
    const notes = JSON.parse(storage.getItem(REVIEW_KEY) ?? '[]');
    if (!Array.isArray(notes) || !notes.every(validNote) || new Set(notes.map((n) => n.id)).size !== notes.length) {
      throw new Error('Invalid review notes');
    }
    return notes;
  };
  // A draft may have been open while another tab edited or deleted this note.
  // Compare only its original snapshot, leaving unrelated changes untouched.
  const update = (id, expected, replacement) => {
    const notes = read();
    const existing = notes.find((note) => note.id === id);
    if (expected !== undefined && JSON.stringify(existing ?? null) !== JSON.stringify(expected)) throw new ReviewConflict();
    const next = notes.filter((note) => note.id !== id);
    if (replacement) next.push(replacement);
    storage.setItem(REVIEW_KEY, JSON.stringify(next));
  };
  return {
    read,
    save(note, expected) {
      if (!validNote(note)) throw new Error('Invalid review note');
      update(note.id, expected, note);
    },
    remove(id, expected) { update(id, expected); },
    clear() { read(); storage.removeItem(REVIEW_KEY); },
  };
}

function sourceField(source, line, field) {
  const raw = source.split(/\r?\n/)[line - 1];
  if (raw === undefined) throw new Error('Missing review source line');
  if (field === 'options') {
    const value = /options\s*=\s*"([^"]*)"/i.exec(raw)?.[1];
    if (value === undefined) throw new Error('Missing review choices');
    return value;
  }
  // Keep whitespace, markup and placeholders exactly as in the source, even
  // though the VN parser trims dialogue and substitutes the Doctor's name.
  return /^(?:\[[^\]]+\])?(.*)$/.exec(raw)[1];
}

export function reviewContext({ story, step, sources, sourceUrl,
  sourceError = 'No se pudo obtener un original compatible con esta traducción.' }) {
  if (!sources?.es || !['dialogue', 'choice'].includes(step?.kind)) return null;
  const field = step.kind === 'choice' ? 'options' : 'free', lines = [step.line];
  const spanishLine = sources.es.split(/\r?\n/)[step.line - 1];
  const speaker = step.kind === 'choice' ? choiceSpeaker(story.id) : /\[name\s*=\s*"([^"]*)"/i.exec(spanishLine)?.[1] || 'Narración';
  return { id: reviewId(story.id, field, lines), story: { key: story.id, name: story.title, code: story.code || '' },
    field, lines, speaker, spanish: sourceField(sources.es, step.line, field), sourceUrl,
    english: sources.en ? sourceField(sources.en, step.line, field) : null,
    sourceError: sources.en ? null : sourceError };
}

export function sceneLabel(story) {
  const phase = story.key.endsWith('_beg') ? 'Antes del combate' : story.key.endsWith('_end') ? 'Después del combate' : '';
  return [story.code || story.name, phase].filter(Boolean).join(' · ');
}

function reportItem(note) {
  const parts = [
    note.lines.map((line) => `L${line}`).join(', '),
    note.speaker,
    note.field === 'free' ? '' : note.field,
    `«${note.spanish.trim()}»`,
    note.english === null && 'Original no disponible',
    note.comment,
    note.proposal && `Propuesta «${note.proposal}»`,
  ];
  return '- ' + parts.filter(Boolean).join(' · ').replace(/\r?\n/g, '\n  ');
}

export function exportReviews(notes, groups = []) {
  const ordered = notes.slice().sort((a, b) => a.story.key.localeCompare(b.story.key) || a.lines[0] - b.lines[0]);
  // Old notes can refer to stories that are no longer in the catalog.
  const group = ordered.length && groups.find(({ stories }) =>
    ordered.every(({ story }) => stories.some(({ id }) => id === story.key)));
  const report = [group ? `# Revisión de traducción — ${group.title}` : '# Revisión de traducción'];
  let previousKey;
  for (const note of ordered) {
    if (note.story.key !== previousKey) {
      report.push('', `## ${sceneLabel(note.story)} · \`${note.story.key}\``, '');
      previousKey = note.story.key;
    }
    report.push(reportItem(note));
  }
  return report.join('\n') + '\n';
}
