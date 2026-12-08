# crewcome MVP implementation

Branch: `feat/crewcome-mvp`.
Delivery: `ask-on-risk`; test runner: Vitest. Forecast: over 400 authored lines.

## Specs

- **S1 — Local foundation.** "The first implementation milestone must run the application locally before deployment." See [architecture](../../docs/architecture.md#local-development-first).
- **S2 — Identity and access.** "Enforce Clerk `auth()`, current Clerk organization membership and role, and applicable project assignment inside **every user-facing** Route Handler and Server Action (never rely solely on `proxy.ts`)." See [architecture](../../docs/architecture.md#role-hierarchy--surface-separation).
- **S3 — Attendance and labor.** "For every project, worker, and date: `sum(attendance.dailyHours[workDate].approvedHours) === sum(allocatedPackageHours) + unallocatedHours`." See [data models](../../docs/data-models.md#daily-hours-reconciliation).
- **S4 — Interfaces and demo.** "The public landing page also serves as a sales funnel and offers self-registration for the existing company." See [UI specification](../../docs/ui-spec.md) and [demo fixture](../../docs/synthetic-demo.md).
- **S5 — Quotes and AI.** "Agents propose structured drafts, advisory flags, and non-binding quotes only; they never auto-approve attendance, alter raw telemetry, mutate allocations, or place supplier orders." See [AI and suppliers](../../docs/ai-and-suppliers.md).
- **S6 — Implementation method.** "TDD: Observe **RED → GREEN → REFACTOR** for services, geo validators, allocation math, supplier adapters, and API handlers."

## Tasks

- **T1 · S1 · inline · done · `ce30259`:** Local Next.js foundation; build, lint, typecheck, and HTTP smoke test passed. Independent review corrections and Clerk dependency were checked. Risk: item 5 (new dependencies).
- **T2 · S2 · inline · partial · `8124b8d`, `baae320`, `d3220a2`:** Clerk SDK, proxy, membership and role guard, sign-in skeleton, and role-based entry are in place and tested with mocks. Registration, organization provisioning, project assignment enforcement, and live Clerk verification remain pending. No Clerk development instance is configured yet. Risk: item 2 (authentication and authorization).
- **T3 · S3, S6 · inline · partial · `ce30259`:** Pure reconciliation calculation and four passing tests exist. The initial RED was a missing module, not a failing business assertion; a behavior-level RED remains unproven. Attendance persistence, atomicity, authorization, and audit remain unimplemented.
- **T4 · S4 · inline · pending · no commit:** Public landing, role-specific interfaces, and reproducible demo seed.
- **T5 · S5, S6 · inline · pending · no commit:** Non-binding quotes, external purchase records, supplier adapters, and advisory AI workflows.

## Log

- **L1 — Original request:** "Ahora debemos comenzar a realizar la app partiendo del archivo AGENTS.md y seguir la secuencia que se indica."
- **L2 — Correction:** "El source of truth parte de AGENTS.md, ahí indica lo que hay que hacer y como. No estas siguiendo la metodología que debes usar."
- **L3 — 2026-12-08:** This document was created after source changes, not before them. Existing uncommitted work is preserved. No task is marked complete without the required evidence.
- **L4 — 2026-12-08:** User authorized creating `odd/tasks/crewcome-mvp.md`. A Clerk development instance is not yet available. npm packages were installed from the public registry with scripts disabled.
- **L5 — Verification observed:** `npm run build`, `npm run lint`, `npm run typecheck`, `npm test` (four tests), and the local HTTP smoke task passed. No live Clerk integration test has run.
- **L6 — 2026-12-08:** User requested that the next methodological step be stated and carried out. Created feature branch `feat/crewcome-mvp` without discarding existing work. The initial local foundation and partial T2/T3 work will be recorded together because their current scripts and dependencies are interdependent.
- **L7 — 2026-12-08:** Committed the verified local foundation and existing partial T2/T3 work as `ce30259`. Next: T2, implement Clerk integration and fail-closed authorization; live verification requires a development instance.
- **L8 — 2026-12-08:** User requested T2. Start with a tested server-side membership and role guard. Project assignment enforcement requires project data and remains pending; do not grant access based on a client-supplied project assignment.
- **L9 — 2026-12-08:** For the membership and role guard, `npm test` first failed nine authorization assertions against the unimplemented guard, then passed all 13 tests after implementation. `npm run build`, `npm run lint`, and `npm run typecheck` passed. Live Clerk and project assignment checks remain pending.
- **L10 — 2026-12-08:** Independent review found that Clerk middleware was missing. Added the proxy and tested its route matching: eight assertions first failed against an empty matcher; all 26 tests then passed. Build, lint, typecheck, and the public-page smoke test passed. The proxy does not replace per-handler authorization.
- **L11 — 2026-12-08:** Independent recheck found no remaining middleware blocker. This is a partial T2 delivery, not a working sign-up or a replacement for project-scoped checks. Live authentication cannot yet be verified without a development instance.
- **L12 — T2 work unit:** Committed the guard, proxy, tests, and architecture notes as `8124b8d`. After import cleanup, all 26 tests, build, lint, and typecheck passed. T2 remains partial.
- **L13 — User direction:** "Aun no, cuando termines todas las tareas creamos las variables de entorno para todos los servicios, necesito que el esqueleto este armado primero." Continue local implementation without connecting to external services; live integration checks remain pending until configuration is authorized.
- **L14 — T2 sign-in skeleton:** Added the Clerk sign-in route and an explicit registration-unavailable page until safe provisioning exists. The sign-in assertion first failed against the placeholder and then passed. Independent review identified Clerk's default OAuth transfer to sign-up; a regression assertion failed before disabling that transfer and passed afterward. All 28 tests, build, lint, typecheck, and the public-page smoke test passed; a subsequent build recovered from a Turbopack cache error. Live Clerk behavior and instance registration settings remain unverified.
- **L15 — T2 sign-in work unit:** Independent recheck found no remaining blocker in the OAuth transfer fix. Committed the sign-in skeleton as `baae320`. Continue with local role-based entry and safe registration provisioning; service configuration and live tests are deferred.
- **L16 — T2 role entry:** Added `/access` and role-guarded workspace placeholders without project data. Ten role-routing and authorization cases failed against placeholders before implementation; all 38 tests, build, lint, typecheck, and the public-page smoke test passed afterward. Independent review found no blocker. Live Clerk, project assignment, and HTTP-level cache and host checks remain pending.
- **L17 — T2 role entry work unit:** Committed the reviewed role-based entry as `d3220a2`. Next, implement project-scoped authorization using server-owned assignment data.
- **L18 — T2 project authorization:** Added a guard against a server-owned repository interface. Nine assignment and failure tests failed against the unavailable stub and passed after implementation; all 47 tests, build, lint, and typecheck passed. Database repository implementation, handler integration, and independent review remain pending; this does not yet enforce assignments in the app.
- **L19 — T2 review corrections:** Independent review found no assignment-logic blocker but identified missing-record, cross-company admin, real-membership composition, and malformed Clerk response gaps. Added focused tests and made malformed membership responses fail explicitly as unavailable; tests first exposed a raw TypeError and a null entry misclassified as missing membership. All 54 tests, build, lint, and typecheck pass. A targeted recheck found no remaining issue.
