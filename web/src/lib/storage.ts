// localStorage only holds view preferences; it can be unavailable, so never depend on it.
export const prefs = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* the preference just won't persist */
    }
  },
  json<T>(key: string, fallback: T): T {
    try {
      return (JSON.parse(prefs.get(key) ?? "null") as T) ?? fallback;
    } catch {
      return fallback;
    }
  },
};
