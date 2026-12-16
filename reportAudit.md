# Informe de auditoría local y compatibilidad Serverless

## Resultado

> **Actualización (2026-12-15):** Este informe conserva hallazgos de la integración anterior con proveedores y ya no describe el código actual. La investigación de precios usa el catálogo predefinido y `web_search` de OpenAI; se eliminaron los adaptadores y el soporte de resultados de esas integraciones. Los registros existentes de MongoDB no se borraron ni migraron.

Se corrigieron los puntos de conexión MongoDB, Clerk, fotos y resiliencia de proveedores para preparar la aplicación para desarrollo local y Vercel Serverless, preservando Render. El alta pública ya incluye Clerk `<SignUp>`, verificación del email primario y creación del perfil `admin`.

La suite, el typecheck y el build pasan en una copia saneada. El lint completo todavía falla con errores preexistentes y no se probaron servicios reales ni se inició `npm run dev`.

## Hallazgos y cambios

### MongoDB

- En [`src/lib/connect-mongodb.ts`](./src/lib/connect-mongodb.ts), se tipó la caché global de Mongoose, se restablece la promesa cuando falla la conexión inicial y se fijó `maxPoolSize: 5`.
- En [`src/lib/mongodb.ts`](./src/lib/mongodb.ts), se conserva la promesa del cliente MongoDB en `globalThis` para reutilizarla tras recargas de módulos.
- `MONGODB_JOURNAL_URI` es opcional para el arranque general. El conector separado no tiene llamadas activas desde rutas de la aplicación.

### Clerk y registro

