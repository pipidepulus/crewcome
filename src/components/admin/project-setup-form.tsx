"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ProjectGeofenceEditor,
  type ProjectGeofenceSubZone,
} from "@/components/admin/project-geofence-editor";
import {
  WorkPackageManager,
  type AdminWorkPackage,
} from "@/components/admin/work-package-manager";
import { WorkPackageScheduleManager } from "@/components/admin/work-package-schedule-manager";
import { buildJobsiteGeocodeQuery } from "@/lib/jobsite-address";
import {
  CrewMemberForm,
  type CrewProfile,
} from "@/components/admin/crew-member-form";
import type { ProjectPolygon } from "@/lib/models/project";
import {
  getWorkPackageLaborPlanIssues,
  type WorkPackageLaborPlanIssue,
} from "@/lib/work-package-capacity";
import {
  WORKER_TYPES,
  formatWorkerTypeLabel,
  type WorkerType,
} from "@/lib/worker-types";

export interface ProjectSetupProfile {
  id: string;
  name: string;
  email: string;
  role: "supervisor" | "worker";
  isActive?: boolean;
  trade?: WorkerType;
  workerType?: WorkerType;
}

export interface ProjectSetupProject {
  id: string;
  name: string;
  code: string;
  address?: string;
  usZipCode: string;
  usStateCode: string;
  timeZone: string;
  supervisorId: string;
  assignedWorkerIds: string[];
  geofence: ProjectPolygon;
  gpsAccuracyThresholdMeters: number;
  subZones: ProjectGeofenceSubZone[];
  laborRatesUsd: Partial<Record<WorkerType, number>>;
  maxDailyHoursPerWorker?: number;
  updatedAt: string;
}

export type ProjectSetupStep =
  | "details"
  | "site"
  | "crew"
  | "packages"
  | "schedule"
  | "review";

const projectSetupSteps: Array<{
  id: ProjectSetupStep;
  label: string;
}> = [
  { id: "details", label: "Project details" },
  { id: "site", label: "Site map & zones" },
  { id: "crew", label: "Crew & rates" },
  { id: "packages", label: "Define work packages" },
  { id: "schedule", label: "Crew schedule" },
  { id: "review", label: "Review" },
];

function getSetupLaborPlanIssues(
  workPackages: AdminWorkPackage[],
  profiles: ProjectSetupProfile[],
  assignedWorkerIds: string[],
  maxDailyHoursPerWorker: number,
): WorkPackageLaborPlanIssue[] {
  return getWorkPackageLaborPlanIssues({
    workPackages: workPackages.map((workPackage) => ({
      id: workPackage.id,
      name: workPackage.name,
      targetHours: workPackage.targetHours,
      primaryWorkerType: workPackage.primaryWorkerType,
      laborSchedule: workPackage.laborSchedule ?? [],
    })),
    workers: profiles
      .filter(({ role }) => role === "worker")
      .map(({ id, trade, workerType }) => ({ id, trade, workerType })),
    assignedWorkerIds,
    maxDailyHoursPerWorker,
  });
}

export function advanceProjectSetupToWorkPackages(
  projectId: string,
  setActiveStep: (step: ProjectSetupStep) => void,
  push: (href: string) => void,
): void {
  setActiveStep("packages");
  push(
    `/admin/projects/${encodeURIComponent(projectId)}/settings?step=packages`,
  );
}

