# Admin, Field Crew, and Jobsite Location
Objective: Separate Admin and field access, add email-based crew pre-registration, and locate project jobsites on the map.
Branch: `feat/crewcome-mvp` | Delivery: `ask-on-risk` | Runner: `npm test`, `npm run typecheck`, `npm run build`.
Forecast: the completed implementation spans four local commits and approximately 4,454 authored changed lines, including tests. The original estimate undercounted the integrated role, crew, and project-builder work; the 400-line figure is a review heuristic, and no publishing was requested. Keep the pre-existing `next-env.d.ts` change out of feature staging.

## Specs

- **S1 — Role separation and identity.** The user requires: “Único usuario de la app web de gestión (`/admin/**`): únicamente el `admin`”; supervisors and workers who enter `/admin/**` go to `/field`. `/field/**` serves both supervisor and worker experiences, with role-specific capabilities; admins are routed to `/admin`. The Admin and field headers show the signed-in user's name or email, the role, worker trade when applicable, and a visible `Log out` action.
- **S2 — Crew profiles and management.** Add Admin-only company crew list/create/update/deactivate endpoints and `/admin/crew`, linked in the Workspace sidebar. Create supervisor profiles with name/email; create worker profiles with name/email and a required trade from the existing `WORKER_TYPES` catalog. Keep pre-login profiles assignable to projects, normalize and uniquely constrain email per company, show `Pending PWA login` or `Active`, and provide quick-add from `Project crew` without discarding the project form state.
- **S3 — Verified-email registration and routing.** Link a pending supervisor/worker profile only after Clerk verifies the matching primary email; preserve the profile's role and worker type. Grant `admin` to the first verified user only when the company has no admin. Deny an unregistered email once an admin exists with a clear message. Preserve existing registration-receipt safeguards. Route linked or newly linked supervisors and workers to `/field`; route admins to `/admin`.
- **S4 — Address and geocoding.** Add optional `Project.address`; add an Admin-protected `/api/admin/geocode?q=...` using the requested Nominatim `search?format=jsonv2&countrycodes=us&limit=5&q=...` endpoint, an identifying User-Agent, and a 5-second timeout. The locate action combines any entered address, ZIP, and state, flies the map to a result at approximately zoom 17, and marks the reference location without changing the editable geofence. No-result/network errors remain visible but do not prevent manual map use. Display OpenStreetMap attribution and cache responses while enforcing the public service's app-wide 1-request/second limit for interactive lookups.
- **S5 — Preservation and validation.** Preserve `/demo`, `/manual`, existing Admin registration behavior, and Vercel/Render compatibility. Add focused Vitest coverage for role routing, registration/linking and denial, crew CRUD, project crew/address creation, geocoding success/no-result/error/RBAC, and visible identity/logout. Run `npm test`, `npm run typecheck`, and `npm run build`.

## Tasks

- **T1 · S1,S3 · inline · partial · commits `655ce7e`, `5ab6b98`:** Extend profile/registration resolution for verified-email linking, first-admin bootstrap, inactive profiles, and role-based entry routing. Focused tests pass (9 files, 84 tests, plus a 1-test sign-in case); live MongoDB race proof is unavailable because no local MongoDB server is installed. Risk: items 1, 2, and 3 (profile persistence, authorization, registration contracts).
- **T2 · S2 · inline · in_progress · commits `034de47`, `486d1a9`:** Add Admin-only crew APIs, crew management UI/sidebar entry, trade validation, assignment safeguards, and project-form quick add. Depends on T1. Independent review findings on assigned/inactive crew, legacy profile serialization, and a stale model fixture were corrected; focused project tests pass (6 files, 30 tests) and the full suite passes. Final independent verification remains pending. Risk: items 2 and 3 (Admin authorization and shared profile/project assignment contracts).
- **T3 · S1 · inline · in_progress · commit `034de47`:** Add visible identity/logout in the Admin header and role-specific Supervisor/Worker field experiences while preserving existing `/supervisor` entry points. Admin identity uses the authenticated profile and appears beside the project selector; both field roles show their identity, role, trade when applicable, and logout. Focused tests pass (8 files, 34 tests); final independent verification remains pending. Depends on T1. Risk: items 2 and 3 (role authorization and route behavior).
- **T4 · S4,S5 · inline · in_progress · commit `486d1a9`:** Add optional project address, protected/cached/rate-limited Nominatim lookup, map locate marker, attribution, and directly related docs/tests. Use MongoDB-backed cache and a shared atomic request gate for Vercel/Render instances. Mocked route/service tests pass; live Nominatim and deployed multi-instance behavior were not exercised. Final independent verification remains pending. Risk: items 2 and 5 (protected external-service route and deployment-compatible shared cache/rate limit).

