"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { z } from "zod";
import { WORKER_TYPES } from "@/lib/worker-types";

const shiftAttributionSchema = z.object({
  shiftId: z.string(),
  approvedHoursMs: z.number().nonnegative(),
  workerType: z.enum(WORKER_TYPES),
  rateUsd: z.number().positive(),
  rateEffectiveAt: z.string().datetime(),
  shiftStartedAt: z.string().datetime(),
});

const rateCorrectionStateSchema = z.object({
  updatedAt: z.string().datetime(),
  shiftLaborAttributions: z.array(shiftAttributionSchema),
  laborCostConsolidationStatus: z
    .enum(["confirmed", "needs_review"])
    .nullable(),
  laborRateCorrections: z.array(
    z.object({
      shiftId: z.string(),
      previous: z.object({
        workerType: z.enum(WORKER_TYPES),
        rateUsd: z.number().positive(),
        rateEffectiveAt: z.string().datetime(),
      }),
      updated: z.object({
        workerType: z.enum(WORKER_TYPES),
        rateUsd: z.number().positive(),
        rateEffectiveAt: z.string().datetime(),
      }),
      byAdminId: z.string(),
      at: z.string().datetime(),
      reason: z.string(),
    }),
  ),
});

const apiErrorSchema = z.object({ error: z.string() });
type RateCorrectionState = z.infer<typeof rateCorrectionStateSchema>;
type ShiftAttribution = RateCorrectionState["shiftLaborAttributions"][number];

const currencyFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const numberFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const millisecondsPerHour = 60 * 60 * 1000;

function toUtcDateTimeInput(value: string): string {
  return value.slice(0, 16);
}

function fromUtcDateTimeInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(`${value}:00.000Z`);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function messageFromApiError(value: unknown, fallback: string): string {
  const parsed = apiErrorSchema.safeParse(value);
  return parsed.success ? parsed.data.error : fallback;
}

