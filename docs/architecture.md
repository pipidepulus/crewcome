# System Architecture & Field Operation

## High-Level System Architecture

```mermaid
flowchart TB
    subgraph Surfaces["User Surfaces"]
        ADM["Office Admin — Desktop CRM (/admin)<br/>Multi-Project, Maps, Rates, Exports, US Material Quotes"]
        SUP["Jobsite Supervisor — Field App (/supervisor)<br/>1 per Project: Punch Approvals, LH Allocation, Map Validation"]
        WRK["Field Worker — Mobile PWA (/field)<br/>Clock In/Out + Production + On-Demand GPS"]
    end

    subgraph Vercel["Vercel Serverless (Next.js 16)"]
        PX["proxy.ts (Clerk Auth & Role Routing)"]
        API["/api/v1/* Route Handlers"]
        GEO["Geo Service (Turf.js)"]
        AGT["AI Orchestrator (Responses API)"]
        US["US Supplier Adapters"]
    end

    subgraph Cloud["Managed Services"]
        CLK["Clerk (Single Company Org + RBAC)"]
        MDB["MongoDB Atlas (2dsphere, ACID Tx, MaterialQuotes)"]
        GW["Vercel AI Gateway (BYOK -> gpt-6-luna)"]
        EXT["USA Suppliers<br/>(EstimationPro, SerpApi Home Depot, Zinc MCP)"]
    end

    ADM --> PX
    SUP --> PX
    WRK --> PX
    PX --> CLK
    PX --> API
    API --> GEO
    API --> MDB
    API --> AGT
    AGT --> GW
    AGT --> US
    US --> EXT
```

## Field Mobile PWA Flow (Phones on the Jobsite)

Workers and supervisors access the Next.js PWA directly in Chrome (Android) or Safari (iOS) via **"Add to Home Screen"** with persistent Clerk sessions (no App Store binary needed).

```mermaid
sequenceDiagram
    actor Worker as Worker Phone (/field)
    participant PWA as PWA Client (IndexedDB + Turf.js)
    participant API as /api/v1/attendance or /reports
    participant Geo as Geo Validator (Turf.js + 2dsphere)
    participant DB as MongoDB Atlas

    Worker->>PWA: Tap Clock-In / Log Production (+ optional photo or AI note)
    PWA->>Worker: Request one-time GPS (enableHighAccuracy: true)
    Worker-->>PWA: lat, lng, accuracyMeters, deviceCapturedAt
    Note over PWA: If offline, queue in IndexedDB preserving original timestamp & GPS
    PWA->>API: POST payload + raw GPS telemetry
    API->>Geo: Validate against Project perimeter & sub-zone polygons
    Note over Geo: Evaluate accuracy and perimeter independently
    Geo-->>API: Primary status + all applicable flags + matchedZoneId
    Note over API: Low accuracy and outside perimeter are allowed and flagged; note is optional
    API->>DB: Save immutable raw record + geofenceAudit
    DB-->>API: 201 Created
    API-->>PWA: Render Green / Amber / Red badge
```

## Role Hierarchy & Surface Separation

1. **Office Administrator (`admin` — Desktop CRM `/admin`)**:
   - Operates from office desktop; oversees multiple projects across the company.
   - Creates projects, draws GeoJSON perimeter & sub-zones on MapLibre, assigns **1 supervisor per project**, assigns workers, defines direct USD/LH labor rates, runs **US material quotes**, and exports cross-project reports (CSV/JSON/Webhooks) to external ERP/accounting/payroll systems.
2. **Jobsite Supervisor (`supervisor` — Field App `/supervisor`)**:
   - Assigned as the single supervisor for a project (`Project.supervisorId`).
   - Strictly field validation duties only: inspects worker GPS pins on the jobsite map, approves/adjusts raw worker punches, allocates approved daily hours to work packages, and validates production reports. Zero project-creation, rate-editing, quoting, or cross-project admin capabilities.
3. **Field Worker (`worker` — Mobile PWA `/field`)**:
   - Assigned jobsite only; records arrival/departure punches and submits production reports with on-demand GPS capture.

For GPS submissions, preserve both `LOW_GPS_ACCURACY` and `OUTSIDE_PERIMETER`
flags when both apply. The primary display status prioritizes low accuracy, then
outside perimeter, then verified; the supervisor can review all flags.

User-facing Route Handlers and Server Actions enforce Clerk `auth()`, role, and
applicable project assignment internally. The Clerk webhook instead verifies the
event signature before processing; it does not depend on a user session.

## Folder Structure



