# Domain Data Structures (MongoDB + Mongoose + Zod)

See [Entity Relationships](entity-relationships.md) for diagrams of the
document references and embedded data.

## Strict Role Rules

- **Office administrator (`admin`)**: Uses `/admin` to manage multiple projects,
  draw perimeters and zones, assign exactly one supervisor and the workers per
  project, set USD labor rates, approve and allocate the supervisor's own hours,
  review quotes, and export reports.
- **Jobsite supervisor (`supervisor`)**: Uses `/supervisor` only for assigned
  projects. Records their own punches; approves or adjusts worker punches,
  allocates worker hours, and validates production and GPS flags. Cannot approve
  or allocate their own hours, or manage projects, rates, supervisor assignments,
  quotes, or company-wide exports.
- **Field worker (`worker`)**: Uses `/field` on an assigned jobsite to record
  punches and production reports with on-demand GPS.

## Core Data Structures

Mongoose models live in `src/lib/models/`; associated Zod request schemas are
colocated or defined in adjacent `src/lib/*-validation.ts` modules.


```typescript
// 1. GeoJSON & Telemetry Primitives
export interface GeoJSONPolygon {
  type: "Polygon";
  coordinates: number[][][]; // [[[lng, lat], ...]] — closed ring, validated with Turf.js
}

export interface GpsTelemetry {
  lat: number;
  lng: number;
  accuracyMeters: number;
  deviceCapturedAt: Date;
  serverReceivedAt: Date;
  syncedOffline?: boolean;
}

export type GeofenceStatus =
  | "VERIFIED_IN_ZONE"
  | "LOW_GPS_ACCURACY"
  | "OUTSIDE_PERIMETER";

export type GeofenceFlag = "LOW_GPS_ACCURACY" | "OUTSIDE_PERIMETER";

export type WorkerType =
  | "general_laborer"
  | "heavy_equipment_operator"
  | "concrete_finisher"
  | "ironworker_steel_erector"
  | "roofer"
  | "exterior_panel_installer"
  | "fire_sprinkler_fitter"
  | "loading_dock_installer"
  | "electrical_lighting_installer";

export type PackageUnit = "CY" | "SF" | "ST" | "LF" | "EA";

// 2. Company (Single Root Entity)
export interface Company {
  _id: string;
  clerkOrgId: string;
  name: string;
  defaultCurrency: "USD";
  createdAt: Date;
}

// 3. UserProfile (Application-specific data linked to Clerk)
export interface UserProfile {
  _id: string;
  companyId: string;
  clerkUserId: string;
  role: "admin" | "supervisor" | "worker";
  workerType?: WorkerType; // Required for workers and supervisors recording hours
  createdAt: Date;
}

// 4. Project (Construction Jobsite — Created by Office Admin)
export interface ProjectSubZone {
  zoneId: string;
  name: string;
  geometry: GeoJSONPolygon;
}

export interface ProjectTimeZoneEntry {
  timeZone: string;                  // Server-derived IANA time zone
  effectiveAt: Date;                 // Assigned by the server
  confirmedByAdminId: string;
}

export interface ProjectLaborRateEntry {
  workerType: WorkerType;
  rateUsd: number;
  effectiveAt: Date;                 // Assigned by the server
  confirmedByAdminId: string;
}

export interface Project {
  _id: string;
  companyId: string;
  name: string;
  code: string;
  address?: string;                  // Jobsite address used for map lookup and time-zone derivation
  status: "planning" | "active" | "completed" | "archived";
  isDemoSeed: boolean;               // true for the 40,000 SF Warehouse Demo
  usZipCode: string;                 // US jobsite ZIP code
  usStateCode: string;               // US jobsite state code
  timeZone: string;                  // Server-derived IANA time zone
  timeZoneHistory: ProjectTimeZoneEntry[];
  supervisorId: string;              // STRICT: Exactly 1 assigned supervisor per project
  assignedWorkerIds: string[];
  geofence: GeoJSONPolygon;          // Turf.js validation; no 2dsphere index is currently defined
  gpsAccuracyThresholdMeters: number; // Default: 50; may be stricter, never higher
  subZones: ProjectSubZone[];
  laborRatesUsd: Partial<Record<WorkerType, number>>; // Direct USD/LH per worker type
  laborRateHistory: ProjectLaborRateEntry[];
  createdByAdminId: string;
  createdAt: Date;
  updatedAt: Date;
}

// 5. WorkPackage (Scoped to Project)
export interface WorkPackage {
  _id: string;
  projectId: string;
  code: string;
  name: string;
  unit: PackageUnit;                 // Never mix unlike units across packages
  plannedQuantity: number;
  targetLH: number;
  primaryWorkerType?: WorkerType; // Required for new packages; absent legacy values make planned cost unavailable.
  subZoneId?: string;                // Links package to a GeoJSON sub-zone on map
  activityWindow?: { startDate: string; endDate: string }; // Reference only; not schedule baseline
}

// 6. AttendanceRecord (current daily aggregate)
export type AttendanceReviewStatus = "pending" | "approved" | "rejected";

export interface PackageAllocation {
  workPackageId: string;
  durationMs: number;
}

export interface AttendanceAuditSnapshot {
  reviewStatus: AttendanceReviewStatus;
  approvedHours: number;             // Milliseconds
  allocatedPackageHours: PackageAllocation[];
  unallocatedHours: number;          // Milliseconds
}

export interface AttendanceAuditEntry {
  action: "approved" | "adjusted" | "allocated" | "rejected";
  actorId: string;                    // Authenticated Clerk user ID
  actorProfileId: string;             // MongoDB UserProfile ID
  at: Date;
  reason: string;
  previous: AttendanceAuditSnapshot;
  updated: AttendanceAuditSnapshot;
}

export interface ShiftLaborAttribution {
  shiftId: string;
  approvedHoursMs: number;
  workerType: WorkerType;
  rateUsd: number;
  rateEffectiveAt: Date;
  shiftStartedAt: Date;
}

export interface LaborCostSnapshot {
  totalCostUsd: number;
  packageCosts: Array<{
    workPackageId: string;
    costUsd: number;
  }>;
  unallocatedCostUsd: number;
}

export interface AttendanceLaborRateCorrection {
  shiftId: string;
  previous: {
    workerType: WorkerType;
    rateUsd: number;
    rateEffectiveAt: Date;
  };
  updated: {
    workerType: WorkerType;
    rateUsd: number;
    rateEffectiveAt: Date;
  };
  byAdminId: string;
  at: Date;
  reason: string;
}

export interface LaborCostConsolidation {
  status: "confirmed" | "needs_review";
  current: LaborCostSnapshot;
  auditTrail: Array<{
    previous?: LaborCostSnapshot;
    updated: LaborCostSnapshot;
    byAdminId: string;
    at: Date;
    reason: string;
  }>;
}

export interface AttendanceRecord {
  _id: string;
  projectId: string;
  workerId: string;
  workDate: string;                  // YYYY-MM-DD; one daily aggregate
  checkIn?: Date;
  checkOut?: Date;
  reviewStatus?: AttendanceReviewStatus;
  approvedHours: number;             // Milliseconds
  approvedBy: string;                // Clerk user ID
  approvedAt?: Date;
  allocatedPackageHours: PackageAllocation[];
  shiftLaborAttributions: ShiftLaborAttribution[];
  unallocatedHours: number;          // Milliseconds
  rawPunchPreserved: boolean;
  gpsFlags?: Array<{
    lowAccuracy: boolean;
    outsidePerimeter: boolean;
    lat: number;
    lng: number;
    accuracyMeters: number;
    deviceCapturedAt: Date;
  }>;
  attendanceAuditTrail: AttendanceAuditEntry[];
  laborCostConsolidation?: LaborCostConsolidation;
  laborRateCorrections: AttendanceLaborRateCorrection[];
  updatedAt: Date;
}

// Planned Field punch data; these interval objects are not persisted by the current schema.
export interface RawPunch {
  capturedAt: Date;
  serverReceivedAt: Date;
  gps: GpsTelemetry;
  geofenceStatus: GeofenceStatus;
  geofenceFlags: GeofenceFlag[];
  matchedZoneId?: string;
  workerNote?: string;
}

export interface AttendanceDailyHours {
  workDate: string;
  status: "pending" | "approved" | "flagged" | "rejected";
  approvedHours: number;
}

export interface ClockReviewSignal {
  kind: "CLOCK_OFFSET" | "FUTURE_PUNCH" | "CHECKOUT_BEFORE_CHECKIN";
  detectedAt: Date;
  offsetRangeMs?: { min: number; max: number };
}

export interface ClockReviewEntry {
  outcome: "pending" | "approved" | "adjusted";
  byReviewerId: string;
  at: Date;
  reason: string;
}

// 8. ProductionReport (Field Output + Geographic Evidence)
export interface ProductionReport {
  _id: string;
  projectId: string;
  workPackageId: string;
  submittedByUserId: string;
  workDate: string;
  completedQuantity: number;
  unit: PackageUnit;                 // Must match WorkPackage.unit
  gps: GpsTelemetry;
  geofenceStatus: GeofenceStatus;
  geofenceFlags: GeofenceFlag[];
  matchedZoneId?: string;
  photoUrl?: string;
  notes?: string;
  aiAssisted?: {
    model: "gpt-6-luna";
    originalPromptText: string;
    confidence: number;
  };
  supervisorValidation: {
    status: "pending" | "validated" | "rejected";
    bySupervisorId?: string;
    validatedAt?: Date;
    adjustedQuantity?: number;
  };
}

`ProductionReport` is persisted in the `production_reports` collection by
`src/lib/models/production-report.ts`. Its request schemas are in
`src/lib/production-report-validation.ts`. The collection API is
`/api/v1/projects/{id}/production-reports`: assigned workers create reports
and can list only their own; the assigned supervisor can list project reports
and review them with `PATCH`. The API derives the package unit and geofence
status, flags, and matched sub-zone on the server. Review changes only
`supervisorValidation`; it does not replace the submitted quantity or GPS.
Listings accept optional `workDate` and `status` filters and use `limit` (1–100)
and an ObjectId `cursor`.

`photoUrl` is an optional HTTPS URL reference (maximum 2,048 characters), not
an uploaded file. No binary image-size limit, storage integration, or
compression policy is implemented. The Field PWA/offline queue and idempotent
retry flow remain planned; `gps.syncedOffline` is metadata only. The model
supports optional AI-assistance metadata, but AI Quick-Fill is not implemented.

// 9. MaterialQuote (Internal Price-Research Snapshot — No Price Catalog)
export interface MaterialQuote {
  _id: string;
  companyId: string;
  projectId: string;
  createdByUserId: string;
  title: string;
  query?: string;                    // Legacy single-material reports
  requestedQuantity?: number;        // Legacy single-material reports
  requestedUnit?: string;            // Legacy single-material reports
  status: "draft" | "saved";
  isNonBinding: true;
  aiSummary: string;
  advisoryFlags: string[];
  aiModel: string;
  providerResults: Array<{           // Historical provider results; new reports leave this empty
    source:
      | "zinc_mcp"
      | "cintra_supply_mcp"
      | "ssg_mfg_mcp"
      | "serpapi_home_depot"
      | "omnicost_mcp"; // Legacy snapshots only.
    status:
      | "available"
      | "unavailable"
      | "not-applicable"
      | "requires-confirmation"
      | "pending";
    checkedAt: Date;
    items: Array<{
      item: string;
      priceUsd: number;
      unit: string;
      kind:
        | "catalog_price"
        | "catalog_benchmark"
        | "budgetary_estimate"
        | "supplier_quote";
      observedAt: Date;
      sourceUrl?: string;
    }>;
    message?: string;
    error?: string;
    externalReference?: string;
  }>;
  researchMaterials?: Array<{
    materialId: string;
    label: string;
    requestedQuantity: number;
    requestedUnit: string;
    status: "found" | "no-results";
    findings: Array<{
      item: string;
      priceText: string;              // Price as listed, not numerically calculated
      sourceTitle: string;
      sourceUrl: string;
    }>;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

// 10. ReportExportLog (Office Admin Report Downloads)
export interface ReportExportLog {
  _id: string;
  companyId: string;
  exportedByAdminId: string;
  projectIds: string[];
  reportType: "attendance_summary" | "labor_cost_usd" | "package_productivity" | "full_bundle";
  format: "csv" | "json";
  dateRange: { startDate: string; endDate: string };
  createdAt: Date;
}
```

