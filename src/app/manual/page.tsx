import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AuthorizationError,
  requireCompanyRole,
  type AuthorizationPrincipal,
  type CompanyRole,
} from "../../lib/auth";
import {
  ManualGuideTabs,
  type ManualGuideId,
} from "@/components/manual-guide-tabs";

export const dynamic = "force-dynamic";

const guideByRole: Record<CompanyRole, ManualGuideId> = {
  admin: "office-admin",
  supervisor: "jobsite-supervisor",
  worker: "field-worker",
};

export default async function ManualPage() {
  let principal: AuthorizationPrincipal;
  try {
    principal = await requireCompanyRole(["admin", "supervisor", "worker"]);
  } catch (error) {
    if (error instanceof AuthorizationError && error.code === "UNAUTHENTICATED") {
      redirect("/sign-in");
    }
    throw error;
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <Link href="/" className="text-lg font-bold tracking-tight">
            crewcome<span className="text-primary">.</span>
          </Link>
          <nav
            aria-label="Manual navigation"
            className="flex items-center gap-4 text-sm"
          >
            <Link
              href="/demo"
              className="text-muted-foreground hover:text-foreground"
            >
              Warehouse demo
            </Link>
            <Link href="/" className="font-medium text-primary hover:underline">
              Home
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-8 px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <header className="max-w-3xl space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
            Crewcome field guide
          </p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Clear steps for every role.
          </h1>
          <p className="text-base leading-7 text-muted-foreground">
            Your role opens first. Switch guides any time for the office,
            supervisor, worker, demo, and GPS workflows.
          </p>
        </header>

        <aside
          aria-label="Important usage notes"
          className="grid gap-3 rounded-lg border border-border bg-accent p-5 text-sm leading-6 text-accent-foreground sm:grid-cols-2"
        >
          <p>
            Access is limited by your company role and project assignment.
            Review the guide for the role you are using.
          </p>
          <p>
            Field submissions use on-demand location. Pending offline data is
            kept in browser storage, which may be evicted before it syncs.
          </p>
        </aside>

        <ManualGuideTabs defaultGuide={guideByRole[principal.role]} />
      </main>

      <footer className="border-t border-border bg-card">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-sm sm:px-6 lg:px-8">
          <span className="font-semibold">
            crewcome<span className="text-primary">.</span>
          </span>
          <Link href="/" className="text-muted-foreground hover:text-foreground">
            Return to home
          </Link>
        </div>
      </footer>
    </div>
  );
}
