import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTtlCache } from "./cache";

describe("createTtlCache", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns cached values until TTL expires", () => {
    const cache = createTtlCache<string>();
    cache.set("key", "value", 1_000);

    expect(cache.get("key")).toBe("value");

    vi.advanceTimersByTime(1_000);
    expect(cache.get("key")).toBeUndefined();
  });

  it("prunes expired entries before evicting oldest when full", () => {
    const cache = createTtlCache<string>(2);
    cache.set("short", "a", 500);
    cache.set("long", "b", 5_000);

    vi.advanceTimersByTime(600);
    cache.set("new", "c", 5_000);

    expect(cache.get("short")).toBeUndefined();
    expect(cache.get("long")).toBe("b");
    expect(cache.get("new")).toBe("c");
  });

  it("evicts the oldest entry when full and none are expired", () => {
    const cache = createTtlCache<string>(2);
    cache.set("first", "a", 5_000);
    cache.set("second", "b", 5_000);
    cache.set("third", "c", 5_000);

    expect(cache.get("first")).toBeUndefined();
    expect(cache.get("second")).toBe("b");
    expect(cache.get("third")).toBe("c");
  });

  it("deduplicates concurrent getOrFetch calls and does not cache rejections", async () => {
    const cache = createTtlCache<string>();
    const fetcher = vi.fn().mockResolvedValueOnce("ok");

    const [a, b] = await Promise.all([
      cache.getOrFetch("k", 5_000, fetcher),
      cache.getOrFetch("k", 5_000, fetcher),
    ]);

    expect(a).toBe("ok");
    expect(b).toBe("ok");
    expect(fetcher).toHaveBeenCalledTimes(1);

    const failing = vi.fn().mockRejectedValueOnce(new Error("boom"));
    await expect(cache.getOrFetch("fail", 5_000, failing)).rejects.toThrow(
      "boom"
    );
    expect(cache.get("fail")).toBeUndefined();
  });

  it("does not write stale results or drop newer in-flight fetches after clear()", async () => {
    const cache = createTtlCache<string>();
    let resolveStale!: (value: string) => void;
    let resolveFresh!: (value: string) => void;

    const stalePromise = cache.getOrFetch(
      "k",
      5_000,
      () => new Promise<string>((r) => (resolveStale = r))
    );

    cache.clear();

    const freshPromise = cache.getOrFetch(
      "k",
      5_000,
      () => new Promise<string>((r) => (resolveFresh = r))
    );

    resolveStale("stale");
    await stalePromise;
    expect(cache.get("k")).toBeUndefined();

    resolveFresh("fresh");
    await freshPromise;
    expect(cache.get("k")).toBe("fresh");
  });
});
