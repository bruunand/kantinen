import { eq, sql } from "drizzle-orm";
import { getReadyDb } from "~/db";
import { menuDays, type MenuProduct } from "~/db/schema";

interface PersistedMenuDay {
  date: string;
  products: MenuProduct[];
  fetchedAt: Date;
}

export const getPersistedMenuDay = async (
  date: string
): Promise<PersistedMenuDay | null> => {
  const db = await getReadyDb();
  if (!db) {
    return null;
  }

  const [row] = await db
    .select({
      date: menuDays.date,
      products: menuDays.products,
      fetchedAt: menuDays.fetchedAt,
    })
    .from(menuDays)
    .where(eq(menuDays.date, date))
    .limit(1);

  return row ?? null;
};

export const persistMenuWeek = async (
  productsByDate: Record<string, { products: MenuProduct[] }>
): Promise<void> => {
  const db = await getReadyDb();
  if (!db) {
    return;
  }

  const now = new Date();
  const rows = Object.entries(productsByDate)
    .filter(([, day]) => day.products.length > 0)
    .map(([date, day]) => ({
      date,
      products: day.products,
      fetchedAt: now,
      updatedAt: now,
    }));

  if (rows.length === 0) {
    return;
  }

  await db
    .insert(menuDays)
    .values(rows)
    .onConflictDoUpdate({
      target: menuDays.date,
      set: {
        products: sql`excluded.products`,
        fetchedAt: now,
        updatedAt: now,
      },
    });
};
