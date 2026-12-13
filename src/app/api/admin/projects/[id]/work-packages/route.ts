import { priceResearchApiError } from "../../../../../../lib/price-research-api";
import connectMongo from "../../../../../../lib/connect-mongodb";
import { Project } from "../../../../../../lib/models/project";
import { WorkPackage } from "../../../../../../lib/models/work-package";
import { projectAccessRepository } from "../../../../../../lib/project-access-repository";
import { requireProjectAccess } from "../../../../../../lib/project-auth";
import { createWorkPackageSchema } from "../../../../../../lib/work-package-validation";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    const access = await requireProjectAccess(
      id,
      ["admin"],
      projectAccessRepository,
    );
    await connectMongo();

    const input = createWorkPackageSchema.parse(await request.json());
    if (input.subZoneId) {
      const project = await Project.findOne({
        _id: access.projectId,
        companyId: access.companyId,
      }).lean();
      if (!project) {
        return Response.json({ error: "Project not found." }, { status: 404 });
      }
      if (!project.subZones.some(({ zoneId }) => zoneId === input.subZoneId)) {
        return Response.json(
          { error: "Select a sub-zone belonging to this project." },
          { status: 400 },
        );
      }
    }

    const workPackage = await WorkPackage.create({
      ...input,
      projectId: access.projectId,
      activityWindowStart: new Date(
        `${input.activityWindowStart}T00:00:00.000Z`,
      ),
      activityWindowEnd: new Date(
        `${input.activityWindowEnd}T00:00:00.000Z`,
      ),
    });

    return Response.json(workPackage, { status: 201 });
  } catch (error) {
    return priceResearchApiError(error, "Unable to create the work package.");
  }
}