interface JobsiteGeocodeLocation {
  latitude: number;
  longitude: number;
  displayName: string;
  timeZone: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readGeocodeLocations(
  payload: unknown,
): JobsiteGeocodeLocation[] | null {
  if (!isRecord(payload) || !Array.isArray(payload.locations)) return null;

  const locations = payload.locations.flatMap((location) => {
    if (
      !isRecord(location) ||
      typeof location.latitude !== "number" ||
      !Number.isFinite(location.latitude) ||
      location.latitude < -90 ||
      location.latitude > 90 ||
      typeof location.longitude !== "number" ||
      !Number.isFinite(location.longitude) ||
      location.longitude < -180 ||
      location.longitude > 180 ||
      typeof location.displayName !== "string" ||
      location.displayName.trim().length === 0 ||
      (location.timeZone !== null &&
        (typeof location.timeZone !== "string" ||
          location.timeZone.trim().length === 0))
    ) {
      return [];
    }

    return [
      {
        latitude: location.latitude,
        longitude: location.longitude,
        displayName: location.displayName,
        timeZone: location.timeZone,
      },
    ];
  });

  return payload.locations.length > 0 && locations.length === 0
    ? null
    : locations;
}

const apiErrorFieldLabels: Record<string, string> = {
  name: "Project name",
  code: "Project code",
  address: "Site address",
  usZipCode: "ZIP code",
  usStateCode: "State",
  timeZone: "Project time zone",
  supervisorId: "Supervisor",
  assignedWorkerIds: "Assigned crew",
  geofence: "Project perimeter",
  gpsAccuracyThresholdMeters: "GPS accuracy threshold",
  subZones: "Sub-zones",
  laborRatesUsd: "Labor rates",
};

export function readApiError(
  payload: unknown,
  includeValidationDetails = false,
): string | null {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "error" in payload &&
    typeof payload.error === "string"
  ) {
    if (
      !includeValidationDetails ||
      !("details" in payload) ||
      !Array.isArray(payload.details)
    ) {
      return payload.error;
    }

    const details = payload.details.flatMap((detail: unknown) => {
      if (
        typeof detail !== "object" ||
        detail === null ||
        !("path" in detail) ||
        !Array.isArray(detail.path) ||
        !("message" in detail) ||
        typeof detail.message !== "string"
      ) {
        return [];
      }

      const path = detail.path.filter(
        (segment: unknown): segment is string | number =>
          typeof segment === "string" || typeof segment === "number",
      );
      if (path.length !== detail.path.length) return [];

      const [field, ...nestedPath] = path;
      const fieldLabel =
        typeof field === "string"
          ? (apiErrorFieldLabels[field] ?? field)
          : "Project details";
      const fieldPath =
        nestedPath.length > 0 ? ` (${nestedPath.join(".")})` : "";
      return [`• ${fieldLabel}${fieldPath}: ${detail.message}`];
    });

    return details.length > 0
      ? `${payload.error}\n${details.join("\n")}`
      : payload.error;
  }
  return null;
}

export async function finishProjectSetupRequest(
  projectId: string,
  request: typeof fetch = fetch,
): Promise<void> {
  const response = await request(
    `/api/admin/projects/${encodeURIComponent(projectId)}/status`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "finishSetup" }),
    },
  );
  const payload: unknown = await response.json();
  if (!response.ok) {
    throw new Error(
      readApiError(payload, true) ?? "Unable to finish project setup.",
    );
  }
}

function readUpdatedAt(payload: unknown): string | null {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "updatedAt" in payload &&
    typeof payload.updatedAt === "string"
  ) {
    return payload.updatedAt;
  }
  return null;
}

