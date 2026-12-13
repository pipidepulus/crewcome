# UI Specification (Routes, Surfaces, Components & States)

Images in `assets/` are examples only and are not the visual specification for these interfaces.

All UI surfaces use **Tailwind CSS + shadcn/ui** with English-only labels.
Clerk authenticates identity; role guards use MongoDB `UserProfile.role`.

## Public Landing Page

The public landing page acts as a sales funnel as well as an entry point for
the existing company. It presents crewcome's construction operations value,
shows benefits for admins, supervisors, and workers, and provides calls to
action to contact sales, sign in, and self-register. Use a responsive layout
with a header, a concise hero section, role-oriented benefits, and a footer
link to the manual.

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
| `/admin` | **Multi-Project Executive Dashboard**: Active project cards (including `DEMO` badge on the 40,000 SF Warehouse), total approved LH across projects, direct USD labor spend chart (Recharts), and quick-action links. |
| `/admin/projects/new` & `/admin/projects/[id]/settings` | **Project Builder**: Form for project metadata (`usZipCode`, `usStateCode`), **Interactive MapLibre + OpenFreeMap Polygon Editor** (draw outer perimeter & named sub-zones), **Single Supervisor selector** (1 supervisor per project), Worker roster multi-select, Work Package CRUD (`unit`, `plannedQuantity`, `targetLH`, `primaryWorkerType`, `subZoneId`), and Direct Hourly Rate matrix (USD/LH). |
| `/admin/projects/[id]` | **Project Execution View**: Interactive MapLibre view of site pins, Work Package productivity table (native units only, never mixed), Planned vs Actual Direct Cost (USD) breakdown, supervisor attendance approval and allocation, and **Deep AI Audit (`gpt-6-luna`)** trigger button. Other field monitoring is read-only. |
| `/admin/projects/[id]/quotes` | **Project Price-Research Workspace (Admin Only)**: Enter a search query, requested quantity, and unit; query Zinc, Cintra Supply, SSG MFG, and Omnicost; show each provider's status and sourced prices. SSG requires a complete custom-part specification. Normal research never submits a Cintra RFQ; submission is a separate, explicitly confirmed action. The AI summarizes provider metadata but never receives or creates numeric prices. Research creates a draft `MaterialQuote`; the admin reviews it and explicitly saves the internal, project-scoped, non-binding snapshot. This MVP does not calculate extended prices or totals, issue supplier quotes, accept quotes, place orders, or manage inventory. |
| `/admin/exports` | **Report Exports**: Filter across projects and dates, preview normalized JSON/CSV tables (`attendance_summary`, `labor_cost_usd`, `package_productivity`), and download CSV/JSON (logged in `ReportExportLog`). Outbound export webhooks are out of scope for now. |

Price-research snapshots document provider results only. They are not purchase
records, supplier-issued quotes, or order confirmations.

The Project Builder detects a proposed time zone from the jobsite location and
asks the admin to confirm it or select the correct zone. If detection fails,
show the error and require a zone selection. Changing the zone does not
automatically recalculate previously recorded work dates, hours, or allocations.
Changes take effect when confirmed by the admin. See
[project time zone](data-models.md#project-time-zone).

Rate changes apply to subsequent shifts, not shifts already started. Only an
admin can correct a historical rate, with a reason and audit trail. See
[historical costs](data-models.md#historical-costs).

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
| `/supervisor` | Redirects to assigned project (`/supervisor/jobsites/[id]`) or lists only jobsites where user is the assigned `supervisorId`. |
| `/supervisor/jobsites/[id]` | **Daily Field Command**: 4 tabs:<br>1. **Map**: MapLibre GL JS + OpenFreeMap showing perimeter, sub-zones, and worker punch/report pins (`Green` = verified, `Amber` = low accuracy above the project's threshold, `Red` = outside perimeter). The threshold cannot exceed 50m. If both flags apply, the primary badge is amber and both flags are visible for review.<br>2. **Attendance**: Clock in and out with on-demand GPS; review worker raw punches (`rawCheckIn`/`rawCheckOut` shown alongside GPS badge). Supervisor can Approve, Adjust hours (mandatory reason), or Reject worker attendance; their own attendance is reviewed by an admin.<br>3. **Hours Allocation**: TanStack Table crew grid for bulk or per-worker assignment to Work Packages, with live reconciliation bar: `Approved LH = Allocated LH + Unallocated LH`; the supervisor cannot allocate their own hours.<br>4. **Production**: List of worker production reports with photo preview and Validate / Adjust Qty / Reject actions. |

The supervisor approves hours before assigning them. The daily approved total
includes the approved daily portions of all attendance records for the project,
worker, and work date. For intervals crossing local midnight, show each date's
portion for supervisor review and approval. Show actual elapsed time in
minutes without automatically rounding it to 15-minute blocks; retain
sub-minute precision when present. Show clock discrepancies as signals for
supervisor review, not proof of fraud, with their available evidence. The
supervisor may approve or adjust hours with a reason, or leave the review
pending if evidence is insufficient. Show unresolved time zones for review.
A clock-discrepancy signal does not block a punch. Show
unallocated hours automatically, prevent allocations above the approved total,
and require a reason for approval and allocation changes. If a reduced approval
falls below the allocated total, require allocation corrections as part of the
same operation.
See [daily hours reconciliation](data-models.md#daily-hours-reconciliation).

## 3. Field Worker Mobile PWA (`/field/*`)
**Target Viewport**: Mobile Phone (`360px–430px`), high-contrast sunlit palette, minimum `48px` touch targets, single-column layout.
**Access**: `role === "worker"` assigned to the project.

| Route | Key Components & Features |
|---|---|
| `/field` | **Shift & Action Hub**: Shows assigned jobsite, current shift state (`Not Clocked In` / `Clocked In at HH:MM`), offline sync indicator (`Pending Sync: N` via IndexedDB), and two primary buttons: **Clock In / Clock Out** and **Log Production**. |
| `/field/punch` | **On-Demand GPS Punch**: Requests `navigator.geolocation.getCurrentPosition({ enableHighAccuracy: true })` on submit. Shows live accuracy (`±12m`) & local Turf.js preview (`In Zone` / `Outside Perimeter`). If outside or low accuracy, prompts optional short note instead of blocking. |
| `/field/report` | **Production Report + AI Quick Entry**: Select Work Package, enter quantity (in package's native unit), optional camera capture (`capture="environment"`), and optional **AI Quick Fill** input where worker types/dictates a note and `gpt-6-luna` fills a draft for one-tap confirmation. |

The production-report API is implemented at
`GET`/`POST /api/v1/projects/{id}/production-reports` and
`PATCH /api/v1/projects/{id}/production-reports/{reportId}`. The Field UI and
offline queue remain planned. The API accepts `photoUrl` only as an HTTPS URL
reference; binary upload, storage, compression, and image-size policy are not
implemented.

Show pending punches and photos and their synchronization state. Let the worker
retry and authorize removal of local copies only after synchronization is
confirmed. Warn that browser storage may evict pending data. See
[offline synchronization and human review](architecture.md#offline-synchronization-and-human-review).

## 4. In-App User Manual (`/manual`)
**Target Viewport**: Responsive Desktop & Mobile.
**Access**: All authenticated roles (`admin`, `supervisor`, `worker`).
- Role-tabbed interactive guide: **Office Admin Guide**, **Jobsite Supervisor Guide**, **Field Worker Guide**, **Warehouse Demo Walkthrough**, and **GPS & Troubleshooting FAQ**.