- [`src/proxy.ts`](./src/proxy.ts) excluye los assets estáticos indicados y mantiene las rutas API y protegidas dentro del matcher.
- [`src/app/layout.tsx`](./src/app/layout.tsx) ahora coloca `ClerkProvider` alrededor de las rutas. La revisión independiente detectó que su ausencia impedía que `useUser()` y el componente de Clerk funcionaran en `/sign-up`.
- [`src/app/sign-up/[[...sign-up]]/page.tsx](<./src/app/sign-up/[[...sign-up]]/page.tsx>) presenta el formulario Clerk a usuarios sin sesión y la acción **Complete registration** a usuarios autenticados.
- [`src/app/api/register/route.ts`](<./src/app/api/register/route.ts>) y [`src/services/registration-provisioning.ts`](./src/services/registration-provisioning.ts) verifican el email primario antes de crear la elegibilidad y el `UserProfile` con rol `admin`. El inicio de sesión por sí solo no crea el perfil.
- [`src/lib/registration-repository.ts`](./src/lib/registration-repository.ts) usa `$setOnInsert`, por lo que un recibo existente revocado, intentado o completado no se reactiva.

### Fotos PWA

- [`src/lib/field-photo-compression.ts`](./src/lib/field-photo-compression.ts) comprime las fotos JPEG en cliente con canvas a un objetivo aproximado de 150 KB; [`src/components/field/field-workspace.tsx`](./src/components/field/field-workspace.tsx) utiliza el helper antes del `POST`.
- La ruta existente de fotos, [`src/app/api/v1/projects/[id]/production-reports/photos/route.ts`](<./src/app/api/v1/projects/[id]/production-reports/photos/route.ts>), ya limita cada foto a 1 MiB, por debajo de 4 MB. Se conservó ese límite.

### Proveedores, OpenAI e imágenes

- [`src/agents/client.ts`](./src/agents/client.ts) y [`src/integrations/us-suppliers/serpapi-home-depot.ts`](./src/integrations/us-suppliers/serpapi-home-depot.ts) aplican timeouts explícitos.
- [`src/app/api/admin/projects/[id]/quotes/research/route.ts`](<./src/app/api/admin/projects/[id]/quotes/research/route.ts>) aísla fallos de proveedores con `Promise.allSettled`. Si falta `SERPAPI_API_KEY`, Home Depot queda no disponible sin interrumpir los demás proveedores.
- El único uso de `next/image` apunta a la API interna de fotos; no se requieren `images.remotePatterns`.

### Demo y documentación

- `/demo` muestra un mapa sintético en memoria; no existe un comando que siembre un proyecto demo persistente. El registro puede crear la compañía demo si falta, pero no crea un proyecto.
- Se actualizaron [`README.md`](./README.md) y [`odd/tasks/live-services-integration.md`](./odd/tasks/live-services-integration.md) con el flujo de registro, variables, límites y resultados.
- [`render.yaml`](./render.yaml) se preservó.

## Variables para `.env.local`

Configurar los valores localmente, sin compartirlos. Para probar login, registro y Admin:

| Variable | Uso |
|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Necesaria para el flujo de Clerk |
| `CLERK_SECRET_KEY` | Necesaria para autenticación de servidor |
| `MONGODB_URI` | Necesaria para registro y funciones respaldadas por MongoDB |
| `OPENAI_API_KEY` | Necesaria para flujos de IA y price research |
| `AI_MODEL` | Opcional; predeterminado `gpt-6-luna` |
| `SERPAPI_API_KEY` | Opcional; Home Depot queda no disponible si falta |
| `MONGODB_JOURNAL_URI` | Opcional; sin llamadas activas desde rutas de la aplicación |

No se inspeccionaron manualmente ni se expusieron valores de `.env.local`. Las verificaciones finales se ejecutaron en una copia saneada sin archivos `.env*`.

## Pasos para probar en local

1. Configurar las variables necesarias localmente y ejecutar:

   ```bash
   npm ci
   npm run dev
   ```

2. Abrir `http://localhost:3000/demo` para ver el mapa sintético. No hay un seed persistente que ejecutar.
3. Abrir `http://localhost:3000/sign-up`, crear una cuenta de Clerk y verificar el email primario.
4. De vuelta en `/sign-up`, seleccionar **Complete registration** y luego abrir `/admin`. En MongoDB Atlas, confirmar que el `UserProfile` del usuario tiene `role: "admin"`.
5. Para probar geofence, fotos, cotizaciones o el agente con datos reales, crear un proyecto persistido desde Admin y asignar los usuarios de campo necesarios. La foto se prueba desde `/field`; las cotizaciones, desde el proyecto en Admin. OpenAI requiere `OPENAI_API_KEY`. Estos flujos no se probaron contra servicios reales.

## Validación observada

| Verificación | Resultado |
|---|---|
| `npm test` | 72 archivos, 409 tests pasaron |
| Pruebas independientes de registro y Clerk | 5 archivos, 48 tests pasaron |
| `npm run typecheck` | Pasó |
| `npm run build` | Pasó en copia saneada sin `.env.local` |
| ESLint de los archivos de Clerk modificados | Pasó |
| `npm run lint` completo | Sigue fallando: 11 errores y 5 warnings en código preexistente no relacionado |
| Clerk, MongoDB Atlas, OpenAI y proveedores reales | No probados |
| `npm run dev` | No iniciado |

La instalación de dependencias reportó 3 advisories (1 moderada y 2 críticas); no se ejecutó `npm audit fix`.

## Commits locales

Los cambios quedaron en `feat/crewcome-mvp`, en seis commits locales:

- `0076f9d` — caché de conexiones MongoDB.
- `4cfa0a0` — matcher del proxy Clerk.
- `1b5006f` — compresión de fotos.
- `0737de5` — resiliencia de proveedores.
- `2eee9bc` — registro verificado con rol `admin`.
- `ba273bd` — registro de verificación.

No se hizo push ni deploy.

**Risk: item 2** (el registro público asigna `admin` a cada cuenta con email verificado, según el diseño acordado) y **item 5** (integraciones reales y despliegue no probados).


Need ensure links targets:
- connect mongodb etc absolute paths.
- user final perhaps too long; desired 4.
- Link to photo route not in changed files but source path.
- user mentioned map/geofence test. In step 4, we say create project, assign users, and test flows. Could specifically mention "geofence in admin project; field photo on /field; quotes /admin/project/.../quotes". We can add exactly:
"Con ese proyecto, dibujá geofence en admin, verificá captura en `/field`, quote en `/admin/projects/<id>/quotes` y agente IA; requieren env/usuarios y no se probaron en vivo." This addresses key workflows. The route paths might be correct: `admin/projects/[id]/quotes`, `field` route. yes.
- Use link to `src/app/api` etc.
- Need include `proxy.ts` (static assets) touched. We should mention explicitly in first section: `proxy.ts` exclusions. Link.
- For required env, `OPENAI_API_KEY` required AI feature, correct.
- "No leí..." this is honest. We did run workspace tests maybe didn't read; but later sanitized. We can say "No abrí ni imprimí valores reales de .env.local." We did run Vitest in workspace early, but did not inspect .env.local. There is possibility Vite auto loads; but we won't claim never "read" literally, perhaps say "No abrí ni imprimí los valores reales"; accurate. The user said no read or print, but our process maybe Vite. We cannot claim no underlying read. Could state "No accedí manualmente ni imprimí valores; las verificaciones finales corrieron en copia sin `.env.local`." That's transparent. The earlier red/green tests were run in workspace, but they mocked Clerk etc. We didn't read values. "Las verificaciones de cierre corrieron en copia saneada" yes.
- The build in sanitized scratch did not include `.env.local`. We did initial test red/green in workspace, but no env in test code; okay.
- `npm ci` reported 3 advisories in earlier user authorized dependency restore. Yes.
- "6 commits local" and "no push" from state; no need list hashes all? Could list maybe: 0076f9d, 4cfa0a0, 1b5006f, 0737de5, 2eee9bc, ba273bd


Should include because code changes committed. Use line.
- `Risk` line final.

Need decide whether final answer language matches user: Spanish Rioplatense. We can use voseo "abrí", "creá", "dibujá"; user language Spanish. Persona explicitly Rioplatense, okay. No overuse. Technical artifacts English.
Need cite files links for every mention. We can link paths each time. In final, if mention `README.md` multiple times, link each mention maybe yes. The instruction says every time you refer to file. We'll ensure.
Use links with absolute.
Let's ensure route link target with brackets:
`[ruta de fotos](</home/usuario/employeegps/src/app/api/v1/projects/[id]/production-reports/photos/route.ts>)`
`[research route](</home/usuario/employeegps/src/app/api/admin/projects/[id]/quotes/research/route.ts>)`
`[sign-up page](</home/usuario/employeegps/src/app/sign-up/[[...sign-up]]/page.tsx>)`
No link to `.env.local`; mention in code quotes without link maybe file reference. To strictly obey file-link mandate maybe link it:
`[`.env.local`](/home/usuario/employeegps/.env.local)` but this would direct user to file. It is an existing file maybe unknown? Could be. The user asked with that. It is okay to link but maybe could expose? This local path is not a secret, and we don't read it. But maybe system says do not share sensitive data. It is a path to a secret file; path is not content but could reveal to user. They know. I'd link it to be consistent with "always use markdown links when referring to existing files." However we cannot verify it exists (user specifically mentions it, summary indicates yes). We can link. Do so:
`No abrí ni imprimí valores reales de [`.env.local`](/home/usuario/employeegps/.env.local).` But path link if file absent yields open fails; likely exists.
Actually we may avoid file mention in narrative: "No accedí a secretos reales; la copia saneada excluyó los archivos de entorno." But user asked `.env.local`. In env table, variable names are needed, not mention actual file. We could say "Escribí la lista en README" and not refer `.env.local` except code in table. The user asks checklist in `.env.local`; we should say "Cargá en tu archivo local ..." but that is reference. Maybe link to README instead. Use link with path to `.env.local` for compliance.
Markdown link path must target `<...>` not spaces; no spaces. Good.
Potential link to `render.yaml` preserve. We mention no changes to `render.yaml`; link it.
`ClerkProvider` symbol reference should link to layout line 18 (symbol line). Use `[ClerkProvider](/home/usuario/employeegps/src/app/layout.tsx:18)`.
Similarly `admin UserProfile` symbol maybe link to service line but we can link file.
No need link file names in task doc citations.
Let's formulate final with 3 headers plus status.
Keep comprehensive but moderate.

Maybe mention all updated files more precise:
- Serverless/Mongo: `connect-mongodb.ts`, `mongodb.ts`, `proxy.ts`.
- signup: route/provisioning/repository/sign-up/layout.
- photo + providers.
- tests: links to tests dir not individual.
- README / task doc.
No `next.config` changed; say no change because internal images.
What file changed the proxy? yes link.
No root provider was fixed in last commit, mention.
`src/lib/production-report-photo-policy.ts` remains existing (not modified) but cap constant 1MiB. We can link maybe not necessary.
- Photo API file not modified, we found it already validates 1MiB. Link. Good.
- Test links maybe link `tests/register-route.test.ts` etc. Could list.

Testing:
- Full tests: 72 files, 409 tests. Note focused independent 5 files,48 tests. Typecheck, build passed in copy. Targeted ESLint changed files passed. Full lint fails 11 errors 5 warnings. The observed full lint output includes 5 warnings and 11 errors. Good.
- This is not a proxy for build; actual sanitized build compile and output.
- `npm run dev` not executed. We did not test sign-up with real Clerk, any full live.
- `npm ci` advisories. Good.
- User asks no modifications to render; verified file present. say preserved [render.yaml].

Local setup: npm ci y npm run dev


Env vars configure before `npm run dev` (Clerk keys etc). For password not.
Use `/demo`, no seed command. self-register.
To test geofence, persistent project creation; mention map/geofence and field photo etc:
- after admin, use `/admin/projects/new` create a persisted project, draw perimeter.
- assign Supervisor/worker. But requires users; if not, user can create appropriate profiles maybe not available. We can state "asigná un usuario de campo existente".
- `/field` upload photo/production report; quotes route admin. AI needs OpenAI key. No live test.
Be precise that admin can assign workers, yes per domain.
This guidance is from AGENTS.md; okay.
Need admin creation on registration complete (manual button after signup) not "on login".
"Atlas confirm `UserProfile` `role: admin`" yes.
Need `.env.local` field maybe all vars.
Need mention on first signup existing company: "existing company" but README says "demo company if needed"; user says all new admin in single organization. The route ensures demo company. Yes.

Potential issue "first admin" with no company: ensureDemoCompany creates company. Great.
`MONGODB_JOURNAL_URI` is optional and no active route. Good.

One potential misrepresentation: `.env.local` required variables to *start* local. We can say "Para levantar la app y probar login/registro/database, ..." rather than "required to run `npm run dev` itself." If it only uses ClerkProvider and root layout may require publishable key at runtime, likely.
`OPENAI_API_KEY` required for AI-assisted workflows, including price research. good.
Maybe Vercel Serverless compatibility: `maxPoolSize: 5` and global caching. Good.
"no 2dsphere indexes" not asked.
"RENDER still compatible, render.yaml present and unchanged" mention.

Now commit list. Add under `Commits`: "6 commits locales: 0076f9d... ba273bd. No push/dep." This is a material output.
Final user language Spanish; use natural voseo "configurá", "abrí", "verificá". Good.
Risk line explicit.

Let's make sure avoid "Agregué" etc. Good.

Final likely 600 words, desired 4 but user asked specific three deliverables, okay maybe 400 words. Let's try concise ~500.

File links each:
1 `[connect-mongodb.ts](...)`, `[mongodb.ts](...)`, `[proxy.ts](...)`
2 `[layout.tsx](...)`, `[sign-up page](<...>)`, `[register route](<...>)`, `[registration-provisioning.ts](...)`, `[registration-repository.ts](...)`.
3 `[field-workspace.tsx]...`, `[field-photo-compression.ts]...`, `[photo API route](<...>)`.
4 `[agents/client.ts]...`, `[serpapi-home-depot.ts]...`, `[research route](<...>)`.
5 `[README.md]...`, `[live-services-integration.md]...`, `[render.yaml]...`.
Tests `[auth-pages.test.tsx]`, `[register-route.test.ts]`, maybe `[tests/](...)` plus "pruebas específicas".
All file references satisfy.
No mention symbol function without link? We might say "the register route creates profile" link. Good.
For env `.env.local`: link path? if we say "No leí ni imprimí valores reales de `.env.local`" link. We'll use `[`.env.local`](/home/usuario/employeegps/.env.local)`; is it not in status? The file likely gitignored and exists; we don't need check. This user warned explicitly. Markdown link to it maybe fine.
Paths use exact.
Let's compose.