# crewcome

Single-company construction operations platform combining a Desktop Web CRM (Office Admins) and a Mobile-First PWA (single-jobsite Supervisors and Field Workers).

## What this is / is not

- **Is:** a crew tracking and labor allocation tool for one construction company: attendance punches, production reports, work-package hour allocation, daily labor reconciliation, and admin-only construction price research.
- **Is not:** payroll software, a multi-company SaaS, or a purchasing/warehouse inventory system. Admins may record purchases completed outside the app.

Anyone who self-registers automatically receives an `admin` role in the single organization and can access all company projects and administrative data. A pre-seeded demo project (**40,000 SF Distribution Warehouse**) with an interactive map is included.

## Tech stack

| Layer | Technology |
|---|---|
| Web & PWA | Next.js 16 (App Router, `proxy.ts`), React 19, TypeScript (strict) |
| Hosting | Render (standard Node.js; configured by `render.yaml`) |
| Auth & RBAC | Clerk (`@clerk/nextjs`; identity only, roles in MongoDB `UserProfile`) |
| Database & Spatial | MongoDB Atlas (Mongoose, GeoJSON fields, ACID transactions; no `2dsphere` indexes are currently defined) |
| Maps & Geofencing | MapLibre GL JS + OpenFreeMap + GeoJSON + Turf.js |
| AI & Models | OpenAI Responses API directly (`gpt-6-luna`, configured by `AI_MODEL`) |
| US Material Price Research | SerpAPI Home Depot, Zinc, Cintra Supply, and SSG MFG; internal non-binding snapshots |
| UI & Charts | Tailwind CSS, shadcn/ui, TanStack Table, Recharts |
| Testing & Evals | Vitest, Playwright, Promptfoo |

## Methodology

This project follows **Organic Driven Development (ODD)** with **Engram** persistent memory.

- Feature plan: `odd/tasks/crewcome-mvp.md` (original MVP record).
- Current deployment and AI integration: `odd/tasks/render-openai-direct.md`.
- Engram mirror: topic `odd/crewcome-mvp/tasks` (refreshed at each task transition).
- Commits: Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`), no AI attribution.
- TDD: RED → GREEN → REFACTOR for services, validators, allocation math, adapters, and API handlers.

## Local checks

```bash
# Install dependencies from the lockfile
npm ci

# Run tests
npm test

# Build
npm run build

# Lint
npm run lint

# Typecheck
npm run typecheck
```

All checks must pass before a work unit is considered complete. No live Clerk or MongoDB services are connected by default; service configuration requires explicit user authorization.

Render uses the standard Node.js service defined in `render.yaml`, with Node
22.23.5, `npm ci`, `npm run build`, and `npm start`. Configure secrets in
Render's environment settings; do not commit them to this repository.

## Branch

Active development happens on `feat/crewcome-mvp`. Push, pull request creation, and merge remain human decisions under ordinary repository policy.
