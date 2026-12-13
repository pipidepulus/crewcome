# AGENTS.md

## Project Overview

**crewcome** is a single-company construction operations platform combining a **Desktop Web CRM** (Office Admins) and a **Mobile-First PWA** (single-jobsite Supervisors and Field Workers).

- **Not** payroll software, **not** a multi-company SaaS, and **not** a purchasing/warehouse inventory system. Admins may record purchases completed outside the app.
- The public landing page also serves as a sales funnel and offers self-registration for the existing company.
- Anyone who self-registers automatically receives an `admin` role in the single organization and can access all company projects and administrative data.
- Includes a pre-seeded active demo project (**40,000 SF Distribution Warehouse**) with an interactive map so users can inspect live reports alongside creating real projects.
- Images in `assets/` are samples and examples only; they do not define the application's user interfaces.

---

## Confirmed Tech Stack

| Layer | Technology |
|---|---|
| Web & PWA | Next.js 16 (App Router, `proxy.ts`), React 19, TypeScript (strict) |
| Hosting | Render (standard Node.js, Mongoose singleton pooling) |
| Auth & RBAC | Clerk (`@clerk/nextjs`; identity only, roles stored in MongoDB `UserProfile`: `admin`, `supervisor`, `worker`) |
| Database & Spatial | MongoDB Atlas (Mongoose, GeoJSON fields, ACID transactions; no `2dsphere` indexes are currently defined) |
| Maps & Geofencing | MapLibre GL JS + OpenFreeMap + GeoJSON + Turf.js |
| AI & Models | OpenAI Responses API directly (`OPENAI_API_KEY`; `AI_MODEL`, default `gpt-6-luna`) |
| US Material Price Research (Admin only) | SerpAPI Home Depot, Zinc, Cintra Supply, and SSG MFG |
| UI & Charts | Tailwind CSS, shadcn/ui, TanStack Table, Recharts |
| Testing & Evals | Vitest, Playwright, Promptfoo |

---

## Documentation Index (Read Proportionately During ODD Explore)

| File | Contents |
|---|---|
| `docs/architecture.md`, `docs/architecture.mmd`, `docs/archetecture1.mmd`, `docs/architecture2.mmd`, `docs/architecture3.mmd` | System Mermaid diagrams, Render/Clerk/MongoDB setup, strict 3-role hierarchy, mobile PWA field behavior |
| `docs/data-models.md` | TypeScript/Mongoose + Zod schemas (`Project`, `WorkPackage`, daily `AttendanceRecord`, `ProductionReport`, `MaterialQuote`, etc.) |
| `docs/entity-relationships.md`, `docs/entity-relationships.mmd` | Logical entity relationships and embedded data; standalone Mermaid diagram |
| `docs/ui-spec.md` | Route-by-route UI definitions for Desktop Admin CRM (`/admin`), Supervisor (`/supervisor`), Worker PWA (`/field`), and In-App Manual (`/manual`) |
| `docs/ai-and-suppliers.md` | Code-first Responses API agents, `gpt-6-luna` configuration, and USA-only material pricing connectors |
| `docs/synthetic-demo.md` | 40,000 SF Warehouse seed specification: GeoJSON map polygons, sample GPS pins, hourly rates, daily actuals, and cost totals |

---

## Non-Negotiable Domain & Security Invariants

1. **Strict Role Separation**:
   - `admin` (Office Desktop `/admin`): Multi-project management, map geofence drawing, assigning **exactly one `supervisorId` per project**, assigning workers, setting USD labor rates, approving and allocating the supervisor's own hours, cross-project reporting/exports, and **US material quoting**.
   - `supervisor` (Field `/supervisor`): Scoped strictly to assigned project(s) (`project.supervisorId === currentUserProfile._id`). **Field-only duties**: record own punches, approve/adjust worker daily attendance, allocate worker daily labor hours, validate production & GPS flags. Attendance punch capture and immutable interval-punch persistence are not implemented yet; the current workspace supports worker daily-record review and allocation and excludes the supervisor's own attendance. When self-punch capture is implemented, an admin must review and allocate the supervisor's hours. The supervisor cannot approve or allocate their own hours. Zero admin, zero rate editing, zero material quoting.
   - `worker` (Mobile PWA `/field`): Assigned project only; submits attendance punches and production reports.
