"use client";

import Link from "next/link";
import Image from "next/image";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import {
  createColumnHelper,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { z } from "zod";
import {
  SessionControls,
  type SessionIdentity,
} from "@/components/auth/session-controls";
import {
  ProjectSiteMap,
  type ProjectSitePin,
  type ProjectSiteSubZone,
} from "@/components/admin/project-site-map";
import { formatAttendanceShiftTime } from "@/lib/attendance-time-format";
import type { ProjectPolygon, ProjectStatus } from "@/lib/models/project";
import type { WorkPackageUnit } from "@/lib/models/work-package";
import {
  getGpsDisplayStatus,
  getSuggestedAttendanceHoursMs,
  hoursToMilliseconds,
  parseProductionQuantityInput,
  prepareAttendanceApprovalChange,
  summarizeDailyHours,
  type GpsDisplayStatus,
} from "@/lib/supervisor-workspace-utils";

const allocationSchema = z.object({
  workPackageId: z.string(),
  durationMs: z.number().int().nonnegative(),
});

const shiftApprovedHoursSchema = z.object({
  shiftId: z.string().uuid(),
  approvedHoursMs: z.number().int().safe().nonnegative(),
});

const attendanceSnapshotSchema = z.object({
  reviewStatus: z.enum(["pending", "approved", "rejected"]),
  approvedHours: z.number(),
  allocatedPackageHours: z.array(allocationSchema),
  unallocatedHours: z.number(),
  shiftApprovedHours: z.array(shiftApprovedHoursSchema).optional(),
});

const attendanceAuditEntrySchema = z.object({
  action: z.enum(["approved", "adjusted", "allocated", "rejected"]),
  actorId: z.string(),
  actorProfileId: z.string(),
  at: z.string(),
  reason: z.string(),
  previous: attendanceSnapshotSchema,
  updated: attendanceSnapshotSchema,
});

const attendanceRecordSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  workerId: z.string(),
  workDate: z.string(),
  checkIn: z.string().optional(),
  checkOut: z.string().optional(),
  recordedHoursMs: z.number().int().safe().nonnegative().nullable(),
  recordedHoursByShift: z.array(
    z.object({
      shiftId: z.string().uuid(),
      durationMs: z.number().int().safe().nonnegative(),
    }),
  ),
  reviewStatus: z.enum(["pending", "approved", "rejected"]),
  approvedHours: z.number().int().nonnegative(),
  approvedBy: z.string().optional(),
  approvedAt: z.string().optional(),
  allocatedPackageHours: z.array(allocationSchema),
  shiftLaborAttributions: z.array(
    z.object({
      shiftId: z.string().uuid(),
      approvedHoursMs: z.number().int().safe().nonnegative(),
      workerType: z.string(),
      rateUsd: z.number().positive(),
      rateEffectiveAt: z.string(),
      shiftStartedAt: z.string(),
    }),
  ),
  unallocatedHours: z.number().int().nonnegative(),
  gpsFlags: z.array(
    z.object({
      lowAccuracy: z.boolean(),
      outsidePerimeter: z.boolean(),
      lat: z.number(),
      lng: z.number(),
      accuracyMeters: z.number().nonnegative(),
      deviceCapturedAt: z.string(),
    }),
  ),
  clockReviewSignals: z.array(
    z.object({
      shiftId: z.string().optional(),
      action: z.enum(["clock_in", "clock_out"]).optional(),
      type: z.enum([
        "CLOCK_OFFSET",
        "FUTURE_PUNCH",
        "CHECKOUT_BEFORE_CHECKIN",
        "TIME_ZONE_UNRESOLVED",
      ]),
      detectedAt: z.string(),
      offsetRangeMs: z
        .object({ minimum: z.number(), maximum: z.number() })
        .optional(),
    }),
  ),
  attendanceAuditTrail: z.array(attendanceAuditEntrySchema),
  updatedAt: z.string(),
});

const shiftReviewEventSchema = z.object({
  capturedAt: z.string(),
  clockReviewSignals: z.array(
    z.object({
      type: z.enum([
        "CLOCK_OFFSET",
        "FUTURE_PUNCH",
        "CHECKOUT_BEFORE_CHECKIN",
        "TIME_ZONE_UNRESOLVED",
      ]),
      detectedAt: z.string(),
    }),
  ),
});

const reviewShiftSchema = z.object({
  shiftId: z.string().uuid(),
  workerId: z.string(),
  status: z.literal("needs_review"),
  timeZone: z.string().optional(),
  checkIn: shiftReviewEventSchema,
  checkOut: shiftReviewEventSchema.optional(),
  updatedAt: z.string(),
});

const attendancePageSchema = z.object({
  records: z.array(attendanceRecordSchema),
  reviewShifts: z.array(reviewShiftSchema).default([]),
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
});

const productionReportSchema = z.object({
  _id: z.string(),
  workPackageId: z.string(),
  submittedByUserId: z.string(),
  workDate: z.string(),
  completedQuantity: z.number().nonnegative(),
  unit: z.enum(["CY", "SF", "ST", "LF", "EA"]),
  gps: z.object({
    lat: z.number(),
    lng: z.number(),
    accuracyMeters: z.number().nonnegative(),
    deviceCapturedAt: z.string(),
    serverReceivedAt: z.string(),
    syncedOffline: z.boolean().optional(),
  }),
  geofenceStatus: z.enum([
    "VERIFIED_IN_ZONE",
    "LOW_GPS_ACCURACY",
    "OUTSIDE_PERIMETER",
  ]),
  geofenceFlags: z.array(
    z.enum(["LOW_GPS_ACCURACY", "OUTSIDE_PERIMETER"]),
  ),
  photoId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  photoUrl: z.string().optional(),
  notes: z.string().optional(),
  supervisorValidation: z.object({
    status: z.enum(["pending", "validated", "rejected"]),
    adjustedQuantity: z.number().nonnegative().optional(),
  }),
  createdAt: z.string(),
});

const productionPageSchema = z.object({
  reports: z.array(productionReportSchema),
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
});

type AttendanceRecord = z.infer<typeof attendanceRecordSchema>;
type ReviewShift = z.infer<typeof reviewShiftSchema>;
type ProductionReport = z.infer<typeof productionReportSchema>;
type PackageAllocation = z.infer<typeof allocationSchema>;

export interface SupervisorJobsiteProject {
  id: string;
  name: string;
  code: string;
  status: ProjectStatus;
  timeZone: string;
  geofence: ProjectPolygon;
  gpsAccuracyThresholdMeters: number;
  subZones: ProjectSiteSubZone[];
}

export interface SupervisorWorkPackage {
  id: string;
  name: string;
  unit: WorkPackageUnit;
  subZoneId?: string;
}

type AttendanceChange =
  | {
      action: "approval";
      expectedUpdatedAt: string;
      approvedHoursMs: number;
      shiftApprovedHours?: Array<{
        shiftId: string;
        approvedHoursMs: number;
      }>;
      allocations?: PackageAllocation[];
      reason: string;
    }
  | {
      action: "allocation";
      expectedUpdatedAt: string;
      allocations: PackageAllocation[];
      reason: string;
    }
  | {
      action: "rejection";
      expectedUpdatedAt: string;
      reason: string;
    };

type ProductionReview =
  | { status: "validated"; adjustedQuantity?: number }
  | { status: "rejected" };

