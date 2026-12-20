import mongoose from "mongoose";
import { z } from "zod";
import type { UpdateQuery } from "mongoose";
import { priceResearchApiError } from "../../../../../lib/price-research-api";
import { requireProjectAccess } from "../../../../../lib/project-auth";
import { projectAccessRepository } from "../../../../../lib/project-access-repository";
import connectMongo from "../../../../../lib/connect-mongodb";
import {
  Project,
  type ProjectDocument,
} from "../../../../../lib/models/project";
import { UserProfile } from "../../../../../lib/models/user-profile";
import { WorkPackage } from "../../../../../lib/models/work-package";
import {
  lockNewProjectCrewAssignments,
  ProjectCrewAssignmentConflict,
} from "../../../../../lib/project-crew-assignment";
import { getWorkPackageLaborPlanIssues } from "../../../../../lib/work-package-capacity";
import {
  isWorkerType,
  projectConfigurationSchema,
  projectSubZonesSchema,
  toWorkerRates,
} from "../../../../../lib/project-validation";
import { buildJobsiteGeocodeQuery } from "../../../../../lib/jobsite-address";
import { resolveProjectTimeZone } from "../../../../../services/jobsite-geocoding";
import { WORKER_TYPES } from "../../../../../lib/worker-types";

const updateProjectSchema = projectConfigurationSchema.extend({
  gpsAccuracyThresholdMeters: z.number().int().min(1).max(50),
  subZones: projectSubZonesSchema,
  expectedUpdatedAt: z.string().datetime(),
});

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

    const input = updateProjectSchema.parse(await request.json());
    const timeZoneResult = await resolveProjectTimeZone(
      buildJobsiteGeocodeQuery(
        input.address,
        input.usZipCode,
        input.usStateCode,
      ),
    );
    if (!timeZoneResult.ok) {
      return Response.json(
        { error: timeZoneResult.error },
        { status: timeZoneResult.status },
      );
    }
    const timeZone = timeZoneResult.timeZone;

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
            return Response.json(
              { error: "Project not found." },
              { status: 404 },
            );
          }

          if (
            project.updatedAt.getTime() !==
            new Date(input.expectedUpdatedAt).getTime()
          ) {
            return Response.json(
              {
                error:
                  "Project settings changed since they were opened. Reload and try again.",
              },
              { status: 409 },
            );
          }

          const laborRatesUsd = toWorkerRates(input.laborRatesUsd);
          for (const workerType of WORKER_TYPES) {
            if (
              project.laborRatesUsd[workerType] !== undefined &&
              laborRatesUsd[workerType] === undefined
            ) {
              return Response.json(
                {
                  error:
                    "Existing hourly rates cannot be removed. Enter a replacement rate instead.",
                },
                { status: 400 },
              );
            }
          }

          const supervisor = await UserProfile.findOne({
            _id: input.supervisorId,
            companyId: access.companyId,
            role: "supervisor",
            $or: [
              { isActive: { $ne: false } },
              { _id: project.supervisorId },
            ],
          })
            .session(session)
            .lean();
          if (!supervisor) {
            return Response.json(
              { error: "Select a supervisor from your company." },
              { status: 400 },
            );
          }

          const workers =
            input.assignedWorkerIds.length === 0
              ? []
              : await UserProfile.find({
                  _id: { $in: input.assignedWorkerIds },
                  companyId: access.companyId,
                  role: "worker",
                  $or: [
                    { isActive: { $ne: false } },
                    { _id: { $in: project.assignedWorkerIds } },
                  ],
                })
                  .session(session)
                  .lean();
          if (workers.length !== input.assignedWorkerIds.length) {
            return Response.json(
              { error: "Every assigned worker must belong to your company." },
              { status: 400 },
            );
          }

          const supervisorId = supervisor._id.toString();
          const workerIds = workers.map(({ _id }) => _id.toString());
          const existingWorkerIds = new Set(project.assignedWorkerIds);
          await lockNewProjectCrewAssignments({
            companyId: access.companyId,
            supervisorId:
              project.supervisorId === supervisorId ? undefined : supervisorId,
            workerIds: workerIds.filter((workerId) => !existingWorkerIds.has(workerId)),
            session,
          });

          const currentDailyLimit = project.maxDailyHoursPerWorker ?? 8;
          const workerAssignmentsChanged =
            workerIds.length !== project.assignedWorkerIds.length ||
            workerIds.some((workerId) => !existingWorkerIds.has(workerId));
          if (
            workerAssignmentsChanged ||
            input.maxDailyHoursPerWorker !== currentDailyLimit
          ) {
            const workPackages = await WorkPackage.find({
              projectId: access.projectId,
            })
              .session(session)
              .lean();
            const capacityIssue = getWorkPackageLaborPlanIssues({
              workPackages: workPackages.map((workPackage) => ({
                id: workPackage._id.toString(),
                name: workPackage.name,
                targetHours: workPackage.targetHours,
                primaryWorkerType: workPackage.primaryWorkerType,
                laborSchedule: workPackage.laborSchedule ?? [],
              })),
              workers: workers.map((worker) => ({
                id: worker._id.toString(),
                trade: worker.trade,
                workerType: worker.workerType,
              })),
              assignedWorkerIds: workerIds,
              maxDailyHoursPerWorker: input.maxDailyHoursPerWorker,
            }).find((issue) => issue.code !== "package-under-scheduled");
            if (capacityIssue) {
              return Response.json(
                {
                  error:
                    "Existing work-package schedules conflict with the new crew or daily capacity. Adjust the schedules before saving project settings.",
                },
                { status: 409 },
              );
            }
          }

          const now = new Date();
          const changedLaborRates: Array<{
            workerType: keyof typeof laborRatesUsd;
            rateUsd: number;
            effectiveAt: Date;
            confirmedByAdminId: string;
          }> = [];
          for (const [workerType, rateUsd] of Object.entries(laborRatesUsd)) {
            if (!isWorkerType(workerType) || rateUsd === undefined) {
              throw new Error("Invalid labor rate configuration.");
            }
            if (project.laborRatesUsd[workerType] === rateUsd) continue;
            changedLaborRates.push({
              workerType,
              rateUsd,
              effectiveAt: now,
              confirmedByAdminId: access.userId,
            });
          }

          const update: UpdateQuery<ProjectDocument> = {
            $set: {
              name: input.name,
              code: input.code,
              address: input.address,
              usZipCode: input.usZipCode,
              usStateCode: input.usStateCode,
              timeZone,
              supervisorId,
              assignedWorkerIds: workerIds,
              geofence: input.geofence,
              gpsAccuracyThresholdMeters: input.gpsAccuracyThresholdMeters,
              maxDailyHoursPerWorker: input.maxDailyHoursPerWorker,
              subZones: input.subZones,
              laborRatesUsd,
            },
          };

          if (project.timeZone !== timeZone) {
            update.$push = {
              ...update.$push,
              timeZoneHistory: {
                timeZone,
                effectiveAt: now,
                confirmedByAdminId: access.userId,
              },
            };
          }
          if (changedLaborRates.length > 0) {
            update.$push = {
              ...update.$push,
              laborRateHistory: { $each: changedLaborRates },
            };
          }

          const updatedProject = await Project.findOneAndUpdate(
            {
              _id: access.projectId,
              companyId: access.companyId,
              updatedAt: project.updatedAt,
            },
            update,
            { new: true, runValidators: true, session },
          )
            .lean();
          if (!updatedProject) {
            return Response.json(
              {
                error:
                  "Project settings changed while you were saving. Reload and try again.",
              },
              { status: 409 },
            );
          }

          return Response.json(updatedProject);
        },
      );
      if (!response) {
        throw new Error("Project settings transaction returned no response.");
      }
      return response;
    } finally {
      await session.endSession();
    }
  } catch (error) {
    if (error instanceof ProjectCrewAssignmentConflict) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return priceResearchApiError(error, "Unable to save project settings.");
  }
}
