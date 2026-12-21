import { groupId, validateRoutes } from './identity.mjs';

export function validateInventory(inventory, routes) {
  validateRoutes(routes);
  if (inventory?.v !== 1 || !Array.isArray(inventory.groups) || !Array.isArray(inventory.categories)) throw new Error('Invalid inventory');
  const categories = new Set(inventory.categories.map((c) => c.id));
  const groups = new Set(), stories = new Set();
  for (const group of inventory.groups) {
    const id = groupId(group.category, group.id), route = routes.groups[id];
    if (!categories.has(group.category) || groups.has(id)) throw new Error(`Invalid/duplicate collection: ${id}`);
    groups.add(id);
    if (route?.slug !== group.slug) throw new Error(`Collection route drift: ${id}`);
    for (const story of group.stories) {
      if (stories.has(story.id)) throw new Error(`Duplicate story identity: ${story.id}`);
      stories.add(story.id);
      if (route.stories[story.id]?.slug !== story.slug) throw new Error(`Story route drift: ${story.id}`);
      if (!inventory.sources?.[story.id]) throw new Error(`Missing source record: ${story.id}`);
    }
  }
  for (const operator of inventory.operators || []) {
    if (routes.operators[operator.id]?.slug !== operator.slug) throw new Error(`Operator route drift: ${operator.id}`);
  }
}

export function inventoryChanges(previous, candidate) {
  const index = (inventory) => new Map(inventory.groups.flatMap((g) => g.stories.map((s) => [s.id, { group: groupId(g.category, g.id), story: s }])));
  const before = index(previous), after = index(candidate);
  const metadata = ({ stories, ...value }) => value;
  return {
    added: [...after.keys()].filter((key) => !before.has(key)),
    missingUpstream: [...before.keys()].filter((key) => !after.has(key)),
    changed: [...after].filter(([key, value]) => before.has(key) && JSON.stringify(value) !== JSON.stringify(before.get(key))).map(([key]) => key),
    changedGroups: candidate.groups.filter((g) => {
      const prior = previous.groups.find((p) => p.id === g.id && p.category === g.category);
      return prior && JSON.stringify(metadata(prior)) !== JSON.stringify(metadata(g));
    }).map((g) => groupId(g.category, g.id)),
    changedOperators: (candidate.operators || []).filter((o) => {
      const prior = previous.operators?.find((p) => p.id === o.id);
      return prior && JSON.stringify(prior) !== JSON.stringify(o);
    }).map((o) => o.id),
    reorderedGroups: candidate.groups.filter((g) => {
      const prior = previous.groups.find((p) => p.id === g.id && p.category === g.category);
      return prior && JSON.stringify(prior.stories.map((s) => s.id)) !== JSON.stringify(g.stories.map((s) => s.id));
    }).map((g) => groupId(g.category, g.id)),
  };
}

// A removed upstream entry remains maintained. Its reservations always remain in
// routes.json; retaining the source record also keeps later recovery possible.
export function retainMissing(previous, normalized) {
  const result = structuredClone(normalized);
  for (const group of previous.groups) {
    const target = result.groups.find((g) => g.id === group.id && g.category === group.category);
    if (!target) result.groups.push(structuredClone(group));
    else for (const story of group.stories) if (!target.stories.some((s) => s.id === story.id)) target.stories.push(structuredClone(story));
  }
  for (const category of previous.categories) if (!result.categories.some((c) => c.id === category.id)) result.categories.push(structuredClone(category));
  for (const operator of previous.operators || []) if (!result.operators.some((o) => o.id === operator.id)) result.operators.push(structuredClone(operator));
  return result;
}