```text
crewcome/
├── src/
│   ├── app/
│   │   ├── (marketing)/             # Public overview & demo entry
│   │   ├── sign-in/ & sign-up/      # Clerk auth routes
│   │   ├── manual/                  # In-app Role-Aware User Manual (Admin, Supervisor, Worker)
│   │   ├── admin/                   # DESKTOP CRM (Office Admin only): multi-project, map builder, user/role assignment, exports, deep AI audit
│   │   ├── supervisor/              # JOBSITE VIEW (1 Supervisor per Project): attendance approval, LH allocation, map validation
│   │   ├── field/                   # MOBILE PWA (Worker): GPS-on-tap clock in/out, production report, camera, offline queue
│   │   └── api/
│   │       ├── v1/                  # Versioned REST Route Handlers (Zod + RBAC enforced)
│   │       └── webhooks/clerk/      # Clerk user/org sync
│   ├── agents/
│   │   ├── client.ts                # Vercel AI Gateway BYOK client (/v1/responses)
│   │   ├── prompts/                 # Versioned developer instructions (code-first)
│   │   ├── tools/                   # Deterministic tools (MongoDB lookup, Turf geo, US supplier connectors)
│   │   └── workflows/               # fieldTriageAgent, attendanceAuditorAgent, materialQuoteAgent, executiveExportAgent
│   ├── integrations/
│   │   └── us-suppliers/            # USA-only MaterialPricingProvider adapters (EstimationPro, SerpApi HomeDepot, Zinc MCP)
│   ├── lib/
│   │   ├── mongodb.ts               # Singleton Mongoose connection + attachDatabasePool
│   │   ├── auth.ts                  # Clerk auth() + strict role & single-supervisor project guards
│   │   └── geo.ts                   # Turf.js geofence & GPS accuracy validation helpers
│   ├── models/                      # Mongoose schemas & 2dsphere indexes
│   ├── services/                    # Domain services (projects, attendance, allocation, production, cost, exports, quotes)
│   ├── schemas/                     # Shared Zod schemas (API + Forms + AI Structured Outputs)
│   ├── db/seed/                     # Warehouse demo seed (including GeoJSON map polygons & sample pins)
│   └── components/                  # Desktop grids, MapLibre polygon editor/viewer, mobile field controls, manual reader
├── evals/                           # Promptfoo configs & golden datasets
├── docs/                            # Deep specs (architecture, ai-agents, geofencing, synthetic-demo)
├── odd/tasks/                       # ODD feature documents for substantial tasks
└── tests/                           # Vitest (unit/integration) & Playwright (Desktop + Mobile E2E)
```

## Local Development First

The first implementation milestone must run the application locally before deployment.
Document the actual installation, configuration, startup, and verification commands
when the application is created. Local development must preserve the same role,
project-scope, and audit requirements as deployment; it must not bypass authorization.
Use development credentials and non-production data for any required external services.
Local webhook delivery requires an externally reachable endpoint, as described in
the [Clerk webhook documentation](https://clerk.com/docs/guides/development/webhooks/overview).
GPS and service workers require a secure context. `localhost` is considered secure
on the device accessing it; testing from a phone against a computer over the network
requires a secure origin, such as HTTPS. See [MDN's secure context guidance](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts).

## Open implementation questions

Resolve these before implementing the affected behavior; the specifications do
not yet define the answers:

- Offline queue: retry deduplication, conflict resolution, local retention,
  privacy, and handling of queued photos.
- Clerk webhook: handling duplicate and out-of-order events after signature
  verification.
- Outbound export webhooks: destination validation, signing-key lifecycle,
  retries, and audit details.
- Demo seed: reproducible geometry, users, and worker allocations consistent
  with the [synthetic demo](synthetic-demo.md).

Before relying on implementation, verify role and project authorization at all
user-facing handlers and actions, webhook signature verification, mobile secure
contexts, domain invariants, provider access and terms, and AI output behavior.
Keep the embedded diagrams and their standalone counterparts synchronized.

## Environment Variables (`.env.example`)

These are planned configuration keys, not evidence that `.env.example` already exists.

```bash
MONGODB_URI=mongodb+srv://...
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...
CLERK_WEBHOOK_SECRET=whsec_...

AI_GATEWAY_API_KEY=vck_...
AI_PRIMARY_MODEL=openai/gpt-6-luna

ESTIMATIONPRO_API_BASE=https://estimationpro.ai/api/v1
SERPAPI_API_KEY=...
ZINC_MCP_URL=https://mcp.zinc.com/mcp
ZINC_API_KEY=...
```