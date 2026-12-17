import { eq, inArray } from "drizzle-orm";
import { getReadyDb, isDatabaseConfigured } from "~/db";
import { mealImages } from "~/db/schema";
import type { Theme } from "./theme";

export interface PersistedMealImage {
  cacheKey: string;
  date: string;
  theme: string;
  url: string;
}

export const getPersistedImageForKey = async (
  cacheKey: string
): Promise<string | null> => {
  if (!isDatabaseConfigured()) {
    return null;
  }

  const db = await getReadyDb();
  const [row] = await db
    .select({ url: mealImages.url })
    .from(mealImages)
    .where(eq(mealImages.cacheKey, cacheKey))
    .limit(1);

  return row?.url ?? null;
};

export const getPersistedImagesForKeys = async (
  cacheKeys: string[]
): Promise<PersistedMealImage[]> => {
  if (!isDatabaseConfigured() || cacheKeys.length === 0) {
    return [];
  }

  const db = await getReadyDb();
  return db
    .select({
      cacheKey: mealImages.cacheKey,
      date: mealImages.date,
      theme: mealImages.theme,
      url: mealImages.url,
    })
    .from(mealImages)
    .where(inArray(mealImages.cacheKey, cacheKeys));
};

export const getPersistedImagesForDates = async (
  dates: string[]
): Promise<PersistedMealImage[]> => {
  if (!isDatabaseConfigured() || dates.length === 0) {
    return [];
  }

  const db = await getReadyDb();
  return db
    .select({
      cacheKey: mealImages.cacheKey,
      date: mealImages.date,
      theme: mealImages.theme,
      url: mealImages.url,
    })
    .from(mealImages)
    .where(inArray(mealImages.date, dates));
};

export const savePersistedImage = async ({
  cacheKey,
  date,
  theme,
  url,
}: {
  cacheKey: string;
  date: string;
  theme: Theme;
  url: string;
}): Promise<void> => {
  if (!isDatabaseConfigured()) {
    return;
  }

  const now = new Date();
  const db = await getReadyDb();
  await db
    .insert(mealImages)
    .values({
      cacheKey,
      date,
      theme,
      url,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: mealImages.cacheKey,
      set: {
        url,
        updatedAt: now,
      },
    });
};
