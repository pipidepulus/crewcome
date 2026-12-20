# System Architecture & Field Operation

## High-Level System Architecture

Current registration and Admin Route Handlers are under `/api/register` and
`/api/admin/*`. Production-report GET/POST and supervisor-review PATCH routes
are implemented under `/api/v1/projects/[id]/production-reports`. Worker
attendance punch endpoints, the Field client, and its offline queue are also
implemented under `/api/v1`.

```mermaid
flowchart TB
    subgraph Surfaces["User Surfaces"]
        ADM["Office Admin — Desktop CRM (/admin)<br/>Multi-Project, Maps, Rates, Exports, US Price Research"]
        SUP["Jobsite Supervisor — Field App (/supervisor)<br/>1 per Project: Punch Approvals, LH Allocation, Map Validation"]
        WRK["Field Worker — Mobile PWA (/field)<br/>Clock In/Out + Production + On-Demand GPS"]
    end

    subgraph Render["Render Standard Node (Next.js 16)"]
        PX["proxy.ts (Clerk middleware; not a role guard)"]
        API["Route Handlers: /api (registration/Admin), /api/v1 (production reports/attendance)"]
        GEO["Geo Service (Turf.js)"]
        AGT["AI Orchestrator (Responses API)"]
    end

    subgraph Cloud["Managed Services"]
        CLK["Clerk (Identity)"]
        MDB["MongoDB Atlas (GeoJSON fields, ACID Tx, MaterialQuotes)"]
        OPENAI["OpenAI Responses API (gpt-6-luna + web_search)"]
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
    AGT --> OPENAI
```

## Production Report API and Field Client Flow

Current registration and Admin endpoints remain under `/api`. Production
report GET/POST and supervisor-review PATCH are implemented under `/api/v1`.
The Field client retains pending submissions and photos in its IndexedDB queue.

```mermaid
sequenceDiagram
    actor Worker as Worker Phone (/field)
    participant PWA as PWA Client (IndexedDB)
    participant API as Production Report API (/api/v1/projects/{id}/production-reports)
    participant Geo as Geo Validator (Turf.js)
    participant DB as MongoDB Atlas

    Worker->>PWA: Tap Log Production (+ optional uploaded photo or AI-assisted draft)
    PWA->>Worker: Request one-time GPS (enableHighAccuracy: true)
    Worker-->>PWA: lat, lng, accuracyMeters, deviceCapturedAt
    Note over PWA: Retain pending submissions and photos in IndexedDB
    PWA->>API: Upload optional photo to GridFS
    PWA->>API: POST /api/v1/projects/{id}/production-reports + raw GPS
    API->>Geo: Validate Project perimeter and match a sub-zone
    Note over Geo: Evaluate accuracy and perimeter independently
    Geo-->>API: Primary status + all applicable flags + matchedZoneId
    Note over API: Accept low accuracy/outside perimeter; new reports cannot add external photo URLs
    API->>DB: Save ProductionReport; preserve submitted quantity/GPS and set review pending
    DB-->>API: 201 Created
    API-->>PWA: Return report and server-derived GPS flags
```

    ## Worker Attendance Punch and Review Flow

    Workers clock in and out from the Field app. Each submission captures GPS
    on-demand and can remain in the offline queue until it synchronizes. Closing a
    shift derives daily portions from elapsed time in the project's local time
    zone, including shifts that cross midnight or daylight-saving transitions.

    The supervisor's daily attendance response derives recorded duration from
    closed shift portions and exposes daily and per-shift totals as suggestions.
    They can prefill pending approval fields, but never approve a record
    automatically; the supervisor reviews and confirms or adjusts actual hours.
    The eight-hour limit applies to planned schedule capacity, not actual punch
    duration, so a recorded shift may be shorter or longer than eight hours.
    Supervisor approval updates the daily attendance record and its audit history;
    it does not rewrite the source shift timestamps or GPS telemetry.

## Role Hierarchy & Surface Separation

1. **Office Administrator (`admin` — Desktop CRM `/admin`)**:
   - Operates from office desktop; oversees multiple projects across the company.
   - Creates projects, draws GeoJSON perimeter & sub-zones on MapLibre, assigns **1 supervisor per project**, assigns workers, defines direct USD/LH labor rates, approves and allocates the supervisor's own hours, runs **US material quotes**, and downloads cross-project reports as CSV/JSON.
2. **Jobsite Supervisor (`supervisor` — Field App `/supervisor`)**:
   - Assigned as the single supervisor for a project (`Project.supervisorId`).
   - Does not record their own punches. Performs field validation: inspects worker GPS pins on the jobsite map, reviews punch-duration suggestions, approves/adjusts worker hours, allocates approved worker hours to work packages, and validates production reports. An admin reviews and allocates the supervisor's own hours if recorded; the supervisor cannot do so. Zero project-creation, rate-editing, quoting, or cross-project admin capabilities.
3. **Field Worker (`worker` — Mobile PWA `/field`)**:
   - Assigned jobsite only; records arrival/departure punches and submits production reports with on-demand GPS capture.

