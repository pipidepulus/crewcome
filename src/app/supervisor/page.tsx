import Link from "next/link";
import { redirect } from "next/navigation";
import connectMongo from "../../lib/connect-mongodb";
import { requireCompanyRole } from "../../lib/auth";
import { Project } from "../../lib/models/project";
import { requireProjectProfileId } from "../../lib/production-report-api";

export const dynamic = "force-dynamic";

export default async function SupervisorPage() {
  const principal = await requireCompanyRole(["supervisor"]);
  const supervisorProfileId = await requireProjectProfileId(
    principal.userId,
    principal.companyId,
  );
  await connectMongo();

  const projects = await Project.find({
    companyId: principal.companyId,
    supervisorId: supervisorProfileId,
  })
    .select("_id name code status usStateCode")
    .sort({ name: 1 })
    .lean();

  if (projects.length === 1) {
    redirect(`/supervisor/jobsites/${encodeURIComponent(projects[0]._id)}`);
  }

  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
          Field operations
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">
          Assigned jobsites
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Open a jobsite to review attendance, allocate approved hours, and
          validate production reports.
        </p>
      </header>

      {projects.length === 0 ? (
        <section className="rounded-xl border border-dashed border-border bg-card px-6 py-12 text-center">
          <h2 className="text-xl font-semibold">No jobsites are assigned</h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">
            Ask an administrator to assign you as the supervisor for a project.
          </p>
        </section>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {projects.map((project) => (
            <li key={project._id}>
              <Link
                href={`/supervisor/jobsites/${encodeURIComponent(project._id)}`}
                className="group block rounded-xl border border-border bg-card p-5 shadow-sm transition-colors hover:border-primary/50 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-semibold group-hover:text-primary">
                      {project.name}
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {project.code} · {project.usStateCode}
                    </p>
                  </div>
                  <span className="rounded-md border border-border bg-muted px-2 py-1 text-xs font-medium capitalize text-muted-foreground">
                    {project.status}
                  </span>
                </div>
                <span className="mt-6 inline-flex text-sm font-medium text-primary">
                  Open jobsite
                  <span aria-hidden="true" className="ml-1">
                    →
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
