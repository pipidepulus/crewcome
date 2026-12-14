"use client";

import { booleanPointInPolygon } from "@turf/turf";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { ProjectPolygon } from "../../lib/models/project";
import type { WorkPackageUnit } from "../../lib/models/work-package";
import { formatAttendanceShiftTime } from "../../lib/attendance-time-format";
import {
  createIndexedDbFieldQueueStore,
  FieldQueueSyncError,
  flushFieldQueue,
  type CachedFieldShiftSnapshot,
  type FieldGpsPayload,
  type FieldQueueStore,
  type FieldProductionReportPayload,
  type FieldPunchPayload,
  type PendingFieldSubmission,
} from "../../lib/field-offline-queue";
import {
  getFieldReportDraft,
  updateFieldReportDraft,
  type FieldReportDraft,
  type FieldReportDrafts,
} from "../../lib/field-report-drafts";
import { MAX_PRODUCTION_REPORT_PHOTO_BYTES } from "../../lib/production-report-photo-policy";

export interface FieldProjectOption {
  id: string;
  name: string;
  code: string;
  timeZone: string;
  geofence: ProjectPolygon;
  gpsAccuracyThresholdMeters: number;
}

export interface FieldWorkPackageOption {
  id: string;
  projectId: string;
  name: string;
  unit: WorkPackageUnit;
}

interface FieldWorkspaceProps {
  projects: FieldProjectOption[];
  packages: FieldWorkPackageOption[];
}

interface ShiftSummary {
  shiftId: string;
  status: "open" | "closed" | "needs_review";
  timeZone?: string;
  checkIn?: { capturedAt: string };
}

interface AttendancePunchStatus {
  openShift: ShiftSummary | null;
  reviewShifts: ShiftSummary[];
}

interface GpsPreview {
  accuracyMeters: number;
  insidePerimeter: boolean;
}

interface QuickFillDraft {
  completedQuantity: number | null;
  notes: string;
  aiAssisted: {
    model: "gpt-6-luna";
    originalPromptText: string;
    confidence: number;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "An unexpected error occurred.";
}

function apiError(value: unknown): string | undefined {
  return isRecord(value) && typeof value.error === "string"
    ? value.error
    : undefined;
}

async function parseApiResponse(
  response: Response,
  failureMessage: string,
): Promise<unknown> {
  let body: unknown;
  try {
    body = await response.json();
  } catch (cause) {
    throw new Error(`${failureMessage} The server returned invalid JSON.`, {
      cause,
    });
  }
  if (!response.ok) {
    throw new Error(
      apiError(body) ?? `${failureMessage} (HTTP ${response.status}).`,
    );
  }
  return body;
}

function isShiftSummary(value: unknown): value is ShiftSummary {
  if (!isRecord(value) || typeof value.shiftId !== "string") return false;
  if (
    value.status !== "open" &&
    value.status !== "closed" &&
    value.status !== "needs_review"
  ) {
    return false;
  }
  if (value.timeZone !== undefined && typeof value.timeZone !== "string") {
    return false;
  }
  return (
    value.checkIn === undefined ||
    (isRecord(value.checkIn) && typeof value.checkIn.capturedAt === "string")
  );
}

function parseAttendanceStatus(value: unknown): AttendancePunchStatus {
  if (!isRecord(value)) {
    throw new Error("Attendance status response is invalid.");
  }
  const openShift =
    value.openShift === null
      ? null
      : isShiftSummary(value.openShift)
        ? value.openShift
        : undefined;
  if (
    openShift === undefined ||
    !Array.isArray(value.reviewShifts) ||
    !value.reviewShifts.every(isShiftSummary)
  ) {
    throw new Error("Attendance status response is invalid.");
  }
  return { openShift, reviewShifts: value.reviewShifts };
}

function parsePhotoUpload(value: unknown): { photoId: string } {
  if (
    !isRecord(value) ||
    typeof value.photoId !== "string" ||
    !/^[a-f\d]{24}$/i.test(value.photoId)
  ) {
    throw new Error("The photo upload response did not include a valid photo ID.");
  }
  return { photoId: value.photoId };
}

function parseQuickFillDraft(value: unknown): QuickFillDraft {
  if (!isRecord(value) || !isRecord(value.aiAssisted)) {
    throw new Error("The AI draft response is invalid.");
  }
  const quantity = value.completedQuantity;
  const assistance = value.aiAssisted;
  if (
    (quantity !== null &&
      (typeof quantity !== "number" ||
        !Number.isFinite(quantity) ||
        quantity < 0)) ||
    typeof value.notes !== "string" ||
    assistance.model !== "gpt-6-luna" ||
    typeof assistance.originalPromptText !== "string" ||
    typeof assistance.confidence !== "number" ||
    !Number.isFinite(assistance.confidence) ||
    assistance.confidence < 0 ||
    assistance.confidence > 1
  ) {
    throw new Error("The AI draft response is invalid.");
  }
  return {
    completedQuantity: quantity,
    notes: value.notes,
    aiAssisted: {
      model: "gpt-6-luna",
      originalPromptText: assistance.originalPromptText,
      confidence: assistance.confidence,
    },
  };
}

function createUuid(): string {
  if (!globalThis.crypto?.randomUUID) {
    throw new Error("Secure submission IDs are unavailable in this browser.");
  }
  return globalThis.crypto.randomUUID();
}

function captureFieldGps(
  project: FieldProjectOption,
): Promise<{ gps: FieldGpsPayload; insidePerimeter: boolean }> {
  if (!navigator.geolocation) {
    return Promise.reject(
      new Error("This device does not provide location services."),
    );
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        resolve({
          gps: {
            lat: latitude,
            lng: longitude,
            accuracyMeters: accuracy,
            deviceCapturedAt: new Date(position.timestamp).toISOString(),
          },
          insidePerimeter: booleanPointInPolygon(
            [longitude, latitude],
            project.geofence,
          ),
        });
      },
      (error) => {
        const message =
          error.code === 1
            ? "Allow location access to submit this field record."
            : error.code === 3
              ? "Location capture timed out. Try again."
              : "The device could not determine its location. Try again.";
        reject(new Error(message));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
    );
  });
}

