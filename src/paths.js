export const ROOT = document.documentElement.dataset.root || './';

export function assetUrl(rel) {
  return `${ROOT}${String(rel).replace(/^\/+/, '')}`;
}
