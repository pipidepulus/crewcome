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
The current guard admits existing members using their verified Clerk role; it
does not check provisioning receipts. Registration and the receipt-based
membership services are disconnected. Before connecting them, the guard must
require a completed receipt matching the Clerk membership, and existing members
must be bootstrapped safely. Without that gate, an incomplete provisioning
attempt could leave a Clerk membership with access.

All membership creation, removal, and role changes must be managed through
the app rather than directly in Clerk. The proposed flow records revocation
before Clerk removal. Revocation and cleanup require review because an
in-flight creation may finish after removal; an ambiguous attempt must not
adopt an unrelated membership. If a completion response is lost, the service
checks the matching receipt; if that check is unavailable, the result remains
uncertain. Restoring an older database backup can restore an obsolete receipt.
A restore gate and reconciliation procedure are required before enabling
receipt-based access. The approved recovery approach is manual: block protected
access throughout a restore, reconcile memberships and receipts, and reopen
access only after review. The blocking mechanism and reconciliation procedure
are not implemented; an old backup alone cannot establish which memberships
were revoked after it was taken.

A proposed recovery protocol uses a global gate and a transactional generation
fence, but neither is implemented. A deterministic model demonstrates that
restoring an old database while application clients can reach it can reinstate
an old fence and let an already-admitted request write. The restored database
must remain isolated until a fresh fence is installed; how to enforce and verify
that isolation on Atlas and Vercel remains unproven. The model assumes atomic
fence-and-data transactions and does not verify real database or Clerk behavior.
Each recovery also needs a never-reused generation, a trusted baseline, and
reconciliation of a frozen journal. Writes submitted before freezing can still
finish or have an unknown outcome; a mechanism to stop new writes and prove
that outstanding writes have settled is not implemented. An uncertain attempt
or unverified baseline prevents reopening in the model.
The model also assumes generation history and outstanding-write coordination
survive process restarts in independent storage. That durable coordination is
not implemented or established by the current insert-only journal.
Additional simulations distinguish an operator-owned global gate from mutable
application coordination, require both fence confirmations before closure, and
leave ambiguous membership operations unresolved despite an operator review or
a later membership lookup. These are modeled rules, not verified permissions
or evidence that Atlas or Clerk enforce them.
The model also assumes a correlated provider success can be recorded through a
separate operator-controlled recovery evidence path after the normal journal is
frozen, invalidating any earlier review. Neither that evidence path nor the
availability and reliability of such correlation in Clerk has been established.
An additional cutover model checks simulated closure, journal draining, public
and private routes, existing connections, operator access, and confirmation of
the fresh fence before routing. It demonstrates that a previously admitted
request can write if an old connection reaches the restored fence before its
replacement. Its route, credential, confirmation, and recovery-state values
are assumed inputs. It tracks used generations across simulated restarts and
rejects an earlier request after a different generation is installed, assuming
the history survives independently. It is not evidence of real isolation,
permissions, durable state, generation uniqueness, or atomic database behavior.
Provider uncertainty still prevents reopening; Clerk support confirmation
remains pending. The cutover model invalidates reconciliation and review when
uncertainty is recorded or resolved and blocks reopening while any modeled
operation remains uncertain. It assumes resolution evidence exists and does
not implement a recovery evidence channel.

The isolated recovery coordination primitives can write and read a blocked
operator gate, reserve generation IDs, and record or page pending operation
IDs. The disconnected initializer requests three collections with a strict
identity validator and a non-partial, non-sparse unique `claimId` index. Each
identity is required to equal `_id`; no injected uniqueness callback is used.
Collection and index creation request majority acknowledgement. The initializer
returns no stores if any collection or index creation fails.
MongoDB may report success when an existing collection has the same options;
the initializer rejects a nonempty collection observed during setup, but this
check does not exclude concurrent writes or prove exclusive access. It cannot
open an existing nonempty registry after restart, repair partial setup, or delete
data; an operator must investigate an interrupted or uncertain setup.
These constraints and their behavior during sharding have only been exercised
with mocks, not MongoDB. They are not yet evidence that production storage,
access controls, or topology changes are safe.

