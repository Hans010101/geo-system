export const LEGACY_X_BASE = "https://api.twitterapi.io";
export const BLIPBIRD_BASE = "https://api.blipbird.com";

// A blank key on edit means "reuse the stored secret". Never carry it to another origin.
export function xOriginChanged(previous?: string | null, next?: string | null): boolean {
  if (!next) return false;
  try {
    return new URL(previous || LEGACY_X_BASE).origin !== new URL(next).origin;
  } catch {
    return true;
  }
}
