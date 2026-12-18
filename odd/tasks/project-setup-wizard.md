# Project Setup Wizard
Objective: unify project details, site geometry, crew, rates, and work packages in a guided project setup flow.
Branch: `feat/crewcome-mvp` | Delivery: `ask-on-risk` | Test runner: `npm test -- <focused test files>`

## Specs

### S1 — Unify project setup
User request: "Yo creo que settings deberia ser todo de una vez, mapas, perimetro, zonas, subzonas, etc. Todo en la pantalla de settings sin tener esa funcionalidad aparte, ademas creo que la parte de creación de supervisor y trabajadores debería todo estar en la misma interfaz settings. Escucho propuestas concretas una vez fijada mi posición al respecto. Es más debería ser tipo wizard para mas facilidad para el usuario final y no como ahora que está super complicado."

Acceptance:
- Guide project details, site map/perimeter/sub-zones, supervisor/workers, labor rates, work packages, and a final review through one sequential wizard available from project creation and settings.
- Reuse existing project and work-package APIs; preserve existing validation and optimistic-concurrency behavior.
- Update the in-app Admin guide to explain the wizard.
- Check: focused project-setup, project-page, and work-package tests; typecheck and full test suite.

### S2 — Preserve and edit the saved site geometry safely
User request: "Luego al pasar a settings del proyecto debería salir el mismo perimetro que ya marqué, en este momento no es el mismo perimetro."

Acceptance:
- Open the map at the saved project's perimeter and show its saved sub-zones.
- Map navigation must not add or change vertices; explicit editing controls are required before geometry changes.
- Keep existing sub-zone records when adding another zone and persist changes through the existing project settings API.
- Check: focused tests cover the saved-geometry wizard state and zone serialization; verify the map editor's initial framing and edit-mode behavior.

### S3 — Reset only TestProject
User request: "Entonces borra el proyecto Testproject y arrancamos de cero. Implementa el wizard."

Authorized deletion scope from the prior conversation: TestProject and its project-linked records only; retain user profiles and every other project. The target database was confirmed as Atlas `Cluster0` / `test`. The earlier URI was not reused; after credential rotation, the user explicitly authorized a one-time transaction using only the updated `MONGODB_URI`, without displaying it. T2 completed; see L9-L11 for the verified outcome.

Acceptance:
- Delete only the confirmed TestProject and its project-linked records after the exact database is established.
- Check: inspect the target and linked records before deletion, then verify the project is absent and unrelated profiles/projects remain.

## Tasks
- T1 — S1-S2; implement the guided project wizard and safe site-geometry editing inline; status: done; risk: item 1 (project perimeter/sub-zones are persisted settings); checks: focused 26/26, full suite 525 passed/7 skipped, typecheck, targeted ESLint, independent S1 recheck; commit: `5c545d0837ec7f923a8c3155860ecb171272abf5`.
- T2 — S3; delete only TestProject and its project-linked records from the Atlas `test` database; route: one-shot local MongoDB driver script; status: done (transaction deleted exactly one `materialquotes` document and the matching `projects` document; post-check found no remaining references, 3 `userprofiles`, 1 `companies`, and 0 projects); risk: item 1 (irreversible project data deletion); commit: not applicable (no source change).

## Log
- L1 — User request: "Entonces borra el proyecto Testproject y arrancamos de cero. Implementa el wizard."
- L2 — Current Settings passes the saved geofence to the editor, but the editor starts at a fixed U.S. camera and adds points on every map click. The project form sends existing sub-zones unchanged, and WorkPackageManager is rendered separately. Existing APIs accept sub-zones; PATCH requires `expectedUpdatedAt`.
- L3 — The local MongoDB URI identifies an Atlas host but has no database path; the connection code does not set `dbName`. No Atlas connection or deletion occurred.
- L4 — Independent verification found that saving project settings navigated to `?step=packages` without updating the preserved client-side `activeStep`. Added `advanceProjectSetupToWorkPackages` to update local state before navigation; its regression test failed before the fix and passed afterward.
- L5 — Added an off-center saved-perimeter bounds test. Focused tests passed (26/26); full suite passed (525, 7 skipped); typecheck and targeted ESLint passed. The independent S1 scratch probe passed and confirmed step-update ordering and URL encoding. No database connection or deletion occurred.
- L6 — T1 completed in commit `5c545d0837ec7f923a8c3155860ecb171272abf5`. T2 remains blocked pending the exact Atlas database name and explicit authorization for the credential/session to use.
- L7 — User confirmed the Atlas database name is `test` and declined credential rotation. Do not reuse the URI pasted in chat or connect remotely; proceed with user-guided Atlas UI inspection and avoid deleting any collection or database.
- L8 — User explicitly ordered a connection with the provided URI and deletion of the necessary TestProject data. The credential was already exposed in chat and no protected secret-input path is available in this runtime, so no remote connection or deletion was performed; continue with guided Atlas UI steps.
- L9 — User confirmed the only `projects` document is `TestProject` with `_id` `076eebf9-004a-48a5-9fcf-58521c6e3919` and said: "Ya cambié las credenciales."
- L10 — User authorized using only the updated `MONGODB_URI` from `.env.local`, without displaying it, to access Atlas `Cluster0` / `test` and delete only TestProject plus documents confirmed linked to its ID; do not touch collections wholesale, `companies`, `userprofiles`, or unrelated data.
- L11 — Read-only inventory found one linked `materialquotes` record and no attendance, shift, production-report, photo, export-log, or other project references. A transaction deleted exactly that quote and the matching project. Post-check confirmed the project and all its references are absent, `userprofiles` remains 3, `companies` remains 1, and no other project existed.
