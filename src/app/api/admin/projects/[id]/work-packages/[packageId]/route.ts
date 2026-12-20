import mongoose from "mongoose";
import { priceResearchApiError } from "../../../../../../../lib/price-research-api";
import connectMongo from "../../../../../../../lib/connect-mongodb";
import { Project } from "../../../../../../../lib/models/project";
import { UserProfile } from "../../../../../../../lib/models/user-profile";
import { WorkPackage } from "../../../../../../../lib/models/work-package";
import { projectAccessRepository } from "../../../../../../../lib/project-access-repository";
import { requireProjectAccess } from "../../../../../../../lib/project-auth";
import { getWorkPackageLaborPlanIssues } from "../../../../../../../lib/work-package-capacity";
import { updateWorkPackageSchema } from "../../../../../../../lib/work-package-validation";

function laborPlanConflictMessage(
  issue: ReturnType<typeof getWorkPackageLaborPlanIssues>[number],
): string {
  switch (issue.code) {
    case "daily-capacity-exceeded":
      return `Daily capacity exceeded for worker ${issue.workerId} on ${issue.workDate}: ${issue.scheduledHours} hours are planned, but the limit is ${issue.maxDailyHoursPerWorker}. Adjust this or another package's schedule.`;
    case "worker-not-assigned":
      return `Worker ${issue.workerId} is not assigned to this project. Assign the worker or remove this schedule entry.`;
    case "worker-not-found":
      return `Worker ${issue.workerId} could not be found in this company. Remove or replace this schedule entry.`;
    case "worker-type-mismatch":
      return `Worker ${issue.workerId} does not match this package's primary worker type. Select a matching worker or change the package type.`;
    case "missing-primary-worker-type":
      return "Set a primary worker type before scheduling workers for this package.";
    case "invalid-work-date":
      return `The work date ${issue.workDate} is invalid. Enter a valid calendar date.`;
    case "invalid-planned-hours":
      return "Planned hours must be greater than zero.";
    case "package-under-scheduled":
      return "Schedule the remaining target hours before completing setup.";
  }
}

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
    const session = await mongoose.startSession();
    try {
      const response = await session.withTransaction(
        async (): Promise<Response> => {
          const project = await Project.findOne({
            _id: access.projectId,
            companyId: access.companyId,
          })
            .session(session)
            .lean();
          if (!project) {
            return Response.json({ error: "Project not found." }, { status: 404 });
          }

          const existing = await WorkPackage.findOne({
            _id: packageId,
            projectId: access.projectId,
          })
            .session(session)
            .lean();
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

          if (
            input.subZoneId &&
            !project.subZones.some(({ zoneId }) => zoneId === input.subZoneId)
          ) {
            return Response.json(
              { error: "Select a sub-zone belonging to this project." },
              { status: 400 },
            );
          }

          const { expectedUpdatedAt, activityWindowStart, activityWindowEnd, laborSchedule, ...fields } =
            input;
          const update = {
            $set: {
              ...fields,
              ...(laborSchedule ? { laborSchedule } : {}),
              activityWindowStart: new Date(
                `${activityWindowStart}T00:00:00.000Z`,
              ),
              activityWindowEnd: new Date(
                `${activityWindowEnd}T00:00:00.000Z`,
              ),
            },
            ...(!input.subZoneId ? { $unset: { subZoneId: 1 } } : {}),
          };

          const workPackages = await WorkPackage.find({
            projectId: access.projectId,
          })
            .session(session)
            .lean();
          const updatedPackagePlan = {
            id: packageId,
            name: input.name,
            targetHours: input.targetHours,
            primaryWorkerType:
              input.primaryWorkerType ?? existing.primaryWorkerType,
            laborSchedule:
              laborSchedule ?? existing.laborSchedule ?? [],
          };
          const packagePlans = workPackages.map((workPackage) =>
            workPackage._id.toString() === packageId
              ? updatedPackagePlan
              : {
                  id: workPackage._id.toString(),
                  name: workPackage.name,
                  targetHours: workPackage.targetHours,
                  primaryWorkerType: workPackage.primaryWorkerType,
                  laborSchedule: workPackage.laborSchedule ?? [],
                },
          );
          if (!packagePlans.some(({ id }) => id === packageId)) {
            packagePlans.push(updatedPackagePlan);
          }

          const assignedWorkerIds = project.assignedWorkerIds ?? [];
          const workers =
            assignedWorkerIds.length === 0
              ? []
              : await UserProfile.find({
                  _id: { $in: assignedWorkerIds },
                  companyId: access.companyId,
                  role: "worker",
                })
                  .session(session)
                  .lean();
          const capacityIssue = getWorkPackageLaborPlanIssues({
            workPackages: packagePlans,
            workers: workers.map((worker) => ({
              id: worker._id.toString(),
              trade: worker.trade,
              workerType: worker.workerType,
            })),
            assignedWorkerIds,
            maxDailyHoursPerWorker:
              project.maxDailyHoursPerWorker ?? 8,
          }).find((issue) => issue.code !== "package-under-scheduled");
          if (capacityIssue) {
            return Response.json(
              { error: laborPlanConflictMessage(capacityIssue) },
              { status: 409 },
            );
          }

          const updatedWorkPackage = await WorkPackage.findOneAndUpdate(
            {
              _id: packageId,
              projectId: access.projectId,
              updatedAt: new Date(expectedUpdatedAt),
            },
            update,
            { new: true, runValidators: true, session },
          )
            .session(session)
            .lean();
          if (!updatedWorkPackage) {
            return Response.json(
              {
                error:
                  "Work package changed while you were saving. Reload and try again.",
              },
              { status: 409 },
            );
          }

          await Project.updateOne(
            {
              _id: access.projectId,
              companyId: access.companyId,
            },
            { $inc: { workPackageScheduleRevision: 1 } },
            { session, timestamps: false },
          );

          return Response.json(updatedWorkPackage);
        },
      );
      if (!response) {
        throw new Error("Work package transaction returned no response.");
      }
      return response;
    } finally {
      await session.endSession();
    }
  } catch (error) {
    return priceResearchApiError(error, "Unable to save the work package.");
  }
}
