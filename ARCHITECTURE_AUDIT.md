# Architecture and Readiness Audit

**Date:** 2026-12-06
**Scope:** Current working tree, project instructions, all files in `docs/`, and
local startup readiness. This is a specification-stage audit, not an audit of a
running application.

## Executive summary

The repository contains a product and architecture specification, diagrams, and
sample images. It does **not** yet contain the application. Missing application
files are expected at this stage, not evidence that an implementation violates
the specification. Implementation readiness is not meaningfully represented by
a percentage.

The next milestone should be a minimal application that starts and can be
verified locally. Before production-oriented features are implemented, resolve
the security, offline, time-zone, and provider questions below.

Images in `assets/` are samples and examples only; they do not define the UI.
The role surfaces and constraints are specified in `docs/ui-spec.md`, not by
the images (`AGENTS.md:9`, `docs/ui-spec.md:3`).

## Evidence and limits

- Read `AGENTS.md`, all five Markdown specifications, and all four Mermaid
  files under `docs/`.
- Inspected the repository tree, Git status and tracked paths. At audit time,
  `AGENTS.md` was modified and `docs/` was untracked; these were working-tree
  specifications, not evidence of already committed application code.
- Checked the absence of `package.json`, `tsconfig.json`, `.env.example`,
  `next.config.*`, `src/`, `tests/`, `evals/`, and `odd/tasks/`.
- Node `v22.23.5` and an `npm` executable were observed locally. No app, test,
  build, deployment, dependency installation, or database connection was run.
- Checked the eight demo packages' daily quantities, labor hours, and blended
  costs against their aggregate rows. The specified totals also sum correctly.
- Checked Markdown fence balance and trailing whitespace. Mermaid rendering,
  browser behavior, complete secret scanning, and Git history were not audited.
- Public provider documentation was consulted for the specific claims cited
  below. It does not establish access, credentials, contractual permission, or
  compatibility for this project.

## Compliance matrix

| Area | Specification | Implementation evidence | Assessment |
|---|---|---|---|
| 1. Stack and legacy | Next.js 16, React 19, strict TypeScript, Vercel, Clerk, MongoDB, maps, UI libraries, tests, and evals are named (`AGENTS.md:12-25`). | `package.json`, config, and application source are absent. | Defined; versions and integration are unverified. |
| 2. Role surfaces | Admin, supervisor, worker, and manual routes are described (`docs/ui-spec.md:7-40`). | `src/app/` is absent. | Defined; behavior and accessibility are unverified. |
| 3. Authorization | Handler-level role and applicable project checks, plus signed Clerk webhook verification, are required (`AGENTS.md:43-47`). | No proxy, route handlers, actions, or guards exist. | Defined; enforcement is unverified. |
| 4. Domain and spatial | Models, immutable raw evidence, flags, reconciliation, and native units are specified (`docs/data-models.md:15-239`, `AGENTS.md:48-57`). | `src/models/`, `src/schemas/`, services, and indexes are absent. | Defined at interface level; enforcement and several edge cases remain open. |
| 5. AI and suppliers | Model routing, human review, supplier boundaries, and licensing caveat are described (`docs/ai-and-suppliers.md:3-47`). | `src/agents/`, supplier adapters, and `evals/` are absent. | Defined; provider access and behavior are unverified. |
| 6. Demo | Eight packages, rates, map zones, daily actuals, and totals are specified (`docs/synthetic-demo.md:1-57`). | `src/db/seed/` is absent. | Arithmetic checked; reproducible seed and map geometry remain to be designed. |
| 7. Local environment and ODD | Local-first development and planned environment keys are described (`docs/architecture.md:126-159`, `AGENTS.md:70-77`). | No manifest, example environment, startup instructions, tests, or task directory exist. | Local execution is not yet possible. |

## Detailed findings

### Critical prerequisites

1. **Local application bootstrap is absent.** There is no `package.json`,
   lockfile, `tsconfig.json`, Next.js configuration, application entry point,
   or actual `.env.example` in the repository root. The environment block in
   `docs/architecture.md:139-159` is a plan, not a file. Establish and document
   real setup, start, and verification commands without pretending they already
   work.