For GPS submissions, preserve both `LOW_GPS_ACCURACY` and `OUTSIDE_PERIMETER`
flags when both apply. The primary display status prioritizes low accuracy, then
outside perimeter, then verified; the supervisor can review all flags.

Clerk is the source of truth for user identity. MongoDB `UserProfile` is the
source of truth for the application's `role` and `companyId`. Every user-facing
Route Handler and Server Action must authenticate with Clerk `auth()`, load the
current user's profile from MongoDB, enforce the allowed profile role, and
check the applicable project assignment internally; do not rely solely on
`proxy.ts`. Do not use Clerk organization roles as application roles.

`requireCompanyRole` obtains the Clerk user ID, then reads the matching
`UserProfile` from MongoDB. A missing profile, disallowed role, or failed lookup
denies access. `requireProjectAccess` additionally verifies that the project
belongs to the profile's company and, for supervisors and workers, that the
profile is assigned to that project. Admin collection operations are company-
scoped; admin project operations must still verify project ownership.
Registration receipts are used by the registration flow but are not consulted
by the role guard.

The membership journal and recovery flow described below are isolated
prototypes, disconnected from `requireCompanyRole`; they do not grant
application roles or authorize access. If Clerk organization membership is
used by a separate identity workflow, it must not replace MongoDB
`UserProfile.role` as the application role source. The proposed flow records
revocation before Clerk removal. Revocation and cleanup require review because an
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
that isolation on Atlas and Render remains unproven. The model assumes atomic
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
Render's standard Node process does not guarantee unfinished cleanup will
continue after a response or process termination. Do not rely on deferred
cleanup for journal correctness.
The Clerk proxy initializes authentication for application paths other than
the public landing page and Next.js assets; it does not authorize requests.
Every protected handler and action must still enforce membership, role, and
project scope.

The project authorization guard first verifies Clerk identity and the
MongoDB `UserProfile` role, then checks the company, project, and applicable
profile assignment using a server-owned repository. The MongoDB repository
reads string IDs from the `companies`, `projects`, and `userprofiles`
collections, validates the fields it uses, and rejects duplicate company or
profile identities. Existing project-scoped admin handlers and the supervisor
jobsite page use this guard; future project handlers and actions must call it
independently. Never construct repository results from request payloads.

The public landing page supports self-registration for the existing company.
After Clerk verifies the user's primary email, `/api/register` creates an
application `UserProfile` with the `admin` role in the single company. It does
not grant an application role through Clerk organization membership. This is
not an isolated customer workspace: a registered profile receives access to
company-wide administrative data. If identity verification or profile
provisioning fails, deny access and surface the error.

The authentication flow exposes Clerk sign-in at `/sign-in` and registration
at `/sign-up`. After sign-in, `/access` checks the MongoDB profile role and
routes the user to the corresponding workspace. The admin, supervisor, and
field root pages remain placeholders; project-scoped admin pages and the
supervisor jobsite page also verify project ownership or assignment. Local
tests cover these guards, but live Clerk and MongoDB flows have not been
verified in this development environment.

MongoDB `UserProfile` records hold the application role, company assignment,
and Clerk user ID. Retrieve identity details such as names and email addresses
from Clerk when needed. Create the application profile for onboarding or
assignment, keyed by its Clerk ID, and retain historical references if a
Clerk user is unavailable. No Clerk role-synchronization webhook is required.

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
│   │   ├── client.ts                # Direct OpenAI Responses API client
│   │   ├── prompts/                 # Versioned developer instructions (code-first)
│   │   ├── tools/                   # Deterministic tools (MongoDB lookup, Turf geo, price-research validation)
│   │   └── workflows/               # fieldTriageAgent, attendanceAuditorAgent, materialQuoteAgent, executiveExportAgent
│   ├── lib/
│   │   ├── material-research.ts     # Predefined material catalog and web-research schemas
│   │   ├── mongodb.ts               # Singleton Mongoose connection + attachDatabasePool
│   │   ├── auth.ts                  # Clerk auth() + strict role & single-supervisor project guards
│   │   └── geo.ts                   # Turf.js geofence & GPS accuracy validation helpers
│   ├── models/                      # Mongoose schemas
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

Use Node.js 22.13 or later in the 22.x line for local development; Render pins
Node.js 22.23.5. From the
repository root:

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`. To verify the local build, run
`npm run build`, `npm run lint`, `npm run typecheck`, and `npm test`. The initial page is
only the application foundation; the specified authentication and role-based
workflows still need to be implemented.
MongoDB access uses standard process-level connections and driver-managed
pooling. The raw repository and Mongoose model paths currently maintain separate
connections for `MONGODB_URI`; account for both pools when sizing Atlas and
Render instances. Live Atlas behavior has not been verified.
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

The checked-in [`.env.example`](../.env.example) is the source of truth.
Material price research uses the existing `OPENAI_API_KEY` through the
Responses API `web_search` tool; no supplier-specific credentials are needed.