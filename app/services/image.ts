import { getCurrentAndNextWeekDates, toDateString } from "./date";
import {
  getPersistedImagesForDates,
  getPersistedImagesForKeys,
  savePersistedImage,
  type PersistedMealImage,
} from "./image-repository";
import { Theme, Themes } from "./theme";

export interface ThemeImage {
  theme: Theme;
  url: string;
}

// Images for current and next week are cached heavily in memory to avoid
// repeated database lookups and eliminate Cloudinary API calls on page views.
const COMPLETE_DAY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const PARTIAL_DAY_CACHE_TTL_MS = 15 * 60 * 1000;

interface CachedDayImages {
  images: ThemeImage[];
  expiresAt: number;
}

const weekImageCache = new Map<string, CachedDayImages>();

export const clearImageCache = (): void => {
  weekImageCache.clear();
};

/**
 * Looks up which themes already have a generated image for the date.
 * Relies on Postgres (never Cloudinary search) and heavily caches the current
 * and next week in memory.
 */
export const getAvailableImages = async (date: Date): Promise<ThemeImage[]> => {
  const dateString = toDateString(date);
  const windowDates = getCurrentAndNextWeekDates();
  const windowDateStrings = windowDates.map(toDateString);

  if (windowDateStrings.includes(dateString)) {
    const cached = weekImageCache.get(dateString);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.images;
    }

    try {
      const rows = await getPersistedImagesForDates(windowDateStrings);
      populateWindowCache(windowDates, rows);
      return weekImageCache.get(dateString)?.images ?? [];
    } catch (error) {
      console.error("Could not load images for current/next week", {
        error,
        date: dateString,
      });
      return cached?.images ?? [];
    }
  }

  const expectedKeys = Themes.map(({ id }) => getCacheKey(date, id));
  try {
    const rows = await getPersistedImagesForKeys(expectedKeys);
    return mapRowsToThemeImages(date, rows);
  } catch (error) {
    console.error("Could not load images for date", {
      error,
      date: dateString,
    });
    return [];
  }
};

/**
 * Persists a generated (or backfilled) image URL in Postgres and immediately
 * refreshes the in-memory cache for that date.
 */
export const recordGeneratedImage = async (
  date: Date,
  theme: Theme,
  url: string
): Promise<void> => {
  const dateString = toDateString(date);
  const cacheKey = getCacheKey(date, theme);

  await savePersistedImage({ cacheKey, date: dateString, theme, url });

  const existing = weekImageCache.get(dateString);
  if (existing) {
    const byTheme = new Map(existing.images.map((img) => [img.theme, img.url]));
    byTheme.set(theme, url);
    const updated = Themes.flatMap(({ id }) => {
      const themeUrl = byTheme.get(id);
      return themeUrl ? [{ theme: id, url: themeUrl }] : [];
    });
    weekImageCache.set(dateString, {
      images: updated,
      expiresAt: Date.now() + getCacheTtlMs(updated.length),
    });
  }
};

const populateWindowCache = (
  windowDates: Date[],
  rows: PersistedMealImage[]
): void => {
  const now = Date.now();
  const windowSet = new Set(windowDates.map(toDateString));

  // Prune entries outside the current/next week window so the cache stays bounded
  for (const key of weekImageCache.keys()) {
    if (!windowSet.has(key)) {
      weekImageCache.delete(key);
    }
  }

  const rowsByKey = new Map(rows.map((row) => [row.cacheKey, row]));
  for (const day of windowDates) {
    const dateString = toDateString(day);
    const images = mapKeyMapToThemeImages(day, rowsByKey);
    weekImageCache.set(dateString, {
      images,
      expiresAt: now + getCacheTtlMs(images.length),
    });
  }
};

const mapRowsToThemeImages = (
  date: Date,
  rows: PersistedMealImage[]
): ThemeImage[] => {
  const rowsByKey = new Map(rows.map((row) => [row.cacheKey, row]));
  return mapKeyMapToThemeImages(date, rowsByKey);
};

const mapKeyMapToThemeImages = (
  date: Date,
  rowsByKey: Map<string, PersistedMealImage>
): ThemeImage[] =>
  Themes.flatMap(({ id }) => {
    const row = rowsByKey.get(getCacheKey(date, id));
    return row ? [{ theme: id, url: row.url }] : [];
  });

const getCacheTtlMs = (imageCount: number): number =>
  imageCount >= Themes.length
    ? COMPLETE_DAY_CACHE_TTL_MS
    : PARTIAL_DAY_CACHE_TTL_MS;

// Bump to invalidate all cached images (e.g. after changing image model or prompts)
const IMAGE_CACHE_VERSION = "v3.4-corax";

// Bump a theme here to regenerate only its images (e.g. after changing just its
// prompt). Themes without an entry keep their keys, so their images stay cached.
const THEME_CACHE_VERSIONS: Partial<Record<Theme, number>> = {
  foodtruck: 2,
};

export const getCacheKey = (date: Date, theme: Theme): string => {
  // Convert Date object into ISO Date string (no timestamp) (example: 2024-07-31)
  const dateString = date.toISOString().split("T")[0];

  const themeVersion = THEME_CACHE_VERSIONS[theme];
  const themeKey = themeVersion ? `${theme}-v${themeVersion}` : theme;

  return `${IMAGE_CACHE_VERSION}-${themeKey}-${dateString}`;
};

export const FALLBACK_IMAGE = "https://picsum.photos/id/292/1900/1300";