Restricting index, validator and collection changes, preserving the complete
registry, maintaining a single authoritative instance, and verifying effective
privileges remain prerequisites. The initializer uses the provisioning database
connection for the returned stores; it does not establish a separate least-
privilege runtime identity and must not be used in production as-is. Writes request majority acknowledgement; a timeout
leaves the outcome uncertain. The primitives have no reopening, operation
resolution, or drain-certification method. They are disconnected from handlers,
the existing journal, and live services: writing a blocked gate does not yet
block application access, order concurrent operations, or prove that previous
operations have settled. The operator collections and pending-operation
collection require separately verified privileges and independent storage.
Generation uniqueness also requires preserving the complete registry across
restores. Subsequent pages also query for non-string identifiers so malformed
records are validated rather than omitted by string cursor comparisons. This
behavior is tested with mocks, not a live database. Gate reads validate the
known fields and ignore additional fields without removing them. A paginated
read is not proof of a drained or complete set.

An isolated membership journal component records attempts and outcomes using
insert-only operations and majority write acknowledgement. It can read an event
by ID or page through one user's events or the whole journal; ID ordering is not
operation order. Recovery must stop and drain journal writes before pagination.
An isolated service records an acknowledged attempt before provisioning or
revocation and records the outcome afterward; it is not connected to handlers
or live services. A deterministic per-user, per-action attempt ID prevents a
second operation after an attempt is recorded, including an uncertain result.
This also blocks later attempts after a successful operation or a failed
revocation receipt write; reviewed recovery and any future reactivation
workflow must resolve that limitation before use. Events created by the service
include the organization and any confirmed membership ID, but older journal
entries may not contain the organization. Revocation remains review-required:
a Clerk creation request may take effect after its caller reports an error and
after removal has completed. The current Clerk-only guard cannot prevent that
late membership from gaining access, so these operations must remain disconnected
until an access gate and reconciliation procedure address it. The proposed
deployment uses a separate Atlas cluster
with independent backups and an application database role limited to inserts
and reads; a privileged Atlas administrator can still alter the journal. Before
integration, configure and verify the separate cluster, trusted initial
baseline, operation ordering, ambiguous-outcome handling, restore gate, and
reconciliation. Missing or uncertain evidence must not authorize access.
Journal write-concern timeouts can leave the write outcome unknown. The journal
connection requires `MONGODB_JOURNAL_URI` and bounds server selection, pool
checkout, and socket waits; its configuration does not prove that the target
cluster is separate from the application cluster. Atlas SRV and TXT DNS lookups
occur before server selection. The journal connector returns an error after five
seconds even if DNS is still pending; it does not cancel the driver's attempt.
It blocks retries until that attempt settles and the client closes. A failed
late cleanup is logged and blocks further attempts in that process. If the
driver never settles, retries remain blocked until the process is restarted.
Vercel `waitUntil` keeps cleanup running after a response only within the
function's maximum duration; termination can still interrupt cleanup.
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
single Clerk organization automatically, after its primary email is verified.
This is not an isolated customer
workspace: any registrant receives access to company-wide administrative
data. If membership provisioning or verification fails, deny access and
surface the error. Continue to verify the current membership and role in every
user-facing handler and action; no Clerk synchronization webhook is required.

The local authentication skeleton exposes Clerk sign-in at `/sign-in`.
Registration at `/sign-up` is explicitly unavailable until safe initial
company membership provisioning is implemented. A signup must establish a
trusted server-owned eligibility receipt before it can be claimed; that
eligibility flow is not yet implemented. Sign-in does not transfer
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

The disconnected attendance interval splitter uses the runtime's time-zone
data and has not been validated for all historical dates or time-zone changes.
One historical offset differs between the local ICU and system time-zone
databases. Its hourly probing also assumes offset changes are not closer than
an hour. Do not use the calculation for approvals until those limits and the
deployment's time-zone data are resolved. It yields between batches for long
intervals, but total processing time and output size remain unbounded.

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