const tabs = [
  { id: "map", label: "Map" },
  { id: "attendance", label: "Attendance" },
  { id: "allocation", label: "Hours Allocation" },
  { id: "production", label: "Production" },
] as const;

type WorkspaceTab = (typeof tabs)[number]["id"];

type QueryResult<T> =
  | { key: string; status: "loading" }
  | { key: string; status: "success"; data: T }
  | { key: string; status: "error"; error: string };

const emptyAttendance: AttendanceRecord[] = [];
const emptyReviewShifts: ReviewShift[] = [];
const emptyReports: ProductionReport[] = [];
const subscribeToHydration = () => () => {};

const allocationTableFeatures = tableFeatures({});
const allocationColumn = createColumnHelper<
  typeof allocationTableFeatures,
  AttendanceRecord
>();

const statusClassNames: Record<GpsDisplayStatus, string> = {
  clear: "border-emerald-200 bg-emerald-50 text-emerald-800",
  review: "border-amber-300 bg-amber-50 text-amber-900",
  alert: "border-red-200 bg-red-50 text-red-800",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function responseErrorMessage(value: unknown): string | null {
  if (
    isRecord(value) &&
    typeof value.error === "string" &&
    value.error.trim()
  ) {
    return value.error;
  }
  return null;
}

async function requestJson(
  url: string,
  init?: RequestInit,
): Promise<unknown> {
  const response = await fetch(url, { cache: "no-store", ...init });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("The server returned an invalid response.");
  }
  if (!response.ok) {
    throw new Error(
      responseErrorMessage(payload) ??
        `The request failed with status ${response.status}.`,
    );
  }
  return payload;
}

function projectLocalDate(timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  const year = values.year;
  const month = values.month;
  const day = values.day;
  if (!year || !month || !day) {
    throw new Error("The project date could not be determined.");
  }
  return `${year}-${month}-${day}`;
}

function formatHours(milliseconds: number): string {
  const value = (milliseconds / 3_600_000)
    .toFixed(6)
    .replace(/\.?0+$/, "");
  return `${value || "0"} LH`;
}

function formatShiftApprovals(
  approvals:
    | readonly { shiftId: string; approvedHoursMs: number }[]
    | undefined,
): string {
  if (!approvals?.length) return "none";
  return approvals
    .map(
      ({ shiftId, approvedHoursMs }) =>
        `${shiftId.slice(0, 8)}: ${formatHours(approvedHoursMs)}`,
    )
    .join(", ");
}

function workerLabel(workerId: string): string {
  return `Worker profile · ${workerId}`;
}

function statusLabel(status: GpsDisplayStatus): string {
  if (status === "review") return "Review · low accuracy";
  if (status === "alert") return "Outside perimeter";
  return "Verified in zone";
}

async function fetchAllAttendance(
  projectId: string,
  workDate: string,
): Promise<{ records: AttendanceRecord[]; reviewShifts: ReviewShift[] }> {
  const records: AttendanceRecord[] = [];
  let reviewShifts: ReviewShift[] = [];
  let cursor: string | null = null;
  let hasMore = true;
  let firstPage = true;

  while (hasMore) {
    const query = new URLSearchParams({ workDate, limit: "100" });
    if (cursor) query.set("cursor", cursor);
    const payload = await requestJson(
      `/api/v1/projects/${encodeURIComponent(projectId)}/attendance?${query}`,
    );
    const page = attendancePageSchema.safeParse(payload);
    if (!page.success) {
      throw new Error("The attendance response did not match the expected format.");
    }
    records.push(...page.data.records);
    if (firstPage) {
      reviewShifts = page.data.reviewShifts;
      firstPage = false;
    }
    hasMore = page.data.hasMore;
    cursor = page.data.nextCursor;
    if (hasMore && !cursor) {
      throw new Error("The attendance response is missing its next-page cursor.");
    }
  }

  return { records, reviewShifts };
}

async function fetchAllProductionReports(
  projectId: string,
  workDate: string,
): Promise<ProductionReport[]> {
  const reports: ProductionReport[] = [];
  let cursor: string | null = null;
  let hasMore = true;

  while (hasMore) {
    const query = new URLSearchParams({
      workDate,
      status: "pending",
      limit: "100",
    });
    if (cursor) query.set("cursor", cursor);
    const payload = await requestJson(
      `/api/v1/projects/${encodeURIComponent(projectId)}/production-reports?${query}`,
    );
    const page = productionPageSchema.safeParse(payload);
    if (!page.success) {
      throw new Error("The production response did not match the expected format.");
    }
    reports.push(...page.data.reports);
    hasMore = page.data.hasMore;
    cursor = page.data.nextCursor;
    if (hasMore && !cursor) {
      throw new Error("The production response is missing its next-page cursor.");
    }
  }

  return reports;
}

function displayStatus(reviewStatus: AttendanceRecord["reviewStatus"]): string {
  return reviewStatus === "pending"
    ? "Pending review"
    : reviewStatus === "approved"
      ? "Approved"
      : "Rejected";
}

function ReviewStatusPill({
  status,
}: {
  status: AttendanceRecord["reviewStatus"];
}) {
  const styles =
    status === "approved"
      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
      : status === "rejected"
        ? "border-red-200 bg-red-50 text-red-800"
        : "border-amber-300 bg-amber-50 text-amber-900";
  return (
    <span className={`rounded-full border px-2.5 py-1 text-xs font-medium ${styles}`}>
      {displayStatus(status)}
    </span>
  );
}

