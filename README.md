# Kantinen - CWO Huset

Daily canteen menu viewer for CWO Huset with AI-generated themed backgrounds powered by Corax AI, Cloudinary image hosting, and Postgres persistence.

## Stack

- **Framework & Bundler:** React Router 8 + Vite 8 + React 19
- **Database:** PostgreSQL + Drizzle ORM (automatic migrations on startup from `drizzle/`)
- **Tooling:** TypeScript 7, Vitest 5, Oxlint

## Local Development

1. Copy `.env.example` to `.env` and fill in the required credentials:

   ```sh
   cp .env.example .env
   ```

2. Start a local Postgres instance:

   ```sh
   docker compose up -d
   ```

3. Install dependencies and start the dev server:

   ```sh
   npm install
   npm run dev
   ```

## Scripts

- `npm run dev` — Start development server with Vite HMR
- `npm run build` — Build client and SSR server bundles
- `npm start` — Run the production server (`react-router-serve ./build/server/index.js`)
- `npm run lint` — Lint with Oxlint (`--deny-warnings`)
- `npm run typecheck` — Generate route types and typecheck with TypeScript
- `npm test` — Run unit tests with Vitest
- `npm run db:generate` / `npm run db:push` / `npm run db:studio` — Drizzle Kit commands

## Deployment

Pushes to `master` run lint, typecheck, and tests in GitHub Actions, build and push a Docker image to `ghcr.io`, and trigger Coolify via `COOLIFY_WEBHOOK_URL` when configured.