`geofenceFlags` records every applicable condition, including both low accuracy and
an outside-perimeter location. `geofenceStatus` is the primary display status:
low accuracy takes precedence, then outside perimeter; otherwise it is verified.
Both flags remain available for supervisor review. Location is evidence, not proof
that work was completed. A project's accuracy threshold may be lower than 50 meters,
but cannot exceed 50 meters, so every submission above 50 meters is flagged.

For offline submissions, punch `capturedAt` and GPS `deviceCapturedAt` are
preserved from the device. Their `serverReceivedAt` values are assigned by the
server when the queued submission is received.

## Project time zone

Require a jobsite address and derive one IANA time zone from its geocoded
location. The time-zone field is read-only, and a client-submitted value is
never authoritative. A state code alone is not sufficient because a state can
span multiple time zones. Block project creation or update when the address
cannot be geocoded or the location does not resolve to exactly one time zone.

Store the server-derived zone on the project and use its time-zone rules,
including daylight-saving transitions, when displaying local times and
determining jobsite-local dates. Each derived zone change creates a history
entry with the zone, acting admin, and server-assigned effective time; it takes
effect at that time. Update the current zone and history atomically. Changing
the derived zone does not recalculate previously recorded work dates, hours, or
allocations.

Select the zone for each attendance interval from the latest history entry
effective at or before the device-recorded check-in time. The same zone applies
through checkout, even if the project zone changes during the interval. Use
the capture time, not the server receipt time, for this selection, including
offline submissions. For example, a check-in captured at 09:00 uses the prior
zone if the change became effective at 10:00, even if it is received at 12:00.

