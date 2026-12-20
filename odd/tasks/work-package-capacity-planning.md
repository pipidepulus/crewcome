# Work Package Capacity Planning and Project Archiving
Objective: split work-package setup into scope and crew scheduling, and archive projects without deleting operational data.
Branch: `feat/crewcome-mvp` | Delivery: `ask-on-risk` | Test runner: `npm test -- <focused test files>` | Forecast: over 400 authored changed lines.

## Specs

### S1 — Define and schedule work-package capacity
User request: "Te compro tu propuesta, pero vamos a debatir esa funcionalidad. Yo diría que el wizard debe definir el workpages en dos pasos, ahorita está en un solo paso que es el 4, entonces en el nuevo wizard diriamos que hay que buscar la forma de validar los trabajos disponibles contra el trabajo que hay que hacer. Cruzando las variables necesarias para no hacer algo que sea ilogico en cuanto a trabajadores disponibles contra horas requeridas y fechas. Que propones?"

Acceptance:
- Keep the existing project-details, site-map/zones, and crew/rates steps. Split the current work-packages step into work definition and crew/calendar planning; retain a final review after both.
- Define each package's name, sub-zone, unit, quantity, primary worker type, and total target labor-hours. `targetHours` means total person-hours, not elapsed duration.
- Schedule assigned project workers against packages by date and planned hours. Use a project-configurable daily hours limit with an 8-hour initial default.
- Validate that each package's scheduled hours cover its target, workers match the package's primary worker type and project assignment, and each worker's total planned hours across overlapping packages does not exceed the daily limit.
- Show actionable capacity conflicts and prevent completing the setup while required work remains unscheduled or over capacity.
- Preserve existing package data and actual attendance/allocation records. Do not infer that a quantity-to-hours estimate is unrealistic without an approved productivity standard or comparable history.
- Keep date and schedule semantics explicit; do not silently reinterpret legacy `activityWindow` values as scheduled worker assignments.
- Checks: RED-GREEN tests for capacity calculations and invalid schedules, focused work-package and setup-wizard tests, typecheck, and full test suite.

### S2 — Archive and restore projects without deleting data
User request: "Yo lo apruebo para implementar, lo mejor es borrar este proyecto actual y hacemos uno nuevo. Me acabo de dar cuenta que no hay un botón para borrar el proyecto. Toma en cuenta eso para esta implementación que vamos a ejecutar."

Accepted selections: `archive_only`; `block_field`; `previous`; `admin_choice`.

Acceptance:
- Provide an Admin archive action and a restore action. Archiving changes project status; it never hard-deletes the project or linked records.
- When archiving, retain the project's previous non-archived status; restoring returns it to that status.
- For an already-archived project without a saved previous status, require an Admin to choose `planning`, `active`, or `completed` when restoring.
- Keep archived projects discoverable in the Admin portfolio's Archived filter, separate from active project navigation, with a way to restore them.
- Preserve historical data for Admin review. Block supervisor and worker access to archived projects, including field activity and API operations.
- Preserve raw attendance/punch and GPS records and all other project-linked data.
- Do not archive, delete, or otherwise mutate the currently deployed `Project_N_1` during implementation.
- Checks: authorization tests cover Admin access and denial of archived project access for supervisors/workers; archive/restore route tests confirm status changes and record preservation; focused Admin navigation tests, typecheck, and full test suite.

## Tasks

- T1 — S1; route: inline; status: complete; risk: items 3 and 4 (new persisted schedule contract and cross-package worker-capacity concurrency); original focused tests pass (30/30), including the 8.001-hour regression case; new capacity/UI/API tests pass (14/14); typecheck and full suite pass (92 files, 4 skipped; 583 tests, 12 skipped); local MongoDB 8.0 `rs0` contention test passes (1 file, 1 test); schedule editor rejects over-capacity additions before they enter the draft and caps individual input at the project limit; targeted ESLint reports a pre-existing unescaped apostrophe in the component copy; commits: `690d3fb`, `1dfd0cf`.
- T2 — S2; route: inline; status: complete; risk: item 2 (role-based access to archived projects); focused tests pass (53/53), independent authorization probe passes (5 current cases; the two archived-field denial cases fail on baseline as expected), typecheck passes, and isolated full suite passes (92 files passed, 4 skipped; 582 tests passed, 12 skipped); commit: `7308985`.

## Log

