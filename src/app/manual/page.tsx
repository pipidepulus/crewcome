import { redirect } from "next/navigation";
import { AuthorizationError, requireCompanyRole } from "../../lib/auth";

export const dynamic = "force-dynamic";

const panelClass =
  "rounded-xl border border-slate-300 bg-white shadow-sm open:border-slate-500";
const summaryClass =
  "cursor-pointer rounded-xl px-5 py-4 text-lg font-semibold text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700";
const contentClass = "space-y-4 border-t border-slate-200 px-5 py-5 text-slate-700";

export default async function ManualPage() {
  try {
    await requireCompanyRole(["admin", "supervisor", "worker"]);
  } catch (error) {
    if (error instanceof AuthorizationError && error.code === "UNAUTHENTICATED") {
      redirect("/sign-in");
    }
    throw error;
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="space-y-3">
          <p className="text-sm font-semibold uppercase tracking-wide text-blue-800">
            crewcome manual
          </p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Guide to office and field work
          </h1>
          <p className="text-base leading-7 text-slate-700">
            Choose a guide below to expand it. These guides describe the intended
            workflows and responsibilities for each role.
          </p>
        </header>

        <aside
          aria-labelledby="availability-heading"
          className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-amber-950"
        >
          <h2 id="availability-heading" className="font-bold">
            Current availability
          </h2>
          <p className="mt-2 leading-7">
            The office, supervisor, and worker workspaces are being prepared.
            Project management, field submissions, the interactive demo, quotes,
            and exports are not available yet. The steps marked Planned are
            guidance for future functionality, not actions you can take now.
          </p>
        </aside>

        <section aria-label="Manual guides" className="space-y-3">
          <details className={panelClass}>
            <summary className={summaryClass}>Office Admin Guide</summary>
            <div className={contentClass}>
              <p>
                <strong>Planned:</strong> Admins manage company projects and
                administrative data across projects.
              </p>
              <ol className="list-decimal space-y-2 pl-6">
                <li>
                  Set up a project, its perimeter and zones, work packages, labor
                  rates, one supervisor, and the assigned workers.
                </li>
                <li>
                  Review the supervisor&apos;s punches and flags, approve their
                  hours, and allocate those hours to work packages.
                </li>
                <li>
                  Review project costs and native-unit productivity, prepare
                  non-binding US material quotes, or export reports.
                </li>
              </ol>
              <p>
                Unallocated approved hours count toward labor cost, not package
                productivity. Do not combine different units into one overall
                progress percentage.
              </p>
              <p>
                Quotes are estimates. The app will not place orders or manage
                inventory; an admin can record a purchase made externally.
              </p>
            </div>
          </details>

          <details className={panelClass}>
            <summary className={summaryClass}>Jobsite Supervisor Guide</summary>
            <div className={contentClass}>
              <p>
                <strong>Planned:</strong> Supervisors work only on projects to
                which they are assigned as the project&apos;s supervisor.
              </p>
              <ol className="list-decimal space-y-2 pl-6">
                <li>Record your own attendance for admin review.</li>
                <li>
                  Review worker punches and location flags. Approve or adjust
                  worker hours with a reason before allocating them.
                </li>
                <li>
                  Allocate approved worker hours to work packages and review
                  production reports.
                </li>
              </ol>
              <p>
                Approved hours = allocated hours + unallocated hours. A
                supervisor cannot approve or allocate their own hours; an admin
                handles both.
              </p>
              <p>
                Supervisors do not manage projects or rates, prepare material
                quotes, or access company-wide exports.
              </p>
            </div>
          </details>

          <details className={panelClass}>
            <summary className={summaryClass}>Field Worker Guide</summary>
            <div className={contentClass}>
              <p>
                <strong>Planned:</strong> Workers submit attendance and
                production for their assigned project.
              </p>
              <ol className="list-decimal space-y-2 pl-6">
                <li>
                  Submit a check-in or check-out with location captured at the
                  time of submission.
                </li>
                <li>
                  Report completed work using the selected package&apos;s unit,
                  with an optional photo or draft from a note.
                </li>
                <li>
                  Review and confirm any AI draft before submitting it. Your
                  assigned supervisor reviews worker submissions.
                </li>
              </ol>
              <p>
                Offline submission and synchronization are not available yet.
                Do not rely on this app to retain or send pending field data.
              </p>
            </div>
          </details>

          <details className={panelClass}>
            <summary className={summaryClass}>Warehouse Demo Walkthrough</summary>
            <div className={contentClass}>
              <p>
                <strong>Planned:</strong> The 40,000 SF distribution warehouse
                demo is a synthetic example, not a real project or surveyed
                property. The interactive demo is not available yet.
              </p>
              <p>When available, the walkthrough is intended to show:</p>
              <ol className="list-decimal space-y-2 pl-6">
                <li>The site perimeter and work-package zones on a map.</li>
                <li>Example attendance and production pins with review flags.</li>
                <li>Package productivity and direct labor costs in USD.</li>
              </ol>
              <p>Demo people, hours, rates, and locations are illustrative.</p>
            </div>
          </details>

          <details className={panelClass}>
            <summary className={summaryClass}>GPS &amp; Troubleshooting FAQ</summary>
            <div className={contentClass}>
              <div>
                <h3 className="font-semibold text-slate-950">
                  What happens if location is inaccurate or outside the site?
                </h3>
                <p className="mt-1">
                  <strong>Planned:</strong> Submissions are flagged for review,
                  not blocked. If both conditions apply, both flags are retained.
                  The project&apos;s accuracy threshold cannot exceed 50 meters.
                  Location is supporting evidence, not proof that work was completed.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-slate-950">
                  What if the browser cannot get my location?
                </h3>
                <p className="mt-1">
                  Check the device and browser location permissions and use a
                  secure connection. GPS capture is planned for submission only;
                  continuous background tracking is not intended.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-slate-950">
                  Who reviews a flagged punch?
                </h3>
                <p className="mt-1">
                  The assigned supervisor reviews worker punches; an admin
                  reviews the supervisor&apos;s own punches. Raw punches and GPS
                  telemetry must be preserved, not overwritten.
                </p>
              </div>
            </div>
          </details>
        </section>
      </div>
    </main>
  );
}
