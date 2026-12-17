import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchWeekMenuFromKanpla } from "./kanpla-client";
import { clearMealCache, getCurrentMeals } from "./meal";
import { getPersistedMenuDay, persistMenuWeek } from "./menu-repository";

vi.mock("./kanpla-client", () => ({
  fetchWeekMenuFromKanpla: vi.fn(),
  clearKanplaTokenCache: vi.fn(),
}));

vi.mock("./menu-repository", () => ({
  getPersistedMenuDay: vi.fn(),
  persistMenuWeek: vi.fn(),
}));

describe("getCurrentMeals", () => {
  // Wednesday 2024-07-31 10:00 UTC (12:00 Copenhagen, before lunch)
  const now = new Date("2024-07-31T10:00:00Z");
  const today = new Date("2024-07-31T00:00:00Z");
  const thursday = new Date("2024-08-01T00:00:00Z");
  const pastDay = new Date("2024-07-29T00:00:00Z");

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    clearMealCache();
    vi.mocked(persistMenuWeek).mockResolvedValue();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.mocked(fetchWeekMenuFromKanpla).mockReset();
    vi.mocked(getPersistedMenuDay).mockReset();
    vi.mocked(persistMenuWeek).mockReset();
  });

  it("fetches from Kanpla on miss and persists the week to Postgres", async () => {
    vi.mocked(getPersistedMenuDay).mockResolvedValue(null);
    vi.mocked(fetchWeekMenuFromKanpla).mockResolvedValue({
      productsByDate: {
        "2024-07-31": {
          products: [{ name: "Kylling i karry", category: "main" }],
        },
      },
    });

    const meals = await getCurrentMeals(today);

    expect(meals).toEqual([
      {
        originalMealName: "Kylling i karry",
        text: "🐔 Kylling i karry",
      },
    ]);
    expect(persistMenuWeek).toHaveBeenCalledWith({
      "2024-07-31": {
        products: [{ name: "Kylling i karry", category: "main" }],
      },
    });
  });

  it("deduplicates concurrent fetches for the same week", async () => {
    vi.mocked(getPersistedMenuDay).mockResolvedValue(null);
    vi.mocked(fetchWeekMenuFromKanpla).mockResolvedValue({
      productsByDate: {
        "2024-07-31": {
          products: [{ name: "Kylling i karry", category: "main" }],
        },
        "2024-08-01": {
          products: [{ name: "Lasagne", category: "main" }],
        },
      },
    });

    const [wed, thu] = await Promise.all([
      getCurrentMeals(today),
      getCurrentMeals(thursday),
    ]);

    expect(wed[0]?.text).toBe("🐔 Kylling i karry");
    expect(thu[0]?.text).toBe("🍝 Lasagne");
    expect(fetchWeekMenuFromKanpla).toHaveBeenCalledTimes(1);
    expect(persistMenuWeek).toHaveBeenCalledTimes(1);
  });

  it("returns fresh persisted menu from Postgres without calling Kanpla", async () => {
    vi.mocked(getPersistedMenuDay).mockResolvedValue({
      date: "2024-07-31",
      products: [{ name: "Lasagne", category: "main" }],
      fetchedAt: new Date(now.getTime() - 5 * 60 * 1000),
    });

    const meals = await getCurrentMeals(today);

    expect(meals).toEqual([
      {
        originalMealName: "Lasagne",
        text: "🍝 Lasagne",
      },
    ]);
    expect(fetchWeekMenuFromKanpla).not.toHaveBeenCalled();
    expect(persistMenuWeek).not.toHaveBeenCalled();
  });

  it("returns past-day persisted menu from Postgres even when old", async () => {
    vi.mocked(getPersistedMenuDay).mockResolvedValue({
      date: "2024-07-29",
      products: [{ name: "Pizza", category: "main" }],
      fetchedAt: new Date("2024-07-29T08:00:00Z"),
    });

    const meals = await getCurrentMeals(pastDay);

    expect(meals).toEqual([
      {
        originalMealName: "Pizza",
        text: "🍕 Pizza",
      },
    ]);
    expect(fetchWeekMenuFromKanpla).not.toHaveBeenCalled();
  });

  it("falls back to stale persisted menu when Kanpla fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getPersistedMenuDay).mockResolvedValue({
      date: "2024-07-31",
      products: [{ name: "Burger", category: "main" }],
      fetchedAt: new Date(now.getTime() - 60 * 60 * 1000),
    });
    vi.mocked(fetchWeekMenuFromKanpla).mockRejectedValue(
      new Error("Kanpla 500")
    );

    const meals = await getCurrentMeals(today);

    expect(meals).toEqual([
      {
        originalMealName: "Burger",
        text: "🍔 Burger",
      },
    ]);
  });
});
