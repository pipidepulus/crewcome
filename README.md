# crewcome

Single-company construction operations platform combining a Desktop Web CRM (Office Admins) and a Mobile-First PWA (single-jobsite Supervisors and Field Workers).

## What this is / is not

- **Is:** a crew tracking and labor allocation tool for one construction company: attendance punches, production reports, work-package hour allocation, daily labor reconciliation, and admin-only construction price research.
- **Is not:** payroll software, a multi-company SaaS, or a purchasing/warehouse inventory system. Admins may record purchases completed outside the app.

An authenticated Clerk user with a verified primary email can register as an `admin`, including when the company already has admins. Pre-registered crew members retain their assigned roles. Sign-in alone does not create a MongoDB profile. The `/demo` page displays an in-memory synthetic **40,000 SF Distribution Warehouse**; it is not a persisted project and there is no database seed command.

## Tech stack

| Layer | Technology |
|---|---|
| Web & PWA | Next.js 16 (App Router, `proxy.ts`), React 19, TypeScript (strict) |
| Hosting | Render (standard Node.js; configured by `render.yaml`) |
| Auth & RBAC | Clerk (`@clerk/nextjs`; identity only, roles in MongoDB `UserProfile`) |
| Database & Spatial | MongoDB Atlas (Mongoose, GeoJSON fields, ACID transactions; no `2dsphere` indexes are currently defined) |
| Maps & Geofencing | MapLibre GL JS + OpenFreeMap + GeoJSON + Turf.js |
| AI & Models | OpenAI Responses API directly (`gpt-6-luna`, configured by `AI_MODEL`) |
| US Material Price Research | OpenAI Responses API web search over a predefined material catalog; internal non-binding snapshots |
| UI & Charts | Tailwind CSS, shadcn/ui, TanStack Table, Recharts |
| Testing & Evals | Vitest, Playwright, Promptfoo |

## Local development

For Clerk sign-in and database-backed flows, configure these variable names in
your untracked `.env.local`:

| Variable | Requirement |
|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Required for Clerk sign-in |
| `CLERK_SECRET_KEY` | Required for server-side Clerk authentication |
| `APP_URL` | Optional locally and on Render; set a canonical HTTPS origin for a custom domain or another production host |
| `MONGODB_URI` | Required for registration and database-backed features |
| `OPENAI_API_KEY` | Required for AI-assisted workflows, including price research |
| `AI_MODEL` | Optional; defaults to `gpt-6-luna` |
| `MONGODB_JOURNAL_URI` | Optional; no active application route uses the separate membership-journal connector |
| `CRON_SECRET` | Required for the Vercel production-photo cleanup job |

On Render, invitation links use the platform-provided `RENDER_EXTERNAL_URL`
when `APP_URL` is unset. Set `APP_URL` to the canonical HTTPS origin when using
a custom domain or another production host. During local development, it can be
omitted and invitation links use the host serving the app.

**Security:** Every admin can access all company projects and administrative data.
Self-registration grants that access to eligible users with a verified email who do
not already have a pre-registered crew profile. For demonstrations, use only
synthetic data; registration does not isolate users or projects.

Run the app with `npm run dev`, then open `http://localhost:3000/demo` to view
the synthetic map. This demo is in-memory only. Registration may create the
demo company, but does not create or seed a demo project.

To self-register, open `http://localhost:3000/sign-up`, create an account, and
verify its primary email. The app returns to `/sign-up`; select **Complete
registration** to create the demo company if needed and a MongoDB `UserProfile`
with the `admin` role. The app creates an eligible registration receipt only
after verifying the account and primary email. No Clerk Organization is used.
After registration, open `/admin`.

### Runtime limits

Each MongoDB connection pool allows at most five application connections. The
Mongoose and native MongoDB connectors have separate per-process caches, so
multiple serverless instances can create additional pools.
Production-report photos are limited to 1 MiB each; the limit does not cap total
storage. OpenAI requests time out after 30 seconds per attempt, and material
research can make two attempts. Verify actual service limits and capacity in the
target deployment before relying on these settings.

### Vercel photo cleanup

The configured Vercel cron runs daily at 03:00 UTC. Set `CRON_SECRET` in Vercel;
the endpoint rejects requests without it. It checks up to 500 photos per run,
resumes the scan on later runs, and deletes up to 100 unreferenced photos at
least 72 hours old. A backlog can delay cleanup beyond three days. Failed offline
submissions retain their photo locally and can upload it again.

Existing report `photoUrl` links remain available, but new reports cannot add
them. Cleanup pauses while any report contains a `photoUrl`, because an external
link could indirectly reference a stored photo. Monitor function logs for that
condition and for job failures.

Before enabling cleanup, retire or restrict older deployments and other writers
that still accept new external photo URLs or do not use the photo cleanup lock.
This configuration does not schedule cleanup on Render.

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
