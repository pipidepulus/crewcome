"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ProjectGeofenceEditor } from "@/components/admin/project-geofence-editor";
import { buildJobsiteGeocodeQuery } from "@/lib/jobsite-address";
import {
  CrewMemberForm,
  type CrewProfile,
} from "@/components/admin/crew-member-form";
import type { ProjectPolygon } from "@/lib/models/project";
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
  subZones: Array<{
    zoneId: string;
    name: string;
    geometry: ProjectPolygon;
  }>;
  laborRatesUsd: Partial<Record<WorkerType, number>>;
  updatedAt: string;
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
}: {
  teamProfiles: ProjectSetupProfile[];
  initialProject?: ProjectSetupProject;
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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [timeZone, setTimeZone] = useState(
    initialProject?.timeZone ?? "",
  );
  const [referenceLocation, setReferenceLocation] =
    useState<JobsiteGeocodeLocation | null>(null);
  const [locating, setLocating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [crewDialogOpen, setCrewDialogOpen] = useState(false);
  const [expectedUpdatedAt, setExpectedUpdatedAt] = useState(
    initialProject?.updatedAt ?? "",
  );
  const [availableProfiles, setAvailableProfiles] =
    useState<ProjectSetupProfile[]>(teamProfiles);
  const isEditing = initialProject !== undefined;
  const supervisors = availableProfiles.filter(
    ({ role }) => role === "supervisor",
  );
  const workers = availableProfiles.filter(({ role }) => role === "worker");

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

    const formData = new FormData(event.currentTarget);
    const address = String(formData.get("address") ?? "").trim();
    if (!address) {
      setErrorMessage("Enter a site address before saving the project.");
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
        subZones: initialProject?.subZones ?? [],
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
      router.push(`/admin/projects/${encodeURIComponent(projectId)}`);
    } catch (cause) {
      setErrorMessage(
        cause instanceof Error
          ? cause.message
          : "Unable to create the project. Please try again.",
      );
    } finally {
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
    <>
      <form
        ref={formRef}
        className="space-y-6"
        onSubmit={handleSubmit}
      >
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
          {isEditing ? "Project settings" : "Project builder"}
        </p>
        <h2 className="text-3xl font-semibold tracking-tight">
          {isEditing ? "Project settings" : "New project"}
        </h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Set the jobsite boundary, crew, and current hourly rates. The project
          time zone is automatically determined from its address. Rates are
          snapshots for future shifts; they do not reprice history.
        </p>
      </header>

      {successMessage ? (
        <p
          role="status"
          className="rounded-md border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-foreground"
        >
          {successMessage}
        </p>
      ) : null}

      <section className="grid gap-5 rounded-lg border border-border bg-card p-5 shadow-sm md:grid-cols-2">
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

      <section className="grid gap-5 lg:grid-cols-2">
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
        </fieldset>
      </section>

      <section className="rounded-lg border border-border bg-card p-5 shadow-sm">
        <ProjectGeofenceEditor
          polygon={geofence}
          onPolygonChange={setGeofence}
          referenceLocation={referenceLocation}
          onLocateOnMap={handleLocateOnMap}
          isLocating={locating}
        />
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
          Project work packages can be managed from settings.
        </p>
        <button
          type="submit"
          disabled={submitting || supervisors.length === 0 || !geofence}
          className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting
            ? isEditing
              ? "Saving settings…"
              : "Creating project…"
            : isEditing
              ? "Save project settings"
              : "Create project"}
        </button>
      </footer>
      </form>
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
    </>
  );
}
