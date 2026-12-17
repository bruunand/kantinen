import { eq, sql } from "drizzle-orm";
import { getReadyDb, isDatabaseConfigured } from "~/db";
import { menuDays, type MenuProduct } from "~/db/schema";

export interface PersistedMenuDay {
  date: string;
  products: MenuProduct[];
  fetchedAt: Date;
}

export const getPersistedMenuDay = async (
  date: string
): Promise<PersistedMenuDay | null> => {
  if (!isDatabaseConfigured()) {
    return null;
  }

  const db = await getReadyDb();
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
  if (!isDatabaseConfigured()) {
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

  const db = await getReadyDb();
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