## Log

### L1 — User request (verbatim)
Haz esto:
IMPORTANTE — Instrucciones operativas:
- NO uses el flujo RDD ni ODD de issues.
- NO busques rama `main`, NO ejecutes `git fetch` ni crees `git worktree`.
- Trabaja directo en `feat/crewcome-mvp`. NO rompas `/demo`, `/manual`, ni la compatibilidad con Vercel/Render.

Objetivos integrados a implementar:
A) **Separación estricta de superficies (Admin vs PWA de Supervisor vs PWA de Worker) + Identificación y Logout visibles.**
B) **Gestión de Crew en `/admin` (Supervisor y Workers con Profesión/Trade del catálogo de tarifas) + acceso PWA por correo.**
C) **Campo de Dirección + centrado automático del mapa en `/admin/projects/new` para definir la geocerca.**

Reglas funcionales y de roles:
1. **Único usuario de la app web de gestión (`/admin/**`):** únicamente el **`admin`**. Si un `supervisor` o `worker` autenticado intenta acceder a `/admin/**`, debe ser redirigido a `/field` (nunca ver `/admin`).
2. **PWA (`/field/**`):** es el espacio exclusivo de campo para **`supervisor`** y **`worker`**, diferenciando claramente dentro de `/field` las capacidades/vista de **Supervisor** y las de **Worker** según su rol (revisa cómo está estructurado `src/app/field/**` y respeta las diferencias entre ambos roles; si un `admin` no debe operar allí como trabajador, respeta el acceso según el diseño actual de `/field` o asegúrate de que `supervisor` y `worker` reciban cada uno su vista PWA correspondiente).
3. **Al registrar equipo desde `/admin`:**
   - **Supervisor:** Nombre, Email, Rol = `supervisor`.
   - **Worker:** Nombre, Email, Rol = `worker` **y Profesión/Trade obligatorio**, usando **exactamente el mismo catálogo de oficios/trades** de `Direct hourly rates (USD/LH)` (`General Laborer`, `Heavy Equipment Operator`, `Concrete Finisher`, `Ironworker Steel Erector`, `Roofer`, `Exterior Panel Installer`, `Fire Sprinkler Fitter`, `Loading Dock Installer`, `Electrical Lighting Installer` — reutiliza la constante/enum compartida existente en `src/`).

Haz exactamente esto:

### 1. Inspecciona primero los archivos reales en `src/`
- Revisa `UserProfile`, `Project`, el catálogo compartido de trades de `Direct hourly rates`.
- Revisa `src/app/api/register/route.ts`, `src/services/registration-provisioning.ts`, `src/lib/registration-repository.ts`.
- Revisa el shell/layout de `/admin` (`src/app/admin/**`, sidebar y header superior), `/admin/projects/new/**`, `src/app/api/admin/projects/**` y `src/app/field/**`.

### 2. Identificación del usuario conectado y botón de Logout en `/admin` y `/field`
- En el header superior de `/admin` (en la zona superior derecha, junto al selector de `Project`, sin quedar tapado en la esquina inferior izquierda):
  - Muestra claramente el usuario conectado (**nombre o correo** + badge del rol **`Admin`**).
  - Agrega un **botón visible de `Log out` / `Sign out`** (y/o `<UserButton />` junto a botón explícito `Log out` usando `useClerk().signOut()` / `<SignOutButton />`) que cierre la sesión y redirija a `/` o `/sign-in`.
- En el header de la PWA `/field`:
  - Muestra también la identificación del usuario conectado (**nombre/correo**, rol **`Supervisor`** o **`Worker`**, y su **profesión/trade** si es worker) + un **botón visible de `Log out`**.

### 3. Gestión de Crew (`Supervisor` y `Worker` con profesión) en `/admin`
- Actualiza `UserProfile` para incluir `trade` (obligatorio cuando `role === "worker"`, validado contra el catálogo compartido) y permitir perfiles pre-registrados por email antes de que la persona entre a Clerk (`clerkUserId` opcional/pendiente hasta su primer login verificado).
- Crea los endpoints bajo `/api/admin/crew` (exclusivos para `role === "admin"`) para listar, crear (email único normalizado en la compañía) y editar/desactivar `supervisor` y `worker`.
- Crea la vista `/admin/crew` (enlazada en el sidebar izquierdo bajo `WORKSPACE`) con:
  - Formulario para dar de alta **Supervisor** o **Worker** (mostrando el selector obligatorio de Profesión/Trade al elegir `worker`).
  - Tabla del equipo: Nombre, Email, Rol, Profesión (para workers) y Estado (`Pending PWA login` vs `Active`).
