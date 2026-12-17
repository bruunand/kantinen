import type { MenuProduct } from "~/db/schema";
import { createTtlCache } from "./cache";
import { getRequiredEnv } from "./variables";

// Firebase ID tokens expire after 1 hour
const TOKEN_CACHE_TTL_MS = 50 * 60 * 1000;
const TOKEN_CACHE_KEY = "kanpla-token";
const REQUEST_TIMEOUT_MS = 15_000;

// Public Firebase web key, taken from Kanpla's web app bundle
const KANPLA_FIREBASE_KEY = "AIzaSyDDtuovWpK6PARKIt9wUqaTQP7MjFWIWF4";
const KANPLA_MENU_URL =
  "https://foodandco.kanpla.dk/api/internal/v2/menu/products/loadByWeek";
const KANPLA_PAYLOAD = {
  childId: "xsYGn8jNBZSyVJxB6qy0",
  schoolId: "XRxd9FC117vREtGzOUI0",
  moduleId: "J0GT1F1EVCiNPABjzKYL",
} as const;

export interface KanplaWeekMenu {
  productsByDate: Record<string, { products: MenuProduct[] }>;
}

const tokenCache = createTtlCache<string>(1);

export const clearKanplaTokenCache = (): void => {
  tokenCache.clear();
};

export const fetchWeekMenuFromKanpla = async (
  weekKey: string
): Promise<KanplaWeekMenu> => {
  let { response, token } = await requestWeekMenu(weekKey);

  if (response.status === 401) {
    await response.body?.cancel();
    // Only evict if another concurrent request hasn't already refreshed it
    if (tokenCache.get(TOKEN_CACHE_KEY) === token) {
      tokenCache.delete(TOKEN_CACHE_KEY);
    }
    ({ response } = await requestWeekMenu(weekKey));
  }

  if (!response.ok) {
    throw new Error(`Could not fetch menu: ${response.status}`);
  }
  return (await response.json()) as KanplaWeekMenu;
};

const requestWeekMenu = async (
  weekKey: string
): Promise<{ response: Response; token: string }> => {
  const token = await getKanplaToken();
  const response = await fetch(KANPLA_MENU_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      ...KANPLA_PAYLOAD,
      weekDate: weekKey,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  return { response, token };
};

const getKanplaToken = () =>
  tokenCache.getOrFetch(TOKEN_CACHE_KEY, TOKEN_CACHE_TTL_MS, async () => {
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
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }
    );
    if (!response.ok) {
      throw new Error(`Could not log in to Kanpla: ${response.status}`);
    }

    const body = (await response.json()) as { idToken?: unknown };
    if (typeof body.idToken !== "string" || !body.idToken) {
      throw new Error("Kanpla login response did not include an idToken");
    }
    return body.idToken;
  });
