import Link from "next/link";
import { MapDemo } from "../../components/map-demo";
import type { GpsValidationResult } from "../../lib/geo-validation";
import { DEMO_WORK_PACKAGE_VISUALS } from "../../lib/synthetic-demo-map";
import { syntheticDemo } from "../../lib/synthetic-demo";
import {
  getSyntheticDemoDashboard,
  type SyntheticWorkPackageStatus,
} from "../../lib/synthetic-demo-dashboard";

export const dynamic = "force-dynamic";

const numberFormatter = new Intl.NumberFormat("en-US");
const hoursFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});
const quantityFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});
const currencyFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

function CurrencyAmount({ value }: { value: number }) {
  const parts = currencyFormatter.formatToParts(value);
  const currencyIndex = parts.findIndex((part) => part.type === "currency");
  if (currencyIndex === -1) {
    throw new Error("USD currency formatter did not return a currency symbol.");
  }

  const currencyPrefix = parts
    .slice(0, currencyIndex + 1)
    .map((part) => part.value)
    .join("");
  const amount = parts
    .slice(currencyIndex + 1)
    .map((part) => part.value)
    .join("");

  return (
    <span className="ml-auto grid w-20 grid-cols-[auto_minmax(0,1fr)] gap-1 whitespace-nowrap">
      <span>{currencyPrefix}</span>
      <span className="text-right">{amount}</span>
    </span>
  );
}

const rateFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const shiftTimeFormatter = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: syntheticDemo.timeZone,
});

function statusLabel(status: GpsValidationResult["status"]): string {
  switch (status) {
    case "VERIFIED_IN_ZONE":
      return "Verified in zone";
    case "LOW_GPS_ACCURACY":
      return "Low GPS accuracy";
    case "OUTSIDE_PERIMETER":
      return "Outside perimeter";
    default:
      return status;
  }
}

function statusClasses(status: SyntheticWorkPackageStatus): string {
  switch (status) {
    case "Completed":
      return "bg-emerald-100 text-emerald-800";
    case "In progress":
      return "bg-blue-100 text-blue-800";
    case "Pending":
      return "bg-slate-100 text-slate-700";
  }
}

function MetricCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <article className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
      <h2 className="min-h-10 text-sm font-medium leading-5 text-slate-600">
        {label}
      </h2>
      <p className="mt-2 text-2xl font-bold tracking-tight text-slate-950">
        {value}
      </p>
      <p className="mt-1 text-xs leading-5 text-slate-500">{detail}</p>
    </article>
  );
}