export function HistoricalRateCorrectionForm({
  projectId,
  recordId,
  workDate,
  workerLabel,
}: {
  projectId: string;
  recordId: string;
  workDate: string;
  workerLabel: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [state, setState] = useState<RateCorrectionState | null>(null);
  const [selectedShiftId, setSelectedShiftId] = useState("");
  const [workerType, setWorkerType] = useState("");
  const [rateUsd, setRateUsd] = useState("");
  const [rateEffectiveAt, setRateEffectiveAt] = useState("");
  const [reason, setReason] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  const endpoint = `/api/admin/projects/${encodeURIComponent(projectId)}/attendance/${encodeURIComponent(recordId)}/rate-corrections`;
  const selectedShift = state?.shiftLaborAttributions.find(
    ({ shiftId }) => shiftId === selectedShiftId,
  );

  function setFieldsFromShift(shift: ShiftAttribution) {
    setSelectedShiftId(shift.shiftId);
    setWorkerType(shift.workerType);
    setRateUsd(String(shift.rateUsd));
    setRateEffectiveAt(toUtcDateTimeInput(shift.rateEffectiveAt));
  }

  async function loadState() {
    setLoading(true);
    setErrorMessage("");
    setStatusMessage("");

    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(
          messageFromApiError(payload, "Unable to load shift rates."),
        );
      }

      const parsed = rateCorrectionStateSchema.safeParse(payload);
      if (!parsed.success) {
        throw new Error("The server returned invalid shift rate data.");
      }

      setState(parsed.data);
      const firstShift = parsed.data.shiftLaborAttributions[0];
      if (firstShift) setFieldsFromShift(firstShift);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Unable to load shift rates.",
      );
    } finally {
      setLoading(false);
    }
  }

  function toggleOpen() {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen && !state && !loading) void loadState();
  }

  function selectShift(shiftId: string) {
    const shift = state?.shiftLaborAttributions.find(
      (attribution) => attribution.shiftId === shiftId,
    );
    if (shift) setFieldsFromShift(shift);
  }

  async function submitCorrection(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!state || !selectedShift) {
      setErrorMessage("Select a shift with a stored rate attribution.");
      return;
    }
    if (!reason.trim()) {
      setErrorMessage("Enter a reason for the historical rate correction.");
      return;
    }

    const parsedRateUsd = Number(rateUsd);
    if (!Number.isFinite(parsedRateUsd) || parsedRateUsd <= 0) {
      setErrorMessage("Enter a valid positive hourly rate.");
      return;
    }

    const originalEffectiveAtInput = toUtcDateTimeInput(
      selectedShift.rateEffectiveAt,
    );
    const parsedEffectiveAt =
      rateEffectiveAt === originalEffectiveAtInput
        ? selectedShift.rateEffectiveAt
        : fromUtcDateTimeInput(rateEffectiveAt);
    if (!parsedEffectiveAt) {
      setErrorMessage("Enter a valid rate effective time in UTC.");
      return;
    }

    setSubmitting(true);
    setErrorMessage("");
    setStatusMessage("");

    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedUpdatedAt: state.updatedAt,
          shiftId: selectedShift.shiftId,
          workerType,
          rateUsd: parsedRateUsd,
          rateEffectiveAt: parsedEffectiveAt,
          reason: reason.trim(),
        }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(
          messageFromApiError(
            payload,
            "Unable to correct the historical shift rate.",
          ),
        );
      }

      const parsed = rateCorrectionStateSchema.safeParse(payload);
      if (!parsed.success) {
        throw new Error("The server returned invalid corrected rate data.");
      }

      setState(parsed.data);
      const updatedShift = parsed.data.shiftLaborAttributions.find(
        ({ shiftId }) => shiftId === selectedShift.shiftId,
      );
      if (updatedShift) setFieldsFromShift(updatedShift);
      setReason("");
      setStatusMessage(
        parsed.data.laborCostConsolidationStatus === "needs_review"
          ? "Rate corrected. Reconfirm the daily labor cost allocation."
          : "Historical shift rate corrected.",
      );
      router.refresh();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to correct the historical shift rate.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rounded-md border border-border p-4">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`rate-correction-${recordId}`}
        className="text-sm font-medium text-primary hover:underline"
        onClick={toggleOpen}
      >
        {open ? "Hide historical rate correction" : "Correct historical rate"}
      </button>
      {open ? (
        <div
          id={`rate-correction-${recordId}`}
          className="mt-4 space-y-3"
        >
          <p className="text-xs text-muted-foreground">
            {workerLabel} · {workDate}. Corrections preserve approved hours and
            GPS data. A confirmed cost allocation must be reviewed again after
            a rate change.
          </p>
          {loading ? (
            <p role="status" className="text-sm text-muted-foreground">
              Loading shift rates...
            </p>
          ) : null}
          {errorMessage ? (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage}
            </p>
          ) : null}
          {errorMessage && !state && !loading ? (
            <button
              type="button"
              className="text-sm font-medium text-primary hover:underline"
              onClick={() => void loadState()}
            >
              Retry
            </button>
          ) : null}
          {state?.shiftLaborAttributions.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No shift-level rate attribution is stored for this day. Historical
              cost correction is unavailable.
            </p>
          ) : null}
          {state && state.shiftLaborAttributions.length > 0 ? (
            <form className="grid gap-3 sm:grid-cols-2" onSubmit={submitCorrection}>
              <label className="grid gap-1 text-sm">
                Shift
                <select
                  className="min-h-10 rounded-md border border-input bg-background px-3"
                  value={selectedShiftId}
                  onChange={(event) => selectShift(event.target.value)}
                  disabled={submitting}
                >
                  {state.shiftLaborAttributions.map((shift) => (
                    <option key={shift.shiftId} value={shift.shiftId}>
                      {new Date(shift.shiftStartedAt).toISOString()} UTC ·{" "}
                      {numberFormatter.format(
                        shift.approvedHoursMs / millisecondsPerHour,
                      )}{" "}
                      approved LH
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Worker type
                <select
                  className="min-h-10 rounded-md border border-input bg-background px-3"
                  value={workerType}
                  onChange={(event) => setWorkerType(event.target.value)}
                  disabled={submitting}
                >
                  {WORKER_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Hourly rate (USD)
                <input
                  className="min-h-10 rounded-md border border-input bg-background px-3 tabular-nums"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={rateUsd}
                  onChange={(event) => setRateUsd(event.target.value)}
                  disabled={submitting}
                />
              </label>
              <label className="grid gap-1 text-sm">
                Rate effective at (UTC)
                <input
                  className="min-h-10 rounded-md border border-input bg-background px-3"
                  type="datetime-local"
                  required
                  max={
                    selectedShift
                      ? toUtcDateTimeInput(selectedShift.shiftStartedAt)
                      : undefined
                  }
                  value={rateEffectiveAt}
                  onChange={(event) => setRateEffectiveAt(event.target.value)}
                  disabled={submitting}
                />
              </label>
              <label className="grid gap-1 text-sm sm:col-span-2">
                Correction reason
                <textarea
                  className="min-h-20 rounded-md border border-input bg-background px-3 py-2"
                  required
                  maxLength={500}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  disabled={submitting}
                />
              </label>
              <div className="flex items-center justify-between gap-3 sm:col-span-2">
                {selectedShift ? (
                  <p className="text-xs text-muted-foreground">
                    Current rate: {currencyFormatter.format(selectedShift.rateUsd)}{" "}
                    per hour
                  </p>
                ) : (
                  <span />
                )}
                <button
                  type="submit"
                  className="inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={submitting || loading || !selectedShift}
                >
                  {submitting ? "Saving correction..." : "Save rate correction"}
                </button>
              </div>
            </form>
          ) : null}
          {state?.laborRateCorrections.length ? (
            <section aria-label="Historical rate correction audit" className="border-t border-border pt-3">
              <h4 className="text-sm font-medium">Correction history</h4>
              <ul className="mt-2 space-y-2 text-xs text-muted-foreground">
                {state.laborRateCorrections
                  .filter(({ shiftId }) => shiftId === selectedShiftId)
                  .map((correction, index) => (
                    <li key={`${correction.at}-${index}`}>
                      <p>
                        {currencyFormatter.format(correction.previous.rateUsd)}{" "}
                        to {currencyFormatter.format(correction.updated.rateUsd)}{" "}
                        per hour · {new Date(correction.at).toISOString()} ·{" "}
                        Admin {correction.byAdminId}
                      </p>
                      <p>{correction.reason}</p>
                    </li>
                  ))}
              </ul>
            </section>
          ) : null}
          {statusMessage ? (
            <p role="status" className="text-sm text-emerald-700">
              {statusMessage}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
