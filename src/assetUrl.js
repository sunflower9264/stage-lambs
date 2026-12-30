export const ASSET_MANIFEST = Object.freeze({});

export function resolveAssetUrl(path) {
  return ASSET_MANIFEST[path] ?? path;
}