- En `/admin/projects/new` (`Project crew`):
  - Agrega un botón/modal rápido (`+ Add supervisor / worker`) ahí mismo para registrar supervisores o workers sin perder los datos ya llenados en el formulario, actualizando inmediatamente `Select one supervisor` y `Assigned workers` (mostrando nombre + profesión).

### 4. Acceso PWA por correo, separación Supervisor/Worker y seguridad de registro
- Actualiza `/api/register` y la resolución de sesión (`UserProfile`):
  1. Si el email verificado en Clerk coincide con un `UserProfile` pre-creado (`supervisor` o `worker`), vincula su `clerkUserId` si aún no estaba vinculado, **conserva exactamente su `role` y su `trade`**, y lo dirige a `/field` (nunca a `/admin` ni como `admin`).
  2. Si **no existe aún ningún `admin`** en la compañía, el primer usuario con email verificado sigue recibiendo `role: "admin"`.
  3. Si **ya existe al menos un `admin`** y el correo NO fue pre-registrado en `/admin`, **NO** otorgues `admin` ni acceso; responde con un mensaje claro indicando que el administrador debe registrar su correo primero.
- En `/sign-in` y `/sign-up`, al detectar sesión iniciada de un `supervisor` o `worker` ya vinculado (o vinculable por email verificado), dirígelo directo a `/field`.
- Dentro de `/field`, asegura la separación visual y funcional entre la **PWA de Supervisor** y la **PWA de Worker** (mostrando claramente qué rol está operando, respetando permisos de cada uno y usando el `trade` del worker de forma coherente con las tarifas horarias del proyecto).

### 5. Campo de Dirección y centrado automático del mapa en `/admin/projects/new`
- Agrega un campo **`Site address` / `Jobsite address`** en `/admin/projects/new` (y guárdalo en `Project` como `address?: string` sin romper documentos previos).
- Crea el endpoint protegido para `admin` `GET /api/admin/geocode?q=...` sin API keys ni servicios pagos, usando OpenStreetMap Nominatim (`https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=us&limit=5&q=...`) con `User-Agent` apropiado y `AbortSignal.timeout(5000)` (y degradación suave si no encuentra resultados o falla la red).
- En `/admin/projects/new`, junto al campo de dirección (y accesible en la cabecera de `Project perimeter`), agrega el botón **`Locate on map`** (combinando `address` + `ZIP code` + `State` si están llenos):
  - Al pulsarlo, consulta `/api/admin/geocode`, mueve y acerca el mapa (`flyTo` / `jumpTo` a zoom ~`16.5`–`17.5`) sobre esa dirección, muestra un marcador temporal de referencia y mantiene funcionando `Map | Satellite` para que el admin marque enseguida los vértices de la geocerca.
  - Si no encuentra coincidencia o falla la consulta, muestra un aviso claro sin bloquear el uso manual del mapa.

### 6. Validación
- Agrega/actualiza tests en Vitest cubriendo:
  - Identificación y acción de `Log out` en `/admin` y `/field`.
  - Redirección de `supervisor` y `worker` fuera de `/admin` hacia `/field`, y bloqueo de auto-registro `admin` cuando ya existe un `admin`.
  - Creación de `supervisor` y `worker` con `trade` desde `/api/admin/crew`, vinculación automática por email en Clerk y creación de proyecto con `address`, supervisor y workers.
  - Endpoint `/api/admin/geocode` (RBAC `admin`, respuesta mockeada y manejo de error/sin resultados).
- Corre `npm test`, `npm run typecheck` y `npm run build` (todos deben pasar).

Reporta:
1. Dónde quedaron ubicados la identificación y el `Log out` en `/admin` y `/field`.
2. Cómo quedó la separación entre Admin, PWA Supervisor y PWA Worker + modelo `UserProfile` / `address`.
3. Cómo probar todo el flujo paso a paso en local y resultado de tests, typecheck y build.

### L2 — 2026-12-14 — T1 started
T1 is underway inline. Preserve the existing registration-receipt claim/complete/recovery behavior while adding verified-email linking and preventing new admin grants after bootstrap.

### L3 — 2026-12-14 — T1 proof limitation and T2 progress
T1 route changes and tests are in place, but the MongoDB concurrency behavior has not been exercised against a local database; no local server is available, and remote database access or image pulls are out of scope. Keep T1 partial pending an authorized local database proof.

T2 is implemented inline: `/api/admin/crew` lists company members and creates normalized, pending supervisor/worker profiles; `/api/admin/crew/[id]` edits role/trade and activation; `/admin/crew` and the Workspace sidebar expose management; project forms now include pending profiles and quick-add them without discarding entered project values. Worker trade is required by the schema and both forms reuse `WORKER_TYPES`.

