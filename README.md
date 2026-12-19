# Himalaya ERP

Enterprise Resource Planning monorepo for **Himalaya Composites & Precast Pvt. Ltd.**, powering CRM, Sales Orders, Plant Head Planning, Production, Store & Procurement, QC, Dispatch (`Dispatch 1` & `Dispatch 2`), Finance, HR/Attendance/Payroll, After-Sales Complaints/Returns, Live Field GPS Tracking, and Super Admin 72-Register Reporting.

## Documentation Map (ESS Standard)
- [AGENTS.md](AGENTS.md) — Engineering boundaries & verification commands
- [docs/00-MEMORY-MAP.md](docs/00-MEMORY-MAP.md) — Single-page module, route, schema & invariant index
- [docs/01-SCOPE-AND-SOP.md](docs/01-SCOPE-AND-SOP.md) — Department scope, role matrix & core workflows
- [docs/02-ARCHITECTURE-AND-DATA.md](docs/02-ARCHITECTURE-AND-DATA.md) — Backend, frontend, database, caching & deployment topology
- [docs/03-DESIGN-AND-GEOMETRY.md](docs/03-DESIGN-AND-GEOMETRY.md) — UI layout IA, portals, client storage & PDF export rules
- [docs/04-DECISIONS-AND-FIX-LOG.md](docs/04-DECISIONS-AND-FIX-LOG.md) — Architecture Decision Records & resolved bug ledger
- [docs/audits/2026-12-15-project-audit.md](docs/audits/2026-12-15-project-audit.md) — Full codebase audit & score breakdown

## Stack Overview
| Layer | Technology | Entry / Notes |
| :--- | :--- | :--- |
| **Backend API** | NestJS 11, TypeScript, Socket.IO | `backend/src/main.ts` (`api/v1` prefix, port `4000`) |
| **Database** | PostgreSQL 16 + Prisma ORM `5.22.0` | `backend/prisma/schema.prisma` (`168` models, `63` enums) |
| **Frontend Web** | Next.js `15.5.20` (App Router), React `19`, Zustand, Tailwind CSS `4` | `frontend/app/` (`198` pages, port `3000` prod / `3002` dev) |
| **Reverse Proxy & Ops** | Caddy, Docker Compose, Portainer, pgAdmin, Dozzle | `Caddyfile`, `docker-compose.yml`, `scripts/deploy-vps.sh` |

## Local Development Setup
1. Copy `.env.example` / `.env.docker.example` to `.env` (and configure PostgreSQL `DATABASE_URL` plus JWT secrets).
2. **Backend (`cd backend`):**
   ```bash
   npm ci
   npx prisma generate
   npx prisma migrate deploy
   npm run build
   npm run start:dev
   ```
3. **Frontend (`cd frontend`):**
   ```bash
   npm ci
   npm run dev
   ```
   Open [http://localhost:3002](http://localhost:3002).

## Production Builds & Tests
```bash
# Backend build & DB-free unit tests
cd backend && npm run build
cd backend && npx jest src/common/interceptors/http-read-cache.interceptor.spec.ts src/modules/dispatch/api-fixes.regression.spec.ts src/modules/sales-reports/sales-reports.service.spec.ts src/modules/super-admin/centralized-reports.spec.ts src/modules/super-admin/business-report-registers.spec.ts src/modules/super-admin/dispatch-analytics.spec.ts src/modules/super-admin/hr-analytics.spec.ts

# Frontend production build
cd frontend && npm run build
```

## Deployment
Push to `main` triggers [.github/workflows/deploy-vps.yml](.github/workflows/deploy-vps.yml), which executes `scripts/deploy-vps.sh` on the VPS (creates a pre-change `pg_dump` backup, rebuilds `backend` & `frontend`, runs `prisma migrate deploy`, and restarts containers safely).