async function compressFieldPhoto(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  try {
    let scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    for (let attempt = 0; attempt < 10; attempt++) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) {
        throw new Error("The browser could not prepare the photo for upload.");
      }
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);

      const quality = Math.max(0.28, 0.84 - attempt * 0.07);
      const compressed = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob);
            else reject(new Error("The browser could not compress this photo."));
          },
          "image/jpeg",
          quality,
        );
      });
      if (compressed.size <= MAX_PRODUCTION_REPORT_PHOTO_BYTES) {
        return compressed;
      }
      scale *= 0.82;
    }
    throw new Error("This photo could not be reduced below the 1 MiB limit.");
  } finally {
    image.close();
  }
}

function projectWorkDate(date: Date, timeZone: string): string {
  const parts = new Map(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  const year = parts.get("year");
  const month = parts.get("month");
  const day = parts.get("day");
  if (!year || !month || !day) {
    throw new Error("The project work date could not be determined.");
  }
  return `${year}-${month}-${day}`;
}

function cachedStatus(
  snapshot: CachedFieldShiftSnapshot,
): AttendancePunchStatus {
  return {
    openShift: snapshot.openShift
      ? {
          shiftId: snapshot.openShift.shiftId,
          status: "open",
          timeZone: snapshot.openShift.timeZone,
          checkIn: { capturedAt: snapshot.openShift.capturedAt },
        }
      : null,
    reviewShifts: [],
  };
}

function formatShiftTime(value: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(new Date(value));
}

export function FieldWorkspace({
  projects,
  packages,
}: FieldWorkspaceProps) {
  const queueStoreRef = useRef<FieldQueueStore | null>(null);
  if (!queueStoreRef.current) {
    queueStoreRef.current = createIndexedDbFieldQueueStore();
  }
  const queueStore = queueStoreRef.current;

  const [selectedProjectId, setSelectedProjectId] = useState(
    projects[0]?.id ?? "",
  );
  const [online, setOnline] = useState<boolean | null>(null);
  const [queueReady, setQueueReady] = useState(false);
  const [pendingSubmissions, setPendingSubmissions] = useState<
    PendingFieldSubmission[]
  >([]);
  const [storageError, setStorageError] = useState("");
  const [syncError, setSyncError] = useState("");
  const [syncNotice, setSyncNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [attendanceStatus, setAttendanceStatus] =
    useState<AttendancePunchStatus | null>(null);
  const [attendanceStateAvailable, setAttendanceStateAvailable] =
    useState(false);
  const [attendanceError, setAttendanceError] = useState("");
  const [attendanceCacheTime, setAttendanceCacheTime] = useState("");
  const [gpsPreview, setGpsPreview] = useState<GpsPreview | null>(null);
  const [punchNote, setPunchNote] = useState("");
  const [selectedPackageId, setSelectedPackageId] = useState("");
  const [completedQuantity, setCompletedQuantity] = useState("");
  const [reportDrafts, setReportDrafts] = useState<FieldReportDrafts>({});
  const { notes: reportNotes, photoFile, aiAssisted } = getFieldReportDraft(
    reportDrafts,
    selectedProjectId,
  );
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [quickFillOpen, setQuickFillOpen] = useState(false);
  const [quickFillNote, setQuickFillNote] = useState("");
  const [quickFillError, setQuickFillError] = useState("");
  const [quickFillNotice, setQuickFillNotice] = useState("");
  const [isQuickFillBusy, setIsQuickFillBusy] = useState(false);
  const [gpsCaptureBusy, setGpsCaptureBusy] = useState(false);
  const syncingProjects = useRef(new Set<string>());

  const activeProject = projects.find(
    (project) => project.id === selectedProjectId,
  );
  function updateProjectReportDraft(
    projectId: string,
    update: Partial<FieldReportDraft>,
  ) {
    setReportDrafts((drafts) =>
      updateFieldReportDraft(drafts, projectId, update),
    );
  }

  const projectPackages = useMemo(
    () => packages.filter((workPackage) => workPackage.projectId === selectedProjectId),
    [packages, selectedProjectId],
  );
  const selectedPackage = projectPackages.find(
    (workPackage) => workPackage.id === selectedPackageId,
  );
  const projectPendingSubmissions = useMemo(
    () =>
      pendingSubmissions.filter(
        (submission) => submission.projectId === selectedProjectId,
      ),
    [pendingSubmissions, selectedProjectId],
  );
  const pendingPunches = projectPendingSubmissions.filter(
    (submission): submission is Extract<
      PendingFieldSubmission,
      { kind: "punch" }
    > => submission.kind === "punch",
  );
  const openShiftId = useMemo(() => {
    let currentShiftId = attendanceStatus?.openShift?.shiftId ?? null;
    for (const submission of pendingPunches) {
      if (submission.payload.action === "clock_in") {
        currentShiftId = submission.payload.shiftId;
      } else if (currentShiftId === submission.payload.shiftId) {
        currentShiftId = null;
      }
    }
    return currentShiftId;
  }, [attendanceStatus, pendingPunches]);

  const refreshPendingQueue = useCallback(async () => {
    const submissions = await queueStore.list();
    setPendingSubmissions(submissions);
    setQueueReady(true);
    setStorageError("");
  }, [queueStore]);

  const refreshAttendance = useCallback(
    async (projectId: string, signal?: AbortSignal) => {
      const response = await fetch(
        `/api/v1/projects/${encodeURIComponent(projectId)}/attendance/punches`,
        { cache: "no-store", ...(signal && { signal }) },
      );
      const status = parseAttendanceStatus(
        await parseApiResponse(response, "Unable to load attendance status."),
      );
      setAttendanceStatus(status);
      setAttendanceStateAvailable(true);
      setAttendanceError("");
      const snapshot: CachedFieldShiftSnapshot = {
        projectId,
        fetchedAt: new Date().toISOString(),
        openShift: status.openShift
          ? {
              shiftId: status.openShift.shiftId,
              capturedAt:
                status.openShift.checkIn?.capturedAt ??
                new Date().toISOString(),
              timeZone: status.openShift.timeZone,
            }
          : null,
      };
      setAttendanceCacheTime(snapshot.fetchedAt);
      try {
        await queueStore.putShiftSnapshot(snapshot);
      } catch (error) {
        setStorageError(errorMessage(error));
      }
    },
    [queueStore],
  );

  const syncProject = useCallback(
    async (projectId: string) => {
      if (!navigator.onLine || syncingProjects.current.has(projectId)) return;
      syncingProjects.current.add(projectId);
      setSyncError("");
      setSyncNotice("");
      try {
        const synchronizedCount = await flushFieldQueue(
          queueStore,
          projectId,
          async (submission) => {
            const projectPath = `/api/v1/projects/${encodeURIComponent(projectId)}`;
            if (submission.kind === "punch") {
              const payload: FieldPunchPayload = {
                ...submission.payload,
                ...(submission.syncedOffline && { syncedOffline: true }),
              };
              const response = await fetch(
                `${projectPath}/attendance/punches`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(payload),
                },
              );
              await parseApiResponse(
                response,
                "Unable to synchronize the attendance punch.",
              );
              return;
            }

            let photoId = submission.payload.photoId;
            if (submission.photoBlob) {
              if (!submission.photoUploadId) {
                throw new Error("The queued photo is missing its upload ID.");
              }
              const uploadResponse = await fetch(
                `${projectPath}/production-reports/photos`,
                {
                  method: "POST",
                  headers: {
                    "Content-Type": submission.photoBlob.type,
                    "X-Photo-Upload-Id": submission.photoUploadId,
                  },
                  body: submission.photoBlob,
                },
              );
              const uploadedPhoto = parsePhotoUpload(
                await parseApiResponse(
                  uploadResponse,
                  "Unable to synchronize the production photo.",
                ),
              );
              photoId = uploadedPhoto.photoId;
            }

            const payload: FieldProductionReportPayload = {
              ...submission.payload,
              gps: {
                ...submission.payload.gps,
                ...(submission.syncedOffline && { syncedOffline: true }),
              },
              ...(photoId && { photoId }),
            };
            const response = await fetch(
              `${projectPath}/production-reports`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
              },
            );
            await parseApiResponse(
              response,
              "Unable to synchronize the production report.",
            );
          },
        );
        await refreshPendingQueue();
        if (synchronizedCount > 0) {
          setSyncNotice(
            `${synchronizedCount} submission${synchronizedCount === 1 ? "" : "s"} synchronized.`,
          );
        }
        if (projectId === selectedProjectId) {
          void refreshAttendance(projectId).catch((error: unknown) =>
            setAttendanceError(errorMessage(error)),
          );
        }
      } catch (error) {
        const reason =
          error instanceof FieldQueueSyncError && error.cause instanceof Error
            ? error.cause.message
            : errorMessage(error);
        setSyncError(`${reason} The pending local copy is retained.`);
        try {
          await refreshPendingQueue();
        } catch (refreshError) {
          setStorageError(errorMessage(refreshError));
        }
      } finally {
        syncingProjects.current.delete(projectId);
      }
    },
    [queueStore, refreshAttendance, refreshPendingQueue, selectedProjectId],
  );

  useEffect(() => {
    if (!selectedProjectId) {
      setAttendanceStatus(null);
      setAttendanceStateAvailable(false);
      return;
    }

    const controller = new AbortController();
    let active = true;
    setAttendanceStatus(null);
    setAttendanceStateAvailable(false);
    setAttendanceError("");
    setAttendanceCacheTime("");

    const loadStatus = async () => {
      let snapshot: CachedFieldShiftSnapshot | null = null;
      try {
        snapshot = await queueStore.getShiftSnapshot(selectedProjectId);
      } catch (error) {
        setStorageError(errorMessage(error));
      }
      if (!active) return;
      if (snapshot) {
        setAttendanceStatus(cachedStatus(snapshot));
        setAttendanceStateAvailable(true);
        setAttendanceCacheTime(snapshot.fetchedAt);
      }
      if (navigator.onLine) {
        try {
          await refreshAttendance(selectedProjectId, controller.signal);
        } catch (error) {
          if (active && !controller.signal.aborted) {
            setAttendanceError(errorMessage(error));
          }
        }
      } else if (!snapshot) {
        setAttendanceError(
          "Reconnect once to load this project's shift status before clocking in or out.",
        );
      }
    };

    void loadStatus();
    return () => {
      active = false;
      controller.abort();
    };
  }, [queueStore, refreshAttendance, selectedProjectId]);

  useEffect(() => {
    let active = true;
    setOnline(navigator.onLine);
    void refreshPendingQueue().catch((error: unknown) => {
      if (active) {
        setQueueReady(false);
        setStorageError(errorMessage(error));
      }
    });

    const handleOnline = () => {
      setOnline(true);
      for (const project of projects) {
        void syncProject(project.id);
      }
      if (selectedProjectId) {
        void refreshAttendance(selectedProjectId).catch((error: unknown) =>
          setAttendanceError(errorMessage(error)),
        );
      }
    };
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      active = false;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [
    projects,
    refreshAttendance,
    refreshPendingQueue,
    selectedProjectId,
    syncProject,
  ]);

  useEffect(() => {
    const firstPackage = projectPackages[0];
    setSelectedPackageId(firstPackage?.id ?? "");
    setCompletedQuantity("");
  }, [selectedProjectId, projectPackages]);

  async function submitPunch(action: "clock_in" | "clock_out") {
    if (!activeProject || !queueReady) return;
    if (!attendanceStateAvailable) {
      setActionError(
        "Shift status has not been verified. Reconnect and refresh before submitting a punch.",
      );
      return;
    }
    setIsBusy(true);
    setActionError("");
    setSyncNotice("");
    setGpsCaptureBusy(true);
    try {
      const shiftId =
        action === "clock_in" ? createUuid() : openShiftId;
      if (!shiftId) {
        throw new Error("There is no open shift to clock out of.");
      }
      const capturedAt = new Date().toISOString();
      const location = await captureFieldGps(activeProject);
      setGpsPreview({
        accuracyMeters: location.gps.accuracyMeters,
        insidePerimeter: location.insidePerimeter,
      });
      const offline = !navigator.onLine;
      const payload: FieldPunchPayload = {
        action,
        shiftId,
        submissionId: createUuid(),
        capturedAt,
        ...(punchNote.trim() && { note: punchNote.trim() }),
        ...(offline && { syncedOffline: true }),
        gps: location.gps,
      };
      const submission: PendingFieldSubmission = {
        id: payload.submissionId,
        projectId: activeProject.id,
        kind: "punch",
        createdAt: capturedAt,
        syncedOffline: offline,
        payload,
      };
      await queueStore.put(submission);
      await refreshPendingQueue();
      setPunchNote("");
      if (offline) {
        setSyncNotice("Punch saved on this device and waiting for a connection.");
      } else {
        await syncProject(activeProject.id);
      }
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setGpsCaptureBusy(false);
      setIsBusy(false);
    }
  }

  async function submitProductionReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeProject || !selectedPackage || !queueReady) return;
    if (completedQuantity.trim() === "") {
      setActionError("Enter a completed quantity before submitting.");
      return;
    }
    const quantity = Number(completedQuantity);
    if (!Number.isFinite(quantity) || quantity < 0) {
      setActionError("Enter a valid non-negative quantity.");
      return;
    }

    setIsBusy(true);
    setActionError("");
    setSyncNotice("");
    setGpsCaptureBusy(true);
    try {
      const photoBlob = photoFile
        ? await compressFieldPhoto(photoFile)
        : undefined;
      const location = await captureFieldGps(activeProject);
      setGpsPreview({
        accuracyMeters: location.gps.accuracyMeters,
        insidePerimeter: location.insidePerimeter,
      });
      const submittedAt = new Date();
      const offline = !navigator.onLine;
      const clientSubmissionId = createUuid();
      const payload: FieldProductionReportPayload = {
        workPackageId: selectedPackage.id,
        workDate: projectWorkDate(submittedAt, activeProject.timeZone),
        completedQuantity: quantity,
        clientSubmissionId,
        gps: {
          ...location.gps,
          ...(offline && { syncedOffline: true }),
        },
        ...(reportNotes.trim() && { notes: reportNotes.trim() }),
        ...(aiAssisted && { aiAssisted }),
      };
      const submission: PendingFieldSubmission = {
        id: clientSubmissionId,
        projectId: activeProject.id,
        kind: "report",
        createdAt: submittedAt.toISOString(),
        syncedOffline: offline,
        payload,
        ...(photoBlob && {
          photoBlob,
          photoUploadId: createUuid(),
        }),
      };
      await queueStore.put(submission);
      await refreshPendingQueue();
      setCompletedQuantity("");
      updateProjectReportDraft(activeProject.id, {
        notes: "",
        photoFile: null,
        aiAssisted: undefined,
      });
      if (photoInputRef.current?.dataset.projectId === activeProject.id) {
        photoInputRef.current.value = "";
      }
      if (offline) {
        setSyncNotice(
          "Production report saved on this device and waiting for a connection.",
        );
      } else {
        await syncProject(activeProject.id);
      }
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setGpsCaptureBusy(false);
      setIsBusy(false);
    }
  }

  async function generateQuickFillDraft() {
    if (!activeProject || !selectedPackage) return;
    const note = quickFillNote.trim();
    if (!note) {
      setQuickFillError("Enter a field note for Quick-Fill.");
      return;
    }
    if (!navigator.onLine) {
      setQuickFillError("AI Quick-Fill needs an internet connection.");
      return;
    }
    setIsQuickFillBusy(true);
    setQuickFillError("");
    setQuickFillNotice("");
    try {
      const response = await fetch(
        `/api/v1/projects/${encodeURIComponent(activeProject.id)}/production-reports/quick-fill`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            workPackageId: selectedPackage.id,
            note,
          }),
        },
      );
      const draft = parseQuickFillDraft(
        await parseApiResponse(response, "Unable to generate the AI draft."),
      );
      if (draft.completedQuantity !== null) {
        setCompletedQuantity(String(draft.completedQuantity));
        setQuickFillNotice(
          `Draft quantity: ${draft.completedQuantity} ${selectedPackage.unit}. Review it before submitting.`,
        );
      } else {
        setQuickFillNotice(
          "No explicit quantity was found. Enter the quantity yourself before submitting.",
        );
      }
      updateProjectReportDraft(activeProject.id, {
        notes: draft.notes,
        aiAssisted: draft.aiAssisted,
      });
      setQuickFillOpen(false);
    } catch (error) {
      setQuickFillError(errorMessage(error));
    } finally {
      setIsQuickFillBusy(false);
    }
  }

  if (!activeProject) {
    return (
      <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-950">
        <section className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-700">
            Crewcome Field
          </p>
          <h1 className="mt-2 text-2xl font-bold">No active jobsite assigned</h1>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            Ask your company administrator to assign you to an active project
            before submitting attendance or production records.
          </p>
        </section>
      </main>
    );
  }

  const openShift = attendanceStatus?.openShift;
  const localClockedIn = Boolean(openShiftId);
  const canSubmitPunch =
    queueReady &&
    (attendanceStateAvailable || pendingPunches.length > 0) &&
    !isBusy;
  const gpsAccuracyWarning =
    gpsPreview !== null &&
    gpsPreview.accuracyMeters > activeProject.gpsAccuracyThresholdMeters;
  const pendingCount = projectPendingSubmissions.length;

  return (
    <main className="min-h-screen bg-slate-50 text-slate-950">
      <div className="mx-auto max-w-lg px-4 pb-10 pt-5 sm:px-6">
        <header className="mb-5">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-700">
            Crewcome Field
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">
            Shift &amp; Action Hub
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Capture work at the jobsite. Location is requested only when you
            submit.
          </p>
        </header>

        <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <label
            htmlFor="field-project"
            className="text-xs font-semibold uppercase tracking-wide text-slate-600"
          >
            Assigned jobsite
          </label>
          <select
            id="field-project"
            value={selectedProjectId}
            onChange={(event) => {
              setSelectedProjectId(event.target.value);
              setActionError("");
              setQuickFillOpen(false);
              setQuickFillNote("");
              setQuickFillError("");
              setQuickFillNotice("");
            }}
            className="mt-2 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-200"
          >
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name} · {project.code}
              </option>
            ))}
          </select>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`rounded-full px-3 py-1 font-semibold ${
                online
                  ? "bg-emerald-100 text-emerald-800"
                  : online === false
                    ? "bg-amber-100 text-amber-900"
                    : "bg-slate-100 text-slate-700"
              }`}
              aria-live="polite"
            >
              {online === null
                ? "Checking connection"
                : online
                  ? "Online"
                  : "Offline"}
            </span>
            <span className="rounded-full bg-slate-100 px-3 py-1 font-semibold text-slate-800 tabular-nums">
              Pending Sync: {queueReady ? pendingCount : "…"}
            </span>
            {gpsPreview && (
              <span
                className={`rounded-full px-3 py-1 font-semibold tabular-nums ${
                  gpsAccuracyWarning || !gpsPreview.insidePerimeter
                    ? "bg-amber-100 text-amber-900"
                    : "bg-emerald-100 text-emerald-800"
                }`}
              >
                GPS ±{Math.round(gpsPreview.accuracyMeters)}m
              </span>
            )}
          </div>
          {!online && attendanceCacheTime && (
            <p className="mt-2 text-xs text-amber-900">
              Shift status was last checked at{" "}
              {formatShiftTime(attendanceCacheTime, activeProject.timeZone)}.
              Confirm it is still current.
            </p>
          )}
        </section>

        <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Current shift
              </p>
              <h2 className="mt-1 text-lg font-bold">
                {localClockedIn ? "Clocked In" : "Not Clocked In"}
              </h2>
              {localClockedIn && openShift?.checkIn?.capturedAt && (
                <p className="mt-1 text-sm text-slate-600 tabular-nums">
                  Since{" "}
                  {formatAttendanceShiftTime(
                    openShift.checkIn.capturedAt,
                    openShift.timeZone,
                    activeProject.timeZone,
                    "time",
                  )}{" "}
                  · {openShift.timeZone ?? activeProject.timeZone}
                </p>
              )}
              {pendingPunches.length > 0 && (
                <p className="mt-1 text-xs font-medium text-amber-800">
                  Shift state includes unsynchronized punches.
                </p>
              )}
            </div>
            {attendanceStatus &&
              attendanceStatus.reviewShifts.length > 0 && (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
                  Supervisor review
                </span>
              )}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={!canSubmitPunch || localClockedIn}
              onClick={() => void submitPunch("clock_in")}
              className="min-h-[56px] rounded-xl bg-amber-600 px-4 text-base font-bold text-white shadow-sm transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
            >
              Clock In
            </button>
            <button
              type="button"
              disabled={!canSubmitPunch || !localClockedIn}
              onClick={() => void submitPunch("clock_out")}
              className="min-h-[56px] rounded-xl border border-slate-300 bg-white px-4 text-base font-bold text-slate-900 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
            >
              Clock Out
            </button>
          </div>

          <label
            htmlFor="punch-note"
            className="mt-4 block text-sm font-medium text-slate-700"
          >
            GPS or shift note <span className="font-normal">(optional)</span>
          </label>
          <textarea
            id="punch-note"
            value={punchNote}
            onChange={(event) => setPunchNote(event.target.value)}
            maxLength={500}
            rows={2}
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-200"
            placeholder="Add context if location accuracy is low or you are outside the perimeter."
          />
          {gpsPreview && (
            <div
              className={`mt-3 rounded-xl px-3 py-2 text-sm ${
                gpsAccuracyWarning || !gpsPreview.insidePerimeter
                  ? "bg-amber-50 text-amber-950"
                  : "bg-emerald-50 text-emerald-900"
              }`}
              aria-live="polite"
            >
              {gpsPreview.insidePerimeter
                ? "Location is inside the project perimeter."
                : "Location is outside the project perimeter."}
              {gpsAccuracyWarning &&
                ` Accuracy is above the ${activeProject.gpsAccuracyThresholdMeters}m review threshold.`}
              {" "}These signals are recorded for review and do not block submission.
            </div>
          )}
        </section>

        <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Production
            </p>
            <h2 className="mt-1 text-lg font-bold">Log production</h2>
            <p className="mt-1 text-sm text-slate-600">
              Use the work package&apos;s native unit. Your report stays pending
              until a supervisor reviews it.
            </p>
          </div>
          <form onSubmit={(event) => void submitProductionReport(event)}>
            <label
              htmlFor="field-work-package"
              className="text-sm font-medium text-slate-700"
            >
              Work package
            </label>
            <select
              id="field-work-package"
              value={selectedPackageId}
              onChange={(event) => {
                setSelectedPackageId(event.target.value);
                setCompletedQuantity("");
                updateProjectReportDraft(selectedProjectId, {
                  aiAssisted: undefined,
                });
              }}
              required
              disabled={projectPackages.length === 0}
              className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-200 disabled:bg-slate-100"
            >
              {projectPackages.length === 0 ? (
                <option value="">No work packages assigned</option>
              ) : (
                projectPackages.map((workPackage) => (
                  <option key={workPackage.id} value={workPackage.id}>
                    {workPackage.name} · {workPackage.unit}
                  </option>
                ))
              )}
            </select>

            <label
              htmlFor="completed-quantity"
              className="mt-4 block text-sm font-medium text-slate-700"
            >
              Completed quantity{" "}
              {selectedPackage && (
                <span className="font-semibold tabular-nums">
                  ({selectedPackage.unit})
                </span>
              )}
            </label>
            <input
              id="completed-quantity"
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              required
              value={completedQuantity}
              onChange={(event) => setCompletedQuantity(event.target.value)}
              className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 px-3 text-lg font-semibold tabular-nums focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-200"
              placeholder="0"
            />

            <label
              htmlFor="production-notes"
              className="mt-4 block text-sm font-medium text-slate-700"
            >
              Notes <span className="font-normal">(optional)</span>
            </label>
            <textarea
              id="production-notes"
              value={reportNotes}
              onChange={(event) =>
                updateProjectReportDraft(selectedProjectId, {
                  notes: event.target.value,
                })
              }
              maxLength={1000}
              rows={3}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-200"
              placeholder="Describe the work completed."
            />

            <label
              htmlFor="production-photo"
              className="mt-4 block text-sm font-medium text-slate-700"
            >
              Jobsite photo <span className="font-normal">(optional)</span>
            </label>
            <input
              key={selectedProjectId}
              ref={photoInputRef}
              data-project-id={selectedProjectId}
              id="production-photo"
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(event) =>
                updateProjectReportDraft(selectedProjectId, {
                  photoFile: event.target.files?.[0] ?? null,
                })
              }
              className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:font-semibold"
            />
            <p className="mt-1 text-xs text-slate-500">
              Photos are compressed on this device before they are queued.
              Maximum upload size: 1 MiB.
            </p>
            {photoFile && (
              <p className="mt-2 text-xs text-slate-700">
                Selected: {photoFile.name}
              </p>
            )}

            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    AI Quick-Fill
                  </p>
                  <p className="mt-1 text-xs leading-5 text-slate-700">
                    Drafts an explicit quantity from your note. You review and
                    submit every value.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!online || !selectedPackage}
                  onClick={() => {
                    setQuickFillNote(reportNotes);
                    setQuickFillError("");
                    setQuickFillNotice("");
                    setQuickFillOpen(true);
                  }}
                  className="min-h-11 shrink-0 rounded-lg border border-amber-300 bg-white px-3 text-sm font-semibold text-amber-900 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Open
                </button>
              </div>
              {aiAssisted && (
                <p className="mt-2 text-xs font-medium text-amber-950">
                  AI-assisted draft saved with the report; verify before
                  submission.
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={
                isBusy ||
                !queueReady ||
                projectPackages.length === 0 ||
                !selectedPackage
              }
              className="mt-4 min-h-[56px] w-full rounded-xl bg-amber-600 px-4 text-base font-bold text-white shadow-sm transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
            >
              {isBusy ? "Saving…" : "Log Production"}
            </button>
          </form>
          {quickFillNotice && (
            <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
              {quickFillNotice}
            </p>
          )}
        </section>

        <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">Offline sync</h2>
              <p className="mt-1 text-sm text-slate-600">
                Submissions stay on this device until the server confirms them.
              </p>
            </div>
            <button
              type="button"
              disabled={!online || pendingCount === 0}
              onClick={() => void syncProject(activeProject.id)}
              className="min-h-11 shrink-0 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Sync now
            </button>
          </div>
          <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-950">
            Browser storage can be evicted. Keep this app open until every
            pending item is confirmed as synchronized.
          </p>
          {projectPendingSubmissions.length > 0 ? (
            <ul className="mt-3 divide-y divide-slate-100">
              {projectPendingSubmissions.map((submission) => (
                <li
                  key={submission.id}
                  className="flex items-start justify-between gap-3 py-3 text-sm"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {submission.kind === "punch"
                        ? submission.payload.action === "clock_in"
                          ? "Clock-in punch"
                          : "Clock-out punch"
                        : "Production report"}
                    </p>
                    {submission.kind === "report" && submission.photoBlob && (
                      <p className="mt-1 text-xs text-slate-600">
                        Compressed photo queued
                      </p>
                    )}
                    <p className="mt-1 text-xs text-slate-500">
                      Captured{" "}
                      {new Date(submission.createdAt).toLocaleTimeString(
                        "en-US",
                        { hour: "numeric", minute: "2-digit" },
                      )}
                    </p>
                  </div>
                  <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">
                    Pending
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-slate-600">
              No pending submissions for this jobsite.
            </p>
          )}
        </section>

        <p className="mb-4 text-center text-xs leading-5 text-slate-500">
          Low GPS accuracy and outside-perimeter locations are saved for
          supervisor review, not blocked. GPS is never tracked in the
          background.
        </p>
      </div>

      {(gpsCaptureBusy || !queueReady) && (
        <p
          className="fixed inset-x-4 bottom-4 z-40 mx-auto max-w-md rounded-xl border border-slate-200 bg-white px-4 py-3 text-center text-sm font-medium text-slate-800 shadow-lg"
          role="status"
          aria-live="polite"
        >
          {!queueReady
            ? "Preparing secure offline storage…"
            : "Capturing your location…"}
        </p>
      )}

      {(actionError || attendanceError || storageError || syncError) && (
        <div className="fixed inset-x-4 bottom-4 z-40 mx-auto max-w-md space-y-2">
          {[actionError, attendanceError, storageError, syncError]
            .filter(Boolean)
            .map((message) => (
              <p
                key={message}
                className="rounded-xl border border-red-200 bg-white px-4 py-3 text-sm font-medium text-red-800 shadow-lg"
                role="alert"
              >
                {message}
              </p>
            ))}
        </div>
      )}

      {syncNotice && (
        <p
          className="fixed inset-x-4 bottom-4 z-30 mx-auto max-w-md rounded-xl bg-emerald-700 px-4 py-3 text-center text-sm font-semibold text-white shadow-lg"
          role="status"
          aria-live="polite"
        >
          {syncNotice}
        </p>
      )}

      {quickFillOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-3 sm:items-center">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="quick-fill-title"
            className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-amber-700">
                  Advisory draft
                </p>
                <h2 id="quick-fill-title" className="mt-1 text-xl font-bold">
                  AI Quick-Fill
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  {selectedPackage
                    ? `${selectedPackage.name} · ${selectedPackage.unit}`
                    : "Choose a work package first."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickFillOpen(false)}
                className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-semibold"
              >
                Close
              </button>
            </div>
            <label
              htmlFor="quick-fill-note"
              className="mt-4 block text-sm font-medium text-slate-700"
            >
              Worker note
            </label>
            <textarea
              id="quick-fill-note"
              value={quickFillNote}
              onChange={(event) => setQuickFillNote(event.target.value)}
              maxLength={1000}
              rows={5}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-3 text-base focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-200"
              placeholder="Example: Placed 12 cubic yards in the north section."
            />
            <p className="mt-2 text-xs leading-5 text-slate-600">
              The model will not estimate or convert quantities. Confirm every
              suggested value; nothing is submitted automatically.
            </p>
            {quickFillError && (
              <p className="mt-3 text-sm font-medium text-red-700" role="alert">
                {quickFillError}
              </p>
            )}
            <button
              type="button"
              disabled={isQuickFillBusy || !online || !selectedPackage}
              onClick={() => void generateQuickFillDraft()}
              className="mt-4 min-h-[56px] w-full rounded-xl bg-amber-600 px-4 text-base font-bold text-white disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
            >
              {isQuickFillBusy ? "Preparing draft…" : "Generate draft"}
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
