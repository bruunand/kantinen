import { eq, inArray } from "drizzle-orm";
import { getReadyDb } from "~/db";
import { mealImages } from "~/db/schema";
import type { Theme } from "./theme";

export interface PersistedMealImage {
  cacheKey: string;
  url: string;
}

export const getPersistedImageForKey = async (
  cacheKey: string
): Promise<string | null> => {
  const db = await getReadyDb();
  if (!db) {
    return null;
  }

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
  const db = await getReadyDb();
  if (!db || cacheKeys.length === 0) {
    return [];
  }

  return db
    .select({
      cacheKey: mealImages.cacheKey,
      url: mealImages.url,
    })
    .from(mealImages)
    .where(inArray(mealImages.cacheKey, cacheKeys));
};

export const getPersistedImagesForDates = async (
  dates: string[]
): Promise<PersistedMealImage[]> => {
  const db = await getReadyDb();
  if (!db || dates.length === 0) {
    return [];
  }

  return db
    .select({
      cacheKey: mealImages.cacheKey,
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
  const db = await getReadyDb();
  if (!db) {
    return;
  }

  const now = new Date();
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
