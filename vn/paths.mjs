// Catalog paths are relative to the deployed vn/ directory. This works at
// both the site root and a project subpath, regardless of the entry document.
export const vnBase = new URL('./', import.meta.url).href;
export const vnURL = (path, base = vnBase) => new URL(path, base).href;
