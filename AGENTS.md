# AGENTS.md

## Project Overview

crewcome - a construction operations MVP for one company, focused on confirmed jobsite attendance, labor-hour allocation, and measurable production. It is not payroll software.


## Proposed Tech Stack

These technologies are proposals from the original brief, not confirmed implementation decisions.

| Layer | Technology |
|-------|------------|
| Web + API | Next.js 16 (App Router), React 19, TypeScript |
| Mobile | Expo 57, React Native (Android & iOS) |
| Database | MongoDB + Mongoose (replica set, atomic multi-document transactions) |
| Validation | Zod (shared schemas across web, mobile, and API) |
| Testing | Vitest + Playwright (unit, integration, E2E) |
| Auth | Server-authoritative sessions, HTTP-only cookies, email OTP, TOTP MFA, device-bound mobile tokens |
| Deployment | Self-managed VPS, PM2, GitHub Actions |

## Folder Structure (proposed)

```
presentee/
├── apps/
│   ├── web/                 # Next.js 16 — public site, admin CRM, API /api/v1
│   │   ├── src/
│   │   │   ├── app/
│   │   │   │   ├── (marketing)/
│   │   │   │   ├── app/         # /app: Company Admin CRM
│   │   │   │   ├── auth/        # Login, register, OTP, MFA
│   │   │   │   └── api/
│   │   │   │       └── v1/      # Versioned REST API
│   │   │   ├── lib/
│   │   │   │   ├── mongoose.ts  # MongoDB connection
│   │   │   │   └── auth.ts      # Session / cookie helpers
│   │   │   ├── models/          # Mongoose models
│   │   │   ├── services/        # Domain services: attendance, leave, payroll, geofence
│   │   │   ├── schemas/         # Zod schemas
│   │   │   ├── components/      # Shared UI
│   │   │   └── types/           # TypeScript types
│   │   ├── package.json
│   │   └── ...
│   └── mobile/              # Expo 57 + React Native
│       ├── src/
│       ├── package.json
│       └── ...
├── packages/
│   └── shared/              # Shared types and Zod schemas (web + mobile + API)
├── docker-compose.yml       # Local MongoDB for development
└── .env.example
```

## Approved MVP Concept

This is the approved product direction so far, not a final database schema or complete feature specification.

### Company and jobsites

- The product models one construction company as its root, with multiple jobsites. This MVP is not a multi-company SaaS platform.
- A jobsite is the operating unit: it has its own location perimeter, crew assignments, attendance review, work packages, and production reports.
- In this brief, a "project" means a construction project/jobsite, not a software project. Users can create and configure additional projects within the company, including direct hourly labor rates by worker type.
- Employees belong to the company and may be assigned to jobsites. Attendance and production records are associated with both the employee and the relevant jobsite.
- Each jobsite has its own geofence/perimeter. Its shape, size, and GPS tolerance are not yet defined.

### Attendance and labor-hour allocation

- Each worker records arrival and departure at the jobsite; a supervisor confirms the records.
- Preserve the original punches and audit supervisor approvals and corrections.
- After attendance is approved, the supervisor allocates daily hours to work packages. Crew hours can be allocated in bulk, with per-worker adjustments where needed.
- One labor-hour (LH) is one person's hour. For each worker and day, approved hours must reconcile with work-package allocations plus any explicitly unallocated hours. Unallocated hours remain in jobsite labor and cost totals but do not count toward work-package productivity.
- Users define direct hourly labor rates by worker type for each project. Project labor cost is based on approved hours and those project-specific rates.
- These rates are not fully loaded labor costs. Payroll taxes, benefits, and other payroll burdens, as well as payroll calculations and payments, remain with the company's payroll system.
- Labor-cost reports use USD. Demo rates are arbitrary synthetic placeholders, not actual wage data or industry benchmarks.

### Agreed report outcomes