export default function DemoPage() {
  const dashboard = getSyntheticDemoDashboard();
  const snapshotDateLabel = new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${dashboard.snapshotDate}T00:00:00.000Z`));

  return (
    <main className="min-h-screen bg-slate-50 py-8 text-slate-900 sm:py-12">
      <div className="mx-auto w-full max-w-6xl space-y-8 px-4 sm:px-6 lg:px-8">
        <nav
          aria-label="Demo navigation"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <Link
            href="/"
            className="text-sm font-semibold text-slate-700 underline-offset-4 hover:text-blue-800 hover:underline"
          >
            ← Back to home
          </Link>
          <div className="flex items-center gap-3">
            <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-800">
              Synthetic Demo
            </span>
            <Link
              href="/sign-up"
              className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              Get started
            </Link>
          </div>
        </nav>

        <header className="space-y-3">
          <p className="text-sm font-semibold uppercase tracking-wide text-blue-800">
            Warehouse demo
          </p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            40,000 SF Distribution Warehouse
          </h1>
          <p className="max-w-3xl text-base leading-7 text-slate-700">
            Interactive map and executive snapshot for an illustrative
            construction site. All figures are synthetic fixture data.
          </p>
          <p className="text-sm text-slate-600">
            Snapshot: {snapshotDateLabel} · {syntheticDemo.timeZone} · synthetic
            demo only
          </p>
          <p className="text-sm font-medium text-amber-800">
            Labor hours, costs, and material consumption are synthetic estimates
            in USD, not live accounting or supplier quotes.
          </p>
        </header>

        <section
          aria-label="Synthetic project KPIs"
          className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5"
        >
          <MetricCard
            label="Overall project progress"
            value={`${dashboard.overallProjectProgressPercent}%`}
            detail={`${dashboard.workPackageCounts.completed} of ${dashboard.workPackageCounts.total} work packages completed · package-count metric, not a weighted production rate`}
          />
          <MetricCard
            label="Work-package status"
            value={`${dashboard.workPackageCounts.completed} completed`}
            detail={`${dashboard.workPackageCounts.inProgress} in progress · ${dashboard.workPackageCounts.pending} pending`}
          />
          <MetricCard
            label="Hours worked today"
            value={`${hoursFormatter.format(dashboard.hoursWorked)} hours`}
            detail={`${dashboard.attendance.length} crew members · approved hours · latest fixture day`}
          />
          <MetricCard
            label="GPS check-ins"
            value={`${dashboard.gpsCheckIns.verified} verified`}
            detail={`${dashboard.gpsCheckIns.total} attendance sample${dashboard.gpsCheckIns.total === 1 ? "" : "s"} · ${dashboard.gpsCheckIns.flagged} flagged for review`}
          />
          <MetricCard
            label="Cost to date (Labor + Materials USD)"
            value={currencyFormatter.format(
              dashboard.workPackageTotals.directCostUsd,
            )}
            detail={`Labor ${currencyFormatter.format(dashboard.workPackageTotals.laborCostUsd)} + materials ${currencyFormatter.format(dashboard.workPackageTotals.materialsSpentUsd)} · synthetic estimate`}
          />
        </section>

        <section
          aria-labelledby="demo-map-heading"
          className="space-y-3 rounded-xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6"
        >
          <div>
            <h2 id="demo-map-heading" className="text-lg font-semibold">
              Site map
            </h2>
            <p className="text-sm text-slate-600">
              Illustrative zones, perimeter, and GPS samples; not a surveyed
              property.
            </p>
          </div>
          <MapDemo className="w-full h-96" />
        </section>

        <section aria-labelledby="work-package-progress-heading" className="space-y-3">
          <div>
            <h2
              id="work-package-progress-heading"
              className="text-xl font-semibold"
            >
              Work-package progress
            </h2>
            <p className="text-sm leading-6 text-slate-600">
              Cumulative synthetic quantities and cost estimates through{" "}
              {snapshotDateLabel}.
              Each package keeps its own unit; status is derived from actual
              quantity versus planned quantity, not from a live production
              record. In-progress labor and material estimates scale with
              completion.
            </p>
          </div>
          <div className="overflow-x-auto md:overflow-visible rounded-xl border border-stone-200 bg-white shadow-sm">
            <table className="w-full table-fixed text-left text-sm">
              <colgroup>
                <col className="w-[20%]" />
                <col className="w-[25%]" />
                <col className="w-[18%]" />
                <col className="w-[22%]" />
                <col className="w-[15%]" />
              </colgroup>
              <thead className="bg-stone-50">
                <tr className="border-b border-stone-200">
                  <th scope="col" className="px-3 py-2.5 font-semibold">
                    Work package
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">
                    Status &amp; progress
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">
                    Labor (hrs / USD)
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">
                    Materials spent
                  </th>
                  <th
                    scope="col"
                    className="whitespace-nowrap px-3 py-2.5 text-right font-semibold"
                  >
                    Total (USD)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {dashboard.workPackages.map((workPackage) => {
                  const visual = DEMO_WORK_PACKAGE_VISUALS[workPackage.id];
                  return (
                    <tr key={workPackage.id}>
                      <th
                        scope="row"
                        className="break-words px-3 py-2.5 font-medium leading-5"
                      >
                        <span
                          aria-hidden="true"
                          className="mr-2"
                          style={{ color: visual.color }}
                        >
                          ●
                        </span>
                        {workPackage.name}
                      </th>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusClasses(workPackage.status)}`}
                          >
                            {workPackage.status}
                          </span>
                          <span className="text-xs font-semibold tabular-nums">
                            {workPackage.progressPercent}%
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <div
                            role="progressbar"
                            aria-label={`${workPackage.name} progress`}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={workPackage.progressPercent}
                            className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"
                          >
                            <span
                              className="block h-full rounded-full"
                              style={{
                                width: `${workPackage.progressPercent}%`,
                                backgroundColor: visual.color,
                              }}
                            />
                          </div>
                        </div>
                        <p className="mt-1 whitespace-nowrap text-xs tabular-nums text-slate-600">
                          {numberFormatter.format(workPackage.actualQuantity)}{" "}
                          / {numberFormatter.format(workPackage.plannedQuantity)}{" "}
                          {workPackage.unit}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">
                        <p className="font-semibold">
                          {hoursFormatter.format(workPackage.laborHours)} hrs
                        </p>
                        <p className="text-xs text-slate-600">
                          {currencyFormatter.format(workPackage.laborCostUsd)}
                        </p>
                        <p className="text-xs text-slate-500">
                          {rateFormatter.format(workPackage.blendedLaborRateUsd)}
                          /hr blended
                        </p>
                      </td>
                      <td className="align-top px-3 py-2.5">
                        <p className="min-h-10 break-words font-medium leading-5">
                          {workPackage.material.description}
                        </p>
                        <p className="break-words text-xs tabular-nums text-slate-600">
                          {quantityFormatter.format(
                            workPackage.material.quantityUsed,
                          )}{" "}
                          {workPackage.material.unit} used
                          {workPackage.material.quantityUsed === 0
                            ? " · Not started"
                            : ` × ${rateFormatter.format(workPackage.material.unitPriceUsd)}/${workPackage.material.unit}`}
                        </p>
                        <p className="whitespace-nowrap text-right text-xs font-semibold tabular-nums text-slate-700">
                          <CurrencyAmount
                            value={workPackage.materialsSpentUsd}
                          />
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums">
                        {currencyFormatter.format(workPackage.directCostUsd)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t border-stone-200 bg-stone-50">
                <tr>
                  <th scope="row" className="px-3 py-2.5 text-left">
                    Total direct cost to date
                  </th>
                  <td className="px-3 py-2.5 text-xs text-slate-600">
                    {dashboard.workPackageCounts.total} work packages
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-semibold tabular-nums">
                    <p>
                      {hoursFormatter.format(dashboard.workPackageTotals.laborHours)}{" "}
                      hrs
                    </p>
                    <p>
                      {currencyFormatter.format(
                        dashboard.workPackageTotals.laborCostUsd,
                      )}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums">
                    <CurrencyAmount
                      value={dashboard.workPackageTotals.materialsSpentUsd}
                    />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-bold tabular-nums">
                    {currencyFormatter.format(
                      dashboard.workPackageTotals.directCostUsd,
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        <section aria-labelledby="crew-hours-heading" className="space-y-3">
          <div>
            <h2 id="crew-hours-heading" className="text-xl font-semibold">
              Today&apos;s attendance &amp; hours worked
            </h2>
            <p className="text-sm leading-6 text-slate-600">
              Latest synthetic workday: {snapshotDateLabel}. The closed sample
              shifts are illustrative; live attendance and supervisor
              self-punch records are not loaded here. Daily labor costs use
              each worker&apos;s illustrative hourly rate.
            </p>
          </div>
          <div className="overflow-x-auto md:overflow-visible rounded-xl border border-stone-200 bg-white shadow-sm">
            <table className="w-full table-fixed text-left text-xs">
              <colgroup>
                <col className="w-[16%]" />
                <col className="w-[10%]" />
                <col className="w-[20%]" />
                <col className="w-[7%]" />
                <col className="w-[9%]" />
                <col className="w-[11%]" />
                <col className="w-[14%]" />
                <col className="w-[13%]" />
              </colgroup>
              <thead className="bg-stone-50">
                <tr className="border-b border-stone-200">
                  <th scope="col" className="px-2.5 py-2 text-xs font-semibold">
                    Worker
                  </th>
                  <th scope="col" className="px-2.5 py-2 text-xs font-semibold">
                    Role
                  </th>
                  <th scope="col" className="px-2.5 py-2 text-xs font-semibold">
                    Shift
                  </th>
                  <th
                    scope="col"
                    className="whitespace-nowrap px-2.5 py-2 text-right text-xs font-semibold"
                  >
                    Hours
                  </th>
                  <th
                    scope="col"
                    className="px-2.5 py-2 text-right text-xs font-semibold"
                  >
                    Rate (USD/hr)
                  </th>
                  <th
                    scope="col"
                    className="px-2.5 py-2 text-right text-xs font-semibold"
                  >
                    Est. labor cost (USD)
                  </th>
                  <th scope="col" className="px-2.5 py-2 text-xs font-semibold">
                    Work-package
                  </th>
                  <th scope="col" className="px-2.5 py-2 text-xs font-semibold">
                    GPS status (sample)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {dashboard.attendance.map((shift) => {
                  const gpsLabel = shift.gpsStatus
                    ? statusLabel(shift.gpsStatus)
                    : "No GPS sample";
                  return (
                    <tr key={shift.personId}>
                      <th
                        scope="row"
                        className="break-words px-2.5 py-2 font-medium"
                      >
                        {shift.displayName}
                      </th>
                      <td className="break-words px-2.5 py-2 text-slate-700">
                        {shift.role}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 tabular-nums text-slate-700">
                        {shiftTimeFormatter.format(new Date(shift.checkIn))}
                        {" – "}
                        {shift.checkOut
                          ? shiftTimeFormatter.format(new Date(shift.checkOut))
                          : "Active on site"}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
                        {hoursFormatter.format(shift.approvedHours)}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-slate-700">
                        {rateFormatter.format(shift.hourlyRateUsd)}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 text-right font-medium tabular-nums">
                        {currencyFormatter.format(
                          shift.estimatedLaborCostUsd,
                        )}
                      </td>
                      <td className="break-words px-2.5 py-2 text-slate-700">
                        {shift.allocations.length > 0
                          ? shift.allocations
                              .map(({ workPackageName }) => workPackageName)
                              .join(", ")
                          : shift.unallocatedHours > 0
                            ? "Unallocated"
                            : "—"}
                      </td>
                      <td className="break-words px-2.5 py-2 text-slate-700">
                        {gpsLabel}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t border-stone-200 bg-stone-50">
                <tr>
                  <th scope="row" colSpan={3} className="px-2.5 py-2 text-left">
                    Total today
                  </th>
                  <td className="whitespace-nowrap px-2.5 py-2 text-right font-semibold tabular-nums">
                    {hoursFormatter.format(dashboard.hoursWorked)}
                  </td>
                  <td className="px-2.5 py-2">—</td>
                  <td className="whitespace-nowrap px-2.5 py-2 text-right font-semibold tabular-nums">
                    {currencyFormatter.format(dashboard.todayLaborCostUsd)}
                  </td>
                  <td colSpan={2} className="px-2.5 py-2 text-slate-600">
                    {dashboard.attendance.length} crew members
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Site reference</h2>
          <p className="text-sm text-slate-600">
            Reference point: {syntheticDemo.referencePoint.join(", ")}
          </p>
          <p className="text-sm text-slate-600">
            Time zone: {syntheticDemo.timeZone}
          </p>
          <p className="text-sm text-slate-600">
            Supervisor: {syntheticDemo.supervisorId}
          </p>
        </section>

        {dashboard.gpsSamples.length > 0 ? (
          <section aria-labelledby="gps-review-heading" className="space-y-3">
            <div>
              <h2 id="gps-review-heading" className="text-lg font-semibold">
                GPS review flags
              </h2>
              <p className="text-sm text-slate-600">
                On-demand GPS samples are flagged for review, never blocked.
                Accuracy threshold:{" "}
                {syntheticDemo.gpsAccuracyThresholdMeters} meters. The check-in
                KPI counts attendance samples only; this table also includes
                production samples.
              </p>
            </div>
            <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
              <table className="w-full min-w-[44rem] text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200">
                    <th scope="col" className="pb-2 font-semibold text-slate-900">
                      Source
                    </th>
                    <th scope="col" className="pb-2 font-semibold text-slate-900">
                      Person
                    </th>
                    <th scope="col" className="pb-2 font-semibold text-slate-900">
                      Status
                    </th>
                    <th scope="col" className="pb-2 font-semibold text-slate-900">
                      Flags
                    </th>
                    <th scope="col" className="pb-2 font-semibold text-slate-900">
                      Accuracy
                    </th>
                    <th scope="col" className="pb-2 font-semibold text-slate-900">
                      Position
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {dashboard.gpsSamples.map((sample) => (
                    <tr key={`${sample.source}:${sample.personId}`}>
                      <td className="py-2 text-slate-700">{sample.source}</td>
                      <td className="py-2 text-slate-700">
                        {sample.personId} · {sample.personDisplayName}
                      </td>
                      <td className="py-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold ${
                            sample.status === "VERIFIED_IN_ZONE"
                              ? "bg-green-100 text-green-800"
                              : sample.status === "LOW_GPS_ACCURACY"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-red-100 text-red-800"
                          }`}
                        >
                          {statusLabel(sample.status)}
                        </span>
                      </td>
                      <td className="py-2">
                        {sample.flags.length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          sample.flags.map((flag) => (
                            <span
                              key={flag}
                              className="mr-1 inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800"
                            >
                              {flag}
                            </span>
                          ))
                        )}
                      </td>
                      <td className="py-2 text-slate-700">
                        {sample.accuracyMeters} m
                      </td>
                      <td className="py-2 text-slate-700">
                        {sample.lat.toFixed(4)}, {sample.lng.toFixed(4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
      </div>
    </main>
  );
}
