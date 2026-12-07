# Domain Data Structures (MongoDB + Mongoose + Zod)

See [Entity Relationships](entity-relationships.md) for diagrams of the
document references, embedded data, and unresolved relationship decisions.

## Strict Role Rules

- **Office administrator (`admin`)**: Uses `/admin` to manage multiple projects,
  draw perimeters and zones, assign exactly one supervisor and the workers per
  project, set USD labor rates, review quotes, and export reports.
- **Jobsite supervisor (`supervisor`)**: Uses `/supervisor` only for assigned
  projects. Approves or adjusts punches, allocates hours, and validates production
  and GPS flags. Cannot manage projects, rates, supervisor assignments, quotes, or
  company-wide exports.
- **Field worker (`worker`)**: Uses `/field` on an assigned jobsite to record
  punches and production reports with on-demand GPS.

## Core Data Structures

All models live in `src/models/` with matching validation schemas in `src/schemas/`.


```typescript
// 1. GeoJSON & Telemetry Primitives
export interface GeoJSONPolygon {
  type: "Polygon";
  coordinates: number[][][]; // [[[lng, lat], ...]] — closed ring, indexed with 2dsphere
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

// 3. UserProfile (Synced from Clerk + Role Assignment)
export interface UserProfile {
  _id: string;
  companyId: string;
  clerkUserId: string;
  fullName: string;
  email: string;
  role: "admin" | "supervisor" | "worker";
  workerType?: WorkerType; // Required when role === "worker"
  active: boolean;
  createdAt: Date;
}

// 4. Project (Construction Jobsite — Created by Office Admin)
export interface ProjectSubZone {
  zoneId: string;
  name: string;
  geometry: GeoJSONPolygon;
}

export interface Project {
  _id: string;
  companyId: string;
  name: string;
  code: string;
  status: "planning" | "active" | "completed" | "archived";
  isDemoSeed: boolean;               // true for the 40,000 SF Warehouse Demo
  usZipCode: string;                 // Used for USA material supplier pricing
  usStateCode: string;               // Used for EstimationPro regional multipliers
  supervisorId: string;              // STRICT: Exactly 1 assigned supervisor per project
  assignedWorkerIds: string[];
  geofence: GeoJSONPolygon;          // 2dsphere indexed perimeter
  gpsAccuracyThresholdMeters: number; // Default: 50; may be stricter, never higher
  subZones: ProjectSubZone[];
  laborRatesUsd: Partial<Record<WorkerType, number>>; // Direct USD/LH per worker type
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
  primaryWorkerType: WorkerType;
  subZoneId?: string;                // Links package to a GeoJSON sub-zone on map
  activityWindow?: { startDate: string; endDate: string }; // Reference only; not schedule baseline
}

// 6. AttendanceRecord (Immutable Raw Punches + Supervisor Approval Audit)
export interface RawPunch {
  capturedAt: Date;
  gps: GpsTelemetry;
  geofenceStatus: GeofenceStatus;
  geofenceFlags: GeofenceFlag[];
  matchedZoneId?: string;
  workerNote?: string;
}

export interface AttendanceAuditEntry {
  action: "approved" | "adjusted" | "rejected";
  bySupervisorId: string;
  at: Date;
  previousApprovedHours?: number;
  newApprovedHours: number;
  reason: string;
}

export interface AttendanceRecord {
  _id: string;
  projectId: string;
  workerId: string;
  workDate: string;                  // YYYY-MM-DD (jobsite local date)
  rawCheckIn: RawPunch;              // Immutable
  rawCheckOut?: RawPunch;            // Immutable once recorded
  status: "pending" | "approved" | "flagged" | "rejected";
  approvedHours: number;             // 0 until approved
  auditTrail: AttendanceAuditEntry[];
}

// 7. LaborAllocation (Daily Reconciliation Invariant)
// Invariant: AttendanceRecord.approvedHours === sum(allocations.hours) + unallocatedHours
export interface LaborAllocation {
  _id: string;
  projectId: string;
  workerId: string;
  workDate: string;                  // YYYY-MM-DD
  allocations: Array<{
    workPackageId: string;
    hours: number;
  }>;
  unallocatedHours: number;          // Included in total cost, excluded from package productivity
  allocatedBySupervisorId: string;
  updatedAt: Date;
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
    model: "openai/gpt-6-luna";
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

// 9. MaterialQuote (Only Quotes Stored in MongoDB — No Price Catalog)
export interface MaterialQuote {
  _id: string;
  projectId: string;
  workPackageId?: string;
  requestedByUserId: string;
  usZipCode: string;
  providerSources: Array<"estimationpro" | "serpapi_homedepot" | "zinc_mcp">;
  lineItems: Array<{
    description: string;
    quantity: number;
    unit: string;
    unitPriceUsd: number;
    extendedPriceUsd: number;
    supplierName: string;            // e.g., "The Home Depot", "Lowe's", "EstimationPro US Benchmark"
    externalSkuOrCode?: string;
    externalProductUrl?: string;
  }>;
  totalEstimatedUsd: number;
  isNonBinding: true;                // Reference quote only; no purchasing/inventory effect
  quotedAt: Date;
  expiresAt: Date;
}

// 10. ReportExportLog (Office Admin External Integrations)
export interface ReportExportLog {
  _id: string;
  companyId: string;
  exportedByAdminId: string;
  projectIds: string[];
  reportType: "attendance_summary" | "labor_cost_usd" | "package_productivity" | "full_bundle";
  format: "csv" | "json" | "webhook";
  targetSystem?: string;             // e.g., "External Payroll / ERP"
  createdAt: Date;
}
```

`geofenceFlags` records every applicable condition, including both low accuracy and
an outside-perimeter location. `geofenceStatus` is the primary display status:
low accuracy takes precedence, then outside perimeter; otherwise it is verified.
Both flags remain available for supervisor review. Location is evidence, not proof
that work was completed. A project's accuracy threshold may be lower than 50 meters,
but cannot exceed 50 meters, so every submission above 50 meters is flagged.

For offline submissions, `deviceCapturedAt` is preserved from the device and
`serverReceivedAt` is assigned by the server when the queued submission is received.

## Open model and reconciliation questions

These are not yet decisions or implemented guarantees:

- Define the project's time-zone source and daylight-saving behavior for
  jobsite-local `workDate`.
- Define how approved-hour changes reconcile transactionally with existing
  allocations, as well as worker/date uniqueness and hour-rounding rules.
  See [Entity Relationships](entity-relationships.md#decisions-still-to-define).
- Define how historical labor costs retain the appropriate rate after project
  rates change.
- Define per-line supplier provenance and freshness in `MaterialQuote`,
  including how a benchmark is distinguished from a retail price.
- Define and verify how every write path enforces immutable raw punches and
  GPS telemetry, approval audit history, references, validation, and indexes.