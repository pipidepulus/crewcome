import { projectAccessRepository } from "../../../../lib/project-access-repository";
import { requireProjectAccess } from "../../../../lib/project-auth";

export const dynamic = "force-dynamic";

export default async function SupervisorJobsitePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await requireProjectAccess(id, ["supervisor"], projectAccessRepository);
  return <main>Jobsite workspace is being prepared.</main>;
}