2. **Authorization**: Enforce Clerk `auth()`, current user role from MongoDB `UserProfile`, and applicable project assignment inside **every user-facing** Route Handler and Server Action (never rely solely on `proxy.ts`). Clerk is the source of truth for identity; MongoDB `UserProfile` is the source of truth for role. Query both directly. Deny access and surface an error if the current session or role cannot be verified.
3. **Geolocation & Audit**:
   - On-demand GPS capture on submit only (no continuous background tracking).
   - Never delete or overwrite raw worker punches or raw GPS telemetry (`lat`, `lng`, `accuracyMeters`, `deviceCapturedAt`). Immutable punch capture and persistence are pending; the current daily attendance records do not yet contain raw interval-punch objects.
   - Do not hard-block low-accuracy (`> 50m`) or outside-perimeter submissions; flag each applicable condition for review, including when both occur. The assigned supervisor reviews worker submissions; an admin reviews the supervisor's own attendance. Geofence presence is complementary evidence, not proof of work completed.
4. **Reconciliation & Units**:
   - For each current daily attendance record: `approvedHours === sum(allocatedPackageHours[].durationMs) + unallocatedHours`, using exact integer milliseconds. There is one record per project, worker, and work date; raw interval splitting at local midnight is not yet implemented.
   - Unallocated hours count toward total labor cost (USD), **not** toward work-package productivity.
   - Never combine unlike package units (`CY`, `SF`, `ST`, `LF`, `EA`) into an unweighted overall progress percentage.
5. **Material Price-Research Boundary**:
   - **Do not** store a supplier material price catalog in MongoDB; persist only project-scoped `MaterialQuote` price-research snapshots with provider-sourced USD prices and `isNonBinding: true`.
   - SerpAPI Home Depot and Zinc searches are read-only. SerpAPI uses the server-side `SERPAPI_API_KEY`; Zinc, Cintra, and SSG MCP adapters require no API key. SSG estimates require a complete custom-part specification. Cintra RFQs require a separate, explicit admin confirmation and user-provided contact details. Never expose quote-acceptance, purchasing, or order tools. Keep `omnicost_mcp` only to read historical snapshots; never query Omnicost.
6. **Human-in-the-Loop AI**: The AI may summarize provider results, but it cannot create, calculate, or change prices. Agents never auto-approve attendance, alter raw telemetry, mutate allocations, or place supplier orders.

---

## Coding Rules

- **English only** for all code, identifiers, comments, UI strings, in-app manual copy, logs, and error messages.
- **Conventional Commits** (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`). No `Co-Authored-By` AI attribution.
- **TDD**: Observe **RED → GREEN → REFACTOR** for services, geo validators, allocation math, supplier adapters, and API handlers.
- Close every completed implementation report with an explicit `Risk:` line (`Risk: <item> (<reason>)` or `Risk: none`).

---

## Workflow (Organic Driven Development - ODD)

1. **Authorize** — Confirm explicit change intent before editing files.
2. **Explore** — Read relevant `docs/*.md` and source files proportionately.
3. **Resolve uncertainty** — Ask at most one focused question if a real product/security decision is open.
4. **Classify** — Small changes execute inline; substantial features create `odd/tasks/<feature-name>.md` (scope, checklist, acceptance criteria, evidence) first.
5. **Implement** — Build in reviewable slices (~400 LOC) with tests and docs in sync.
6. **Close** — Report verified test/eval outcomes, residual `Risk:`, and next steps.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
