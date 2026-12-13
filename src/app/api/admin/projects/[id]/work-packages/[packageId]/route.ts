import { priceResearchApiError } from "../../../../../../../lib/price-research-api";
import connectMongo from "../../../../../../../lib/connect-mongodb";
import { Project } from "../../../../../../../lib/models/project";
import { WorkPackage } from "../../../../../../../lib/models/work-package";
import { projectAccessRepository } from "../../../../../../../lib/project-access-repository";
import { requireProjectAccess } from "../../../../../../../lib/project-auth";
import { updateWorkPackageSchema } from "../../../../../../../lib/work-package-validation";

export async function PATCH(
  request: Request,
  {
    params,
  }: { params: Promise<{ id: string; packageId: string }> },
): Promise<Response> {
  try {
    const { id, packageId } = await params;
    const access = await requireProjectAccess(
      id,
      ["admin"],
      projectAccessRepository,
    );
    await connectMongo();

    const input = updateWorkPackageSchema.parse(await request.json());
    const existing = await WorkPackage.findOne({
      _id: packageId,
      projectId: access.projectId,
    }).lean();
    if (!existing) {
      return Response.json(
        { error: "Work package not found." },
        { status: 404 },
      );
    }
    if (
      existing.updatedAt.getTime() !==
      new Date(input.expectedUpdatedAt).getTime()
    ) {
      return Response.json(
        {
          error:
            "Work package changed since it was opened. Reload and try again.",
        },
        { status: 409 },
      );
    }
    if (existing.primaryWorkerType && !input.primaryWorkerType) {
      return Response.json(
        {
          error:
            "An existing primary worker type cannot be removed. Select a replacement instead.",
        },
        { status: 400 },
      );
    }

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

    const { expectedUpdatedAt, activityWindowStart, activityWindowEnd, ...fields } =
      input;
    const update = {
      $set: {
        ...fields,
        activityWindowStart: new Date(`${activityWindowStart}T00:00:00.000Z`),
        activityWindowEnd: new Date(`${activityWindowEnd}T00:00:00.000Z`),
      },
      ...(!input.subZoneId ? { $unset: { subZoneId: 1 } } : {}),
    };
    const updatedWorkPackage = await WorkPackage.findOneAndUpdate(
      {
        _id: packageId,
        projectId: access.projectId,
        updatedAt: new Date(expectedUpdatedAt),
      },
      update,
      { new: true, runValidators: true },
    ).lean();
    if (!updatedWorkPackage) {
      return Response.json(
        {
          error:
            "Work package changed while you were saving. Reload and try again.",
        },
        { status: 409 },
      );
    }

    return Response.json(updatedWorkPackage);
  } catch (error) {
    return priceResearchApiError(error, "Unable to save the work package.");
  }
}
