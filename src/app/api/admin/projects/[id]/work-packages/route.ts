import { priceResearchApiError } from "../../../../../../lib/price-research-api";
import mongoose from "mongoose";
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
    const session = await mongoose.startSession();
    try {
      const response = await session.withTransaction(async () => {
        if (input.subZoneId) {
          const project = await Project.findOne({
            _id: access.projectId,
            companyId: access.companyId,
          })
            .session(session)
            .lean();
          if (!project) {
            return Response.json(
              { error: "Project not found." },
              { status: 404 },
            );
          }
          if (!project.subZones.some(({ zoneId }) => zoneId === input.subZoneId)) {
            return Response.json(
              { error: "Select a sub-zone belonging to this project." },
              { status: 400 },
            );
          }
        }

        const projectUpdate = await Project.updateOne(
          {
            _id: access.projectId,
            companyId: access.companyId,
          },
          { $inc: { workPackageScheduleRevision: 1 } },
          { session, timestamps: false },
        );
        if (projectUpdate.matchedCount !== 1) {
          return Response.json({ error: "Project not found." }, { status: 404 });
        }

        const [workPackage] = await WorkPackage.create(
          [
            {
              ...input,
              projectId: access.projectId,
              activityWindowStart: new Date(
                `${input.activityWindowStart}T00:00:00.000Z`,
              ),
              activityWindowEnd: new Date(
                `${input.activityWindowEnd}T00:00:00.000Z`,
              ),
            },
          ],
          { session },
        );
        if (!workPackage) {
          throw new Error("Work package transaction returned no package.");
        }

        return Response.json(workPackage, { status: 201 });
      });
      if (!response) {
        throw new Error("Work package transaction returned no response.");
      }
      return response;
    } finally {
      await session.endSession();
    }
  } catch (error) {
    return priceResearchApiError(error, "Unable to create the work package.");
  }
}