2. **No runtime security guarantees can be verified.** `AGENTS.md:43-47`
   requires strict roles and handler-level scope checks; no executable
   authorization implementation exists. The Clerk webhook is explicitly
   exempt from user-session authentication but must verify signatures before
   processing. Clerk documents signature verification and warns that events can
   be duplicated or arrive out of order:
   https://clerk.com/docs/guides/development/webhooks/overview.
3. **Local mobile testing has external constraints.**
   `docs/architecture.md:126-137` requires development credentials and
   non-production data. A phone accessing a computer over a network needs a
   secure context for geolocation and service workers; a computer's `localhost`
   is not the phone's localhost. An externally reachable webhook endpoint is
   needed only when testing actual Clerk delivery.

### Stack, structure, and legacy

4. The intended dependency stack is listed in `AGENTS.md:12-25`; the precise
   packages, versions, `strict: true`, App Router, `proxy.ts`,
   `attachDatabasePool`, and Mongoose indexes cannot be confirmed without an
   implementation. No `middleware.ts` exists in the inspected tree.
5. The proposed structure (`docs/architecture.md:86-124`) separates
   `/admin`, `/supervisor`, `/field`, `/manual`, `/api/v1/*`, and the Clerk
   webhook. None of those routes or the IndexedDB queue is implemented.
6. No Expo/React Native app, PM2/VPS scripts, custom authentication, SQL/PostGIS
   schema, or supplier adapter was found in the current tree. This says nothing
   about Git history or uninspected systems.
7. Four standalone diagrams exist: `docs/architecture.mmd`,
   `docs/archetecture1.mmd`, `docs/architecture2.mmd`, and
   `docs/architecture3.mmd`. The second filename has a spelling inconsistency.
   The first two duplicate diagrams embedded in `docs/architecture.md:5-65`;
   changes must keep both representations aligned until a single source is
   selected.

### Domain, security, and offline behavior

8. The requested entity list contains **nine** domain entities, plus shared
   primitives, not ten. The interfaces are documented in
   `docs/data-models.md:21-228`; interfaces alone do not enforce database
   validation, immutable fields, required supervisor references, or indexes.
9. `Project.supervisorId` is a scalar (`docs/data-models.md:94`). Runtime checks
   still need to enforce the user's role and project assignment for every
   relevant operation, including identifiers supplied by clients.
10. Raw punches and telemetry must remain unchanged, while approval and
    correction history is retained (`AGENTS.md:48-51`,
    `docs/data-models.md:120-147`). The exact enforcement strategy and audit
    coverage must be verified against all write paths.
11. Low accuracy and outside-perimeter conditions can coexist; both flags are
    retained and the primary badge prioritizes low accuracy
    (`docs/data-models.md:120-125`, `docs/data-models.md:172-177`,
    `docs/data-models.md:231-236`). No implementation currently proves this
    behavior or the maximum 50-meter threshold.
12. Reconciliation, unallocated cost, and unit integrity are requirements
    (`AGENTS.md:52-55`, `docs/data-models.md:150-165`). The specification does
    not yet define transactional behavior when approved hours change after
    allocation, duplicate records for a worker/date, or rounding rules.
13. `workDate` is jobsite-local (`docs/data-models.md:142`), but `Project`
    does not define a time zone (`docs/data-models.md:85-103`). Specify the
    source of the time zone and how daylight-saving transitions are handled.
14. The offline queue must preserve device capture time
    (`docs/architecture.md:53-56`, `docs/data-models.md:238-239`), but retry
    deduplication, conflict resolution, local data retention, and queued photo
    handling are not specified. These are design questions, not implemented
    guarantees.
15. Project rates are mutable (`docs/data-models.md:99`), but historical labor
    cost behavior after a rate change is not specified. Decide whether reports
    use historical rate snapshots or another explicitly defined policy.
16. The UI promises signed outbound export webhooks (`docs/ui-spec.md:17`);
    destination validation, signing-key lifecycle, retry behavior, and export
    audit details are not defined. Treat external delivery as a security and
    operational design item.

