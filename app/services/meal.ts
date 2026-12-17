import type { MenuProduct } from "~/db/schema";
import { createTtlCache } from "./cache";
import { getNextMealDate, getWeekdayDates, toDateString } from "./date";
import {
  clearKanplaTokenCache,
  fetchWeekMenuFromKanpla,
  type KanplaWeekMenu,
} from "./kanpla-client";
import { getNameForMeal } from "./meal-name";
import { getPersistedMenuDay, persistMenuWeek } from "./menu-repository";

const MENU_CACHE_TTL_MS = 15 * 60 * 1000;
const PAST_DAY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const weekMenuCache = createTtlCache<KanplaWeekMenu>(16);
const dayMenuCache = createTtlCache<MenuProduct[]>(32);

export const clearMealCache = (): void => {
  weekMenuCache.clear();
  dayMenuCache.clear();
  clearKanplaTokenCache();
};

export interface Meal {
  text: string;
  originalMealName?: string;
}

export const getCurrentMeals = async (mealTime: Date): Promise<Meal[]> => {
  const todaysMenu = await getTodaysMenu(mealTime);
  if (!todaysMenu?.length) {
    return [{ text: "¯\\_(ツ)_/¯" }];
  }

  return todaysMenu.map<Meal>((product) => ({
    originalMealName: product.name,
    text: getNameForMeal(product.name),
  }));
};

const getTodaysMenu = async (
  mealTime: Date
): Promise<MenuProduct[] | undefined> => {
  const dateString = toDateString(mealTime);
  const weekMonday = getWeekdayDates(mealTime)[0]!;
  const weekKey = toDateString(weekMonday);

  const cachedWeek = weekMenuCache.get(weekKey);
  if (cachedWeek) {
    return cachedWeek.productsByDate[dateString]?.products;
  }

  const cachedDay = dayMenuCache.get(dateString);
  if (cachedDay) {
    return cachedDay;
  }

  const persisted = await getPersistedMenuDay(dateString).catch((error) => {
    console.error("Could not read persisted menu from database", {
      date: dateString,
      error,
    });
    return null;
  });

  const isPastDay = dateString < toDateString(getNextMealDate());
  const isFresh =
    persisted !== null &&
    Date.now() - persisted.fetchedAt.getTime() < MENU_CACHE_TTL_MS;

  if (persisted && (isPastDay || isFresh)) {
    dayMenuCache.set(
      dateString,
      persisted.products,
      isPastDay ? PAST_DAY_CACHE_TTL_MS : MENU_CACHE_TTL_MS
    );
    return persisted.products;
  }

  try {
    const menu = await weekMenuCache.getOrFetch(
      weekKey,
      MENU_CACHE_TTL_MS,
      async () => {
        const fetched = await fetchWeekMenuFromKanpla(weekKey);
        await persistMenuWeek(fetched.productsByDate).catch((error) => {
          console.error("Could not persist menu to database", {
            weekKey,
            error,
          });
        });
        return fetched;
      }
    );

    return menu.productsByDate[dateString]?.products;
  } catch (error) {
    if (persisted) {
      console.error("Could not fetch menu from Kanpla, using persisted menu", {
        date: dateString,
        error,
      });
      return persisted.products;
    }
    throw error;
  }
};