Treat a detected device-clock discrepancy as a signal for supervisor review,
not proof of fraud. Do not block a punch because of the signal or change its
original timestamps. Synchronization delay alone is not proof of a clock
discrepancy. If the check-in time cannot be matched to zone history, flag the
record for review rather than silently choosing a zone; keep its zone unresolved
and do not create daily portions until it is resolved.

Record the IANA zone used for each attendance interval so its historical local
times and daily portions remain interpretable if the project zone changes.
Do not automatically recalculate previously recorded work dates, hours, or
allocations when the project zone changes.
Supervisors may still make audited corrections under the existing rules.

## Clock discrepancy review

Clock discrepancies are review signals, not proof of fraud, and must not block
punch submission or alter raw timestamps:

- When connected, compare the device and server clocks with network-delay
  uncertainty. Flag `CLOCK_OFFSET` only if the entire plausible offset range is
  more than two minutes ahead or behind. An inconclusive or unavailable
  comparison is not a verified clock error.
- Flag `FUTURE_PUNCH` when a device-recorded punch time is more than two
  minutes later than its server receipt time. Flag `CHECKOUT_BEFORE_CHECKIN`
  when the paired checkout time precedes the check-in time.
- For offline punches, retain the original capture time. A clock comparison at
  synchronization describes the clock at that later moment; it does not prove
  what the offset was at capture. Synchronization delay alone is not an error.