- Approved labor-hours by work package.
- Planned versus actual completed quantity by work package, using that package's own unit. Do not add unlike units into an unweighted overall progress percentage.
- Productivity by work package: actual completed quantity divided by approved hours allocated to that package, compared with planned quantity divided by target labor-hours.
- Project labor-cost reports in USD, based on user-defined direct hourly rates by worker type. Demo rates are synthetic placeholders, not actual wages or industry benchmarks.
- A separate time-phased schedule baseline has not been approved; do not infer schedule delay from the synthetic activity dates alone.
- Materials flow and inventory are deferred. Do not treat purchasing, receiving, or warehouse inventory management as part of this MVP baseline.

### Synthetic warehouse demonstration

All scenario values below, including the hourly rates, are synthetic demonstration data, not a construction estimate, budget, wage reference, or industry benchmark. This warehouse is the active demo project shown to the client for report review; its "actual" quantities, hours, and labor costs are simulated.

- Scenario: a 40,000 SF distribution warehouse with six loading dock positions.
- The demonstration covers only the eight work packages below; it does not represent a complete turnkey warehouse. HVAC, general plumbing, paving, offices, and commissioning are excluded; sprinkler piping is included as separate fire-protection work. Electrical rough-in is assumed complete before the modeled high-bay light installation.
- Units: CY = cubic yards; SF = square feet; ST = short tons (2,000 lb); LF = linear feet; EA = each; LH = labor-hours.

Synthetic hourly rates for the active demo (direct USD per LH):

| Worker type | Demo rate |
|---|---:|
| General laborer | $22 |
| Heavy equipment operator | $30 |
| Concrete finisher | $32 |
| Ironworker / steel erector | $36 |
| Roofer | $30 |
| Exterior panel installer | $32 |
| Fire sprinkler fitter | $36 |
| Loading dock installer | $34 |
| Electrical / lighting installer | $34 |

These are arbitrary demo inputs and exclude fully loaded payroll costs. The daily demo data records aggregate LH by work package, not actual hours by worker type. For a reproducible synthetic cost report, allocate 20% of each package's LH to general laborers and 80% to the package's primary worker type in the cost table below. Apply the same mix to target and actual LH. All provided daily actual LH values divide into whole-hour shares under this assumption. This is a demo-only staffing assumption, not recorded crew composition.

| Work package | Planned quantity | Target LH | Actual quantity | Actual LH | Activity window |
|---|---:|---:|---:|---:|---|
| Site grading | 12,000 CY | 480 | 12,000 CY | 480 | 2026-10-05 to 2026-10-07 |
| Concrete slab | 40,000 SF | 1,600 | 40,000 SF | 1,500 | 2026-10-13 to 2026-10-16 |
| Structural steel erection | 240 ST | 2,400 | 240 ST | 2,450 | 2026-10-26 to 2026-10-29 |
| Roof installation | 42,000 SF | 2,100 | 42,000 SF | 2,170 | 2026-11-02 to 2026-11-05 |
| Exterior wall panels | 24,000 SF | 1,200 | 24,000 SF | 1,200 | 2026-11-02 to 2026-11-05 |
| Main sprinkler piping | 8,000 LF | 1,600 | 8,000 LF | 1,600 | 2026-11-09 to 2026-11-12 |
| Complete loading docks | 6 EA | 240 | 6 EA | 260 | 2026-11-09 to 2026-11-11 |
| High-bay light fixtures | 240 EA | 480 | 240 EA | 480 | 2026-11-16 to 2026-11-19 |
| **Total (labor hours only)** | - | **10,100** | - | **10,140** | **+40 LH (+0.4%)** |

Daily synthetic actuals (output / approved LH):

