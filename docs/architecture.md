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
    API --> CLK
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
    Note over API: Allow and flag low accuracy, outside perimeter, or both; note is optional
    API->>DB: Save immutable raw record + geofenceAudit
    DB-->>API: 201 Created
    API-->>PWA: Render Green / Amber / Red badge
```

## Role Hierarchy & Surface Separation

1. **Office Administrator (`admin` — Desktop CRM `/admin`)**:
   - Operates from office desktop; oversees multiple projects across the company.
   - Creates projects, draws GeoJSON perimeter & sub-zones on MapLibre, assigns **1 supervisor per project**, assigns workers, defines direct USD/LH labor rates, approves and allocates the supervisor's own hours, runs **US material quotes**, and downloads cross-project reports as CSV/JSON.
2. **Jobsite Supervisor (`supervisor` — Field App `/supervisor`)**:
   - Assigned as the single supervisor for a project (`Project.supervisorId`).
   - Records their own punches and performs field validation: inspects worker GPS pins on the jobsite map, approves/adjusts worker hours, allocates approved worker hours to work packages, and validates production reports. An admin reviews and allocates the supervisor's own hours; the supervisor cannot do so. Zero project-creation, rate-editing, quoting, or cross-project admin capabilities.
3. **Field Worker (`worker` — Mobile PWA `/field`)**:
   - Assigned jobsite only; records arrival/departure punches and submits production reports with on-demand GPS capture.

For GPS submissions, preserve both `LOW_GPS_ACCURACY` and `OUTSIDE_PERIMETER`
flags when both apply. The primary display status prioritizes low accuracy, then
outside perimeter, then verified; the supervisor can review all flags.

Clerk is the source of truth for identity, organization membership, and roles.
User-facing Route Handlers and Server Actions authenticate with Clerk `auth()`,
query Clerk directly for current organization membership and role, and enforce
the applicable project assignment internally; do not rely solely on `proxy.ts`
or a stale local role copy. Map Clerk organization roles explicitly to the
three application roles. If current membership or role cannot be verified,
deny access and report the error rather than falling back to cached permissions.
The server-side role guard uses `CLERK_ORGANIZATION_ID` to identify the single
company organization, reads its current membership directly from Clerk, and
accepts only the mapped `org:admin`, `org:supervisor`, and `org:worker` roles.
Missing configuration or a failed Clerk lookup denies access. This guard
does not replace checking a user's assignment to a project.
The Clerk proxy initializes authentication for application paths other than
the public landing page and Next.js assets; it does not authorize requests.
Every protected handler and action must still enforce membership, role, and
project scope.

The project authorization guard verifies the Clerk membership first, then
checks the company, project, and applicable profile and assignment using a
server-owned repository. The MongoDB repository reads string IDs from the
`companies`, `projects`, and `userprofiles` collections, validates the fields
it uses, and rejects duplicate company or profile identities. Integration
into the admin project and supervisor jobsite placeholder pages is in place;
future project handlers and actions must call it independently. Never construct
repository results from request payloads.

The public landing page supports self-registration for the existing company.
Successful registration grants the new account `admin` membership in the
single Clerk organization automatically. This is not an isolated customer
workspace: any registrant receives access to company-wide administrative
data. If membership provisioning or verification fails, deny access and
surface the error. Continue to verify the current membership and role in every
user-facing handler and action; no Clerk synchronization webhook is required.

The local authentication skeleton exposes Clerk sign-in at `/sign-in`.
Registration at `/sign-up` is explicitly unavailable until safe initial
company membership provisioning is implemented. Sign-in does not transfer
unknown OAuth users to sign-up. Clerk instance registration settings must
also be reviewed before deployment. After sign-in, `/access` verifies the
current company role and routes to its role-specific workspace. Those
workspaces are placeholders and verify the role again; they do not display
project data. Project assignment enforcement is still pending. Sign-in and
membership verification require a configured Clerk development instance and
have not yet been verified against one.

MongoDB `UserProfile` records hold application-specific data and a Clerk user
ID, not synchronized Clerk names, emails, roles, or account status. Retrieve
those identity details from Clerk when needed. Create the application profile
when needed for onboarding or assignment, keyed by its Clerk ID, and retain
historical references if a Clerk user is unavailable. No Clerk synchronization
webhook is required.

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
│   │       └── v1/                  # Versioned REST Route Handlers (Zod + RBAC enforced)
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

The application foundation requires Node.js 22.13 or later in the 22.x line,
or Node.js 24 or later, and npm. From the
repository root:

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`. To verify the local build, run
`npm run build`, `npm run lint`, `npm run typecheck`, and `npm test`. The initial page is
only the application foundation; the specified authentication and role-based
workflows still need to be implemented.
The MongoDB connection expects `MONGODB_URI`; it is not configured or tested
against a live database yet. It reuses a Mongoose connection and attaches the
MongoDB client to Vercel's pool management.
GPS and service workers require a secure context. `localhost` is considered secure
on the device accessing it; testing from a phone against a computer over the network
requires a secure origin, such as HTTPS. See [MDN's secure context guidance](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts).

## Offline synchronization and human review

Use human review for retries, suspected duplicates, conflicts, local retention,
privacy, and queued photos. Show the affected pending submissions and available
evidence; the worker controls retrying from the device, and the admin reviews
and resolves synchronization conflicts. The phone owner is responsible for
who can view the device; no separate shared-device privacy workflow is required.
User-facing services must still enforce authentication, role, and project
assignment. Workers review queued photos and local cleanup before those actions.
Never silently overwrite raw punches or GPS telemetry, discard unsynchronized
data, or treat a suspected duplicate as confirmed without review. Local cleanup
must not delete or change server-retained raw records.

- Keep pending punches and photos on the device and show their synchronization
  state to the worker. The browser may evict local data, so local retention
  cannot guarantee that pending submissions survive indefinitely.
- Give each submission a stable unique identifier that is reused on retry.
  The server must recognize an already saved submission and avoid creating a
  duplicate, including when the original response was lost. Persist the
  identifier and submission atomically. An identifier reused with different
  content is a conflict, not a confirmed duplicate.
- Show real conflicts and available evidence to the admin for resolution; do
  not overwrite the original data. Record the admin's resolution in an audit
  trail. The assigned supervisor reviews worker attendance; an admin reviews
  the supervisor's own attendance. Preserve pending items until synchronization
  is confirmed.
- Delete a local copy only after synchronization is confirmed and the worker
  authorizes its removal. Confirm that each queued photo was saved before
  allowing its local copy to be removed.

Human review does not replace reliable synchronization or authorization.

## Implementation checks

Use the reproducible geometry, users, and allocations defined in the
[synthetic demo](synthetic-demo.md).

Before relying on implementation, verify role and project authorization at all
user-facing handlers and actions, Clerk lookup failure handling, mobile secure
contexts, domain invariants, provider access and terms, and AI output behavior.
Keep the embedded diagrams and their standalone counterparts synchronized.

## Environment Variables (`.env.example`)

These are planned configuration keys, not evidence that `.env.example` already exists.

```bash
MONGODB_URI=mongodb+srv://...
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...
CLERK_ORGANIZATION_ID=org_...
AI_GATEWAY_API_KEY=vck_...
AI_PRIMARY_MODEL=openai/gpt-6-luna

ESTIMATIONPRO_API_BASE=https://estimationpro.ai/api/v1
SERPAPI_API_KEY=...
ZINC_MCP_URL=https://mcp.zinc.com/mcp
ZINC_API_KEY=...
```