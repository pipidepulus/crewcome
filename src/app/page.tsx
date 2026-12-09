import Link from "next/link";

const roles = [
  {
    name: "Admins",
    description:
      "Bring projects, labor costs, and reporting together in one office workspace.",
  },
  {
    name: "Supervisors",
    description:
      "Review crew attendance and production for your assigned jobsites.",
  },
  {
    name: "Workers",
    description:
      "Submit attendance and production reports from the field.",
  },
];

export default function Home() {
  return (
    <div className="min-h-screen bg-stone-50 text-slate-900">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-5">
          <Link href="/" className="text-xl font-bold tracking-tight">
            crewcome<span className="text-orange-600">.</span>
          </Link>
          <nav aria-label="Main navigation" className="flex items-center gap-5 text-sm font-medium">
            <a href="#roles" className="hover:text-orange-700">For your team</a>
            <Link href="/sign-in" className="rounded-full bg-slate-900 px-5 py-2.5 text-white hover:bg-slate-700">
              Sign in
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl gap-10 px-6 py-16 sm:py-24 lg:grid-cols-[1.3fr_0.7fr] lg:items-center">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.2em] text-orange-700">
              Built for construction teams
            </p>
            <h1 className="mt-5 max-w-3xl text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
              Construction operations, connected from office to field.
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-600">
              crewcome is being built to help your team bring project activity,
              attendance, and production into focus.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/sign-in" className="rounded-full bg-orange-700 px-6 py-3 text-sm font-semibold text-white hover:bg-orange-800">
                Sign in
              </Link>
              <Link href="/sign-up" className="rounded-full border border-slate-300 bg-white px-6 py-3 text-sm font-semibold hover:border-slate-500">
                Registration details
              </Link>
            </div>
            <p className="mt-4 text-sm text-slate-600">Registration is not available yet.</p>
          </div>
          <aside className="rounded-3xl bg-slate-900 p-8 text-white sm:p-10">
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-orange-300">
              One team, shared context
            </p>
            <h2 className="mt-4 text-2xl font-semibold">A clearer view of the work</h2>
            <p className="mt-4 leading-7 text-slate-300">
              Designed around the people who plan, supervise, and deliver work
              on the jobsite.
            </p>
          </aside>
        </section>

        <section id="roles" className="bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-6">
            <p className="text-sm font-bold uppercase tracking-[0.2em] text-orange-700">For your team</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight">A place for every role</h2>
            <p className="mt-4 max-w-2xl leading-7 text-slate-600">
              Planned workflows support the different responsibilities of office and field teams.
            </p>
            <div className="mt-8 grid gap-4 md:grid-cols-3">
              {roles.map((role) => (
                <article key={role.name} className="rounded-2xl border border-stone-200 bg-stone-50 p-6">
                  <h3 className="text-xl font-semibold">{role.name}</h3>
                  <p className="mt-3 leading-7 text-slate-600">{role.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 py-16 sm:py-20">
          <div className="rounded-3xl bg-orange-100 p-8 sm:p-10">
            <h2 className="text-2xl font-semibold">Interested in crewcome?</h2>
            <p className="mt-3 font-medium">Contact sales</p>
            <p className="mt-1 text-sm text-slate-600">Sales contact is not available yet.</p>
          </div>
        </section>
      </main>

      <footer className="border-t border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-6 text-sm text-slate-600">
          <span className="font-semibold text-slate-900">crewcome</span>
          <Link href="/manual" className="hover:text-orange-700">Manual</Link>
        </div>
      </footer>
    </div>
  );
}
