import { getNextMealDate, getWeekdayDates } from "./date";
import { getCacheKey, recordGeneratedImage } from "./image";
import { generateImageForMeal } from "./image-generator";
import { getPersistedImageForKey } from "./image-repository";
import { findImageUrlInCloudinary } from "./image-uploader";
import { getCurrentMeals } from "./meal";
import { Themes, type Theme } from "./theme";

export interface GenerationSummary {
  daysWithMeals: number;
  generated: number;
  backfilled: number;
  skipped: number;
  failed: number;
}

type ThemeOutcome = "generated" | "backfilled" | "skipped" | "failed";

/**
 * Ensures images exist for every meal day and theme in the current meal week.
 * Checks Postgres first, backfills pre-existing Cloudinary images if found,
 * and generates missing ones via Corax.
 */
export const generateImagesForCurrentWeek = async (
  replaceExisting: boolean
): Promise<GenerationSummary> => {
  const weekDates = getWeekdayDates(getNextMealDate());
  const mealsByDate = await Promise.all(
    weekDates.map(async (date) => {
      const meals = await getCurrentMeals(date).catch((error) => {
        console.error("Could not fetch meals for date", { date, error });
        return [];
      });
      return { date, meal: meals[0]?.originalMealName };
    })
  );

  const daysWithMeals = mealsByDate.filter(
    (day): day is { date: Date; meal: string } => Boolean(day.meal)
  );

  const summary: GenerationSummary = {
    daysWithMeals: daysWithMeals.length,
    generated: 0,
    backfilled: 0,
    skipped: 0,
    failed: 0,
  };

  if (daysWithMeals.length === 0) {
    return summary;
  }

  const dayOutcomes = await Promise.all(
    daysWithMeals.map(({ date, meal }) =>
      generateImagesForDay(meal, date, replaceExisting)
    )
  );

  for (const outcome of dayOutcomes.flat()) {
    summary[outcome] += 1;
  }

  return summary;
};

const generateImagesForDay = async (
  meal: string,
  date: Date,
  replaceExisting: boolean
): Promise<ThemeOutcome[]> => {
  console.log("Generating images for meal", { meal, date, themes: Themes });

  return Promise.all(
    Themes.map(({ id }) =>
      generateImageForTheme(meal, date, id, replaceExisting)
    )
  );
};

const generateImageForTheme = async (
  meal: string,
  date: Date,
  theme: Theme,
  replaceExisting: boolean
): Promise<ThemeOutcome> => {
  const key = getCacheKey(date, theme);

  try {
    if (!replaceExisting) {
      const persistedUrl = await getPersistedImageForKey(key);
      if (persistedUrl) {
        console.log("Image already exists in database, skipping", { key });
        return "skipped";
      }

      const cloudinaryUrl = await findImageUrlInCloudinary(key).catch(
        (error) => {
          console.error("Could not check Cloudinary for existing image", {
            key,
            error,
          });
          return null;
        }
      );
      if (cloudinaryUrl) {
        console.log("Image found in Cloudinary, backfilling database", { key });
        await recordGeneratedImage(date, theme, cloudinaryUrl);
        return "backfilled";
      }
    }

    await generateImageForMeal(key, meal, theme, date);
    return "generated";
  } catch (error) {
    console.error("Could not generate image for meal", { key, error });
    return "failed";
  }
};