Observed RED: the added workerType-only profile schema test failed before requiring `trade`. Observed GREEN: `npm test -- tests/admin-crew-routes.test.ts tests/admin-shell.test.tsx tests/crew-manager.test.tsx tests/project-pages.test.tsx tests/project-setup-form.test.tsx tests/user-profile-model.test.ts` passed (21 tests); `npm run typecheck` passed. Independent T2 verification remains pending.

### L4 — T3 resumed
Field identity/logout wiring and the Supervisor/Worker role-specific field views are in place. Focused field/session tests passed (7 tests), and `npm run typecheck` passed. The Admin header still needs to receive the signed-in profile identity and render the shared identity/logout controls.

### L5 — T3 complete
The Admin layout now passes profile name/email into the shared identity controls; the controls render next to the project selector with the `Admin` badge and `Log out`. The shared authorization principal carries optional profile name/email from the already-verified profile lookup. Observed RED: the new Admin layout, shell, and auth identity tests failed before implementation. Observed GREEN: `npm test -- tests/auth.test.ts tests/admin-layout.test.tsx tests/admin-shell.test.tsx tests/session-controls.test.tsx` passed (17 tests); `npm run typecheck` passed.

### L6 — T4 started
Add address persistence through project create/edit, protected address lookup, and a temporary map reference marker. The public Nominatim limit needs to be shared across deployment instances, and the repository already uses MongoDB without an existing shared cache/limiter; use MongoDB-backed cache records and an atomic request gate, checking the cache before reserving an upstream request.

### L7 — Independent T2 verification findings
The independent review reproduced these T2 issues: role changes can strand assigned project references; project APIs can accept inactive workers; one legacy profile without name/email can fail crew-list serialization; and a pre-existing worker-model fixture no longer satisfies the stricter profile schema. The reviewer also reported 7 full-suite failures across `project-models`, `mongodb`, `auth-pages`, and `role-entry`; only the project-model fixture is confirmed as a T2 regression so far. Corrections and baseline-scope confirmation remain pending. The reviewer's scratch paths are not part of this workspace and were not touched.

### L8 — T2 corrections and full-suite verification
The assignment issues are corrected: role changes and deactivation are blocked while a profile is assigned; project creation requires active crew; project edits may retain an already-assigned inactive member so an admin can remove or replace that assignment. Legacy profiles serialize with safe display labels, and the stale worker-model fixture now satisfies the schema. The final full suite passed: 88 test files, 498 tests. `npm run typecheck` and `npm run build` also passed.

### L9 — T4 implementation and verification
`Project.address` is optional, trimmed, length-limited, and removed on edit when cleared. The Admin-only geocode route uses Nominatim with a five-second timeout, MongoDB-backed result caching, and an atomic shared request gate; the form locates the address/ZIP/state at zoom 17, shows a temporary marker without changing the geofence, and preserves manual map use with visible OpenStreetMap attribution. Mocked service/route tests, the full suite, typecheck, and build passed.

### L10 — Remaining proof and worktree boundaries
No live MongoDB concurrency test, real Nominatim request, Render multi-instance test, or visual browser check was performed. T1 stays partial for the missing local MongoDB proof; deployment-specific rate-limit behavior remains unverified outside its tests. The browser was not used per the user's warning about the integrated browser. The build rewrote `next-env.d.ts`; its prior user change was restored and must remain unstaged. Integrated independent verification and final task/memory synchronization remain pending.

### L11 — Local work-unit commits
Committed the registration/bootstrap slice as `655ce7e`, the role/crew experience as `034de47`, the project/geocoding slice as `486d1a9`, and the separately missed signed-in sign-in test as `5ab6b98`. Focused checks passed for T1 (84 tests), T2/T3 (34 tests), T4/project assignment (30 tests), and the sign-in case (1 test). The final full suite, typecheck, and build passed before these commits; no source changed while committing. No push or pull request was made. Independent verification remains pending.

### L12 — Local commit reconciliation and pause
The active branch is `feat/crewcome-mvp` at `5ab6b98`, four commits ahead of its configured tracking reference. The four implementation commits in L11 are present locally; no push or pull request was performed. The worktree also contains the existing `next-env.d.ts` change to `.next/dev/types`; preserve it and keep it out of feature staging. This handoff records the previously untracked feature task document; no source files were changed.

The final `npm test` result was recorded as passing (88 files, 498 tests), along with `npm run typecheck` and `npm run build`; no source changed while committing. T1 remains partial pending local MongoDB concurrency proof. T2, T3, and T4 remain in progress pending integrated independent verification. Live MongoDB, Nominatim, multi-instance deployment, and visual browser checks were not performed. Resume with independent verification and any required follow-up checks.
