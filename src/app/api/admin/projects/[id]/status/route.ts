import { z, ZodError } from "zod";
import { AuthorizationError } from "../../../../../../lib/auth";
import connectMongo from "../../../../../../lib/connect-mongodb";
import { Project } from "../../../../../../lib/models/project";
import { projectAccessRepository } from "../../../../../../lib/project-access-repository";
import { requireProjectAccess } from "../../../../../../lib/project-auth";

const restorableStatusSchema = z.enum(["planning", "active", "completed"]);
const projectStatusChangeSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("archive") }),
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
      .select("_id status statusBeforeArchive updatedAt")
      .lean();
    if (!project) {
      return Response.json({ error: "Project not found." }, { status: 404 });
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
