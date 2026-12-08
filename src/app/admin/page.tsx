import { requireCompanyRole } from "../../lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  await requireCompanyRole(["admin"]);
  return <main>Admin workspace is being prepared.</main>;
}
