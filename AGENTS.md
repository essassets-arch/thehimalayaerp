# AGENTS.md — Himalaya ERP Monorepo Guide

This repository implements **Himalaya ERP** (NestJS + Prisma + PostgreSQL backend, Next.js App Router + React + Zustand frontend) under Emperor Smart Solutions (`ESS`) standards.

## 1. Quick Commands (Verified)
- **Backend (`cd backend`):**
  - Install: `npm ci`
  - Build: `npm run build` (`prisma generate && nest build && tsc -p tsconfig.seed.json`)
  - Unit tests (DB-free suites): `npx jest <spec-path>` (`npm test` runs all `65` specs; DB-coupled integration suites require live Postgres `DATABASE_URL`)
  - Lint: `npm run lint` (Prettier + ESLint)
- **Frontend (`cd frontend`):**
  - Dev server: `npm run dev` (`node scripts/generate-sw.js && next dev -p 3002`)
  - Production build: `npm run build` (`npm run generate:firebase-sw && next build`)
  - Typecheck: `npm run type-check` (`tsc --noEmit`)
- **VPS Deploy:** Push to `main` triggers `.github/workflows/deploy-vps.yml` -> `scripts/deploy-vps.sh` (takes Postgres backup via `scripts/backup-db.sh`, runs migrations safely, builds containers, keeps persistent `postgres_data` and `uploads_data` volumes).

## 2. Mandatory Non-Negotiable Rules
1. **Zero Data Loss & Safe DB Changes:** Never run destructive database resets or schema drops on production data. Always keep monetary/quantity database columns as `@db.Decimal` (never `Float`).
2. **Preserve 30-Day Persistent Login:** Never shorten `JWT_ACCESS_EXPIRES_IN=30d` / `JWT_REFRESH_EXPIRES_IN=30d` or re-enable premature client/session timeouts unless explicitly instructed.
3. **Cache & DB Pool Protection:**
   - Never fire large unbounded `Promise.all` bursts against Postgres (`connection_limit=20`); batch analytics queries via bounded concurrency (`runBatched(..., 4)`).
   - Never allow background telemetry/heartbeat/location/notification writes to wipe global HTTP/client GET caches (`HttpReadCacheInterceptor`, `backendFetch.ts`, `apiClient.js`).
4. **Update Memory Map Same Turn:** Read [docs/00-MEMORY-MAP.md](docs/00-MEMORY-MAP.md) and [docs/04-DECISIONS-AND-FIX-LOG.md](docs/04-DECISIONS-AND-FIX-LOG.md) before architectural changes, and update them in the same turn when adding modules, routes, or DB tables.
