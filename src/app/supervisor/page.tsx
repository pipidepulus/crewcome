import { requireCompanyRole } from "../../lib/auth";

export const dynamic = "force-dynamic";

export default async function SupervisorPage() {
  await requireCompanyRole(["supervisor"]);
  return (
    <main className="max-w-6xl mx-auto py-8 px-4 sm:px-6 lg:px-8">
      <h1 className="text-2xl font-bold mb-6">Supervisor Workspace</h1>
      <p className="text-slate-600 mb-6">
        Field duties scoped to your assigned project(s) are being prepared.
        When configured, this page will allow you to:
      </p>
      <ul className="list-disc pl-6 space-y-2 text-slate-600 mb-6">
        <li>Record your own attendance punches</li>
        <li>Review and approve or adjust worker punches</li>
        <li>Allocate worker daily labor hours to work packages</li>
        <li>Validate production reports and GPS flags</li>
      </ul>
      <p className="text-sm text-slate-500">
        You cannot approve or allocate your own hours; an admin handles that.
        You cannot edit rates, manage projects, or prepare material quotes.
      </p>
      <p className="text-sm text-slate-500">
        Live Clerk and MongoDB credentials are required before this workspace
        can operate. Contact your system administrator.
      </p>
    </main>
  );
}
