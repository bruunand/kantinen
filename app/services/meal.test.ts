import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearCache } from "./cache";
import { getCurrentMeals } from "./meal";
import { getPersistedMenuDay, persistMenuWeek } from "./menu-repository";

vi.mock("./menu-repository", () => ({
  getPersistedMenuDay: vi.fn(),
  persistMenuWeek: vi.fn(),
}));

describe("getCurrentMeals", () => {
  const fetchMock = vi.fn<typeof fetch>();
  // Wednesday 2024-07-31 10:00 UTC (12:00 Copenhagen, before lunch)
  const now = new Date("2024-07-31T10:00:00Z");
  const today = new Date("2024-07-31T00:00:00Z");
  const pastDay = new Date("2024-07-29T00:00:00Z");

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    clearCache();
    vi.stubEnv("KANPLA_EMAIL", "test@example.com");
    vi.stubEnv("KANPLA_PASSWORD", "secret");
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(persistMenuWeek).mockResolvedValue();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    vi.mocked(getPersistedMenuDay).mockReset();
    vi.mocked(persistMenuWeek).mockReset();
  });

  it("fetches from Kanpla on miss and persists the week to Postgres", async () => {
    vi.mocked(getPersistedMenuDay).mockResolvedValue(null);
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ idToken: "token-1" }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            productsByDate: {
              "2024-07-31": {
                products: [{ name: "Kylling i karry", category: "main" }],
              },
            },
          }),
          { status: 200 }
        )
      );

    const meals = await getCurrentMeals(today);

    expect(meals).toEqual([
      {
        originalMealName: "Kylling i karry",
        text: "🐔 Kylling i karry",
        vegeratian: false,
      },
    ]);
    expect(persistMenuWeek).toHaveBeenCalledWith({
      "2024-07-31": {
        products: [{ name: "Kylling i karry", category: "main" }],
      },
    });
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
        vegeratian: false,
      },
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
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
        vegeratian: false,
      },
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to stale persisted menu when Kanpla fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getPersistedMenuDay).mockResolvedValue({
      date: "2024-07-31",
      products: [{ name: "Burger", category: "main" }],
      fetchedAt: new Date(now.getTime() - 60 * 60 * 1000),
    });
    fetchMock.mockResolvedValueOnce(new Response("error", { status: 500 }));

    const meals = await getCurrentMeals(today);

    expect(meals).toEqual([
      {
        originalMealName: "Burger",
        text: "🍔 Burger",
        vegeratian: false,
      },
    ]);
  });
});
