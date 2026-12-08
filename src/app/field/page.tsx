import { requireCompanyRole } from "../../lib/auth";

export const dynamic = "force-dynamic";

export default async function FieldPage() {
  await requireCompanyRole(["worker"]);
  return <main>Worker workspace is being prepared.</main>;
}