### AI and supplier boundaries

17. Luna is the default; Sol requires both the feature flag and an admin role,
    plus one documented trigger (`docs/ai-and-suppliers.md:7-16`). The Zod
    output contracts, retry behavior, permissions, model availability for the
    intended account, and costs must be tested before relying on them. Vercel
    lists the specified model IDs:
    https://vercel.com/ai-gateway/models/openai/gpt-6-luna and
    https://vercel.com/ai-gateway/models/openai/gpt-6-sol.
18. AI is advisory and must not approve attendance, change telemetry or
    allocations, or order materials (`AGENTS.md:58`). Tool authorization must
    enforce these boundaries independently of prompts.
19. Only non-binding `MaterialQuote` snapshots are to be stored, not a supplier
    price catalog (`AGENTS.md:56-57`, `docs/data-models.md:193-215`). Actual
    adapters and database collections do not exist; their absence does not
    prove future compliance.
20. EstimationPro's published API terms describe free **non-commercial** use
    with attribution; commercial permission must be established separately
    (`docs/ai-and-suppliers.md:34-42`,
    https://estimationpro.ai/tools/api). Cost benchmarks may be dated and are
    not necessarily live retail prices. The documented quote line-item schema
    does not yet specify per-item freshness or provider provenance
    (`docs/data-models.md:203-213`).
21. Zinc's server exposes order-related tools; the project must allowlist only
    required read/search tools (`docs/ai-and-suppliers.md:44-47`). Confirm
    current retailer coverage, pricing, credentials, and terms for Zinc,
    SerpApi, and macalc before implementation.
22. Promptfoo and golden datasets are specified
    (`docs/architecture.md:120`, `docs/ai-and-suppliers.md:3-5`) but `evals/`
    does not exist. No prompt, safety, or model regression eval has been run.

### Synthetic demo and documentation

23. The demo specifies 10,100 target and 10,140 actual LH, with direct costs
    of $312,824 and $314,104 respectively (`docs/synthetic-demo.md:32-44`).
    Daily quantities and hours agree with all eight package rows
    (`docs/synthetic-demo.md:46-57`). These are synthetic inputs, not wage
    benchmarks, fully loaded payroll costs, or real construction results.
24. The demo requires a perimeter, eight sub-zones, and representative GPS
    pins (`docs/synthetic-demo.md:5-16`), but exact coordinates, user records,
    and per-worker allocations are not supplied. Define reproducible synthetic
    values without presenting them as real-world evidence.
25. The current tracked-file secret-pattern check found no obvious matches,
    but it was limited and did not prove the absence of secrets in untracked
    files, binary assets, or history. Never put real credentials in the
    future `.env.example`.

## Proposed implementation sequence

These are proposals, not authorized implementation tasks:

1. **Local bootstrap:** create the smallest Next.js/TypeScript application,
   dependency manifest, development environment example, and documented local
   start and smoke check. No production deployment is required for this step.
2. **Access and persistence foundation:** define development service setup,
   Clerk roles and signed webhooks, MongoDB connection, project guards, and
   focused authorization tests.
3. **Domain and field data:** decide time-zone and historical-rate policies;
   implement models, immutable telemetry, independent GPS flags, reconciliation,
   and tests for edge cases.
4. **Reproducible warehouse demo:** seed deterministic polygons, users,
   attendance, allocations, and production consistent with all specified totals.
5. **Role-specific surfaces and offline behavior:** implement the specified
   interfaces without treating sample images as a visual contract; define and
   verify offline retry, privacy, camera, and sync behavior.
6. **AI, suppliers, and exports:** verify provider terms and credentials;
   implement advisory-only workflows, read-only supplier tools, safe exports,
   and Promptfoo evaluations.

For substantial approved work, create the corresponding `odd/tasks/` feature
document before implementation; none of the proposed tasks above has been
created or executed by this audit.

**Risk:** This audit assesses specifications and the observed working tree only.
Runtime security, data integrity, mobile behavior, external services, licensing,
and deployment remain unverified until implemented and tested.
