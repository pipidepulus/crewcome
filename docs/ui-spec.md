# UI Specification (Routes, Surfaces, Components & States)

Images in `assets/` are examples only and are not the visual specification for these interfaces.

All UI surfaces use **Tailwind CSS + shadcn/ui** with English-only labels and Clerk role guards.

## 1. Office Admin Desktop CRM (`/admin/*`)
**Target Viewport**: Desktop (`>= 1024px`, persistent left sidebar + wide workspace).
**Access**: `role === "admin"` only.

| Route | Key Components & Features |
|---|---|
| `/admin` | **Multi-Project Executive Dashboard**: Active project cards (including `DEMO` badge on the 40,000 SF Warehouse), total approved LH across projects, direct USD labor spend chart (Recharts), and quick-action links. |
| `/admin/projects/new` & `/admin/projects/[id]/settings` | **Project Builder**: Form for project metadata (`usZipCode`, `usStateCode`), **Interactive MapLibre + OpenFreeMap Polygon Editor** (draw outer perimeter & named sub-zones), **Single Supervisor selector** (1 supervisor per project), Worker roster multi-select, Work Package CRUD (`unit`, `plannedQuantity`, `targetLH`, `primaryWorkerType`, `subZoneId`), and Direct Hourly Rate matrix (USD/LH). |
| `/admin/projects/[id]` | **Project Execution View (Read-Only Field Monitor + Reports)**: Interactive MapLibre view of site pins, Work Package productivity table (native units only, never mixed), Planned vs Actual Direct Cost (USD) breakdown, and **Deep AI Audit (`gpt-6-luna`)** trigger button. |
| `/admin/quotes` | **US Material Quoting Workspace (Admin Only)**: Select project/work package + enter material scope, quantities or dimensions -> AI (`gpt-6-luna`) extracts inputs and calls deterministic [calculation functions](ai-and-suppliers.md#material-quantity-and-quote-calculations) + queries US pricing and benchmark providers (`EstimationPro`, `SerpApi Home Depot`, `Zinc MCP`) -> review inputs, quantities, units, sources and itemized USD quote -> click **Save Quote Snapshot** to `material_quotes`. Request missing inputs; show provider usage, limits, reset times and quota warnings when known; label estimates, unavailable sources, and incomplete drafts. Provider use remains subject to its licensing terms and the [quota controls](ai-and-suppliers.md#provider-quota-controls). |
| `/admin/exports` | **External Integration & Report Exports**: Filter across projects and dates, preview normalized JSON/CSV tables (`attendance_summary`, `labor_cost_usd`, `package_productivity`), download CSV/JSON, or dispatch signed JSON webhook to external ERP/payroll systems (logged in `ReportExportLog`). |

## 2. Jobsite Supervisor Field App (`/supervisor/*`)
**Target Viewport**: Tablet / Phone PWA (`375px–1024px`) + responsive laptop view. Top header shows assigned Jobsite name only (no company admin nav, no multi-project switcher unless assigned to another single project, no labor rates, no quoting).
**Access**: `role === "supervisor"` and `project.supervisorId === user._id`.

| Route | Key Components & Features |
|---|---|
| `/supervisor` | Redirects to assigned project (`/supervisor/jobsites/[id]`) or lists only jobsites where user is the assigned `supervisorId`. |
| `/supervisor/jobsites/[id]` | **Daily Field Command**: 4 tabs:<br>1. **Map**: MapLibre GL JS + OpenFreeMap showing perimeter, sub-zones, and worker punch/report pins (`Green` = verified, `Amber` = low accuracy above the project's threshold, `Red` = outside perimeter). The threshold cannot exceed 50m. If both flags apply, the primary badge is amber and both flags are visible for review.<br>2. **Attendance**: Queue of worker raw punches (`rawCheckIn`/`rawCheckOut` shown alongside GPS badge). Supervisor can Approve, Adjust hours (mandatory reason), or Reject.<br>3. **Hours Allocation**: TanStack Table crew grid for bulk or per-worker assignment to Work Packages, with live reconciliation bar: `Approved LH = Allocated LH + Unallocated LH`.<br>4. **Production**: List of worker production reports with photo preview and Validate / Adjust Qty / Reject actions. |

## 3. Field Worker Mobile PWA (`/field/*`)
**Target Viewport**: Mobile Phone (`360px–430px`), high-contrast sunlit palette, minimum `48px` touch targets, single-column layout.
**Access**: `role === "worker"` assigned to the project.

| Route | Key Components & Features |
|---|---|
| `/field` | **Shift & Action Hub**: Shows assigned jobsite, current shift state (`Not Clocked In` / `Clocked In at HH:MM`), offline sync indicator (`Pending Sync: N` via IndexedDB), and two primary buttons: **Clock In / Clock Out** and **Log Production**. |
| `/field/punch` | **On-Demand GPS Punch**: Requests `navigator.geolocation.getCurrentPosition({ enableHighAccuracy: true })` on submit. Shows live accuracy (`±12m`) & local Turf.js preview (`In Zone` / `Outside Perimeter`). If outside or low accuracy, prompts optional short note instead of blocking. |
| `/field/report` | **Production Report + AI Quick Entry**: Select Work Package, enter quantity (in package's native unit), optional camera capture (`capture="environment"`), and optional **AI Quick Fill** input where worker types/dictates a note and `gpt-6-luna` fills a draft for one-tap confirmation. |

## 4. In-App User Manual (`/manual`)
**Target Viewport**: Responsive Desktop & Mobile.
**Access**: All authenticated roles (`admin`, `supervisor`, `worker`).
- Role-tabbed interactive guide: **Office Admin Guide**, **Jobsite Supervisor Guide**, **Field Worker Guide**, **Warehouse Demo Walkthrough**, and **GPS & Troubleshooting FAQ**.