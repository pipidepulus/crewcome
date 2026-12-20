import { PriceResearchWorkspace } from "@/components/price-research-workspace";
import { projectAccessRepository } from "@/lib/project-access-repository";
import { requirePageProjectAccess } from "@/lib/page-auth";

export const dynamic = "force-dynamic";

export default async function ProjectPriceResearchPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const access = await requirePageProjectAccess(
    id,
    ["admin"],
    projectAccessRepository,
  );

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <header className="space-y-2">
        <p className="text-sm font-medium text-slate-500">
          Project {access.projectId}
        </p>
        <h1 className="text-2xl font-bold">Construction Price Research</h1>
        <p className="max-w-3xl text-slate-600">
          Compare provider-sourced US construction prices and save an internal,
          non-binding research snapshot. This workspace does not place orders or
          store a supplier catalog.
        </p>
      </header>
      <PriceResearchWorkspace projectId={access.projectId} />
    </main>
  );
}
