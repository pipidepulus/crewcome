import { projectAccessRepository } from "../../../../lib/project-access-repository";
import { requireProjectAccess } from "../../../../lib/project-auth";

export const dynamic = "force-dynamic";

export default async function AdminProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await requireProjectAccess(id, ["admin"], projectAccessRepository);
  return <main>Project workspace is being prepared.</main>;
}
