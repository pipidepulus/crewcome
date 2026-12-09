import { requireCompanyRole } from "../../lib/auth";

export const dynamic = "force-dynamic";

export default async function FieldPage() {
  await requireCompanyRole(["worker"]);
  return (
    <main className="max-w-6xl mx-auto py-8 px-4 sm:px-6 lg:px-8">
      <h1 className="text-2xl font-bold mb-6">Worker Workspace</h1>
      <p className="text-slate-600 mb-6">
        Your assigned jobsite duties are being prepared. When configured, this
        page will allow you to:
      </p>
      <ul className="list-disc pl-6 space-y-2 text-slate-600 mb-6">
        <li>Submit attendance punches with on-demand GPS capture</li>
        <li>Submit production reports for your assigned work package</li>
        <li>Review and confirm AI drafts before submitting</li>
      </ul>
      <p className="text-sm text-slate-500">
        GPS is captured on submit only; there is no continuous background
        tracking. Offline submission and synchronization are not yet available.
      </p>
      <p className="text-sm text-slate-500">
        Live Clerk and MongoDB credentials are required before this workspace
        can operate. Contact your system administrator.
      </p>
    </main>
  );
}
