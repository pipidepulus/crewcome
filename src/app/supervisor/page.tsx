import { requireCompanyRole } from "../../lib/auth";

export const dynamic = "force-dynamic";

export default async function SupervisorPage() {
  await requireCompanyRole(["supervisor"]);
  return <main>Supervisor workspace is being prepared.</main>;
}
