const store = new Map<string, { value: unknown; expiresAt: number }>();

export const getCached = <T>(key: string): T | undefined => {
  const hit = store.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return hit.value as T;
  }
  if (hit) {
    store.delete(key);
  }
  return undefined;
};

export const setCached = <T>(key: string, value: T, ttlMs: number): void => {
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
};

export const deleteCached = (key: string): void => {
  store.delete(key);
};

export const clearCache = (): void => {
  store.clear();
};

export const cached = async <T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>
): Promise<T> => {
  const hit = getCached<T>(key);
  if (hit !== undefined) {
    return hit;
  }

  const value = await fetcher();
  setCached(key, value, ttlMs);
  return value;
};