export function ProjectSetupForm({
  teamProfiles,
  initialProject,
  initialWorkPackages = [],
  initialStep,
}: {
  teamProfiles: ProjectSetupProfile[];
  initialProject?: ProjectSetupProject;
  initialWorkPackages?: AdminWorkPackage[];
  initialStep?: ProjectSetupStep;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [supervisorId, setSupervisorId] = useState(
    initialProject?.supervisorId ?? "",
  );
  const [assignedWorkerIds, setAssignedWorkerIds] = useState<string[]>(
    initialProject?.assignedWorkerIds ?? [],
  );
  const [laborRates, setLaborRates] = useState<
    Partial<Record<WorkerType, string>>
  >(() => {
    const rates: Partial<Record<WorkerType, string>> = {};
    for (const workerType of WORKER_TYPES) {
      const rate = initialProject?.laborRatesUsd[workerType];
      if (rate !== undefined) rates[workerType] = String(rate);
    }
    return rates;
  });
  const [geofence, setGeofence] = useState<ProjectPolygon | null>(
    initialProject?.geofence ?? null,
  );
  const [subZones, setSubZones] = useState<ProjectGeofenceSubZone[]>(
    initialProject?.subZones ?? [],
  );
  const [activeStep, setActiveStep] = useState<ProjectSetupStep>(
    initialProject && initialStep ? initialStep : "details",
  );
  const [mapDraftActive, setMapDraftActive] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [timeZone, setTimeZone] = useState(
    initialProject?.timeZone ?? "",
  );
  const [maxDailyHoursPerWorker, setMaxDailyHoursPerWorker] = useState(
    String(initialProject?.maxDailyHoursPerWorker ?? 8),
  );
  const [referenceLocation, setReferenceLocation] =
    useState<JobsiteGeocodeLocation | null>(null);
  const [locating, setLocating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [crewDialogOpen, setCrewDialogOpen] = useState(false);
  const [expectedUpdatedAt, setExpectedUpdatedAt] = useState(
    initialProject?.updatedAt ?? "",
  );
  const advanceAfterSaveRef = useRef(false);
  const [availableProfiles, setAvailableProfiles] =
    useState<ProjectSetupProfile[]>(teamProfiles);
  const [scheduleIssues, setScheduleIssues] =
    useState<WorkPackageLaborPlanIssue[]>(() =>
      getSetupLaborPlanIssues(
        initialWorkPackages,
        teamProfiles,
        initialProject?.assignedWorkerIds ?? [],
        initialProject?.maxDailyHoursPerWorker ?? 8,
      ),
    );
  const [hasUnsavedScheduleChanges, setHasUnsavedScheduleChanges] =
    useState(false);
  const scheduleValidationKey = JSON.stringify({
    initialWorkPackages,
    availableProfiles,
    assignedWorkerIds,
    maxDailyHoursPerWorker,
  });
  const [previousScheduleValidationKey, setPreviousScheduleValidationKey] =
    useState(scheduleValidationKey);
  if (previousScheduleValidationKey !== scheduleValidationKey) {
    setPreviousScheduleValidationKey(scheduleValidationKey);
    setScheduleIssues(
      getSetupLaborPlanIssues(
        initialWorkPackages,
        availableProfiles,
        assignedWorkerIds,
        Number(maxDailyHoursPerWorker),
      ),
    );
    setHasUnsavedScheduleChanges(false);
  }
  const isEditing = initialProject !== undefined;
  const supervisors = availableProfiles.filter(
    ({ role }) => role === "supervisor",
  );
  const workers = availableProfiles.filter(({ role }) => role === "worker");
  const activeStepIndex = projectSetupSteps.findIndex(
    ({ id }) => id === activeStep,
  );
  const previousStep = projectSetupSteps[activeStepIndex - 1]?.id;

  function navigateToPreviousStep(step: ProjectSetupStep): void {
    const targetIndex = projectSetupSteps.findIndex(({ id }) => id === step);
    if (targetIndex < 0 || targetIndex > activeStepIndex) return;
    setActiveStep(step);
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  function validateStep(step: ProjectSetupStep): boolean {
    const panel = formRef.current?.querySelector<HTMLElement>(
      `[data-setup-step="${step}"]`,
    );
    const invalidControl = panel?.querySelector<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >("input:invalid, select:invalid, textarea:invalid");
    if (invalidControl) {
      setActiveStep(step);
      setErrorMessage(null);
      requestAnimationFrame(() => invalidControl.reportValidity());
      return false;
    }

    if (step === "site" && mapDraftActive) {
      setErrorMessage(
        "Finish or cancel the current map edit before continuing.",
      );
      return false;
    }
    if (step === "site" && !geofence) {
      setErrorMessage(
        "Draw a perimeter with at least three distinct points before continuing.",
      );
      return false;
    }
    return true;
  }

  function handleContinue(): void {
    setErrorMessage(null);
    setSuccessMessage(null);
    if (!validateStep(activeStep)) return;

    if (activeStep === "details") {
      setActiveStep("site");
    } else if (activeStep === "site") {
      setActiveStep("crew");
    } else if (activeStep === "crew") {
      const form = formRef.current;
      if (!form) {
        setErrorMessage("The project form is not available.");
        return;
      }
      advanceAfterSaveRef.current = true;
      form.requestSubmit();
    } else if (activeStep === "packages") {
      setActiveStep("schedule");
    } else if (activeStep === "schedule") {
      if (hasUnsavedScheduleChanges) {
        setErrorMessage("Save labor schedule changes before reviewing setup.");
        return;
      }
      if (scheduleIssues.length > 0) {
        setErrorMessage(
          "Schedule every package's target labor hours and resolve crew capacity issues before reviewing setup.",
        );
        return;
      }
      setActiveStep("review");
    }
  }

  async function handleFinishSetup(): Promise<void> {
    setErrorMessage(null);
    setSuccessMessage(null);
    if (!initialProject) {
      setErrorMessage("Save the project before finishing setup.");
      return;
    }
    if (hasUnsavedScheduleChanges) {
      setErrorMessage("Save labor schedule changes before finishing setup.");
      return;
    }
    if (scheduleIssues.length > 0) {
      setErrorMessage(
        "Schedule every package's target labor hours and resolve crew capacity issues before finishing setup.",
      );
      return;
    }

    setSubmitting(true);
    try {
      await finishProjectSetupRequest(initialProject.id);
      router.push(`/admin/projects/${encodeURIComponent(initialProject.id)}`);
    } catch (cause) {
      setErrorMessage(
        cause instanceof Error
          ? cause.message
          : "Unable to finish project setup. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  function toggleWorker(workerId: string): void {
    setAssignedWorkerIds((current) =>
      current.includes(workerId)
        ? current.filter((id) => id !== workerId)
        : [...current, workerId],
    );
  }

  function clearDetectedJobsiteLocation(): void {
    setReferenceLocation(null);
    setTimeZone("");
    setLocationError(null);
    setLocationStatus(null);
  }

  async function handleLocateOnMap(): Promise<void> {
    const form = formRef.current;
    if (!form) {
      setLocationError("The project form is not available.");
      return;
    }

    const formData = new FormData(form);
    const address = String(formData.get("address") ?? "");
    if (!address.trim()) {
      clearDetectedJobsiteLocation();
      setLocationError("Enter a site address to determine its time zone.");
      return;
    }
    const query = buildJobsiteGeocodeQuery(
      address,
      String(formData.get("usZipCode") ?? ""),
      String(formData.get("usStateCode") ?? ""),
    );
    if (!query) {
      setLocationStatus(null);
      setLocationError("Enter a site address, ZIP code, or state to locate.");
      return;
    }

    setLocationError(null);
    setLocationStatus(null);
    setReferenceLocation(null);
    setTimeZone("");
    setLocating(true);
    try {
      const response = await fetch(
        `/api/admin/geocode?q=${encodeURIComponent(query)}`,
        { cache: "no-store" },
      );
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(
          readApiError(payload) ?? "Unable to locate the jobsite address.",
        );
      }

      const locations = readGeocodeLocations(payload);
      if (!locations) {
        throw new Error("The geocoding service returned an invalid response.");
      }
      const location = locations[0];
      if (!location) {
        setLocationError(
          "No jobsite location was found. Update the address before saving.",
        );
        return;
      }

      setReferenceLocation(location);
      if (!location.timeZone) {
        setLocationError(
          "Unable to determine a unique time zone for this jobsite. Update the address before saving.",
        );
        return;
      }

      setTimeZone(location.timeZone);
      setLocationStatus(
        `Map centered on ${location.displayName}. Project time zone set to ${location.timeZone}.`,
      );
    } catch (cause) {
      setLocationError(
        cause instanceof Error
          ? cause.message
          : "Unable to locate the jobsite address. You can continue using the map manually.",
      );
    } finally {
      setLocating(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    if (activeStep !== "crew") return;

    for (const step of ["details", "site", "crew"] as const) {
      if (!validateStep(step)) return;
    }

    const formData = new FormData(event.currentTarget);
    const address = String(formData.get("address") ?? "").trim();
    const dailyHoursLimit = Number(formData.get("maxDailyHoursPerWorker"));
    if (!address) {
      setErrorMessage("Enter a site address before saving the project.");
      return;
    }
    if (
      !Number.isFinite(dailyHoursLimit) ||
      dailyHoursLimit < 0.25 ||
      dailyHoursLimit > 24
    ) {
      setErrorMessage(
        "Daily hours per worker must be between 0.25 and 24.",
      );
      return;
    }

    if (!supervisorId) {
      setErrorMessage(
        `Select one supervisor before ${isEditing ? "saving" : "creating"} the project.`,
      );
      return;
    }
    if (!geofence) {
      setErrorMessage(
        `Draw a perimeter with at least three distinct points before ${isEditing ? "saving" : "creating"} the project.`,
      );
      return;
    }

    const laborRatesUsd: Partial<Record<WorkerType, number>> = {};
    for (const workerType of WORKER_TYPES) {
      const value = laborRates[workerType]?.trim();
      if (!value) continue;
      const rate = Number(value);
      if (!Number.isFinite(rate) || rate <= 0) {
        setErrorMessage(
          `${formatWorkerTypeLabel(workerType)} rate must be positive.`,
        );
        return;
      }
      laborRatesUsd[workerType] = rate;
    }
    if (initialProject) {
      for (const workerType of WORKER_TYPES) {
        if (
          initialProject.laborRatesUsd[workerType] !== undefined &&
          laborRatesUsd[workerType] === undefined
        ) {
          setErrorMessage(
            `${formatWorkerTypeLabel(workerType)} has an existing rate that cannot be removed. Enter a replacement rate instead.`,
          );
          return;
        }

      }
    }

    setSubmitting(true);
    try {
      const projectInput = {
        name: formData.get("name"),
        code: formData.get("code"),
        address,
        usZipCode: formData.get("usZipCode"),
        usStateCode: String(formData.get("usStateCode")).toUpperCase(),
        supervisorId,
        assignedWorkerIds,
        geofence,
        gpsAccuracyThresholdMeters:
          initialProject?.gpsAccuracyThresholdMeters ?? 50,
        maxDailyHoursPerWorker: dailyHoursLimit,
        subZones,
        laborRatesUsd,
      };
      const response = await fetch(
        initialProject
          ? `/api/admin/projects/${encodeURIComponent(initialProject.id)}`
          : "/api/admin/projects",
        {
          method: isEditing ? "PATCH" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(
            initialProject
              ? { ...projectInput, expectedUpdatedAt }
              : projectInput,
          ),
        },
      );
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(
          readApiError(payload, true) ??
            `Unable to ${isEditing ? "save project settings" : "create the project"}.`,
        );
      }

      if (initialProject) {
        const updatedAt = readUpdatedAt(payload);
        if (!updatedAt) {
          throw new Error(
            "Project settings were saved but the updated revision was not returned.",
          );
        }
        setExpectedUpdatedAt(updatedAt);
        const shouldAdvance = advanceAfterSaveRef.current;
        advanceAfterSaveRef.current = false;
        if (shouldAdvance) {
          advanceProjectSetupToWorkPackages(
            initialProject.id,
            setActiveStep,
            (href) => router.push(href),
          );
          return;
        }
        setSuccessMessage("Project settings saved.");
        router.refresh();
        return;
      }

      const projectId =
        typeof payload === "object" && payload !== null && "_id" in payload
          ? payload._id
          : null;
      if (typeof projectId !== "string" || projectId.length === 0) {
        throw new Error("The project was created but its ID was not returned.");
      }
      router.push(
        `/admin/projects/${encodeURIComponent(projectId)}/settings?step=packages`,
      );
    } catch (cause) {
      setErrorMessage(
        cause instanceof Error
          ? cause.message
          : "Unable to create the project. Please try again.",
      );
    } finally {
      advanceAfterSaveRef.current = false;
      setSubmitting(false);
    }
  }

  function handleCrewMemberCreated(member: CrewProfile): void {
    if (member.role !== "supervisor" && member.role !== "worker") {
      setErrorMessage("Only supervisors and workers can be added to a project.");
      return;
    }

    const profile: ProjectSetupProfile = {
      id: member.id,
      name: member.name,
      email: member.email,
      role: member.role,
      isActive: true,
      ...(member.trade ? { trade: member.trade } : {}),
      ...(member.workerType ? { workerType: member.workerType } : {}),
    };
    setAvailableProfiles((current) => [...current, profile]);
    if (member.role === "supervisor" && !supervisorId) {
      setSupervisorId(member.id);
    }
    if (member.role === "worker") {
      setAssignedWorkerIds((current) =>
        current.includes(member.id) ? current : [...current, member.id],
      );
    }
    setErrorMessage(null);
    setCrewDialogOpen(false);
  }

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
          {isEditing ? "Project settings" : "Project builder"}
        </p>
        <h2 className="text-3xl font-semibold tracking-tight">
          {isEditing ? "Project settings" : "New project"}
        </h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Complete each step in order to configure the jobsite, map, crew,
          rates, work definitions, and the daily crew schedule.
        </p>
      </header>

      <nav aria-label="Project setup progress">
        <ol className="grid gap-2 sm:grid-cols-6">
          {projectSetupSteps.map(({ id, label }, index) => {
            const isCurrent = id === activeStep;
            const isAvailable =
              index <= activeStepIndex && (isEditing || index <= 2);
            return (
              <li key={id}>
                <button
                  type="button"
                  aria-current={isCurrent ? "step" : undefined}
                  disabled={!isAvailable || isCurrent}
                  onClick={() => navigateToPreviousStep(id)}
                  className={`flex min-h-11 w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-xs font-semibold ${
                    isCurrent
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                  }`}
                >
                  <span className="grid size-6 shrink-0 place-items-center rounded-full border border-current">
                    {index + 1}
                  </span>
                  <span>{label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <form
        ref={formRef}
        noValidate
        className="space-y-6"
        onSubmit={handleSubmit}
      >
      {successMessage ? (
        <p
          role="status"
          className="rounded-md border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-foreground"
        >
          {successMessage}
        </p>
      ) : null}

      <section
        data-setup-step="details"
        className={
          activeStep === "details"
            ? "grid gap-5 rounded-lg border border-border bg-card p-5 shadow-sm md:grid-cols-2"
            : "hidden"
        }
      >
        <label className="space-y-2 text-sm font-medium">
          Project name
          <input
            name="name"
            required
            maxLength={120}
            defaultValue={initialProject?.name}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <label className="space-y-2 text-sm font-medium">
          Project code
          <input
            name="code"
            required
            maxLength={32}
            defaultValue={initialProject?.code}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm uppercase outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <label className="space-y-2 text-sm font-medium md:col-span-2">
          Site address
          <input
            name="address"
            required
            maxLength={240}
            placeholder="123 Jobsite Avenue"
            defaultValue={initialProject?.address}
            onChange={clearDetectedJobsiteLocation}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <div className="flex flex-wrap items-center gap-3 md:col-span-2">
          <button
            type="button"
            onClick={handleLocateOnMap}
            disabled={locating}
            className="inline-flex min-h-9 items-center rounded-md border border-input px-3 text-xs font-semibold hover:bg-muted disabled:opacity-50"
          >
            {locating ? "Locating..." : "Locate on map"}
          </button>
          {locationError ? (
            <p role="alert" className="text-xs text-destructive">
              {locationError}
            </p>
          ) : locationStatus ? (
            <p role="status" className="text-xs text-muted-foreground">
              {locationStatus}
            </p>
          ) : null}
        </div>
        <label className="space-y-2 text-sm font-medium">
          ZIP code
          <input
            name="usZipCode"
            required
            inputMode="numeric"
            pattern="\d{5}(-\d{4})?"
            placeholder="60601"
            defaultValue={initialProject?.usZipCode}
            onChange={clearDetectedJobsiteLocation}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <label className="space-y-2 text-sm font-medium">
          State
          <input
            name="usStateCode"
            required
            minLength={2}
            maxLength={2}
            pattern="[A-Za-z]{2}"
            placeholder="IL"
            defaultValue={initialProject?.usStateCode}
            onChange={clearDetectedJobsiteLocation}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm uppercase outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <label className="space-y-2 text-sm font-medium md:col-span-2">
          Project time zone
          <input
            name="timeZone"
            readOnly
            placeholder="Determined from the jobsite address"
            aria-describedby="project-time-zone-help"
            value={timeZone}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <span
            id="project-time-zone-help"
            className="block text-xs font-normal text-muted-foreground"
          >
            Automatically determined from the jobsite address and verified when
            saving.
          </span>
        </label>
      </section>

      <section
        data-setup-step="crew"
        className={
          activeStep === "crew" ? "grid gap-5 lg:grid-cols-2" : "hidden"
        }
      >
        <fieldset className="space-y-3 rounded-lg border border-border bg-card p-5 shadow-sm">
          <legend className="flex w-full items-center justify-between gap-3 px-1 text-sm font-semibold">
            <span>Project crew</span>
            <button
              type="button"
              onClick={() => setCrewDialogOpen(true)}
              className="inline-flex min-h-9 items-center rounded-md border border-input px-3 text-xs font-semibold hover:bg-muted"
            >
              + Add supervisor / worker
            </button>
          </legend>
          <label className="space-y-2 text-sm font-medium">
            Select one supervisor
            <select
              required
              aria-label="Select one supervisor"
              value={supervisorId}
              onChange={(event) => setSupervisorId(event.target.value)}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Choose a company supervisor</option>
              {supervisors.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name}
                  {profile.isActive === false ? " (inactive)" : ""} (
                  {profile.email})
                </option>
              ))}
            </select>
          </label>
          {supervisors.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No supervisor profiles are available in this company. Add a
              supervisor profile using the button above.
            </p>
          ) : null}
          <div className="space-y-2">
            <p className="text-sm font-medium">Assigned workers</p>
            {workers.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No worker profiles are available yet.
              </p>
            ) : (
              <ul className="max-h-48 space-y-2 overflow-auto">
                {workers.map((profile) => {
                  const trade = profile.trade ?? profile.workerType;
                  return (
                  <li key={profile.id}>
                    <label className="flex items-start gap-3 rounded-md border border-border px-3 py-2 text-sm hover:bg-muted/40">
                      <input
                        type="checkbox"
                        checked={assignedWorkerIds.includes(profile.id)}
                        onChange={() => toggleWorker(profile.id)}
                        className="mt-0.5 size-4 accent-primary"
                      />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {profile.name}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {profile.email}
                        </span>
                        {profile.isActive === false ? (
                          <span className="block text-xs text-destructive">
                            Inactive - remove from this project
                          </span>
                        ) : null}
                        <span className="text-xs text-muted-foreground">
                          {trade
                            ? formatWorkerTypeLabel(trade)
                            : "Worker type not set"}
                        </span>
                      </span>
                    </label>
                  </li>
                  );
                })}
              </ul>
            )}
          </div>
        </fieldset>

        <fieldset className="space-y-3 rounded-lg border border-border bg-card p-5 shadow-sm">
          <legend className="px-1 text-sm font-semibold">
            Direct hourly rates (USD/LH)
          </legend>
          <p className="text-xs text-muted-foreground">
            Enter only rates used by this project. A missing rate keeps its
            planned or actual cost unavailable.
          </p>
          {isEditing ? (
            <p className="text-xs text-muted-foreground">
              Existing rates can be changed, but cannot be removed because
              historical shifts retain their rate snapshots.
            </p>
          ) : null}
          <div className="grid max-h-72 gap-3 overflow-auto sm:grid-cols-2">
            {WORKER_TYPES.map((workerType) => (
              <label
                key={workerType}
                className="space-y-1.5 text-xs font-medium"
              >
                {formatWorkerTypeLabel(workerType)}
                <span className="flex items-center rounded-md border border-input bg-background px-3">
                  <span className="text-muted-foreground">$</span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    aria-label={`${formatWorkerTypeLabel(workerType)} hourly rate`}
                    value={laborRates[workerType] ?? ""}
                    onChange={(event) =>
                      setLaborRates((current) => ({
                        ...current,
                        [workerType]: event.target.value,
                      }))
                    }
                    className="h-10 w-full bg-transparent px-2 text-sm tabular-nums outline-none"
                  />
                </span>
              </label>
            ))}
          </div>
          <label className="block space-y-1.5 text-xs font-medium">
            Maximum daily hours per worker
            <input
              name="maxDailyHoursPerWorker"
              type="number"
              min="0.25"
              max="24"
              step="0.25"
              required
              value={maxDailyHoursPerWorker}
              onChange={(event) =>
                setMaxDailyHoursPerWorker(event.target.value)
              }
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm tabular-nums"
            />
            <span className="block font-normal text-muted-foreground">
              Applies to each worker&apos;s total plan across all packages on one
              calendar date. Default: 8 hours.
            </span>
          </label>
        </fieldset>
      </section>

      <section
        data-setup-step="site"
        className={
          activeStep === "site"
            ? "rounded-lg border border-border bg-card p-5 shadow-sm"
            : "hidden"
        }
      >
        <ProjectGeofenceEditor
          polygon={geofence}
          subZones={subZones}
          onPolygonChange={setGeofence}
          onSubZonesChange={setSubZones}
          referenceLocation={referenceLocation}
          onLocateOnMap={handleLocateOnMap}
          isLocating={locating}
          isActive={activeStep === "site"}
          onEditingChange={setMapDraftActive}
        />
      </section>

      <section
        data-setup-step="review"
        className={
          activeStep === "review"
            ? "space-y-4 rounded-lg border border-border bg-card p-5 shadow-sm"
            : "hidden"
        }
      >
        <div className="space-y-1">
          <h3 className="text-lg font-semibold">Review and finish</h3>
          <p className="text-sm text-muted-foreground">
            Finishing setup activates a project that is still in Planning after
            its saved work-package schedule passes validation.
          </p>
        </div>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-md border border-border p-3">
            <dt className="text-xs font-medium text-muted-foreground">
              Project
            </dt>
            <dd className="mt-1 text-sm font-semibold">
              {initialProject?.name ?? "Project details"}
            </dd>
          </div>
          <div className="rounded-md border border-border p-3">
            <dt className="text-xs font-medium text-muted-foreground">
              Site perimeter
            </dt>
            <dd className="mt-1 text-sm font-semibold">
              {geofence ? "Configured" : "Not configured"}
            </dd>
          </div>
          <div className="rounded-md border border-border p-3">
            <dt className="text-xs font-medium text-muted-foreground">
              Sub-zones
            </dt>
            <dd className="mt-1 text-sm font-semibold">{subZones.length}</dd>
          </div>
          <div className="rounded-md border border-border p-3">
            <dt className="text-xs font-medium text-muted-foreground">
              Supervisor
            </dt>
            <dd className="mt-1 text-sm font-semibold">
              {supervisors.find(({ id }) => id === supervisorId)?.name ??
                "Not selected"}
            </dd>
          </div>
          <div className="rounded-md border border-border p-3">
            <dt className="text-xs font-medium text-muted-foreground">
              Assigned workers
            </dt>
            <dd className="mt-1 text-sm font-semibold">
              {assignedWorkerIds.length}
            </dd>
          </div>
          <div className="rounded-md border border-border p-3">
            <dt className="text-xs font-medium text-muted-foreground">
              Work packages
            </dt>
            <dd className="mt-1 text-sm font-semibold">
              {initialWorkPackages.length}
            </dd>
          </div>
          <div className="rounded-md border border-border p-3">
            <dt className="text-xs font-medium text-muted-foreground">
              Maximum daily hours per worker
            </dt>
            <dd className="mt-1 text-sm font-semibold tabular-nums">
              {Number(maxDailyHoursPerWorker).toFixed(2)}
            </dd>
          </div>
        </dl>
      </section>

      {errorMessage ? (
       <p
         role="alert"
         className="whitespace-pre-line rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
       >
         {errorMessage}
       </p>
      ) : null}
      <footer className="flex flex-col-reverse justify-between gap-3 sm:flex-row sm:items-center">
        <p className="text-xs text-muted-foreground">
          Step {activeStepIndex + 1} of {projectSetupSteps.length}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          {previousStep ? (
            <button
              type="button"
              onClick={() => navigateToPreviousStep(previousStep)}
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-input px-5 py-2 text-sm font-semibold hover:bg-muted"
            >
              Back
            </button>
          ) : null}
          {activeStep === "details" || activeStep === "site" ? (
            <button
              type="button"
              onClick={handleContinue}
              className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
            >
              Continue
            </button>
          ) : null}
          {activeStep === "crew" ? (
            <button
              type="button"
              onClick={handleContinue}
              disabled={submitting}
              className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting
                ? isEditing
                  ? "Saving settings…"
                  : "Creating project…"
                : isEditing
                  ? "Save project settings & continue"
                  : "Create project & continue"}
            </button>
          ) : null}
          {activeStep === "packages" ? (
            <button
              type="button"
              onClick={handleContinue}
              className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
            >
              Continue to crew schedule
            </button>
          ) : null}
          {activeStep === "schedule" ? (
            <button
              type="button"
              onClick={handleContinue}
              className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
            >
              Review setup
            </button>
          ) : null}
          {activeStep === "review" ? (
            <button
              type="button"
              onClick={handleFinishSetup}
              disabled={submitting}
              className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? "Finishing setup…" : "Finish setup"}
            </button>
          ) : null}
        </div>
      </footer>
      </form>

      {activeStep === "packages" && initialProject ? (
        <div data-setup-step="packages">
          <WorkPackageManager
            projectId={initialProject.id}
            workPackages={initialWorkPackages}
            subZones={subZones.map(({ zoneId, name }) => ({ zoneId, name }))}
          />
        </div>
      ) : null}

      {activeStep === "schedule" && initialProject ? (
        <div data-setup-step="schedule">
          <WorkPackageScheduleManager
            key={scheduleValidationKey}
            projectId={initialProject.id}
            workPackages={initialWorkPackages}
            workers={availableProfiles
              .filter(({ role }) => role === "worker")
              .map(({ id, name, email, trade, workerType, isActive }) => ({
                id,
                name,
                email,
                trade,
                workerType,
                isActive,
              }))}
            assignedWorkerIds={assignedWorkerIds}
            maxDailyHoursPerWorker={Number(maxDailyHoursPerWorker)}
            onScheduleStateChange={(issues, dirty) => {
              setScheduleIssues(issues);
              setHasUnsavedScheduleChanges(dirty);
            }}
          />
        </div>
      ) : null}

      {crewDialogOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-add-crew-title"
          className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-background/80 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-lg rounded-xl border border-border bg-card p-5 shadow-xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h2 id="quick-add-crew-title" className="text-lg font-semibold">
                  Add project crew
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  The profile will appear in the crew selectors immediately.
                </p>
              </div>
            </div>
            <CrewMemberForm
              onCreated={handleCrewMemberCreated}
              onCancel={() => setCrewDialogOpen(false)}
              submitLabel="Add to project"
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
