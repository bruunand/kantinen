import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearImageCache,
  getAvailableImages,
  getCacheKey,
  recordGeneratedImage,
} from "./image";
import {
  getPersistedImagesForDates,
  getPersistedImagesForKeys,
  savePersistedImage,
} from "./image-repository";

vi.mock("./image-repository", () => ({
  getPersistedImagesForDates: vi.fn(),
  getPersistedImagesForKeys: vi.fn(),
  savePersistedImage: vi.fn(),
}));

describe("getCacheKey", () => {
  it("combines version, theme and ISO date without a timestamp", () => {
    const date = new Date("2024-07-31T13:45:00Z");

    expect(getCacheKey(date, "prison")).toBe("v3.4-corax-prison-2024-07-31");
  });

  it("gives different themes different keys on the same date", () => {
    const date = new Date("2024-07-31T00:00:00Z");

    expect(getCacheKey(date, "neutral")).not.toBe(
      getCacheKey(date, "sweatshop")
    );
  });
});

describe("getAvailableImages", () => {
  // Wednesday 2024-07-31 10:00 UTC (12:00 Copenhagen, before lunch)
  const now = new Date("2024-07-31T10:00:00Z");
  const currentWeekDate = new Date("2024-07-31T00:00:00Z");
  const nextWeekDate = new Date("2024-08-06T00:00:00Z");
  const pastDate = new Date("2024-07-01T00:00:00Z");

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    clearImageCache();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.mocked(getPersistedImagesForDates).mockReset();
    vi.mocked(getPersistedImagesForKeys).mockReset();
    vi.mocked(savePersistedImage).mockReset();
  });

  it("returns only themes matching current cache keys for a date in current/next week", async () => {
    vi.mocked(getPersistedImagesForDates).mockResolvedValue([
      {
        cacheKey: getCacheKey(currentWeekDate, "prison"),
        url: "https://cdn/prison.png",
      },
      {
        cacheKey: "v1.0-old-neutral-2024-07-31",
        url: "https://cdn/stale-neutral.png",
      },
    ]);

    const images = await getAvailableImages(currentWeekDate);

    expect(images).toEqual([
      { theme: "prison", url: "https://cdn/prison.png" },
    ]);
    expect(getPersistedImagesForDates).toHaveBeenCalledTimes(1);
    expect(getPersistedImagesForDates).toHaveBeenCalledWith([
      "2024-07-29",
      "2024-07-30",
      "2024-07-31",
      "2024-08-01",
      "2024-08-02",
      "2024-08-05",
      "2024-08-06",
      "2024-08-07",
      "2024-08-08",
      "2024-08-09",
    ]);
  });

  it("heavily caches current and next week images across repeated and concurrent requests", async () => {
    vi.mocked(getPersistedImagesForDates).mockResolvedValue([
      {
        cacheKey: getCacheKey(currentWeekDate, "neutral"),
        url: "https://cdn/neutral.png",
      },
      {
        cacheKey: getCacheKey(nextWeekDate, "sweatshop"),
        url: "https://cdn/next-week-sweatshop.png",
      },
    ]);

    const [first, second] = await Promise.all([
      getAvailableImages(currentWeekDate),
      getAvailableImages(nextWeekDate),
    ]);

    expect(first).toEqual([
      { theme: "neutral", url: "https://cdn/neutral.png" },
    ]);
    expect(second).toEqual([
      { theme: "sweatshop", url: "https://cdn/next-week-sweatshop.png" },
    ]);
    expect(getPersistedImagesForDates).toHaveBeenCalledTimes(1);
  });

  it("caches complete days for 24 hours without re-querying", async () => {
    vi.mocked(getPersistedImagesForDates).mockResolvedValue([
      {
        cacheKey: getCacheKey(currentWeekDate, "neutral"),
        url: "https://cdn/neutral.png",
      },
      {
        cacheKey: getCacheKey(currentWeekDate, "prison"),
        url: "https://cdn/prison.png",
      },
      {
        cacheKey: getCacheKey(currentWeekDate, "foodtruck"),
        url: "https://cdn/foodtruck.png",
      },
      {
        cacheKey: getCacheKey(currentWeekDate, "sweatshop"),
        url: "https://cdn/sweatshop.png",
      },
    ]);

    await getAvailableImages(currentWeekDate);
    vi.advanceTimersByTime(12 * 60 * 60 * 1000);
    const images = await getAvailableImages(currentWeekDate);

    expect(images).toHaveLength(4);
    expect(getPersistedImagesForDates).toHaveBeenCalledTimes(1);
  });

  it("updates the in-memory cache immediately when a new image is recorded", async () => {
    vi.mocked(getPersistedImagesForDates).mockResolvedValue([]);
    vi.mocked(savePersistedImage).mockResolvedValue();

    expect(await getAvailableImages(currentWeekDate)).toEqual([]);

    await recordGeneratedImage(
      currentWeekDate,
      "prison",
      "https://cdn/prison.png"
    );

    expect(savePersistedImage).toHaveBeenCalledWith({
      cacheKey: getCacheKey(currentWeekDate, "prison"),
      date: "2024-07-31",
      theme: "prison",
      url: "https://cdn/prison.png",
    });
    expect(await getAvailableImages(currentWeekDate)).toEqual([
      { theme: "prison", url: "https://cdn/prison.png" },
    ]);
    expect(getPersistedImagesForDates).toHaveBeenCalledTimes(1);
  });

  it("queries by cache keys directly for dates outside current/next week", async () => {
    vi.mocked(getPersistedImagesForKeys).mockResolvedValue([
      {
        cacheKey: getCacheKey(pastDate, "sweatshop"),
        url: "https://cdn/past.png",
      },
    ]);

    const images = await getAvailableImages(pastDate);

    expect(images).toEqual([
      { theme: "sweatshop", url: "https://cdn/past.png" },
    ]);
    expect(getPersistedImagesForKeys).toHaveBeenCalledTimes(1);
    expect(getPersistedImagesForDates).not.toHaveBeenCalled();
  });

  it("returns an empty list when the database lookup fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getPersistedImagesForDates).mockRejectedValue(
      new Error("db down")
    );

    const images = await getAvailableImages(currentWeekDate);

    expect(images).toEqual([]);
  });

  it("expires partial days after 15 minutes and falls back to stale cache if reload fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getPersistedImagesForDates)
      .mockResolvedValueOnce([
        {
          cacheKey: getCacheKey(currentWeekDate, "neutral"),
          url: "https://cdn/neutral.png",
        },
      ])
      .mockRejectedValueOnce(new Error("transient db error"));

    expect(await getAvailableImages(currentWeekDate)).toEqual([
      { theme: "neutral", url: "https://cdn/neutral.png" },
    ]);

    vi.advanceTimersByTime(16 * 60 * 1000);
    expect(await getAvailableImages(currentWeekDate)).toEqual([
      { theme: "neutral", url: "https://cdn/neutral.png" },
    ]);
    expect(getPersistedImagesForDates).toHaveBeenCalledTimes(2);
  });

  it("still returns fetched images when a write races with a cold window load", async () => {
    let resolveLoad!: (
      rows: Array<{ cacheKey: string; url: string }>
    ) => void;
    vi.mocked(getPersistedImagesForDates).mockImplementationOnce(
      () => new Promise((resolve) => (resolveLoad = resolve))
    );
    vi.mocked(savePersistedImage).mockResolvedValue();

    const loadPromise = getAvailableImages(currentWeekDate);
    await recordGeneratedImage(nextWeekDate, "prison", "https://cdn/next.png");

    resolveLoad([
      {
        cacheKey: getCacheKey(currentWeekDate, "neutral"),
        url: "https://cdn/neutral.png",
      },
    ]);

    expect(await loadPromise).toEqual([
      { theme: "neutral", url: "https://cdn/neutral.png" },
    ]);
  });
});
