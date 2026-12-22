import { readerCatalog, resolveRoute, routeFor } from './catalog.mjs';
import { vnURL } from './paths.mjs';
import { createProgressStore, STORAGE_KEY } from './storage.mjs';
import { createPlayer } from './reader.mjs';
import { renderLibrary, element, link, storyTitle } from './library.mjs';
import { copy } from './i18n.mjs';
import { createReviewTools } from './review.mjs';
const $ = (id) => document.getElementById(id);
let catalog, store, player, preferences, route, review, aliases, bookmarkRequest;
const t = (key) => copy[preferences?.language || 'es'][key] || key;
function localize() {
  document.documentElement.lang = preferences.language;
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-label]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nLabel)); });
  $('language').value = preferences.language;
  $('nickname').value = preferences.nickname;
  $('speed').value = preferences.speed;
  $('motion').checked = preferences.motion;
  document.querySelectorAll('.close').forEach((el) => el.setAttribute('aria-label', t('close')));
  review?.localize();
}
function chrome() {
  if (!route) return;
  const { category, group, story, operator, topic } = route;
  const crumbs = $('breadcrumbs'); crumbs.replaceChildren(link(t('home'), '#/'));
  if (category) crumbs.append(element('span', '/'), link(category.name[preferences.language], routeFor(category)));
  if (operator) crumbs.append(element('span', '/'), link(operator.name, routeFor(category, operator)));
  if (topic) crumbs.append(element('span', '/'), link(topic.name, routeFor(category, topic)));
  if (group && (!operator || !story) && group.id !== topic?.id) crumbs.append(element('span', '/'), link(group.chapter === undefined ? group.title : `${t('chapter')} ${String(group.chapter).padStart(2, '0')}`, routeFor(category, group)));
  if (story) { const current = element('span', story.title); current.setAttribute('aria-current', 'page'); crumbs.append(element('span', '/'), current); }
  $('page-category').textContent = category ? category.name[preferences.language].toUpperCase() : 'VISUAL NOVEL';
  $('page-title').textContent = story ? storyTitle(story, t) : group?.title || operator?.name || topic?.name || category?.name[preferences.language] ||
    t(route.kind === 'missing' ? 'missingTitle' : route.kind === 'unavailable' ? 'storyUnavailable' : 'library');
  document.title = `${$('page-title').textContent} · Arknights`;
  if (route.kind !== 'story') return;
  const index = group.stories.indexOf(story);
  const previous = group.stories[index - 1], next = group.stories[index + 1];
  for (const [id, target, text] of [['previous-story', previous, 'previousStory'], ['next-story', next, 'nextStory']]) {
    $(id).hidden = !target;
    if (target) { $(id).href = routeFor(category, group, target); $(id).textContent = t(text); }
  }
  for (const id of ['ending-collection', 'load-collection']) {
    $(id).href = routeFor(category, operator || topic || group);
    $(id).textContent = t(operator ? 'backOperator' : topic ? 'backTopic' : 'backCollection');
  }
  $('ending-next').hidden = !next;
  if (next) {
    $('ending-next').href = routeFor(category, group, next);
    $('ending-next').textContent = `${t('nextStory')} · ${next.title}`;
  }
  const select = $('story-select'); select.replaceChildren();
  for (const item of group.stories) {
    const option = element('option', storyTitle(item, t));
    option.value = routeFor(category, group, item); option.selected = item === story; select.append(option);
  }
  $('cover-category').textContent = category.name[preferences.language];
  $('cover-description').textContent = [story.code, story.phase ? t(story.phase) : '',
    story.review === 'pending' ? t('reviewPending') : ''].filter(Boolean).join(' · ');
}
function renderLibraryView() {
  if (route && route.kind !== 'story') renderLibrary($('library'), route, { catalog, store, preferences, t });
}
async function navigate() {
  const hash = location.hash;
  bookmarkRequest?.abort();
  player.dispose();
  // Only old bookmarks need the alias table. Do not make ordinary navigation
  // depend on a second download, or redirect a reader who has already moved.
  if (hash.includes('&') && !hash.startsWith('#/') && !aliases) {
    route = null;
    $('player').hidden = true;
    $('library').hidden = false;
    $('library').replaceChildren(element('p', t('loading')));
    bookmarkRequest = new AbortController();
    const { signal } = bookmarkRequest;
    try {
      const response = await fetch(vnURL('data/legacy-routes.json'), { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
      if (response.ok) {
        const table = await response.json();
        if (!signal.aborted && table.v === 1 && table.aliases) aliases = table.aliases;
      }
    } catch { /* The local missing-link page still offers the library. */ }
    if (signal.aborted || location.hash !== hash) return;
    bookmarkRequest = null;
  }
  store.snapshot();
  route = resolveRoute(hash, catalog, aliases);
  const reading = route.kind === 'story';
  if (reading && !hash.startsWith('#/')) {
    history.replaceState(history.state, '', routeFor(route.category, route.group, route.story));
  }
  document.body.classList.toggle('reading', reading);
  $('player').hidden = !reading;
  $('player').dataset.story = reading ? route.story.id : '';
  $('library').hidden = reading;
  $('status').textContent = '';
  chrome();
  if (reading) { player.load(route.group, route.story); chrome(); }
  else renderLibraryView();
  window.scrollTo(0, 0);
}
async function boot() {
  try {
    const response = await fetch(vnURL('data/catalog.json'));
    if (!response.ok) throw new Error(`Catalog: ${response.status}`);
    catalog = await response.json();
    if (catalog.v !== 1 || !Array.isArray(catalog.groups) || !Array.isArray(catalog.categories)) throw new Error('Invalid catalog');
    catalog = readerCatalog(catalog);
    let storage;
    try { storage = localStorage; } catch { /* Memory saves remain available. */ }
    store = createProgressStore(storage, catalog);
    preferences = { motion: matchMedia('(prefers-reduced-motion: reduce)').matches, ...store.snapshot().preferences };
    review = createReviewTools({ storage, t, groups: catalog.groups,
      onPause: () => player?.pause(), onCompare: () => player?.compare() });
    player = createPlayer({ preferences, t, store, review, onChange: chrome });
    localize();
    window.addEventListener('hashchange', navigate);
    window.addEventListener('storage', (event) => {
      store.snapshot();
      if (event.key === STORAGE_KEY || event.key === null) player.syncReadStatus();
      renderLibraryView();
    });
    $('story-select').addEventListener('change', () => { location.hash = $('story-select').value; });
    $('language').addEventListener('change', () => {
      preferences.language = $('language').value;
      const saved = store.preferences({ language: preferences.language });
      localize();
      player.changeLanguage();
      chrome(); renderLibraryView();
      if (!saved) $('status').textContent = t('storageError');
    });
    $('settings').addEventListener('click', () => player.settings());
    for (const id of ['nickname', 'speed', 'motion']) $(id).addEventListener('change', () => {
      preferences[id] = id === 'speed' ? Number($(id).value) : id === 'motion' ? $(id).checked : $(id).value.trim();
      if (!store.preferences({ [id]: preferences[id] })) $('status').textContent = t('storageError');
      player.refresh();
    });
    await navigate();
  } catch (error) {
    console.error(error);
    const retry = element('button', t('retry'));
    retry.addEventListener('click', boot, { once: true });
    $('library').replaceChildren(element('h2', t('catalogError')), retry);
  }
}
boot();
