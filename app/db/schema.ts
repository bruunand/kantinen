import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export interface MenuProduct {
  name: string;
  description?: string;
  category: string;
}

export const menuDays = pgTable("menu_days", {
  date: text("date").primaryKey(),
  products: jsonb("products").$type<MenuProduct[]>().notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const mealImages = pgTable(
  "meal_images",
  {
    cacheKey: text("cache_key").primaryKey(),
    date: text("date").notNull(),
    theme: text("theme").notNull(),
    url: text("url").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("meal_images_date_idx").on(table.date)]
);
