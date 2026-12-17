interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export interface TtlCache<T> {
  get: (key: string) => T | undefined;
  set: (key: string, value: T, ttlMs: number) => void;
  delete: (key: string) => void;
  clear: () => void;
  getOrFetch: (
    key: string,
    ttlMs: number,
    fetcher: () => Promise<T>
  ) => Promise<T>;
}

/**
 * In-memory TTL cache with in-flight promise deduplication so concurrent
 * callers for the same key share one fetch instead of stampeding.
 */
export const createTtlCache = <T>(maxEntries = 100): TtlCache<T> => {
  const entries = new Map<string, CacheEntry<T>>();
  const inFlight = new Map<string, Promise<T>>();

  const pruneExpired = () => {
    const now = Date.now();
    for (const [key, entry] of entries) {
      if (entry.expiresAt <= now) {
        entries.delete(key);
      }
    }
  };

  const get = (key: string): T | undefined => {
    const hit = entries.get(key);
    if (!hit) {
      return undefined;
    }
    if (hit.expiresAt <= Date.now()) {
      entries.delete(key);
      return undefined;
    }
    return hit.value;
  };

  const set = (key: string, value: T, ttlMs: number): void => {
    if (entries.size >= maxEntries && !entries.has(key)) {
      pruneExpired();
      const oldestKey = entries.keys().next().value;
      if (entries.size >= maxEntries && oldestKey !== undefined) {
        entries.delete(oldestKey);
      }
    }
    entries.set(key, { value, expiresAt: Date.now() + ttlMs });
  };

  const del = (key: string): void => {
    entries.delete(key);
  };

  const clear = (): void => {
    entries.clear();
    inFlight.clear();
  };

  const getOrFetch = async (
    key: string,
    ttlMs: number,
    fetcher: () => Promise<T>
  ): Promise<T> => {
    const hit = get(key);
    if (hit !== undefined) {
      return hit;
    }

    const pending = inFlight.get(key);
    if (pending) {
      return pending;
    }

    const promise = fetcher()
      .then((value) => {
        if (inFlight.get(key) === promise) {
          set(key, value, ttlMs);
        }
        return value;
      })
      .finally(() => {
        if (inFlight.get(key) === promise) {
          inFlight.delete(key);
        }
      });

    inFlight.set(key, promise);
    return promise;
  };

  return { get, set, delete: del, clear, getOrFetch };
};
