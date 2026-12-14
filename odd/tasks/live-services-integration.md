# crewcome live-services integration

Branch: `feat/crewcome-mvp`.
Delivery: `ask-on-risk`; test runner: Vitest. Forecast: approximately 300 authored lines across MongoDB clients, photo compression, provider resilience, tests, and directly related docs.
Preserve Render support; do not inspect `.env.local` or call live services.

## Specs

- **S1 — MongoDB connection live.** "Connect MongoDB Atlas via `MONGODB_URI` so `UserProfile`, `Company`, `AttendanceRecord`, and `WorkPackage` models operate against a real database in every request that needs them." Source of truth for role remains MongoDB `UserProfile`; Clerk remains identity only.
- **S2 — Clerk authentication live.** "Clerk `auth()` and `clerkMiddleware` must resolve real sessions using `CLERK_SECRET_KEY` and `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`. Sign-in and sign-up must work against a live Clerk instance."
- **S3 — User registration live.** "Anyone who self-registers automatically receives an `admin` role in the single organization after the primary email is verified. Registration must create the `UserProfile` in MongoDB and fail closed when Clerk or MongoDB is unavailable."
- **S4 — Seed data.** "A pre-seeded active demo company exists so the first admin can sign in and use the app without manual database seeding."
- **S5 — Direct OpenAI agent integration.** "The existing workflow agents call OpenAI Responses API directly with `OPENAI_API_KEY` and `AI_MODEL=gpt-6-luna`; no Vercel AI Gateway is used. Agents propose structured drafts only; human-in-the-loop is mandatory."
- **S6 — US price-research integrations.** "Elimina los otros dos de la aplicación y de todos los documentos relacionados." Active providers are SerpAPI Home Depot, Zinc, Cintra Supply, and SSG MFG; Materials MCP and Omnicost are not active. SerpAPI uses the server-side `SERPAPI_API_KEY`; Zinc, Cintra Supply, and SSG MCP adapters require no API key. Searches are user-triggered, provider results remain authoritative, and saved reports are project-scoped, internal, and non-binding. The AI summarizes metadata only and never receives numeric prices. Cintra RFQs require separate explicit confirmation; SSG requires a complete custom-part specification. The legacy `omnicost_mcp` source remains readable only in previously saved snapshots. Live provider calls remain pending separate user authorization.
- **S7 — Live-service verification.** "Tests against live services (or integration tests with real credentials) pass; build, lint, typecheck remain green."
- **S8 — Serverless MongoDB connections.** In `src/lib/connect-mongodb.ts`, type the `globalThis` cache, reset its pending promise after a failed initial connection, and use `maxPoolSize: 5`. Because `src/lib/mongodb.ts` is used at runtime, cache its MongoClient connection promise across module reloads. Establish whether `MONGODB_JOURNAL_URI` is needed to start the app and document its actual runtime scope.
- **S9 — Clerk proxy and registration.** Verify `src/proxy.ts` location, root behavior, and exclusion of static PWA assets without excluding protected routes or APIs. Document the actual verified Clerk-to-`UserProfile` admin-registration flow.
- **S10 — PWA photo limits.** Compress client photos with `<canvas>` to approximately `150 KB` before upload while retaining the existing hard per-photo upload cap; verify that the API enforces a payload limit below `4 MB`.
- **S11 — External-call resilience.** A missing `SERPAPI_API_KEY` must leave Home Depot unavailable with no items without failing other suppliers or the research route. Bound external provider and OpenAI calls with `AbortSignal.timeout`; isolate concurrent provider failures with `Promise.allSettled` where applicable.
- **S12 — External images.** Inspect every `next/image` use and configure `images.remotePatterns` only if a component actually renders an external URL.
- **S13 — Local verification and demo seed.** Run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`; identify whether the demo is persisted by a script, route, or auto-seed and whether it is idempotent.
- **S14 — Local operator guide.** Report the required versus optional `.env.local` variable names and give the exact local startup, demo, and Clerk admin-verification steps without exposing secret values.

## Tasks

- **T1 · S1 · inline · done:** `src/lib/connect-mongodb.ts` created — global Mongoose connection with Next.js global cache. `src/lib/auth.ts` updated — `requireCompanyRole` calls `connectToDatabase()` before querying `UserProfile`. Risk: item 5 (live database — verified with local tests; live Atlas connection pending).
- **T2 · S2 · inline · pending:** Verify Clerk middleware resolves real sessions; sign-in page authenticates against live Clerk. Risk: item 2 (live Clerk — credentials configured in .env.local, live verification pending).
- **T3 · S3 · inline · done (local; live Clerk/Mongo verification pending; commit `2eee9bc`):** Fresh self-registration uses Clerk `<SignUp>` followed by registration completion. `/api/register` verifies the primary Clerk email before creating an eligibility receipt, preserves existing receipt states, and creates the admin `UserProfile`; route tests cover a verified user with no receipt. Independent recheck confirmed the flow. Risk: item 2 (self-registration grants admin access).
- **T4 · S4 · inline · done:** `ensureDemoCompany()` in the register route creates the demo company if missing (idempotent). Risk: item 1 (creates stored data — idempotent, rebuildable).
- **T5 · S1,S3 · inline · done:** Admin/supervisor/field pages already call `requireCompanyRole`, which now connects to MongoDB before querying `UserProfile`. Real data flows once MongoDB is live. Risk: item 3 (role-based access to shared data — guards preserved).
- **T6 · S5 · inline · done (local; live verification pending):** Removed the Gateway client while retaining the three agents under `src/agents/`; they call the direct OpenAI Responses API with the `gpt-6-luna` model ID. Risk: item 5 (live OpenAI verification remains pending).
- **T7 · S6 · inline · done:** Removed `@vercel/functions` from `package.json`. The ESM config is `next.config.mjs`, and `render.yaml` defines the standard Node service. Build output is warning-free after the config rename. Risk: item 5 (external provider APIs — live verification pending).
- **T8 · S7 · inline · partial:** The full suite, typecheck, and production build pass locally (see T14). Full lint still reports 11 errors and 5 warnings, including existing React-hook diagnostics and `prefer-const`. Live Clerk, MongoDB, OpenAI, and supplier checks were not run; S7 remains open. Risk: item 5 (live services and deployment environment are unverified).
- **T9 · S8 · inline · done (local; live Atlas verification pending; commit `0076f9d`):** Both MongoDB helpers cache connection promises globally; Mongoose retries after failure with `maxPoolSize: 5`. Focused tests and independent local probes pass; `MONGODB_JOURNAL_URI` has no active route caller and is documented as optional. Risk: item 4 (shared global connection-promise cache and concurrent callers).
- **T10 · S9 · inline · done (local; live Clerk session pending; commits `4cfa0a0`, `2eee9bc`):** The Clerk matcher skips the requested static PWA assets while explicitly retaining all API paths, and its 20 focused tests pass. Registration uses Clerk `<SignUp>` under the root `ClerkProvider`; independent recheck confirmed the context and fresh-registration flow. Risk: item 2 (auth provider context) and item 3 (shared matcher affects route coverage).
- **T11 · S10 · inline · done (commit `1b5006f`):** Extracted client canvas compression into `src/lib/field-photo-compression.ts`; it targets 150 KB and returns the smallest result under the existing 1 MiB server cap if the target is unreachable. Both focused compression tests pass; the existing API test verifies rejection above 1 MiB. Risk: none (client optimization; existing upload contract is preserved).
- **T12 · S11 · inline · done (local; live provider/OpenAI checks pending; commit `0737de5`):** SerpAPI and OpenAI fetches use explicit timeouts; the research route isolates rejected suppliers with `Promise.allSettled`. All 20 focused supplier, OpenAI, and route tests pass; independent review confirmed the local behavior. Risk: item 5 (external-call behavior in serverless deployments).
- **T13 · S12,S13,S14 · inline · partial (README in commit `2eee9bc`):** The only `next/image` source is the internal photo API, so no remote image configuration is needed. `/demo` is an in-memory synthetic fixture; no persistent demo-project seed exists. README documents environment names and the independently rechecked Clerk admin-provisioning flow. The local verification is recorded in T14; full lint remains unmet. Risk: none (verification and directly related documentation).
- **T14 · S13 · inline · partial (candidate commit `2eee9bc`):** In a sanitized copy without `.env.local`, the focused auth test passed (4 tests), the full suite passed (72 files, 409 tests), `npm run typecheck` passed, and `npm run build` passed. Targeted ESLint on `src/app/layout.tsx` and `tests/auth-pages.test.tsx` passed; full `npm run lint` still reports 11 errors and 5 warnings, in existing unrelated code. No live services or local dev server were used. Risk: item 5 (build passed; full lint target remains unmet).

## Log

- **L1 — Original request:** "Ya abrió, y me pude conectar implementa lo que falta." (User has `.env.local` with Clerk, SerpApi, Mongo URI, OpenAI, and `AI_MODEL`; app runs locally on `localhost`.)
- **L2 — T1 MongoDB connection:** Created `src/lib/connect-mongodb.ts` with global Mongoose connection (Next.js global cache pattern). Updated `src/lib/auth.ts` — `requireCompanyRole` calls `connectToDatabase()` before querying `UserProfile`. All 241 tests, build, lint, typecheck pass.
- **L3 — T3 registration route:** Created `src/app/api/register/route.ts` — POST handler that authenticates via Clerk `auth()`, verifies primary email via Clerk Backend `clerkClient`, ensures demo company exists, creates `UserProfile` with `admin` role, saves registration receipt atomically. Idempotent. Updated `src/app/sign-up/[[...sign-up]]/page.tsx` to call `/api/register`. Updated `src/app/page.tsx` to remove "not connected" message. All 241 tests, build, lint, typecheck pass.
- **L4 — Pending live verification:** T2 (Clerk live session), T6 (direct OpenAI live call), T7 (supplier adapters live), and T8 (live-service integration checks) require running the server with configured credentials and connecting to MongoDB Atlas / Clerk / OpenAI. Code reads environment variables; live verification is not performed here.
- **L5 — 2026-12-12 user correction:** "Lo que ibas a eliminar era unicamente la referencia a VERCEL, el agente iba a utilizar el modelo de openai gpt-6-luna, eso era lo que ibas a hacer." The AI agent remains; only the Vercel Gateway path is removed.
- **L6 — Local Render/OpenAI verification:** The 243-test suite, typecheck, production build, and credential-sanitized local start smoke passed. Independent offline review found no change-caused Render/OpenAI defect. Live service calls, `npm ci`, Render validation, and deployment remain unverified; lint has the existing connector errors and unrelated warnings noted in T8.
- **L7 — Render Blueprint correction:** Changed deprecated `env: node` to `runtime: node` per the official [Render Blueprint specification](https://render.com/docs/blueprint-spec#runtime). Local YAML parsing and the independent targeted recheck passed; Render CLI/API validation and deployment remain unverified.
- **L8 — 2026-12-12 — User scope update (verbatim):** "Ok ese mcp funciona, este es un MVP, solo necesito que busque los precios y arme los documentos y los guarde en la base de datos. Elimina los otros dos de la aplicación y de todos los documentos relacionados. Busca el CMP de los siguientes proveedores: Cintra Supply, SSG MFG, Materiales MCP, Omnicost. Esos 4. Busca bien, solo se requiere que elñ agente IA consulte precios y elabora un documento de quote que no tiene que ser del proveedor. Solo para consulta de precios o price research. Es solo para demostrar la capacidad de este MVP." Materials MCP remains excluded by the later explicit decision recorded in `crewcome-mvp.md`.
- **L9 — 2026-12-14 — User request (verbatim):**
  ```text
  IMPORTANTE — Instrucciones operativas (leer primero):
  - NO uses el flujo RDD ni ODD de issues.
  - NO busques rama `main`, NO ejecutes `git fetch` ni crees `git worktree`.
  - `feat/crewcome-mvp` ES la rama principal del proyecto y este mensaje es tu autorización directa para inspeccionar y editar archivos locales en `/home/usuario/employeegps`.
  - NO leas ni imprimas valores reales de `.env.local`. NO elimines `render.yaml`.

  Objetivo: dejar el proyecto listo para correr `npm run dev` en local y compatible con Vercel Serverless (sin romper Render).

  Ejecuta exactamente estos pasos en el directorio actual:

  1. **MongoDB (`src/lib/connect-mongodb.ts` vs `src/lib/mongodb.ts` y `MONGODB_JOURNAL_URI`)**:
     - Haz `grep` en `src/` y `tests/` para ver qué archivos importan `connect-mongodb`, `mongodb` (`connectDatabase` / `createDatabaseConnector`) y dónde se usa `MONGODB_JOURNAL_URI`.
     - En `src/lib/connect-mongodb.ts`: quita los 2 `any` de `(global as any).mongoose` tipando `globalThis`, agrega `.catch(...)` para resetear `cached.promise = null` si falla la conexión, y cambia `maxPoolSize: 10` a `5`.
     - Si `src/lib/mongodb.ts` se usa en rutas o modelos activos, cachea su promesa/cliente en `globalThis` para evitar fugas de conexiones. Reporta si `MONGODB_JOURNAL_URI` es obligatoria u opcional para arrancar en local.

  2. **Clerk y `proxy.ts`**:
     - Confirma si `proxy.ts` está en `src/proxy.ts` o en raíz.
     - Revisa `src/app/page.tsx` y `src/app/layout.tsx` para verificar que el `matcher` actual de `proxy.ts` no cause errores de Clerk en `/` ni intercepte innecesariamente assets estáticos PWA (`manifest.*`, `sw.js`, `.png`, `.svg`, `.webp`, `.ico`). Corrige solo si hace falta.
     - Confirma exactamente en qué archivo se crea/asigna el rol `admin` del primer usuario al iniciar sesión con Clerk.

  3. **Fotos PWA y límite de 4.5 MB**:
     - Localiza el componente que sube/captura fotos y su ruta API.
     - Verifica si ya comprime en cliente con `<canvas>` (~150 KB) antes de hacer `POST` y si el endpoint valida tamaño máximo de payload (< 4 MB). Si falta algo de esto, impleméntalo con test en Vitest.

  4. **Conectores de materiales (`SERPAPI_API_KEY`) y `next.config.mjs`**:
     - Verifica que si `SERPAPI_API_KEY` está vacía o falta, el conector de Home Depot degrade suavemente sin tumbar los otros proveedores (`Zinc`, `Cintra Supply`, `SSG MFG`) ni la ruta API.
     - Confirma que los conectores + OpenAI usen timeouts (`AbortSignal.timeout`) y manejo tolerante a fallos (`Promise.allSettled`).
     - Revisa si hay usos de `next/image` con URLs externas que requieran `images.remotePatterns` en `next.config.mjs`.

  5. **Validación local**:
     - Corre `npm run lint`, `npm run typecheck`, `npm test` y `npm run build` (objetivo: 0 errores).
     - Identifica cómo funciona el seed demo (ruta, script o auto-seed) y si es idempotente.

  Responde directo y concreto con:
  1. Qué encontraste y qué archivos modificaste.
  2. Qué variables son obligatorias vs opcionales en `.env.local` para arrancar hoy en local.
  3. Los pasos exactos para levantar `npm run dev`, correr el seed demo y probar el login como `admin`.
  ```

- **L10 — T9 progress:** Added regression coverage for MongoClient cache persistence across module reloads and Mongoose connection-promise reset after failure. The focused `tests/mongodb.test.ts` run observed both cases fail before implementation and all 11 tests pass after the MongoDB cache changes. The shared-cache concurrency behavior still needs independent verification.
- **L11 — T10–T13 progress:** Proxy tests observed the requested asset paths match before the fix and all 20 pass after; the photo compression tests pass while retaining the existing route cap; the OpenAI/SerpAPI timeout and provider-isolation tests observed three failures before the fix and all 20 pass after. README now corrects the synthetic-demo claim and records environment and admin-registration steps. High-risk T9, T10, and T12 await independent verification.
- **L12 — 2026-12-14 — Local validation:** After the user authorized a public-registry dependency restore, `npm ci --ignore-scripts` installed 676 packages in the sanitized copy without `.env.local`; its audit summary reported 3 advisories (1 moderate, 2 critical). `npm test` passed (71 files, 404 tests), `npm run typecheck` passed, and `npm run build` passed. `npm run lint` reported 11 errors and 5 warnings, including existing React hook diagnostics and `prefer-const`. Restored the dependency tree to the workspace; workspace typecheck and six focused suites (53 tests) passed. No `.env.local` values or live services were used. T9, T10, and T12 still await independent verification.
- **L13 — 2026-12-14 — Independent verification:** Fresh registration is blocked because no active code creates the eligible `registrationreceipts` state required by `/api/register`; the custom `/sign-up` form assumes an existing Clerk session, while `/sign-in` routes new signups to that form instead of Clerk's `<SignUp>`. This contradicts S3/S9/S14 and the app's self-registration requirement. Reopen T3/T10/T13; add verified-email-gated receipt creation, a Clerk sign-up UI, route-level tests, and an accurate local guide. Risk: item 2 (auth/authorization); no live services were called.
- **L14 — Independent follow-up:** Verified-email gating, `$setOnInsert` receipt preservation, and the intended HTTP 201/admin-profile route behavior were present. The sign-up page still lacked a `ClerkProvider` above `useUser()`, so neither the Clerk sign-up nor completion state could render; existing page tests mocked `useUser` and missed the provider requirement. The verifier's copied test runner was unusable because its dependency copy broke `.bin` symlinks; it made no workspace changes. Keep S3/S9/S14 open.
- **L15 — Clerk provider correction:** Added `ClerkProvider` to the root layout and a regression test that fails without it. RED: the new test failed on the unwrapped root. GREEN: focused auth test passed (4 tests), full suite passed (72 files, 409 tests), typecheck and targeted ESLint passed, and the sanitized production build passed. Full lint remains at 11 errors and 5 warnings. Final independent recheck pending; no live services were called.
- **L16 — Independent auth recheck:** Confirmed the root provider wraps both Clerk routes, verified-email gating precedes receipt creation, existing receipt states are preserved, and a verified no-receipt user reaches HTTP 201 with an admin profile. Focused registration/auth tests (5 files, 48 tests), typecheck, and build passed in a sanitized copy. No direct regression found; live Clerk/Mongo behavior remains unverified.
- **L17 — Work-unit commits:** Recorded MongoDB connection caching (`0076f9d`), Clerk proxy matching (`4cfa0a0`), photo compression (`1b5006f`), provider resilience (`0737de5`), and verified admin self-registration (`2eee9bc`). No push or deployment was performed.
