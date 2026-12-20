# UI Specification (Routes, Surfaces, Components & States)

Images in `assets/` are examples only and are not the visual specification for these interfaces.

All UI surfaces use **Tailwind CSS + shadcn/ui** with English-only labels.
Clerk authenticates identity; role guards use MongoDB `UserProfile.role`.

## Public Landing Page

The public landing page acts as a sales funnel as well as an entry point for
the existing company. It presents crewcome's construction operations value,
shows benefits for admins, supervisors, and workers, and provides calls to
action to sign in and self-register. Do not include a sales contact form until
a contact service is connected. Use a responsive layout
with a header, a concise hero section, role-oriented benefits, and a footer
link to the manual.

Make the primary registration path clear: verified self-registrations join the
existing company as admins and do not create a separate customer workspace.

Self-registration creates an application profile in the single company after
Clerk verifies the user's primary email. The profile stores `role: "admin"` in
MongoDB `UserProfile`; Clerk organization membership is not used for application
authorization. Every registrant can access all projects and administrative
data; registration does not create a separate customer workspace. If identity
verification or profile provisioning fails, show the error and do not grant
access.

## 1. Office Admin Desktop CRM (`/admin/*`)
**Target Viewport**: Desktop (`>= 1024px`, persistent left sidebar + wide workspace).
**Access**: `role === "admin"` only.

| Route | Key Components & Features |
|---|---|
| `/admin` | **Company Project Portfolio**: Default Admin landing page. Show a searchable, status-filtered table with one row per company project and the columns Project, Status, Approved LH, Planned cost, Actual cost, and 7-day cost change. Include archive and restore actions in each row. Selecting a project opens its project workspace. Keep executive KPI cards and the planned-vs-actual chart off this entry screen. |
| `/admin/crew` | **Company Crew**: List company admins, supervisors, and workers; pre-register supervisors and workers by verified email, require a catalog trade for workers, and manage role and active status. Clerk emails an invitation after profile creation; admins can resend invitations to active, unlinked profiles. Accepting the invitation returns the person to Crewcome's `/sign-up` page, where the verified email links the saved profile and the person is sent to their workspace. Pending profiles can be assigned before their first PWA login. |
| `/admin/projects/new` & `/admin/projects/[id]/settings` | **Project Builder**: Form for project metadata (`address`, `usZipCode`, `usStateCode`), optional Nominatim `Locate on map` lookup with a temporary reference marker and read-only derived time zone, and an **Interactive MapLibre + OpenFreeMap Polygon Editor** (draw outer perimeter & named sub-zones). Shows OpenStreetMap and Esri attribution. The ordered wizard includes project details, site map and zones, crew and rates, work-package definitions, daily labor scheduling, and final review. Package definitions include `unit`, `plannedQuantity`, total person-hour `targetHours`, `primaryWorkerType`, and `subZoneId`; schedule entries explicitly assign a project worker to a work date and planned hours. Validate worker assignment/type, package-hour coverage, and each worker's combined daily hours across packages against a configurable per-worker limit (initial default: 8 hours). Activity windows remain references and never generate schedule entries. |
| `/admin/projects/[id]` | **Project Execution View**: Interactive MapLibre view of site pins, Work Package plan table with native units (actual production quantities are currently unavailable in Admin), Planned vs Actual Direct Cost (USD) breakdown, supervisor attendance approval and allocation, and **Deep AI Audit (`gpt-6-luna`)** trigger button. Other field monitoring is read-only. |
| `/admin/projects/[id]/quotes` | **Project Price-Research Workspace (Admin Only)**: Select one or more of 16 predefined construction materials and enter a quantity in each material's fixed unit. OpenAI Responses API `web_search` searches public US listings and returns only explicit USD prices tied to sources from the API response; source titles and URLs are shown as clickable links. Research creates a project-scoped, non-binding `MaterialQuote` draft with one result per selected material. The admin reviews and explicitly saves the report. Admins can rename draft or saved reports (title only) or delete a report after confirmation. Retired integration results are no longer modeled or shown; legacy records are not automatically deleted or migrated. This MVP does not calculate extended prices or totals, issue supplier quotes, accept quotes, place orders, or manage inventory. |
| `/admin/exports` | **Report Exports**: Filter across projects and dates, preview normalized JSON/CSV tables (`attendance_summary`, `labor_cost_usd`, `package_productivity`); package rows include planned quantities and currently report actual quantities as `null` with status `not_reported`. Download CSV/JSON (logged in `ReportExportLog`). Outbound export webhooks are out of scope for now. |

