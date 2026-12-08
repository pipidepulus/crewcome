# crewcome MVP implementation

Branch: `feat/crewcome-mvp` (existing uncommitted work preserved).
Delivery: `ask-on-risk`; test runner: Vitest. Forecast: over 400 authored lines.

## Specs

- **S1 — Local foundation.** "The first implementation milestone must run the application locally before deployment." See [architecture](../../docs/architecture.md#local-development-first).
- **S2 — Identity and access.** "Enforce Clerk `auth()`, current Clerk organization membership and role, and applicable project assignment inside **every user-facing** Route Handler and Server Action (never rely solely on `proxy.ts`)." See [architecture](../../docs/architecture.md#role-hierarchy--surface-separation).
- **S3 — Attendance and labor.** "For every project, worker, and date: `sum(attendance.dailyHours[workDate].approvedHours) === sum(allocatedPackageHours) + unallocatedHours`." See [data models](../../docs/data-models.md#daily-hours-reconciliation).
- **S4 — Interfaces and demo.** "The public landing page also serves as a sales funnel and offers self-registration for the existing company." See [UI specification](../../docs/ui-spec.md) and [demo fixture](../../docs/synthetic-demo.md).
- **S5 — Quotes and AI.** "Agents propose structured drafts, advisory flags, and non-binding quotes only; they never auto-approve attendance, alter raw telemetry, mutate allocations, or place supplier orders." See [AI and suppliers](../../docs/ai-and-suppliers.md).
- **S6 — Implementation method.** "TDD: Observe **RED → GREEN → REFACTOR** for services, geo validators, allocation math, supplier adapters, and API handlers."

## Tasks

- **T1 · S1 · inline · partial · uncommitted:** Local Next.js foundation exists; build, lint, typecheck, and HTTP smoke test passed. Independent review corrections and Clerk dependency were checked. Commit with related documentation.
- **T2 · S2 · inline · partial · uncommitted:** Clerk SDK installed; registration, organization membership, authorization and live integration remain unimplemented. No Clerk development instance is available yet.
- **T3 · S3, S6 · inline · partial · uncommitted:** Pure reconciliation calculation and four passing tests exist. The initial RED was a missing module, not a failing business assertion; a behavior-level RED remains unproven. Attendance persistence, atomicity, authorization, and audit remain unimplemented.
- **T4 · S4 · inline · pending · no commit:** Public landing, role-specific interfaces, and reproducible demo seed.
- **T5 · S5, S6 · inline · pending · no commit:** Non-binding quotes, external purchase records, supplier adapters, and advisory AI workflows.

## Log

- **L1 — Original request:** "Ahora debemos comenzar a realizar la app partiendo del archivo AGENTS.md y seguir la secuencia que se indica."
- **L2 — Correction:** "El source of truth parte de AGENTS.md, ahí indica lo que hay que hacer y como. No estas siguiendo la metodología que debes usar."
- **L3 — 2026-12-08:** This document was created after source changes, not before them. Existing uncommitted work is preserved. No task is marked complete without the required evidence.
- **L4 — 2026-12-08:** User authorized creating `odd/tasks/crewcome-mvp.md`. A Clerk development instance is not yet available. npm packages were installed from the public registry with scripts disabled.
- **L5 — Verification observed:** `npm run build`, `npm run lint`, `npm run typecheck`, `npm test` (four tests), and the local HTTP smoke task passed. No live Clerk integration test has run.
- **L6 — 2026-12-08:** User requested that the next methodological step be stated and carried out. Created feature branch `feat/crewcome-mvp` without discarding existing work. The initial local foundation and partial T2/T3 work will be recorded together because their current scripts and dependencies are interdependent.
