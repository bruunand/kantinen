import type { MenuProduct } from "~/db/schema";
import { cached, getCached, setCached } from "./cache";
import { getNextMealDate, getWeekdayDates, toDateString } from "./date";
import { getNameForMeal } from "./meal-name";
import { getPersistedMenuDay, persistMenuWeek } from "./menu-repository";
import { getRequiredEnv } from "./variables";

const MENU_CACHE_TTL_MS = 15 * 60 * 1000;
// Firebase ID tokens expire after 1 hour
const TOKEN_CACHE_TTL_MS = 50 * 60 * 1000;
// Public Firebase web key, taken from Kanpla's web app bundle
const KANPLA_FIREBASE_KEY = "AIzaSyDDtuovWpK6PARKIt9wUqaTQP7MjFWIWF4";

export const getCurrentMeals = async (mealTime: Date): Promise<Meal[]> => {
  const todaysMenu = await getTodaysMenu(mealTime);
  if (!todaysMenu?.length) {
    return [{ text: "¯\\_(ツ)_/¯", vegeratian: false }];
  }

  return todaysMenu.map<Meal>((product) => {
    return {
      originalMealName: product.name,
      text: getNameForMeal(product.name),
      vegeratian: false,
    };
  });
};

const getTodaysMenu = async (
  mealTime: Date
): Promise<MenuProduct[] | undefined> => {
  const dateString = toDateString(mealTime);
  // The API returns the full week for any date within it, so cache by the
  // week's Monday to share one fetch across all days
  const weekKey = toDateString(getWeekdayDates(mealTime)[0]);
  const cacheKey = `menu-${weekKey}`;

  const cachedWeek = getCached<Menu>(cacheKey);
  if (cachedWeek) {
    return cachedWeek.productsByDate[dateString]?.products;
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
    return persisted.products;
  }

  try {
    const menu = await fetchWeekMenuFromKanpla(weekKey);
    setCached(cacheKey, menu, MENU_CACHE_TTL_MS);

    await persistMenuWeek(menu.productsByDate).catch((error) => {
      console.error("Could not persist menu to database", { weekKey, error });
    });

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

const fetchWeekMenuFromKanpla = async (weekKey: string): Promise<Menu> => {
  const response = await fetch(
    "https://foodandco.kanpla.dk/api/internal/v2/menu/products/loadByWeek",
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${await getKanplaToken()}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        childId: "xsYGn8jNBZSyVJxB6qy0",
        schoolId: "XRxd9FC117vREtGzOUI0",
        moduleId: "J0GT1F1EVCiNPABjzKYL",
        weekDate: weekKey,
      }),
    }
  );
  if (!response.ok) {
    throw new Error(`Could not fetch menu: ${response.status}`);
  }
  return (await response.json()) as Menu;
};

const getKanplaToken = () =>
  cached("kanpla-token", TOKEN_CACHE_TTL_MS, async () => {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${KANPLA_FIREBASE_KEY}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: getRequiredEnv("KANPLA_EMAIL"),
          password: getRequiredEnv("KANPLA_PASSWORD"),
          returnSecureToken: true,
        }),
      }
    );
    if (!response.ok) {
      throw new Error(`Could not log in to Kanpla: ${response.status}`);
    }
    return ((await response.json()) as { idToken: string }).idToken;
  });

export interface Meal {
  text: string;
  vegeratian?: boolean;
  originalMealName?: string;
}

interface Menu {
  productsByDate: Record<string, { products: MenuProduct[] }>;
}