Price-research snapshots document web-listed results and source links. They are
not purchase records, supplier-issued quotes, or order confirmations.

Archiving changes only project status; it preserves the project and all linked
attendance, production, GPS, and cost history. New archives restore to their
saved status. A legacy archive without a saved status requires an Admin to
choose `planning`, `active`, or `completed`. Archived projects remain available
in the Admin portfolio's Archived filter but are omitted from active project
navigation and unavailable to supervisors and workers, including through
project APIs.

The Project Builder requires a site address and displays the time zone derived
from its geocoded location as read-only. The server independently derives the
zone when saving and blocks the save if it cannot resolve one unique time zone.
Admins cannot select or edit the zone. Changing the address may change the
derived zone; this does not automatically recalculate previously recorded work
dates, hours, or allocations. See
[project time zone](data-models.md#project-time-zone).

Rate changes apply to subsequent shifts, not shifts already started. Only an
admin can correct a historical rate, with a reason and audit trail. See
[historical costs](data-models.md#historical-costs).

Expose historical rate correction from each approved day's Admin cost panel.
The admin selects the shift, corrects its worker type, hourly rate, and
effective time, and enters a reason. Reject stale attendance versions. Preserve
approved hours and GPS telemetry, and require any confirmed daily cost split to
be reviewed again after a rate correction.

When a worker has shifts at different rates on the same day, the admin
consolidates their labor cost across work packages and unallocated hours. The
amounts must equal the daily total; this does not change supervisor-assigned
hours. Show consolidations needing review when their underlying hours,
allocations, or rates change.

For the assigned supervisor's own attendance, the admin reviews punches and
attendance flags, approves or adjusts hours, and allocates them using the same
reconciliation, correction, and audit controls as the worker workflow.

## 2. Jobsite Supervisor Field App (`/supervisor/*`)
**Target Viewport**: Tablet / Phone PWA (`375px–1024px`) + responsive laptop view. Top header shows assigned Jobsite name only (no company admin nav, no multi-project switcher unless assigned to another single project, no labor rates, no quoting).
**Access**: `role === "supervisor"` and `project.supervisorId === user._id`.

| Route | Key Components & Features |
|---|---|
| `/supervisor` | Verifies the current supervisor role and profile, then redirects when exactly one non-archived jobsite is assigned, lists only assigned non-archived jobsites when there are multiple, or shows an empty state when none are available. |
| `/supervisor/jobsites/[id]` | **Daily Field Command** with server-checked project assignment; archived projects are denied by the shared project-access guard. Four responsive tabs:<br>1. **Map**: MapLibre GL JS + OpenFreeMap showing the perimeter, named sub-zones, and submitted attendance/production GPS points (`Green` = verified, `Amber` = low accuracy, `Red` = outside perimeter). The accuracy threshold is project-configured and cannot exceed 50m. If both flags apply, amber is primary and both flags remain visible.<br>2. **Attendance**: Project-local work-date filter and worker daily attendance review. Show punch-derived recorded duration as a suggestion, plus available check-in/out timestamps and GPS flags. Prefill pending zero-hour approvals from recorded duration, but require the supervisor to review and save approval; do not cap actual hours at the planned eight-hour limit. Show persisted before/after audit history. The supervisor's own record is excluded and reviewed by an admin.<br>3. **Hours Allocation**: TanStack Table of approved worker records with per-worker Work Package allocation editor and bottom-sticky reconciliation: `Approved LH = Allocated LH + Unallocated LH`. The supervisor cannot allocate their own hours.<br>4. **Production**: Pending worker reports for the selected date, with quantity, notes, GPS flags, uploaded photos, and existing `photoUrl` links when present. Validate, optionally adjust quantity, or reject. |

### Attendance punch capture and review

The current attendance model stores one daily aggregate per project, worker, and
work date. The exact reconciliation is
`approvedHours === sum(allocatedPackageHours[].durationMs) + unallocatedHours`,
with all durations stored in integer milliseconds. Approval, allocation, and
rejection changes require a reason and persist the actor, timestamp, reason,
and previous/updated balance atomically. Stale writes return a conflict rather
than overwriting another review.

The current schema's optional `checkIn`/`checkOut` values are timestamps, not
the source of truth for worker punch history. Workers submit on-demand GPS
clock-in/out punches through the Field app; closed shifts preserve source
timestamps and telemetry and produce project-local daily portions. The
supervisor view derives daily and per-shift recorded durations from those
portions. They are suggestions only: approval remains a supervisor decision,
and the supervisor cannot record or approve their own punches. An admin reviews
and allocates the supervisor's own hours if recorded.

Actual recorded hours can be less than or greater than eight. The eight-hour
limit is for planned schedule capacity, not punch capture or supervisor
approval. Approval updates the daily attendance balance and audit history; it
does not rewrite source shift timestamps or GPS.

The supervisor approves hours before assigning them to packages. Unassigned
approved hours remain unallocated, allocations cannot exceed approved hours,
and each saved approval/allocation change requires a reason. If approved hours
are reduced below existing allocations, the approval operation must also
contain allocation corrections; the system never silently reduces package
hours. GPS status is review evidence, not proof of work completed.
See [daily hours reconciliation](data-models.md#daily-hours-reconciliation).

## 3. Field Worker Mobile PWA (`/field/*`)
**Target Viewport**: Mobile Phone (`360px–430px`), high-contrast sunlit palette, minimum `48px` touch targets, single-column layout.
**Access**: `role === "worker"` assigned to the project.

| Route | Key Components & Features |
|---|---|
| `/field` | **Shift & Action Hub**: Shows assigned active jobsite, current shift state (`Not Clocked In` / `Clocked In at HH:MM`), offline sync indicator (`Pending Sync: N` via IndexedDB), and two primary buttons: **Clock In / Clock Out** and **Log Production**. Archived projects are excluded from the list and blocked by the shared project-access guard for direct field/API requests. |
| `/field/punch` | **On-Demand GPS Punch**: Requests `navigator.geolocation.getCurrentPosition({ enableHighAccuracy: true })` on submit. Shows live accuracy (`±12m`) & local Turf.js preview (`In Zone` / `Outside Perimeter`). If outside or low accuracy, prompts optional short note instead of blocking. |
| `/field/report` | **Production Report + AI Quick Entry**: Select Work Package, enter quantity (in package's native unit), optional camera capture (`capture="environment"`), and optional **AI Quick Fill** input where worker types/dictates a note and `gpt-6-luna` fills a draft for one-tap confirmation. |

The production-report API is implemented at
`GET`/`POST /api/v1/projects/{id}/production-reports` and
`PATCH /api/v1/projects/{id}/production-reports/{reportId}`. The Field UI queues
offline submissions and photos. Uploaded photos are limited to 1 MiB. Existing
`photoUrl` links remain readable, but new reports cannot add external links.

Show pending punches and photos and their synchronization state. Let the worker
retry and authorize removal of local copies only after synchronization is
confirmed. Warn that browser storage may evict pending data. See
[offline synchronization and human review](architecture.md#offline-synchronization-and-human-review).

## 4. In-App User Manual (`/manual`)
**Target Viewport**: Responsive Desktop & Mobile.
**Access**: Public, including all authenticated roles (`admin`, `supervisor`,
`worker`). A shared User manual link is available on every page and opens the
manual in a new tab so the current page remains available.
- Role-tabbed interactive guide: **Office Admin Guide**, **Jobsite Supervisor Guide**, **Field Worker Guide**, **Warehouse Demo Walkthrough**, and **GPS & Troubleshooting FAQ**.
- Open the warehouse demo guide by default and keep every guide publicly
  available. Give actionable steps for currently implemented workflows; call
  out role boundaries, on-demand GPS review, synthetic demo data, and the
  browser-storage eviction risk for pending field submissions.