Preserve the signal type, detection time, and available evidence, including the
offset range for a clock comparison, and show them to the supervisor. The
authorized reviewer examines the evidence and may approve or adjust hours with a reason,
or leave the case pending when evidence is insufficient. Record the review
outcome, reviewer, time, and reason. Approval and adjustment remain subject to
daily reconciliation and audit requirements; never overwrite the raw punches
or GPS. Do not derive a negative duration from an inverted interval; leave the
case pending if its work date or hours cannot be determined from the evidence.

## Daily hours reconciliation

### Current implementation

The current schema stores one `AttendanceRecord` per project, worker, and work
date, enforced by a unique compound index. It does not use a standalone
`LaborAllocation` collection. `approvedHours`, each
`allocatedPackageHours[].durationMs`, and `unallocatedHours` are integer
milliseconds, and each daily record must satisfy:

```text
approvedHours === sum(allocatedPackageHours[].durationMs) + unallocatedHours
```

`changeDailyAttendance` uses the daily balance planner inside the MongoDB
transaction runner. Project-scoped supervisor routes verify role and assignment,
exclude the supervisor's own attendance, validate allocation package ownership,
and reject stale updates using `expectedUpdatedAt`. Each approval, adjustment,
allocation, or rejection requires a reason and appends an audit entry containing
the authenticated Clerk ID, MongoDB profile ID, timestamp, reason, and complete
previous/updated daily balance. Changes that affect a confirmed labor-cost
consolidation mark it `needs_review` in the same transaction.

The assigned supervisor may review and allocate workers' hours; an admin reviews
the supervisor's own attendance. The supervisor cannot review or allocate their
own hours. The daily workspace and reconciliation summary exclude the
supervisor's own record.