function GpsFlagSummary({
  flags,
  thresholdMeters,
}: {
  flags: {
    lowAccuracy: boolean;
    outsidePerimeter: boolean;
    accuracyMeters: number;
  }[];
  thresholdMeters: number;
}) {
  if (flags.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No GPS telemetry is recorded for this attendance entry.
      </p>
    );
  }

  return (
    <ul className="space-y-2">
      {flags.map((flag, index) => {
        const status = getGpsDisplayStatus(flag);
        return (
          <li
            key={`${index}-${flag.lowAccuracy}-${flag.outsidePerimeter}`}
            className="flex flex-wrap items-center gap-2"
          >
            <span
              className={`rounded-full border px-2.5 py-1 text-xs font-medium ${statusClassNames[status]}`}
            >
              {statusLabel(status)}
            </span>
            {flag.lowAccuracy ? (
              <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs text-amber-900">
                Accuracy {flag.accuracyMeters}m; threshold{" "}
                {thresholdMeters}m
              </span>
            ) : null}
            {flag.outsidePerimeter ? (
              <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs text-red-800">
                Outside perimeter
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function ProductionGpsSummary({
  report,
  thresholdMeters,
}: {
  report: ProductionReport;
  thresholdMeters: number;
}) {
  const lowAccuracy = report.geofenceFlags.includes("LOW_GPS_ACCURACY");
  const outsidePerimeter = report.geofenceFlags.includes("OUTSIDE_PERIMETER");
  const status = getGpsDisplayStatus({ lowAccuracy, outsidePerimeter });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span
        className={`rounded-full border px-2.5 py-1 text-xs font-medium ${statusClassNames[status]}`}
      >
        {statusLabel(status)}
      </span>
      {lowAccuracy ? (
        <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs text-amber-900">
          Accuracy {report.gps.accuracyMeters}m; threshold {thresholdMeters}m
        </span>
      ) : null}
      {outsidePerimeter ? (
        <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs text-red-800">
          Outside perimeter
        </span>
      ) : null}
      {report.gps.syncedOffline === undefined ? (
        <span className="text-xs text-muted-foreground">
          Sync status unavailable
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">
          {report.gps.syncedOffline ? "Synced offline" : "Submitted online"}
        </span>
      )}
    </div>
  );
}

function AttendanceReviewCard({
  record,
  timeZone,
  thresholdMeters,
  saving,
  onSave,
  workPackages,
}: {
  record: AttendanceRecord;
  timeZone: string;
  thresholdMeters: number;
  saving: boolean;
  onSave: (id: string, change: AttendanceChange) => Promise<boolean>;
  workPackages: SupervisorWorkPackage[];
}) {
  const [approvedHours, setApprovedHours] = useState(() =>
    String(
      getSuggestedAttendanceHoursMs({
        reviewStatus: record.reviewStatus,
        approvedHoursMs: record.approvedHours,
        recordedHoursMs: record.recordedHoursMs,
      }) / 3_600_000,
    ),
  );
  const recordedHoursByShift = new Map(
    record.recordedHoursByShift.map(({ shiftId, durationMs }) => [
      shiftId,
      durationMs,
    ]),
  );
  const [shiftApprovedHours, setShiftApprovedHours] = useState<
    Record<string, string>
  >(() =>
    Object.fromEntries(
      record.shiftLaborAttributions.map(({ shiftId, approvedHoursMs }) => {
        const suggestedHoursMs = getSuggestedAttendanceHoursMs({
          reviewStatus: record.reviewStatus,
          approvedHoursMs,
          recordedHoursMs: recordedHoursByShift.get(shiftId) ?? null,
        });
        return [shiftId, String(suggestedHoursMs / 3_600_000)];
      }),
    ),
  );
  const [allocationHours, setAllocationHours] = useState<
    Record<string, string>
  >(() =>
    Object.fromEntries(
      workPackages.map((workPackage) => {
        const allocation = record.allocatedPackageHours.find(
          (item) => item.workPackageId === workPackage.id,
        );
        return [
          workPackage.id,
          allocation ? String(allocation.durationMs / 3_600_000) : "",
        ];
      }),
    ),
  );
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const allocatedHours = record.allocatedPackageHours.reduce(
    (total, allocation) => total + allocation.durationMs,
    0,
  );
  const requestedApprovalHoursMs = hoursToMilliseconds(approvedHours);
  const requiresAllocationCorrection =
    requestedApprovalHoursMs !== null &&
    requestedApprovalHoursMs < allocatedHours;
  const missingPackageIds = record.allocatedPackageHours
    .map(({ workPackageId }) => workPackageId)
    .filter(
      (workPackageId) =>
        !workPackages.some((workPackage) => workPackage.id === workPackageId),
    );

  async function submitApproval(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const change = prepareAttendanceApprovalChange({
      approvedHours,
      reason,
      currentAllocations: record.allocatedPackageHours,
      allocationHours,
      workPackageIds: workPackages.map(({ id }) => id),
    });
    if (!change.ok) {
      switch (change.error) {
        case "invalid-hours":
          setError("Enter approved hours as a non-negative number.");
          break;
        case "reason-required":
          setError("A reason is required for every attendance change.");
          break;
        case "missing-package":
          setError(
            "An existing allocation references a package that is unavailable. Contact an administrator before changing this record.",
          );
          break;
        case "invalid-allocations":
          setError(
            "Correct package allocations so their total does not exceed approved hours.",
          );
          break;
      }
      return;
    }
    let shiftApprovals:
      | Array<{ shiftId: string; approvedHoursMs: number }>
      | undefined;
    if (record.shiftLaborAttributions.length > 1) {
      shiftApprovals = [];
      for (const { shiftId } of record.shiftLaborAttributions) {
        const approvedHoursMs = hoursToMilliseconds(
          shiftApprovedHours[shiftId] ?? "",
        );
        if (approvedHoursMs === null) {
          setError("Enter non-negative approved hours for every shift.");
          return;
        }
        shiftApprovals.push({ shiftId, approvedHoursMs });
      }
      const shiftTotal = shiftApprovals.reduce(
        (total, attribution) => total + attribution.approvedHoursMs,
        0,
      );
      if (
        !Number.isSafeInteger(shiftTotal) ||
        shiftTotal !== change.approvedHoursMs
      ) {
        setError(
          "Approved hours for all shifts must sum exactly to daily approved hours.",
        );
        return;
      }
    }
    const saved = await onSave(record.id, {
      action: "approval",
      expectedUpdatedAt: record.updatedAt,
      approvedHoursMs: change.approvedHoursMs,
      ...(shiftApprovals && { shiftApprovedHours: shiftApprovals }),
      ...(change.allocations !== undefined && {
        allocations: change.allocations,
      }),
      reason: change.reason,
    });
    if (saved) {
      setReason("");
      setError("");
    }
  }

  async function rejectRecord() {
    if (!reason.trim()) {
      setError("A reason is required to reject attendance.");
      return;
    }
    const saved = await onSave(record.id, {
      action: "rejection",
      expectedUpdatedAt: record.updatedAt,
      reason: reason.trim(),
    });
    if (saved) {
      setReason("");
      setError("");
    }
  }

  return (
    <article className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{workerLabel(record.workerId)}</h3>
          <p
            className="mt-1 break-all font-mono text-xs text-muted-foreground"
            title={record.workerId}
          >
            Profile ID: {record.workerId}
          </p>
        </div>
        <ReviewStatusPill status={record.reviewStatus} />
      </div>

      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Recorded from punches</dt>
          <dd className="mt-1 font-medium tabular-nums">
            {record.recordedHoursMs === null
              ? "Unavailable"
              : formatHours(record.recordedHoursMs)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Approved</dt>
          <dd className="mt-1 font-medium tabular-nums">
            {formatHours(record.approvedHours)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Allocated</dt>
          <dd className="mt-1 font-medium tabular-nums">
            {formatHours(
              record.allocatedPackageHours.reduce(
                (total, allocation) => total + allocation.durationMs,
                0,
              ),
            )}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Unallocated</dt>
          <dd className="mt-1 font-medium tabular-nums">
            {formatHours(record.unallocatedHours)}
          </dd>
        </div>
      </dl>

      <div className="mt-4 space-y-3 rounded-lg bg-muted/50 p-3">
        <div className="flex flex-wrap gap-4 text-sm">
          <span>
            <span className="text-muted-foreground">Raw check-in: </span>
            {record.checkIn
              ? new Date(record.checkIn).toLocaleString("en-US", { timeZone })
              : "Not recorded"}
          </span>
          <span>
            <span className="text-muted-foreground">Raw check-out: </span>
            {record.checkOut
              ? new Date(record.checkOut).toLocaleString("en-US", { timeZone })
              : "Not recorded"}
          </span>
        </div>
        <GpsFlagSummary
          flags={record.gpsFlags}
          thresholdMeters={thresholdMeters}
        />
        {record.clockReviewSignals.length > 0 ? (
          <div className="mt-3 border-t border-border pt-3">
            <p className="text-sm font-medium">Clock review signals</p>
            <ul className="mt-1 space-y-1 text-sm text-amber-900">
              {record.clockReviewSignals.map((signal, index) => (
                <li key={`${signal.type}:${signal.detectedAt}:${index}`}>
                  {signal.type.replaceAll("_", " ").toLowerCase()}
                  {signal.action ? ` · ${signal.action.replace("_", " ")}` : ""}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      {record.shiftLaborAttributions.length > 0 ? (
        <section className="mt-4 rounded-lg border border-border p-3">
          <h4 className="text-sm font-semibold">Shift rate snapshots</h4>
          <ul className="mt-2 space-y-2">
            {record.shiftLaborAttributions.map((attribution) => (
              <li
                className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm"
                key={attribution.shiftId}
              >
                <span>
                  {new Date(attribution.shiftStartedAt).toLocaleString(
                    "en-US",
                    { timeZone },
                  )}{" "}
                  · {attribution.workerType.replaceAll("_", " ")} · $
                  {attribution.rateUsd.toFixed(2)}/hr
                </span>
                <span className="tabular-nums">
                  Approved: {formatHours(attribution.approvedHoursMs)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {record.reviewStatus !== "rejected" ? (
        <form className="mt-4 grid gap-3 sm:grid-cols-[minmax(9rem,0.5fr)_minmax(14rem,1fr)_auto] sm:items-end" onSubmit={submitApproval}>
          <label className="block text-sm font-medium">
            Approved hours
            <input
              aria-label={`Approved hours for ${workerLabel(record.workerId)}`}
              className="mt-1 min-h-10 w-full rounded-md border border-input bg-background px-3 py-2 tabular-nums"
              inputMode="decimal"
              min="0"
              onChange={(event) => setApprovedHours(event.target.value)}
              step="any"
              type="number"
              value={approvedHours}
            />
            {record.recordedHoursMs !== null ? (
              <span className="mt-1 block text-xs font-normal text-muted-foreground">
                Punch duration is a suggestion; approval requires your review.
              </span>
            ) : null}
          </label>
          <label className="block text-sm font-medium">
            Reason for approval or adjustment
            <input
              className="mt-1 min-h-10 w-full rounded-md border border-input bg-background px-3 py-2"
              maxLength={500}
              onChange={(event) => setReason(event.target.value)}
              value={reason}
            />
          </label>
          {record.shiftLaborAttributions.length > 1 ? (
            <fieldset className="rounded-lg border border-border p-3 sm:col-span-3">
              <legend className="px-1 text-sm font-medium">
                Approved hours by shift
              </legend>
              <p className="mb-3 text-xs text-muted-foreground">
                The shift amounts must add up exactly to the daily approved
                hours.
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {record.shiftLaborAttributions.map((attribution) => (
                  <label
                    className="block text-sm font-medium"
                    key={attribution.shiftId}
                  >
                    {new Date(attribution.shiftStartedAt).toLocaleString(
                      "en-US",
                      { timeZone },
                    )}{" "}
                    · ${attribution.rateUsd.toFixed(2)}/hr
                    <input
                      aria-label={`Approved hours for shift ${attribution.shiftId}`}
                      className="mt-1 min-h-10 w-full rounded-md border border-input bg-background px-3 py-2 tabular-nums"
                      inputMode="decimal"
                      min="0"
                      onChange={(event) =>
                        setShiftApprovedHours((current) => ({
                          ...current,
                          [attribution.shiftId]: event.target.value,
                        }))
                      }
                      step="any"
                      type="number"
                      value={shiftApprovedHours[attribution.shiftId] ?? ""}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          {requiresAllocationCorrection ? (
            <fieldset className="rounded-lg border border-border p-3 sm:col-span-3">
              <legend className="px-1 text-sm font-medium">
                Correct package allocations in this approval
              </legend>
              <p className="mb-3 text-xs text-muted-foreground">
                These allocation changes are saved atomically with the approved
                hours. Clear a value or enter zero to remove that allocation.
              </p>
              {missingPackageIds.length > 0 ? (
                <p className="text-sm text-red-700" role="alert">
                  An existing allocation references an unavailable work package.
                  Contact an administrator before changing this record.
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {workPackages.map((workPackage) => (
                    <label
                      className="block text-sm font-medium"
                      key={workPackage.id}
                    >
                      {workPackage.name} · {workPackage.unit}
                      <input
                        aria-label={`Allocation hours for ${workerLabel(record.workerId)} · ${workPackage.name}`}
                        className="mt-1 min-h-10 w-full rounded-md border border-input bg-background px-3 py-2 tabular-nums"
                        inputMode="decimal"
                        min="0"
                        onChange={(event) =>
                          setAllocationHours((current) => ({
                            ...current,
                            [workPackage.id]: event.target.value,
                          }))
                        }
                        step="any"
                        type="number"
                        value={allocationHours[workPackage.id] ?? ""}
                      />
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
          ) : null}
          <div className="flex flex-wrap gap-2 sm:justify-end">
            <button
              className="inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={saving}
              type="submit"
            >
              {saving
                ? "Saving…"
                : record.reviewStatus === "approved"
                  ? "Save adjustment"
                  : "Approve hours"}
            </button>
            {record.reviewStatus === "pending" ? (
              <button
                className="inline-flex min-h-10 items-center justify-center rounded-md border border-border bg-background px-4 py-2 text-sm font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                disabled={saving}
                onClick={() => void rejectRecord()}
                type="button"
              >
                Reject
              </button>
            ) : null}
          </div>
          {error ? (
            <p className="text-sm text-red-700 sm:col-span-3" role="alert">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}

      <details className="mt-4 border-t border-border pt-3">
        <summary className="cursor-pointer text-sm font-medium">
          Audit history ({record.attendanceAuditTrail.length})
        </summary>
        {record.attendanceAuditTrail.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            No attendance changes have been recorded.
          </p>
        ) : (
          <ol className="mt-3 space-y-3">
            {record.attendanceAuditTrail.map((entry, index) => (
              <li
                key={`${entry.at}-${entry.action}-${index}`}
                className="rounded-md border border-border bg-background p-3 text-sm"
              >
                <p className="font-medium capitalize">{entry.action}</p>
                <p className="mt-1 text-muted-foreground">
                  {new Date(entry.at).toLocaleString("en-US", { timeZone })} ·
                  {" "}actor {entry.actorId}
                </p>
                <p className="mt-1">Reason: {entry.reason}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatHours(entry.previous.approvedHours)} →{" "}
                  {formatHours(entry.updated.approvedHours)}; unallocated{" "}
                  {formatHours(entry.previous.unallocatedHours)} →{" "}
                  {formatHours(entry.updated.unallocatedHours)}
                </p>
                {(entry.previous.shiftApprovedHours?.length ?? 0) > 0 ||
                (entry.updated.shiftApprovedHours?.length ?? 0) > 0 ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Shift approvals:{" "}
                    {formatShiftApprovals(entry.previous.shiftApprovedHours)} →{" "}
                    {formatShiftApprovals(entry.updated.shiftApprovedHours)}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </details>
    </article>
  );
}

function AllocationEditor({
  record,
  workPackages,
  saving,
  onSave,
}: {
  record: AttendanceRecord;
  workPackages: SupervisorWorkPackage[];
  saving: boolean;
  onSave: (id: string, change: AttendanceChange) => Promise<boolean>;
}) {
  const [allocationHours, setAllocationHours] = useState<Record<string, string>>(
    () =>
      Object.fromEntries(
        workPackages.map((workPackage) => {
          const allocation = record.allocatedPackageHours.find(
            (item) => item.workPackageId === workPackage.id,
          );
          return [
            workPackage.id,
            allocation ? String(allocation.durationMs / 3_600_000) : "",
          ];
        }),
      ),
  );
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const missingPackageIds = record.allocatedPackageHours
    .map(({ workPackageId }) => workPackageId)
    .filter(
      (workPackageId) =>
        !workPackages.some((workPackage) => workPackage.id === workPackageId),
    );

  async function submitAllocation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (missingPackageIds.length > 0) {
      setError(
        "An existing allocation references a package that is unavailable. Contact an administrator before changing this record.",
      );
      return;
    }
    if (!reason.trim()) {
      setError("A reason is required for every allocation change.");
      return;
    }

    const allocations: PackageAllocation[] = [];
    for (const workPackage of workPackages) {
      const value = allocationHours[workPackage.id] ?? "";
      if (!value.trim()) continue;
      const durationMs = hoursToMilliseconds(value);
      if (durationMs === null) {
        setError("Enter each allocation as a non-negative number of hours.");
        return;
      }
      if (durationMs > 0) {
        allocations.push({ workPackageId: workPackage.id, durationMs });
      }
    }

    const allocatedMs = allocations.reduce(
      (total, allocation) => total + allocation.durationMs,
      0,
    );
    if (!Number.isSafeInteger(allocatedMs) || allocatedMs > record.approvedHours) {
      setError("Package allocations cannot exceed approved hours.");
      return;
    }

    const saved = await onSave(record.id, {
      action: "allocation",
      expectedUpdatedAt: record.updatedAt,
      allocations,
      reason: reason.trim(),
    });
    if (saved) {
      setReason("");
      setError("");
    }
  }

  return (
    <form
      className="mt-4 rounded-lg border border-border bg-muted/30 p-4"
      onSubmit={submitAllocation}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">
            Allocate hours · {workerLabel(record.workerId)}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Approved: {formatHours(record.approvedHours)} · unallocated after
            save is calculated by the server.
          </p>
        </div>
        <button
          className="inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={saving || missingPackageIds.length > 0}
          type="submit"
        >
          {saving ? "Saving…" : "Save allocations"}
        </button>
      </div>

      {missingPackageIds.length > 0 ? (
        <p className="mt-3 text-sm text-red-700" role="alert">
          Unavailable package IDs: {missingPackageIds.join(", ")}
        </p>
      ) : null}

      {workPackages.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          No work packages are configured for this jobsite.
        </p>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {workPackages.map((workPackage) => (
            <label
              key={workPackage.id}
              className="block text-sm font-medium"
            >
              {workPackage.name}{" "}
              <span className="text-muted-foreground">({workPackage.unit})</span>
              <input
                aria-label={`${workPackage.name} allocation hours`}
                className="mt-1 min-h-10 w-full rounded-md border border-input bg-background px-3 py-2 tabular-nums"
                inputMode="decimal"
                min="0"
                onChange={(event) =>
                  setAllocationHours((current) => ({
                    ...current,
                    [workPackage.id]: event.target.value,
                  }))
                }
                placeholder="0"
                step="any"
                type="number"
                value={allocationHours[workPackage.id] ?? ""}
              />
            </label>
          ))}
        </div>
      )}

      <label className="mt-4 block text-sm font-medium">
        Reason for allocation change
        <input
          className="mt-1 min-h-10 w-full rounded-md border border-input bg-background px-3 py-2"
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
          value={reason}
        />
      </label>
      {error ? (
        <p className="mt-3 text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function HoursAllocationPanel({
  records,
  workPackages,
  savingRecordId,
  onSave,
}: {
  records: AttendanceRecord[];
  workPackages: SupervisorWorkPackage[];
  savingRecordId: string | null;
  onSave: (id: string, change: AttendanceChange) => Promise<boolean>;
}) {
  const approvedRecords = records.filter(
    (record) => record.reviewStatus === "approved",
  );
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const columns = useMemo(
    () =>
      allocationColumn.columns([
        allocationColumn.accessor((record) => record.workerId, {
          id: "worker",
          header: "Worker",
          cell: ({ getValue }) => (
            <span className="font-mono text-xs" title={getValue()}>
              {getValue()}
            </span>
          ),
        }),
        allocationColumn.accessor((record) => record.approvedHours, {
          id: "approved",
          header: "Approved LH",
          cell: ({ getValue }) => (
            <span className="tabular-nums">{formatHours(getValue())}</span>
          ),
        }),
        allocationColumn.accessor(
          (record) =>
            record.allocatedPackageHours.reduce(
              (total, allocation) => total + allocation.durationMs,
              0,
            ),
          {
            id: "allocated",
            header: "Allocated LH",
            cell: ({ getValue }) => (
              <span className="tabular-nums">{formatHours(getValue())}</span>
            ),
          },
        ),
        allocationColumn.accessor((record) => record.unallocatedHours, {
          id: "unallocated",
          header: "Unallocated LH",
          cell: ({ getValue }) => (
            <span className="tabular-nums">{formatHours(getValue())}</span>
          ),
        }),
        allocationColumn.accessor((record) => record.id, {
          id: "actions",
          header: "Action",
          cell: ({ row }) => {
            const selected = selectedRecordId === row.original.id;
            return (
              <button
                aria-pressed={selected}
                className="min-h-9 rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
                onClick={() =>
                  setSelectedRecordId(selected ? null : row.original.id)
                }
                type="button"
              >
                {selected ? "Close editor" : "Edit allocations"}
              </button>
            );
          },
        }),
      ]),
    [selectedRecordId],
  );
  const table = useTable({
    key: "supervisor-hour-allocation",
    features: allocationTableFeatures,
    columns,
    data: approvedRecords,
  });
  const selectedRecord = approvedRecords.find(
    (record) => record.id === selectedRecordId,
  );

  if (approvedRecords.length === 0) {
    return (
      <section className="rounded-xl border border-dashed border-border bg-card px-6 py-10 text-center">
        <h2 className="font-semibold">No approved hours to allocate</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Approve a worker&apos;s attendance first. Your own attendance is
          intentionally excluded from this workspace.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <div className="overflow-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[700px] border-collapse text-left text-sm">
          <thead className="sticky top-0 z-10 bg-muted/95 text-xs uppercase tracking-wide text-muted-foreground backdrop-blur">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <th
                    key={header.id}
                    className="border-b border-border px-4 py-3 font-semibold"
                    scope="col"
                  >
                    {header.isPlaceholder ? null : (
                      <table.FlexRender header={header} />
                    )}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-border">
            {table.getRowModel().rows.map((row) => (
              <tr className="hover:bg-muted/40" key={row.id}>
                {row.getAllCells().map((cell) => (
                  <td className="px-4 py-3 align-middle" key={cell.id}>
                    <table.FlexRender cell={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selectedRecord ? (
        <AllocationEditor
          key={`${selectedRecord.id}:${selectedRecord.updatedAt}`}
          onSave={onSave}
          record={selectedRecord}
          saving={savingRecordId === selectedRecord.id}
          workPackages={workPackages}
        />
      ) : null}
    </div>
  );
}

export function ProductionReportCard({
  report,
  projectId,
  workPackageName,
  timeZone,
  thresholdMeters,
  saving,
  onReview,
}: {
  report: ProductionReport;
  projectId: string;
  workPackageName: string;
  timeZone: string;
  thresholdMeters: number;
  saving: boolean;
  onReview: (id: string, review: ProductionReview) => Promise<boolean>;
}) {
  const [quantity, setQuantity] = useState(String(report.completedQuantity));
  const [error, setError] = useState("");

  async function validateReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const adjustedQuantity = parseProductionQuantityInput(quantity);
    if (adjustedQuantity === null) {
      setError("Enter a non-negative production quantity.");
      return;
    }
    const saved = await onReview(report._id, {
      status: "validated",
      ...(adjustedQuantity !== report.completedQuantity && { adjustedQuantity }),
    });
    if (saved) setError("");
  }

  async function rejectReport() {
    const saved = await onReview(report._id, { status: "rejected" });
    if (saved) setError("");
  }

  const photoEndpoint = report.photoId
    ? `/api/v1/projects/${encodeURIComponent(projectId)}/production-reports/photos/${encodeURIComponent(report.photoId)}`
    : undefined;

  return (
    <article className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{workPackageName}</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {report.workDate} · submitted by worker profile {report.submittedByUserId}
          </p>
        </div>
        <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900">
          Pending review
        </span>
      </div>

      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Submitted quantity</dt>
          <dd className="mt-1 font-medium tabular-nums">
            {report.completedQuantity} {report.unit}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Device captured</dt>
          <dd className="mt-1">
            {new Date(report.gps.deviceCapturedAt).toLocaleString("en-US", {
              timeZone,
            })}
          </dd>
        </div>
      </dl>

      <div className="mt-4 rounded-lg bg-muted/50 p-3">
        <ProductionGpsSummary
          report={report}
          thresholdMeters={thresholdMeters}
        />
        {report.notes ? (
          <p className="mt-3 text-sm text-muted-foreground">{report.notes}</p>
        ) : null}
      </div>

      {photoEndpoint ? (
        <a
          className="mt-4 block w-fit"
          href={photoEndpoint}
          rel="noreferrer"
          target="_blank"
        >
          <Image
            alt={`Production report photo for ${workPackageName}`}
            className="max-h-80 max-w-full rounded-lg border border-border object-contain"
            height={480}
            loading="lazy"
            src={photoEndpoint}
            unoptimized
            width={640}
          />
          <span className="mt-2 block text-sm font-medium text-primary underline-offset-4 hover:underline">
            Open submitted photo
          </span>
        </a>
      ) : report.photoUrl ? (
        <a
          className="mt-4 block w-fit text-sm font-medium text-primary underline-offset-4 hover:underline"
          href={report.photoUrl}
          rel="noreferrer"
          target="_blank"
        >
          Open submitted photo
        </a>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">
          No photo reference was submitted.
        </p>
      )}

      <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={validateReport}>
        <label className="block min-w-48 flex-1 text-sm font-medium">
          Validated quantity ({report.unit})
          <input
            aria-label={`Validated quantity for ${workPackageName}`}
            className="mt-1 min-h-10 w-full rounded-md border border-input bg-background px-3 py-2 tabular-nums"
            min="0"
            onChange={(event) => setQuantity(event.target.value)}
            step="any"
            type="number"
            value={quantity}
          />
        </label>
        <button
          className="inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={saving}
          type="submit"
        >
          {saving ? "Saving…" : "Validate"}
        </button>
        <button
          className="inline-flex min-h-10 items-center justify-center rounded-md border border-border bg-background px-4 py-2 text-sm font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
          disabled={saving}
          onClick={() => void rejectReport()}
          type="button"
        >
          Reject
        </button>
      </form>
      {error ? (
        <p className="mt-3 text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
    </article>
  );
}

export function SupervisorJobsiteWorkspace({
  identity,
  project,
  workPackages,
}: {
  identity: SessionIdentity;
  project: SupervisorJobsiteProject;
  workPackages: SupervisorWorkPackage[];
}) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("map");
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  );
  const [dateSelection, setDateSelection] = useState<{
    timeZone: string;
    value: string;
  } | null>(null);
  const [previousTimeZone, setPreviousTimeZone] = useState(project.timeZone);
  if (previousTimeZone !== project.timeZone) {
    setPreviousTimeZone(project.timeZone);
    setDateSelection(null);
  }
  const defaultDate = useMemo(() => {
    if (!hydrated) return { value: "", error: "" };
    try {
      return { value: projectLocalDate(project.timeZone), error: "" };
    } catch (error) {
      return {
        value: "",
        error:
          error instanceof Error
            ? error.message
            : "The project date could not be determined.",
      };
    }
  }, [hydrated, project.timeZone]);
  const workDate =
    dateSelection?.timeZone === project.timeZone
      ? dateSelection.value
      : defaultDate.value;
  const dateError = defaultDate.error;
  const [attendanceResult, setAttendanceResult] = useState<QueryResult<{
    records: AttendanceRecord[];
    reviewShifts: ReviewShift[];
  }> | null>(null);
  const [productionResult, setProductionResult] = useState<QueryResult<
    ProductionReport[]
  > | null>(null);
  const attendanceRequest = useRef(0);
  const productionRequest = useRef(0);
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [savingAttendanceId, setSavingAttendanceId] = useState<string | null>(
    null,
  );
  const [savingReportId, setSavingReportId] = useState<string | null>(null);
  const selectedQueryKey = `${project.id}:${workDate}`;
  const activeQueryKey = useRef<string | null>(null);
  const [previousQueryKey, setPreviousQueryKey] = useState(selectedQueryKey);
  if (previousQueryKey !== selectedQueryKey) {
    setPreviousQueryKey(selectedQueryKey);
    setAttendanceResult(null);
    setProductionResult(null);
  }
  const currentAttendance =
    attendanceResult?.key === selectedQueryKey ? attendanceResult : null;
  const currentProduction =
    productionResult?.key === selectedQueryKey ? productionResult : null;
  const attendanceLoading =
    Boolean(workDate) &&
    (!currentAttendance || currentAttendance.status === "loading");
  const productionLoading =
    Boolean(workDate) &&
    (!currentProduction || currentProduction.status === "loading");
  const attendanceError =
    currentAttendance?.status === "error" ? currentAttendance.error : "";
  const productionError =
    currentProduction?.status === "error" ? currentProduction.error : "";
  const visibleAttendance =
    currentAttendance?.status === "success"
      ? currentAttendance.data.records
      : emptyAttendance;
  const visibleReviewShifts =
    currentAttendance?.status === "success"
      ? currentAttendance.data.reviewShifts
      : emptyReviewShifts;
  const visibleReports =
    currentProduction?.status === "success"
      ? currentProduction.data
      : emptyReports;

  useEffect(() => {
    activeQueryKey.current = selectedQueryKey;
    return () => {
      activeQueryKey.current = null;
    };
  }, [selectedQueryKey]);

  useEffect(() => {
    if (!workDate) return;
    const queryKey = `${project.id}:${workDate}`;
    const request = attendanceRequest;
    const requestId = ++request.current;
    let active = true;
    void fetchAllAttendance(project.id, workDate)
      .then((data) => {
        if (active && request.current === requestId) {
          setAttendanceResult({ key: queryKey, status: "success", data });
        }
      })
      .catch((error: unknown) => {
        if (active && request.current === requestId) {
          setAttendanceResult({
            key: queryKey,
            status: "error",
            error:
              error instanceof Error
                ? error.message
                : "Unable to retrieve attendance records.",
          });
        }
      });
    return () => {
      active = false;
      request.current++;
    };
  }, [project.id, workDate]);

  useEffect(() => {
    if (!workDate) return;
    const queryKey = `${project.id}:${workDate}`;
    const request = productionRequest;
    const requestId = ++request.current;
    let active = true;
    void fetchAllProductionReports(project.id, workDate)
      .then((nextReports) => {
        if (active && request.current === requestId) {
          setProductionResult({
            key: queryKey,
            status: "success",
            data: nextReports,
          });
        }
      })
      .catch((error: unknown) => {
        if (active && request.current === requestId) {
          setProductionResult({
            key: queryKey,
            status: "error",
            error:
              error instanceof Error
                ? error.message
                : "Unable to retrieve production reports.",
          });
        }
      });
    return () => {
      active = false;
      request.current++;
    };
  }, [project.id, workDate]);

  async function refreshAttendance() {
    if (!workDate) return;
    const key = `${project.id}:${workDate}`;
    if (activeQueryKey.current !== key) return;
    const requestId = ++attendanceRequest.current;
    setAttendanceResult({ key, status: "loading" });
    try {
      const nextAttendance = await fetchAllAttendance(project.id, workDate);
      if (attendanceRequest.current === requestId) {
        setAttendanceResult({ key, status: "success", data: nextAttendance });
      }
    } catch (error) {
      if (attendanceRequest.current === requestId) {
        setAttendanceResult({
          key,
          status: "error",
          error:
            error instanceof Error
              ? error.message
              : "Unable to refresh attendance records.",
        });
      }
    }
  }

  async function refreshProduction() {
    if (!workDate) return;
    const key = `${project.id}:${workDate}`;
    if (activeQueryKey.current !== key) return;
    const requestId = ++productionRequest.current;
    setProductionResult({ key, status: "loading" });
    try {
      const nextReports = await fetchAllProductionReports(project.id, workDate);
      if (productionRequest.current === requestId) {
        setProductionResult({ key, status: "success", data: nextReports });
      }
    } catch (error) {
      if (productionRequest.current === requestId) {
        setProductionResult({
          key,
          status: "error",
          error:
            error instanceof Error
              ? error.message
              : "Unable to refresh production reports.",
        });
      }
    }
  }

  async function saveAttendance(
    recordId: string,
    change: AttendanceChange,
  ): Promise<boolean> {
    setSavingAttendanceId(recordId);
    setActionError("");
    setActionMessage("");
    try {
      await requestJson(
        `/api/v1/projects/${encodeURIComponent(project.id)}/attendance/${encodeURIComponent(recordId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(change),
        },
      );
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Unable to update attendance.",
      );
      setSavingAttendanceId(null);
      return false;
    }
    setSavingAttendanceId(null);
    setActionMessage("Attendance change saved with its audit history.");
    await refreshAttendance();
    return true;
  }

  async function reviewProduction(
    reportId: string,
    review: ProductionReview,
  ): Promise<boolean> {
    setSavingReportId(reportId);
    setActionError("");
    setActionMessage("");
    try {
      await requestJson(
        `/api/v1/projects/${encodeURIComponent(project.id)}/production-reports/${encodeURIComponent(reportId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(review),
        },
      );
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Unable to review the production report.",
      );
      setSavingReportId(null);
      return false;
    }
    setSavingReportId(null);
    setActionMessage("Production report review saved.");
    await refreshProduction();
    return true;
  }

  const reconciliation = useMemo(
    () => summarizeDailyHours(visibleAttendance),
    [visibleAttendance],
  );
  const reconciliationPercent =
    reconciliation.approvedMs === 0
      ? reconciliation.reconciled
        ? 100
        : 0
      : Math.min(
          100,
          ((reconciliation.allocatedMs + reconciliation.unallocatedMs) /
            reconciliation.approvedMs) *
            100,
        );
  const pins = useMemo<ProjectSitePin[]>(() => {
    const attendancePins = visibleAttendance.flatMap((record) =>
      record.gpsFlags.map((flag, index) => ({
        id: `attendance-${record.id}-${index}`,
        longitude: flag.lng,
        latitude: flag.lat,
        status: getGpsDisplayStatus(flag),
      })),
    );
    const reportPins = visibleReports.map((report) => ({
      id: `production-${report._id}`,
      longitude: report.gps.lng,
      latitude: report.gps.lat,
      status: getGpsDisplayStatus({
        lowAccuracy: report.geofenceFlags.includes("LOW_GPS_ACCURACY"),
        outsidePerimeter: report.geofenceFlags.includes("OUTSIDE_PERIMETER"),
      }),
    }));
    return [...attendancePins, ...reportPins];
  }, [visibleAttendance, visibleReports]);
  const workPackageNames = useMemo(
    () =>
      new Map(
        workPackages.map((workPackage) => [
          workPackage.id,
          `${workPackage.name} (${workPackage.unit})`,
        ]),
      ),
    [workPackages],
  );

  function handleTabKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const direction = event.key === "ArrowRight" ? 1 : -1;
    const nextIndex = (index + direction + tabs.length) % tabs.length;
    const nextTab = tabs[nextIndex];
    setActiveTab(nextTab.id);
    document.getElementById(`supervisor-tab-${nextTab.id}`)?.focus();
  }

  return (
    <main className="mx-auto min-h-screen max-w-7xl space-y-6 px-4 py-6 pb-32 sm:px-6 lg:px-8">
      <header className="sticky top-0 z-30 rounded-xl border border-border bg-card p-5 shadow-sm">
        <Link
          className="text-sm font-medium text-primary hover:underline"
          href="/supervisor"
        >
          ← Assigned jobsites
        </Link>
        <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
              {project.code} · {project.status}
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              {project.name}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Supervisor command · project time zone {project.timeZone}
            </p>
          </div>
          <div className="flex flex-col items-start gap-3 sm:items-end">
            <SessionControls identity={identity} className="justify-end" />
            <label className="block text-sm font-medium">
              Work date
              <input
                className="mt-1 min-h-10 rounded-md border border-input bg-background px-3 py-2 tabular-nums"
                onChange={(event) =>
                  setDateSelection({
                    timeZone: project.timeZone,
                    value: event.target.value,
                  })
                }
                type="date"
                value={workDate}
              />
            </label>
          </div>
        </div>
        {dateError ? (
          <p className="mt-3 text-sm text-red-700" role="alert">
            {dateError}
          </p>
        ) : null}
      </header>

      {actionError ? (
        <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
          {actionError}
        </p>
      ) : null}
      {actionMessage ? (
        <p
          className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"
          role="status"
          aria-live="polite"
        >
          {actionMessage}
        </p>
      ) : null}

      <div
        aria-label="Supervisor workspace sections"
        className="flex gap-2 overflow-x-auto rounded-xl border border-border bg-card p-2"
        role="tablist"
      >
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            aria-controls={`supervisor-panel-${tab.id}`}
            aria-selected={activeTab === tab.id}
            className={`min-h-10 shrink-0 rounded-lg px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              activeTab === tab.id
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
            id={`supervisor-tab-${tab.id}`}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
            role="tab"
            tabIndex={activeTab === tab.id ? 0 : -1}
            type="button"
          >
            {tab.label}
          </button>
        ))}
      </div>

      <section
        aria-labelledby={`supervisor-tab-${activeTab}`}
        className="min-h-[22rem]"
        id={`supervisor-panel-${activeTab}`}
        role="tabpanel"
        tabIndex={0}
      >
        {activeTab === "map" ? (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold">Jobsite map</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Site boundaries and submitted GPS evidence. Location is captured
                on submission only; the app does not track workers continuously.
              </p>
            </div>
            <ProjectSiteMap
              geofence={project.geofence}
              pins={pins}
              subZones={project.subZones}
            />
            <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-emerald-800">
                Green · verified in zone
              </span>
              <span className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-amber-900">
                Amber · low accuracy; takes priority when both flags apply
              </span>
              <span className="rounded-full border border-red-200 bg-red-50 px-3 py-1 text-red-800">
                Red · outside perimeter
              </span>
              <span>{project.subZones.length} mapped sub-zones</span>
            </div>
          </div>
        ) : null}

        {activeTab === "attendance" ? (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold">Attendance review</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Review worker daily attendance. Your own attendance is excluded
                and must be reviewed by an administrator.
              </p>
            </div>
            {attendanceError ? (
              <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
                {attendanceError}
              </p>
            ) : null}
            {visibleReviewShifts.length > 0 ? (
              <section className="rounded-xl border border-amber-300 bg-amber-50 p-4">
                <h3 className="font-semibold text-amber-950">
                  Recent shifts needing clock review
                </h3>
                <p className="mt-1 text-sm text-amber-900">
                  These raw shifts remain unchanged. Review uses the project
                  time zone; supervisors cannot review their own attendance.
                </p>
                <ul className="mt-3 space-y-3">
                  {visibleReviewShifts.map((shift) => {
                    const signals = [
                      ...shift.checkIn.clockReviewSignals,
                      ...(shift.checkOut?.clockReviewSignals ?? []),
                    ];
                    return (
                      <li
                        className="rounded-lg border border-amber-200 bg-background p-3 text-sm"
                        key={shift.shiftId}
                      >
                        <p className="font-medium">
                          {workerLabel(shift.workerId)}
                        </p>
                        <p className="mt-1 text-muted-foreground">
                          Clocked in{" "}
                          {formatAttendanceShiftTime(
                            shift.checkIn.capturedAt,
                            shift.timeZone,
                            project.timeZone,
                            "dateTime",
                          )}
                          {shift.checkOut
                            ? ` · clocked out ${formatAttendanceShiftTime(
                                shift.checkOut.capturedAt,
                                shift.timeZone,
                                project.timeZone,
                                "dateTime",
                              )}`
                            : ""}
                        </p>
                        {signals.length > 0 ? (
                          <ul className="mt-2 list-inside list-disc text-amber-900">
                            {signals.map((signal, index) => (
                              <li key={`${signal.type}:${signal.detectedAt}:${index}`}>
                                {signal.type.replaceAll("_", " ").toLowerCase()}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
            {attendanceLoading ? (
              <p className="rounded-md border border-border bg-card p-4 text-sm text-muted-foreground" role="status">
                Loading attendance…
              </p>
            ) : visibleAttendance.length === 0 ? (
              <section className="rounded-xl border border-dashed border-border bg-card px-6 py-10 text-center">
                <h3 className="font-semibold">No attendance for {workDate}</h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  Worker attendance records will appear here when available.
                </p>
              </section>
            ) : (
              <div className="space-y-3">
                {visibleAttendance.map((record) => (
                  <AttendanceReviewCard
                    key={`${record.id}:${record.updatedAt}`}
                    onSave={saveAttendance}
                    record={record}
                    saving={savingAttendanceId === record.id}
                    thresholdMeters={project.gpsAccuracyThresholdMeters}
                    timeZone={project.timeZone}
                    workPackages={workPackages}
                  />
                ))}
              </div>
            )}
          </div>
        ) : null}

        {activeTab === "allocation" ? (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold">Hours allocation</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Allocate approved worker hours to this jobsite&apos;s work
                packages. Every saved change requires a reason and is audited.
              </p>
            </div>
            {attendanceError ? (
              <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
                {attendanceError}
              </p>
            ) : null}
            {attendanceLoading ? (
              <p className="rounded-md border border-border bg-card p-4 text-sm text-muted-foreground" role="status">
                Loading approved hours…
              </p>
            ) : (
              <HoursAllocationPanel
                onSave={saveAttendance}
                records={visibleAttendance}
                savingRecordId={savingAttendanceId}
                workPackages={workPackages}
              />
            )}
          </div>
        ) : null}

        {activeTab === "production" ? (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold">Production review</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Validate the submitted quantity or reject the report. GPS flags
                are review evidence, not proof of completed work.
              </p>
            </div>
            {productionError ? (
              <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
                {productionError}
              </p>
            ) : null}
            {productionLoading ? (
              <p className="rounded-md border border-border bg-card p-4 text-sm text-muted-foreground" role="status">
                Loading production reports…
              </p>
            ) : visibleReports.length === 0 ? (
              <section className="rounded-xl border border-dashed border-border bg-card px-6 py-10 text-center">
                <h3 className="font-semibold">No pending production reports</h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  Pending reports for {workDate} will appear here.
                </p>
              </section>
            ) : (
              <div className="space-y-3">
                {visibleReports.map((report) => (
                  <ProductionReportCard
                    key={report._id}
                    onReview={reviewProduction}
                    projectId={project.id}
                    report={report}
                    saving={savingReportId === report._id}
                    thresholdMeters={project.gpsAccuracyThresholdMeters}
                    timeZone={project.timeZone}
                    workPackageName={
                      workPackageNames.get(report.workPackageId) ??
                      `Work package ${report.workPackageId}`
                    }
                  />
                ))}
              </div>
            )}
          </div>
        ) : null}
      </section>

      <section
        aria-label="Daily labor reconciliation"
        className="sticky bottom-2 z-20 rounded-xl border border-border bg-card/95 p-4 shadow-lg backdrop-blur"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Daily labor reconciliation</h2>
            <p className="mt-1 text-sm text-muted-foreground tabular-nums">
              Approved LH {formatHours(reconciliation.approvedMs)} = Allocated
              LH {formatHours(reconciliation.allocatedMs)} + Unallocated LH{" "}
              {formatHours(reconciliation.unallocatedMs)} · supervisor hours
              excluded
            </p>
          </div>
          <span
            className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
              reconciliation.reconciled
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-red-200 bg-red-50 text-red-800"
            }`}
          >
            {attendanceLoading
              ? "Updating…"
              : reconciliation.reconciled
                ? "Reconciled"
                : "Needs review"}
          </span>
        </div>
        <div
          aria-label="Approved hours reconciliation progress"
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={Math.round(reconciliationPercent)}
          aria-valuetext={
            reconciliation.reconciled
              ? "Daily labor hours are reconciled."
              : "Daily labor hours do not reconcile."
          }
          className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
          role="progressbar"
        >
          <div
            className={`h-full rounded-full transition-[width] ${
              reconciliation.reconciled ? "bg-emerald-600" : "bg-red-600"
            }`}
            style={{ width: `${reconciliationPercent}%` }}
          />
        </div>
      </section>
    </main>
  );
}
