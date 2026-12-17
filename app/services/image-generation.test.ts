import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recordGeneratedImage } from "./image";
import { generateImagesForCurrentWeek } from "./image-generation";
import { generateImageForMeal } from "./image-generator";
import { getPersistedImageForKey } from "./image-repository";
import { findImageUrlInCloudinary } from "./image-uploader";
import { getCurrentMeals } from "./meal";
import { Themes } from "./theme";

vi.mock("./meal", () => ({
  getCurrentMeals: vi.fn(),
}));
vi.mock("./image-repository", () => ({
  getPersistedImageForKey: vi.fn(),
}));
vi.mock("./image-uploader", () => ({
  findImageUrlInCloudinary: vi.fn(),
}));
vi.mock("./image-generator", () => ({
  generateImageForMeal: vi.fn(),
}));
vi.mock("./image", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./image")>();
  return {
    ...actual,
    recordGeneratedImage: vi.fn(),
  };
});

describe("generateImagesForCurrentWeek", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-16T10:00:00Z"));
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.mocked(getCurrentMeals).mockReset();
    vi.mocked(getPersistedImageForKey).mockReset();
    vi.mocked(findImageUrlInCloudinary).mockReset();
    vi.mocked(generateImageForMeal).mockReset();
    vi.mocked(recordGeneratedImage).mockReset();
  });

  it("returns zero daysWithMeals when no weekday has a meal", async () => {
    vi.mocked(getCurrentMeals).mockResolvedValue([{ text: "¯\\_(ツ)_/¯" }]);

    const summary = await generateImagesForCurrentWeek(false);

    expect(summary).toEqual({
      daysWithMeals: 0,
      generated: 0,
      backfilled: 0,
      skipped: 0,
      failed: 0,
    });
    expect(generateImageForMeal).not.toHaveBeenCalled();
  });

  it("skips DB hits, backfills Cloudinary hits, generates missing, and isolates failures", async () => {
    // Only Wednesday has a meal
    vi.mocked(getCurrentMeals).mockImplementation(async (date) =>
      date.toISOString().startsWith("2026-12-16")
        ? [{ text: "🍕 Pizza", originalMealName: "Pizza" }]
        : [{ text: "¯\\_(ツ)_/¯" }]
    );

    vi.mocked(getPersistedImageForKey).mockImplementation(async (key) => {
      if (key.includes("-neutral-")) return "https://cdn/neutral.png";
      if (key.includes("-sweatshop-")) throw new Error("db timeout");
      return null;
    });
    vi.mocked(findImageUrlInCloudinary).mockImplementation(async (key) =>
      key.includes("-prison-") ? "https://cdn/prison.png" : null
    );
    vi.mocked(recordGeneratedImage).mockResolvedValue();
    vi.mocked(generateImageForMeal).mockResolvedValue(
      "https://cdn/foodtruck.png"
    );

    const summary = await generateImagesForCurrentWeek(false);

    expect(summary).toEqual({
      daysWithMeals: 1,
      skipped: 1,
      backfilled: 1,
      generated: 1,
      failed: 1,
    });
    expect(recordGeneratedImage).toHaveBeenCalledTimes(1);
    expect(generateImageForMeal).toHaveBeenCalledTimes(1);
  });

  it("bypasses DB and Cloudinary checks when replaceExisting is true", async () => {
    vi.mocked(getCurrentMeals).mockImplementation(async (date) =>
      date.toISOString().startsWith("2026-12-16")
        ? [{ text: "🍔 Burger", originalMealName: "Burger" }]
        : [{ text: "¯\\_(ツ)_/¯" }]
    );
    vi.mocked(generateImageForMeal).mockResolvedValue("https://cdn/new.png");

    const summary = await generateImagesForCurrentWeek(true);

    expect(summary).toEqual({
      daysWithMeals: 1,
      generated: Themes.length,
      backfilled: 0,
      skipped: 0,
      failed: 0,
    });
    expect(getPersistedImageForKey).not.toHaveBeenCalled();
    expect(findImageUrlInCloudinary).not.toHaveBeenCalled();
  });
});