The current schema has optional `checkIn` and `checkOut` timestamps and stored
GPS flag entries, but it does not yet persist separate immutable `RawPunch`
objects or split punch intervals into daily portions. The `rawPunchPreserved`
flag is not a substitute for that missing punch history.

### Planned interval punch workflow (not yet implemented)

When raw punch persistence is implemented, each punch will retain its device
capture time, server receipt time, GPS telemetry, geofence result, and optional
worker note. Split an interval at each midnight in the project's time zone
without changing the original punches or GPS. Calculate each portion from
actual elapsed time between instants, including daylight-saving transitions.
For example, a 22:00 to 02:00 interval with no clock change has two hours on
each local date. A raw split is not an approval.

Preserve actual elapsed time at the precision of the recorded timestamps and
express it in minutes, including fractional minutes when needed. For example,
four hours, seven minutes, and thirty seconds is 247.5 minutes. Do not
automatically round time to 15-minute blocks or discard smaller fractions.
Use exact duration arithmetic so display precision does not add or remove time.
Clock discrepancies and unresolved time zones are review signals, not evidence
of fraud or grounds to block a punch.

Once interval punches are wired to persistence, the daily approved total must
equal the sum of approved portions for that project, worker, and work date. A
portion contributes zero until approved. Regardless of punch storage, approval
must precede allocation; unassigned approved hours remain unallocated, and
allocations must never exceed the daily approved total. Unallocated hours count
toward total labor cost, not work-package productivity.

- If approved hours increase, the increase is unallocated until assigned.
- If approved hours decrease, unallocated hours decrease accordingly. If the
  new approved total is below the hours already allocated, allocation
  corrections must be included in the same approval operation; the system must
  not automatically reduce package allocations.
- Persist approval and allocation changes, including their audit entries,
  atomically. Preserve original raw punches and GPS telemetry once punch
  persistence is implemented.

## Historical costs

Keep a history of labor rates and their server-recorded effective times. A rate
change takes effect when the admin confirms it and applies to shifts starting at
or after that time. Each shift retains the rate effective at its check-in for
the entire interval, including portions on later dates; a change during the
shift applies only to subsequent shifts. Select the rate based on when the
shift started, not when it was synchronized or approved. For example, a shift
started on Monday at $20 per hour retains that rate if submitted on Wednesday
after the rate increased to $25 on Tuesday.

Retain the applied rate and resulting labor cost for historical work. A daily
balance may contain hours from shifts with different rates; calculate their
costs using each shift's own rate, including unallocated hours. Do not silently
recalculate historical costs when rates change.

When a worker's approved hours for a project and day include shifts with
different rates, the admin manually consolidates the daily labor cost by
assigning amounts to work packages and to unallocated hours. The amounts must
sum to the day's total cost, calculated from each shift's approved hours and
rate. This does not change the supervisor's hour allocations. Only an admin
may confirm or amend this distribution; record the previous and new amounts,
admin, time, and reason.

An admin may correct a stored shift's worker type, rate, or effective time only
with a reason and the attendance record's expected update time. Apply the
corrected shift snapshot and append its previous/updated values, admin, time,
and reason in one atomic record update. Do not change approved hours, stored
punch timestamps, or GPS telemetry. If the record has a confirmed cost
consolidation, mark it `needs_review` in that same update; the admin must
confirm a new package/unallocated split against the corrected shift-derived
daily cost.

If approved hours, applicable rates, or hour allocations change, mark any
affected consolidation as needing admin review in the same operation. Keep
its history, but do not present its distribution as current until reconfirmed.

Only an admin may correct a historical rate. Record the previous and corrected
rate, responsible admin, time, and reason; update affected costs and the audit
record atomically without changing raw punches, GPS, or approved hours.

Retain each saved material quote's prices as quoted. When an admin confirms an
external purchase, record the items, quantities, units, and prices actually
paid separately from the non-binding quote prices. Later prices apply to new
purchases and do not overwrite those historical records. A quote or purchase
confirmation does not record material consumption or manage inventory.

## MVP implementation checks

New `MaterialQuote` reports preserve each requested catalog material and its
source-linked listed price text. Legacy provider snapshots remain readable;
new web-research reports do not write to the legacy `providerResults` field.

Enforce and verify immutable raw punches and GPS telemetry, approval audit
history, references, validation, and indexes on every applicable write path.