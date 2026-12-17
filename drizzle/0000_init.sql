CREATE TABLE IF NOT EXISTS "menu_days" (
  "date" text PRIMARY KEY NOT NULL,
  "products" jsonb NOT NULL,
  "fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "meal_images" (
  "cache_key" text PRIMARY KEY NOT NULL,
  "date" text NOT NULL,
  "theme" text NOT NULL,
  "url" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "meal_images_date_idx" ON "meal_images" ("date");
