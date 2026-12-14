# crewcome

Single-company construction operations platform combining a Desktop Web CRM (Office Admins) and a Mobile-First PWA (single-jobsite Supervisors and Field Workers).

## What this is / is not

- **Is:** a crew tracking and labor allocation tool for one construction company: attendance punches, production reports, work-package hour allocation, daily labor reconciliation, and admin-only construction price research.
- **Is not:** payroll software, a multi-company SaaS, or a purchasing/warehouse inventory system. Admins may record purchases completed outside the app.

An authenticated Clerk user with a verified primary email receives an `admin` role when registration completes. Sign-in alone does not create a MongoDB profile. The `/demo` page displays an in-memory synthetic **40,000 SF Distribution Warehouse**; it is not a persisted project and there is no database seed command.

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

## Local development

For Clerk sign-in and database-backed flows, configure these variable names in
your untracked `.env.local`:

| Variable | Requirement |
|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Required for Clerk sign-in |
| `CLERK_SECRET_KEY` | Required for server-side Clerk authentication |
| `MONGODB_URI` | Required for registration and database-backed features |
| `OPENAI_API_KEY` | Required for AI-assisted workflows, including price research |
| `AI_MODEL` | Optional; defaults to `gpt-6-luna` |
| `SERPAPI_API_KEY` | Optional; Home Depot reports unavailable without it, while other providers continue |
| `MONGODB_JOURNAL_URI` | Optional; no active application route uses the separate membership-journal connector |

Run the app with `npm run dev`, then open `http://localhost:3000/demo` to view
the synthetic map. This demo is in-memory only. Registration may create the
demo company, but does not create or seed a demo project.

To self-register, open `http://localhost:3000/sign-up`, create a Clerk account,
and verify its primary email. Clerk returns to `/sign-up`; select **Complete
registration** to create the demo company if needed and a MongoDB `UserProfile`
with the `admin` role. The app creates an eligible registration receipt only
after verifying the Clerk account and primary email. No Clerk Organization is
used. After registration, open `/admin`.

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
