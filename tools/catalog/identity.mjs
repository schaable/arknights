// Build-time route reservations. Never seed these from the public projection.
export const groupId = (category, id) => `${category}:${id}`;
export const slugify = (value) => String(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const operatorCategory = (category) => ['operator-records', 'operator-modules'].includes(category);
const own = (object, key) => Object.hasOwn(object, key) ? object[key] : undefined;

export function seedRoutes(catalog) {
  const routes = { v: 1, groups: {}, operators: {}, legacy: {} };
  for (const group of catalog.groups) {
    const id = groupId(group.category, group.id);
    routes.groups[id] = { slug: group.slug, stories: {} };
    for (const story of group.stories) {
      routes.groups[id].stories[story.id] = { slug: story.slug, classicHash: story.classicHash };
      if (story.classicHash) routes.legacy[story.classicHash] = { group: id, story: story.id };
    }
  }
  for (const operator of catalog.operators || []) routes.operators[operator.id] = { slug: operator.slug };
  validateRoutes(routes);
  return routes;
}

export function validateRoutes(routes) {
  if (routes?.v !== 1 || !routes.groups || !routes.operators || !routes.legacy) throw new Error('Invalid route registry');
  const paths = new Set();
  for (const [id, group] of Object.entries(routes.groups)) {
    const category = id.split(':')[0];
    const path = `${category}/${group.slug}`;
    if (!group.slug || paths.has(path)) throw new Error(`Duplicate/empty collection route: ${path}`);
    paths.add(path);
    const slugs = new Set();
    for (const [key, story] of Object.entries(group.stories)) {
      if (!story.slug || slugs.has(story.slug)) throw new Error(`Duplicate/empty story route: ${id}/${story.slug}`);
      slugs.add(story.slug);
      if (story.classicHash) {
        const alias = routes.legacy[story.classicHash];
        if (alias?.group !== id || alias?.story !== key) throw new Error(`Retargeted classic alias: ${story.classicHash}`);
      }
    }
  }
  for (const [hash, alias] of Object.entries(routes.legacy)) {
    if (!routes.groups[alias.group]?.stories[alias.story]) throw new Error(`Dangling classic alias: ${hash}`);
  }
  for (const operator of Object.values(routes.operators)) for (const category of ['operator-records', 'operator-modules']) {
    const path = `${category}/${operator.slug}`;
    if (!operator.slug || paths.has(path)) throw new Error(`Operator route collision: ${path}`);
    paths.add(path);
  }
}

export function routeAllocator(previous) {
  validateRoutes(previous);
  const routes = structuredClone(previous);
  function available(preferred, suffix, occupied) {
    const base = slugify(preferred) || slugify(suffix);
    if (!base) throw new Error('Cannot allocate empty route');
    let result = base, n = 1;
    while (occupied.has(result)) result = `${base}-${slugify(suffix)}${n++ > 1 ? `-${n - 1}` : ''}`;
    return result;
  }
  return {
    routes,
    group(category, id, preferred) {
      const key = groupId(category, id);
      if (!own(routes.groups, key)) {
        const occupied = new Set(Object.entries(routes.groups).filter(([k]) => k.startsWith(category + ':')).map(([, g]) => g.slug));
        if (operatorCategory(category)) for (const o of Object.values(routes.operators)) occupied.add(o.slug);
        routes.groups[key] = { slug: available(preferred, id, occupied), stories: {} };
      }
      return routes.groups[key];
    },
    story(category, id, key, preferred, classicHash) {
      const group = own(routes.groups, groupId(category, id));
      if (!group) throw new Error(`Reserve collection first: ${id}`);
      if (!own(group.stories, key)) {
        // Do not assign an old numeric bookmark to a different story after a reorder.
        if (classicHash && own(routes.legacy, classicHash)) throw new Error(`Classic alias conflict: ${classicHash}; review the source update`);
        group.stories[key] = { slug: available(preferred, key, new Set(Object.values(group.stories).map((s) => s.slug))),
          ...(classicHash ? { classicHash } : {}) };
        if (classicHash) routes.legacy[classicHash] = { group: groupId(category, id), story: key };
      }
      return group.stories[key];
    },
    operator(id, preferred) {
      if (!own(routes.operators, id)) {
        const occupied = new Set(Object.values(routes.operators).map((o) => o.slug));
        for (const [key, group] of Object.entries(routes.groups)) if (operatorCategory(key.split(':')[0])) occupied.add(group.slug);
        routes.operators[id] = { slug: available(preferred, id, occupied) };
      }
      return routes.operators[id];
    },
  };
}
