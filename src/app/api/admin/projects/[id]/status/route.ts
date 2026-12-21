import { z, ZodError } from "zod";
import { AuthorizationError } from "../../../../../../lib/auth";
import connectMongo from "../../../../../../lib/connect-mongodb";
import { Project } from "../../../../../../lib/models/project";
import { UserProfile } from "../../../../../../lib/models/user-profile";
import { WorkPackage } from "../../../../../../lib/models/work-package";
import { projectAccessRepository } from "../../../../../../lib/project-access-repository";
import { requireProjectAccess } from "../../../../../../lib/project-auth";
import { getWorkPackageLaborPlanIssues } from "../../../../../../lib/work-package-capacity";

const restorableStatusSchema = z.enum(["planning", "active", "completed"]);
const projectStatusChangeSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("archive") }),
  z.object({ action: z.literal("finishSetup") }),
  z.object({
    action: z.literal("restore"),
    restoreStatus: restorableStatusSchema.optional(),
  }),
]);

function authorizationStatus(error: AuthorizationError): number {
  if (error.code === "UNAUTHENTICATED") return 401;
  if (error.code === "FORBIDDEN") return 403;
  return 503;
}

export async function PATCH(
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

    const input = projectStatusChangeSchema.parse(await request.json());
    const project = await Project.findOne({
      _id: access.projectId,
      companyId: access.companyId,
    })
      .select(
        "_id status statusBeforeArchive updatedAt assignedWorkerIds maxDailyHoursPerWorker workPackageScheduleRevision",
      )
      .lean();
    if (!project) {
      return Response.json({ error: "Project not found." }, { status: 404 });
    }

    if (input.action === "finishSetup") {
      if (project.status !== "planning") {
        return Response.json({
          project: { id: project._id, status: project.status },
        });
      }

      const assignedWorkerIds = project.assignedWorkerIds ?? [];
      const [workPackages, profiles] = await Promise.all([
        WorkPackage.find({ projectId: access.projectId }).lean(),
        UserProfile.find({
          companyId: access.companyId,
          role: "worker",
          $or: [
            { isActive: { $ne: false } },
            { _id: { $in: assignedWorkerIds } },
          ],
        })
          .select("_id trade workerType")
          .lean(),
      ]);
      const scheduleIssues = getWorkPackageLaborPlanIssues({
        workPackages: workPackages.map((workPackage) => ({
          id: workPackage._id.toString(),
          name: workPackage.name,
          targetHours: workPackage.targetHours,
          primaryWorkerType: workPackage.primaryWorkerType,
          laborSchedule: workPackage.laborSchedule ?? [],
        })),
        workers: profiles.map((profile) => ({
          id: profile._id.toString(),
          trade: profile.trade,
          workerType: profile.workerType,
        })),
        assignedWorkerIds,
        maxDailyHoursPerWorker: project.maxDailyHoursPerWorker ?? 8,
      });
      if (scheduleIssues.length > 0) {
        return Response.json(
          {
            error:
              "The saved work-package schedule is incomplete or invalid. Review it before finishing setup.",
            details: scheduleIssues,
          },
          { status: 409 },
        );
      }

      const scheduleRevisionFilter =
        project.workPackageScheduleRevision === undefined
          ? { workPackageScheduleRevision: { $exists: false } }
          : {
              workPackageScheduleRevision:
                project.workPackageScheduleRevision,
            };
      // These fields are validation inputs; updatedAt can collide within one millisecond.
      const setupSnapshotFilter = {
        assignedWorkerIds:
          project.assignedWorkerIds === undefined
            ? { $exists: false }
            : project.assignedWorkerIds,
        maxDailyHoursPerWorker:
          project.maxDailyHoursPerWorker === undefined
            ? { $exists: false }
            : project.maxDailyHoursPerWorker,
      };
      const updatedProject = await Project.findOneAndUpdate(
        {
          _id: access.projectId,
          companyId: access.companyId,
          status: "planning",
          updatedAt: project.updatedAt,
          ...scheduleRevisionFilter,
          ...setupSnapshotFilter,
        },
        { $set: { status: "active" } },
        { returnDocument: "after", runValidators: true },
      ).lean();
      if (!updatedProject) {
        return Response.json(
          {
            error:
              "Project setup changed while you were finishing it. Reload and review setup again.",
          },
          { status: 409 },
        );
      }

      return Response.json({
        project: {
          id: updatedProject._id,
          status: updatedProject.status,
        },
      });
    }

    if (input.action === "archive") {
      if (project.status === "archived") {
        return Response.json(
          { error: "Project is already archived." },
          { status: 409 },
        );
      }

      const updatedProject = await Project.findOneAndUpdate(
        {
          _id: access.projectId,
          companyId: access.companyId,
          status: project.status,
          updatedAt: project.updatedAt,
        },
        {
          $set: {
            status: "archived",
            statusBeforeArchive: project.status,
          },
        },
        { new: true, runValidators: true },
      ).lean();
      if (!updatedProject) {
        return Response.json(
          {
            error:
              "Project status changed while you were saving. Reload and try again.",
          },
          { status: 409 },
        );
      }

      return Response.json({
        project: {
          id: updatedProject._id,
          status: updatedProject.status,
          statusBeforeArchive: updatedProject.statusBeforeArchive,
        },
      });
    }

    if (project.status !== "archived") {
      return Response.json(
        { error: "Only archived projects can be restored." },
        { status: 409 },
      );
    }

    if (
      project.statusBeforeArchive &&
      input.restoreStatus &&
      input.restoreStatus !== project.statusBeforeArchive
    ) {
      return Response.json(
        { error: "This project must be restored to its saved status." },
        { status: 400 },
      );
    }

    const restoreStatus =
      project.statusBeforeArchive ?? input.restoreStatus;
    if (!restoreStatus) {
      return Response.json(
        {
          error:
            "Choose a project status before restoring this archived project.",
        },
        { status: 400 },
      );
    }

    const updatedProject = await Project.findOneAndUpdate(
      {
        _id: access.projectId,
        companyId: access.companyId,
        status: "archived",
        updatedAt: project.updatedAt,
      },
      {
        $set: { status: restoreStatus },
        $unset: { statusBeforeArchive: 1 },
      },
      { new: true, runValidators: true },
    ).lean();
    if (!updatedProject) {
      return Response.json(
        {
          error:
            "Project status changed while you were saving. Reload and try again.",
        },
        { status: 409 },
      );
    }

    return Response.json({
      project: {
        id: updatedProject._id,
        status: updatedProject.status,
      },
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return Response.json(
        { error: error.message },
        { status: authorizationStatus(error) },
      );
    }
    if (error instanceof ZodError || error instanceof SyntaxError) {
      return Response.json(
        {
          error: "Invalid request",
          details: error instanceof ZodError ? error.issues : undefined,
        },
        { status: 400 },
      );
    }

    console.error("Project status API request failed", error);
    return Response.json(
      { error: "Unable to update project status." },
      { status: 500 },
    );
  }
}
