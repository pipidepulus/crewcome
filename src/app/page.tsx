import Link from "next/link";
import { SalesContact } from "@/components/sales-contact";

const workflowSteps = [
  {
    number: "01",
    title: "Set up the job",
    description:
      "Admins organize project details, zones, crews, work packages, and labor rates.",
  },
  {
    number: "02",
    title: "Capture work on site",
    description:
      "Workers submit attendance and production from their assigned project.",
  },
  {
    number: "03",
    title: "Review progress",
    description:
      "Supervisors review field activity; admins review labor costs and company reports.",
  },
];

const roles = [
  {
    name: "Admins",
    description:
      "Set up company projects, assign crews, review labor costs, research materials, and export reports.",
  },
  {
    name: "Supervisors",
    description:
      "Review attendance, allocate worker hours, check production, and follow up on location flags for assigned jobsites.",
  },
  {
    name: "Workers",
    description:
      "Submit attendance and production from the field, with optional photos and reviewed AI draft assistance.",
  },
];

export default function Home() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-lg font-bold tracking-tight"
            aria-label="crewcome home"
          >
            <span className="grid size-9 place-items-center rounded-md bg-primary text-sm text-primary-foreground">
              C
            </span>
            <span>
              crewcome<span className="text-primary">.</span>
            </span>
          </Link>

          <nav
            aria-label="Main navigation"
            className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-medium"
          >
            <a href="#how-it-works" className="text-muted-foreground hover:text-foreground">
              How it works
            </a>
            <a href="#teams" className="text-muted-foreground hover:text-foreground">
              For your team
            </a>
            <Link href="/demo" className="text-muted-foreground hover:text-foreground">
              Warehouse demo
            </Link>
            <Link href="/manual" className="text-muted-foreground hover:text-foreground">
              Manual
            </Link>
            <Link href="/sign-in" className="rounded-md px-2 py-2 hover:bg-muted">
              Sign in
            </Link>
            <Link
              href="/sign-up"
              className="rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground hover:opacity-90"
            >
              Create an admin account
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="border-b border-border bg-background">
          <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[minmax(0,1.15fr)_minmax(20rem,0.85fr)] lg:items-center lg:px-8 lg:py-24">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
                Construction operations, from office to field
              </p>
              <h1 className="mt-5 max-w-3xl text-4xl font-semibold tracking-tight sm:text-5xl lg:text-6xl">
                Keep every jobsite connected to the office.
              </h1>
              <p className="mt-6 max-w-2xl text-lg leading-8 text-muted-foreground">
                Crewcome brings project setup, attendance, and production into
                a shared company workspace, so office teams and jobsite crews
                work from the same project context.
              </p>

              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  href="/sign-up"
                  className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground hover:opacity-90"
                >
                  Create an admin account
                </Link>
                <Link
                  href="#contact-sales"
                  className="inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-card px-5 py-3 text-sm font-semibold hover:bg-muted"
                >
                  Contact sales
                </Link>
              </div>

              <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground">
                Self-registration creates an admin profile in the existing
                company after your primary email is verified. It does not
                create a separate company workspace.
              </p>
            </div>

            <aside
              aria-label="Crewcome project workflow"
              className="rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-5">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">
                    One company workspace
                  </p>
                  <h2 className="mt-2 text-xl font-semibold">
                    From project setup to field review
                  </h2>
                </div>
                <span className="rounded-md border border-border bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
                  Office + jobsite
                </span>
              </div>
              <ol className="mt-5 space-y-4">
                {workflowSteps.map((step) => (
                  <li key={step.number} className="flex gap-4">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-background font-mono text-sm font-semibold tabular-nums text-primary">
                      {step.number}
                    </span>
                    <div className="pt-0.5">
                      <h3 className="font-semibold">{step.title}</h3>
                      <p className="mt-1 text-sm leading-6 text-muted-foreground">
                        {step.description}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
              <Link
                href="/demo"
                className="mt-6 inline-flex min-h-10 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline"
              >
                Explore the warehouse demo
              </Link>
            </aside>
          </div>
        </section>

        <section id="how-it-works" className="scroll-mt-8 border-b border-border bg-card">
          <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-18 lg:px-8">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
              A shared project workflow
            </p>
            <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                  Move from plan to field evidence.
                </h2>
                <p className="mt-3 max-w-2xl leading-7 text-muted-foreground">
                  Keep project setup, submitted work, and review in one
                  role-based workflow for your existing company.
                </p>
              </div>
              <Link
                href="/manual"
                className="text-sm font-semibold text-primary underline-offset-4 hover:underline"
              >
                See the role guides
              </Link>
            </div>

            <div className="mt-8 grid gap-4 md:grid-cols-3">
              {workflowSteps.map((step) => (
                <article
                  key={step.number}
                  className="rounded-lg border border-border bg-background p-5"
                >
                  <p className="font-mono text-sm font-semibold tabular-nums text-primary">
                    {step.number}
                  </p>
                  <h3 className="mt-4 text-lg font-semibold">{step.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    {step.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="teams" className="scroll-mt-8">
          <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-18 lg:px-8">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
              Built around the people doing the work
            </p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
              Each role gets a clearer next step.
            </h2>
            <div className="mt-8 grid gap-4 md:grid-cols-3">
              {roles.map((role) => (
                <article
                  key={role.name}
                  className="rounded-lg border border-border bg-card p-6"
                >
                  <h3 className="text-lg font-semibold">{role.name}</h3>
                  <p className="mt-3 text-sm leading-6 text-muted-foreground">
                    {role.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="border-y border-border bg-muted">
          <div className="mx-auto grid max-w-7xl gap-8 px-4 py-14 sm:px-6 lg:grid-cols-[1fr_auto] lg:items-center lg:px-8">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
                Designed for jobsite decisions
              </p>
              <h2 className="mt-3 max-w-2xl text-2xl font-semibold tracking-tight sm:text-3xl">
                Keep the details that matter visible and reviewable.
              </h2>
              <ul className="mt-5 grid gap-3 text-sm leading-6 text-muted-foreground sm:grid-cols-3">
                <li className="rounded-md border border-border bg-card p-4">
                  Location is captured on submission; flags support review,
                  not automatic rejection.
                </li>
                <li className="rounded-md border border-border bg-card p-4">
                  Approved hours reconcile with allocated and unallocated
                  hours.
                </li>
                <li className="rounded-md border border-border bg-card p-4">
                  Package progress stays in its native unit instead of mixing
                  unlike work.
                </li>
              </ul>
            </div>
            <Link
              href="/demo"
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-card px-5 py-3 text-sm font-semibold hover:bg-background"
            >
              Explore the warehouse demo
            </Link>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-18 lg:px-8">
          <SalesContact />
        </section>
      </main>

      <footer className="border-t border-border bg-card">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-sm sm:px-6 lg:px-8">
          <span className="font-semibold">
            crewcome<span className="text-primary">.</span>
          </span>
          <nav aria-label="Footer navigation" className="flex flex-wrap gap-5">
            <Link href="/manual" className="text-muted-foreground hover:text-foreground">
              Manual
            </Link>
            <Link href="/demo" className="text-muted-foreground hover:text-foreground">
              Warehouse demo
            </Link>
            <Link href="/sign-in" className="text-muted-foreground hover:text-foreground">
              Sign in
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