- L1 — User request: "Te compro tu propuesta, pero vamos a debatir esa funcionalidad. Yo diría que el wizard debe definir el workpages en dos pasos, ahorita está en un solo paso que es el 4, entonces en el nuevo wizard diriamos que hay que buscar la forma de validar los trabajos disponibles contra el trabajo que hay que hacer. Cruzando las variables necesarias para no hacer algo que sea ilogico en cuanto a trabajadores disponibles contra horas requeridas y fechas. Que propones?"
- L2 — User approved implementation: "Yo lo apruebo para implementar, lo mejor es borrar este proyecto actual y hacemos uno nuevo. Me acabo de dar cuenta que no hay un botón para borrar el proyecto. Toma en cuenta eso para esta implementación que vamos a ejecutar."
- L3 — User selected `archive_only`; permanent deletion is out of scope.
- L4 — User selected `block_field`; archived projects must not be accessible to supervisors or workers.
- L5 — Verified current state: `WorkPackage` stores target hours, one primary worker type, and an activity window; validation does not compare hours with worker capacity. `activityWindow` is documented as reference-only. Project status already includes `archived`, the Admin portfolio already has an Archived filter, and project access authorization currently does not check archived status.
- L6 — The current deployed `Project_N_1` is not authorized for remote mutation in this implementation. Any future remote archive action requires separate explicit authorization for the target environment and access method.
- L7 — T1 started inline. The installed Next.js 16 Route Handler and Server/Client Component guides were reviewed; a read-only map confirmed the existing package API/editor and wizard patterns, and the initial worktree state includes a pre-existing `next-env.d.ts` change that must be preserved.
- L8 — T1 added explicit daily worker schedules, project capacity limits, cross-package validation, schedule-step UI, and related docs/manual updates. Focused validation passed 8 files/42 tests and `npm run typecheck`; the new local-only Mongo contention integration test was skipped because no local replica-set URI is configured and `mongod`/`mongosh` are unavailable.
- L9 — Independent review found that hundredth-hour rounding could hide fractional overages and package-hour gaps. Regression tests reproduced the issue before the fix; calculations now retain accepted precision with a floating-point tolerance, the UI displays fractional issue values, and the targeted regression recheck passed 4 tests. The independent review's live MongoDB contention proof remains unavailable.
- L10 — T1 is partial pending local replica-set contention verification. T2 started inline; no remote or deployed project data has been changed.
- L11 — User selected `previous`: archiving must retain the project's prior non-archived status and restore it.
- L12 — User selected `admin_choice`: an already-archived project without saved prior status requires an Admin to select `planning`, `active`, or `completed` during restoration.
- L13 — T2's independent isolated authorization probe passed all five current-project cases: active supervisor and worker access, Admin access to archived history, and supervisor/worker denial for archived projects. The same two archived-field denial cases failed on baseline as expected. The verifier's typecheck passed; this probe did not cover archive/restore route behavior or navigation.
- L14 — Rechecked the reported sub-cent capacity bypass: current validation flags a worker scheduled for 8.001 hours against an 8-hour cap. Added an exact regression case; the focused T1 suite passed 30 tests, the focused T2 suite passed 53 tests, and typecheck passed. T1 remains partial because MongoDB replica-set contention could not be exercised locally.
- L15 — T2 work-unit commit `7308985` contains the Admin archive/restore flow, archived-project access denial, tests, and docs. Its isolated full suite passed (92 files, 4 skipped; 582 tests, 12 skipped) and typecheck passed. No remote operation was performed. T1 remains partial solely because the live MongoDB replica-set concurrency test is unavailable in this environment.
- L16 — 2026-12-20 — T1 local MongoDB contention proof: Started a disposable MongoDB 8.0 container from the cached image with `--pull=never`, bound only to `127.0.0.1:27027`, and initialized a single-node `rs0` replica set. `CREWCOME_WORK_PACKAGE_TX_TEST_MONGO_URI='mongodb://127.0.0.1:27027/?replicaSet=rs0' npm test -- tests/admin-work-package-schedule-concurrency.integration.test.ts` passed (1 file, 1 test); concurrent saves produced exactly one accepted response and one conflict, with one persisted assignment and schedule revision 1. Confirmed the dedicated test database was dropped and stopped the temporary container. No production code changes, `.env.local`, remote services, commit, or push were used; T1 is complete.
- L17 — 2026-12-20 — User report (verbatim): "Parece que no funcionó. Fijate que le asigné 16 horas al mismo trabajador 16 horas el mismo día. Intenté hacer el review setup y si indica que faltan horas por asignar. Hay que resolver que un mismo trabajador no puede tener más de 8 horas en un día." The plan validator displays the 16-hour daily overage and the server and Review gate reject an invalid plan, but the per-package Add interaction still accepts an over-capacity draft. Reopen T1 to reject a candidate assignment before it enters the draft, reusing the shared daily-capacity validator and covering 8+8 hours for one worker/date.
- L18 — 2026-12-20 — Added schedule-addition preflight using the shared daily-capacity validator; the editor now rejects a candidate that would exceed the worker's same-day limit and sets the individual input maximum to the project limit. Observed RED: the new 8+8 regression reported the missing preflight, and the editor rendered `max="24"` instead of `max="8"`; GREEN: `npm test -- tests/work-package-capacity.test.ts tests/work-package-schedule-manager.test.tsx tests/admin-work-package-schedule-route.test.ts` passed (3 files, 14 tests), `npm run typecheck` passed, and `npm test` passed (92 files, 4 skipped; 583 tests, 12 skipped). The full-suite local Mongo integration tests remain skipped without their URI; the separate T1 `rs0` proof is recorded in L16. Targeted ESLint failed only on the pre-existing unescaped apostrophe in the component's `package's` copy; left unrelated copy unchanged. No server/API behavior or project data changed; the correction remains uncommitted.
- L19 — 2026-12-20 — Committed the T1 schedule-editor correction in `1dfd0cf` (`fix(work-packages): block over-capacity schedule drafts`). Focused tests, typecheck, and full-suite evidence remain recorded in L18.