| Work package | Daily actuals |
|---|---|
| Site grading | 2026-10-05: 4,000 CY / 170 LH; 2026-10-06: 3,600 CY / 150 LH; 2026-10-07: 4,400 CY / 160 LH |
| Concrete slab | 2026-10-13: 8,000 SF / 320 LH; 2026-10-14: 10,000 SF / 380 LH; 2026-10-15: 10,000 SF / 390 LH; 2026-10-16: 12,000 SF / 410 LH |
| Structural steel erection | 2026-10-26: 60 ST / 620 LH; 2026-10-27: 60 ST / 600 LH; 2026-10-28: 60 ST / 610 LH; 2026-10-29: 60 ST / 620 LH |
| Roof installation | 2026-11-02: 10,000 SF / 520 LH; 2026-11-03: 10,000 SF / 520 LH; 2026-11-04: 10,000 SF / 530 LH; 2026-11-05: 12,000 SF / 600 LH |
| Exterior wall panels | 2026-11-02: 6,000 SF / 280 LH; 2026-11-03: 6,000 SF / 300 LH; 2026-11-04: 6,000 SF / 300 LH; 2026-11-05: 6,000 SF / 320 LH |
| Main sprinkler piping | 2026-11-09: 2,000 LF / 420 LH; 2026-11-10: 2,000 LF / 400 LH; 2026-11-11: 2,000 LF / 390 LH; 2026-11-12: 2,000 LF / 390 LH |
| Complete loading docks | 2026-11-09: 2 EA / 90 LH; 2026-11-10: 2 EA / 80 LH; 2026-11-11: 2 EA / 90 LH |
| High-bay light fixtures | 2026-11-16: 60 EA / 130 LH; 2026-11-17: 60 EA / 120 LH; 2026-11-18: 60 EA / 120 LH; 2026-11-19: 60 EA / 110 LH |

Synthetic direct labor cost for the active demo, based on the stated 20% general laborer / 80% primary worker mix:

| Work package | Primary worker type | Blended rate | Target direct cost | Actual direct cost |
|---|---|---:|---:|---:|
| Site grading | Heavy equipment operator | $28.40/LH | $13,632 | $13,632 |
| Concrete slab | Concrete finisher | $30.00/LH | $48,000 | $45,000 |
| Structural steel erection | Ironworker / steel erector | $33.20/LH | $79,680 | $81,340 |
| Roof installation | Roofer | $28.40/LH | $59,640 | $61,628 |
| Exterior wall panels | Exterior panel installer | $30.00/LH | $36,000 | $36,000 |
| Main sprinkler piping | Fire sprinkler fitter | $33.20/LH | $53,120 | $53,120 |
| Complete loading docks | Loading dock installer | $31.60/LH | $7,584 | $8,216 |
| High-bay light fixtures | Electrical / lighting installer | $31.60/LH | $15,168 | $15,168 |
| **Total direct labor cost** | - | - | **$312,824** | **$314,104** |

The demo's actual direct labor cost is $1,280 (+0.41%) above the target direct cost. These totals are exact for the synthetic rates and staffing assumption above; they are not actual construction costs or fully loaded payroll costs.

Open decisions include attendance exceptions and breaks, missing punches, GPS accuracy and tracking behavior, and offline operation.

## Coding Rules

- All code, identifiers, comments, UI strings, and error messages: **English only**.
- Conventional commits only (`feat:`, `fix:`, `docs:`, etc.). No AI attribution (`Co-Authored-By`).
- Test-first when applicable: observe **RED → GREEN → REFACTOR**.
- Every code change closes with a `Risk:` line (`Risk: item N (reason)` or `Risk: none`).
- Company/jobsite isolation: scope each jobsite operation to the authenticated company and an authorized jobsite.
- No repository-wide formatters, generators, or installs inside delegated writers unless explicitly authorized.

## Environment Variables (placeholders until `.env.example` exists)

```
MONGODB_URI=mongodb://localhost:27017/crewcome
NEXTAUTH_SECRET=...
MAIL_FROM=...
MAIL_API_KEY=...
```

## Workflow (Organic Driven Development)

1. **Authorize** — confirm explicit change intent before writing anything.
2. **Explore** — read existing code and requirements proportionately.
3. **Resolve uncertainty** — one focused clarification if a real product decision is open.
4. **Classify** — small (inline) vs large (feature document `odd/tasks/<feature>.md`).
5. **Implement** — task by task, tests and docs alongside behavior.
6. **Close** — report verified outcome, failures, and next steps.

## Source Materials

This file is a provisional product brief based on client conversations. The Approved MVP Concept section records decisions confirmed so far; it is not a complete feature specification. Screenshots in `assets/` are UI references, not an implementation or a complete specification. Confirm their displayed values and behaviors before treating them as requirements.
