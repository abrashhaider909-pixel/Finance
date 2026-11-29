/**
 * The browser keys of the retired licence-key system (Phase 124). Nothing reads them any
 * more; they are removed on sign-out and once when the app starts. Storage can be blocked
 * (private windows, strict settings), so every access is wrapped.
 */
export const LEGACY_LICENCE_KEYS: readonly string[] = [
  "license_key",
  "noorfinance-license-key",
  "noorfinance_tier",
  "noorfinance_plan",
  "tier",
  "isPro",
  "hasLicense",
];

export function clearLegacyLicenceStorage(): void {
  for (const pick of [() => window.localStorage, () => window.sessionStorage]) {
    try {
      const storage = pick();
      for (const key of LEGACY_LICENCE_KEYS) storage.removeItem(key);
    } catch {
      // Storage blocked: nothing can be read from it either.
    }
  }
}
