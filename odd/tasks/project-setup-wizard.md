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

Authorized deletion scope from the prior conversation: TestProject and its project-linked records only; retain user profiles and every other project. The exact Atlas database is not present in the URI path or connection code, so do not connect or delete until the target database is identified and the user explicitly authorizes which credential/session to use.

Acceptance:
- Delete only the confirmed TestProject and its project-linked records after the exact database is established.
- Check: inspect the target and linked records before deletion, then verify the project is absent and unrelated profiles/projects remain.

## Tasks
- T1 — S1-S2; implement the guided project wizard and safe site-geometry editing inline; status: done; risk: item 1 (project perimeter/sub-zones are persisted settings); checks: focused 26/26, full suite 525 passed/7 skipped, typecheck, targeted ESLint, independent S1 recheck; commit: `5c545d0837ec7f923a8c3155860ecb171272abf5`.
- T2 — S3; delete TestProject from the explicitly authorized Atlas database; route: inline; status: blocked (database name is not identifiable from code/config, and no remote credential/session has been authorized); risk: item 1 (irreversible project data deletion); commit: not started.

## Log
- L1 — User request: "Entonces borra el proyecto Testproject y arrancamos de cero. Implementa el wizard."
- L2 — Current Settings passes the saved geofence to the editor, but the editor starts at a fixed U.S. camera and adds points on every map click. The project form sends existing sub-zones unchanged, and WorkPackageManager is rendered separately. Existing APIs accept sub-zones; PATCH requires `expectedUpdatedAt`.
- L3 — The local MongoDB URI identifies an Atlas host but has no database path; the connection code does not set `dbName`. No Atlas connection or deletion occurred.
- L4 — Independent verification found that saving project settings navigated to `?step=packages` without updating the preserved client-side `activeStep`. Added `advanceProjectSetupToWorkPackages` to update local state before navigation; its regression test failed before the fix and passed afterward.
- L5 — Added an off-center saved-perimeter bounds test. Focused tests passed (26/26); full suite passed (525, 7 skipped); typecheck and targeted ESLint passed. The independent S1 scratch probe passed and confirmed step-update ordering and URL encoding. No database connection or deletion occurred.
- L6 — T1 completed in commit `5c545d0837ec7f923a8c3155860ecb171272abf5`. T2 remains blocked pending the exact Atlas database name and explicit authorization for the credential/session to use.
