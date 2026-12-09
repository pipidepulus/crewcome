import { requireCompanyRole } from "../../lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  await requireCompanyRole(["admin"]);
  return (
    <main className="max-w-6xl mx-auto py-8 px-4 sm:px-6 lg:px-8">
      <h1 className="text-2xl font-bold mb-6">Admin Workspace</h1>
      <p className="text-slate-600 mb-6">
        Multi-project management is being prepared. When configured, this page
        will allow you to:
      </p>
      <ul className="list-disc pl-6 space-y-2 text-slate-600 mb-6">
        <li>Create and manage company projects</li>
        <li>Draw GeoJSON perimeters and sub-zones on MapLibre maps</li>
        <li>Assign exactly one supervisor per project</li>
        <li>Assign workers and set USD labor rates</li>
        <li>Approve and allocate supervisor hours</li>
        <li>Prepare non-binding US material quotes</li>
        <li>Export cross-project reports</li>
      </ul>
      <p className="text-sm text-slate-500">
        Live Clerk and MongoDB credentials are required before this workspace
        can operate. Contact your system administrator.
      </p>
    </main>
  );
}
