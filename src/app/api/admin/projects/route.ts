import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { requireCompanyRole } from "../../../../lib/auth";
import connectMongo from "../../../../lib/connect-mongodb";
import { priceResearchApiError } from "../../../../lib/price-research-api";
import { Project } from "../../../../lib/models/project";
import { UserProfile } from "../../../../lib/models/user-profile";
import {
  lockNewProjectCrewAssignments,
  ProjectCrewAssignmentConflict,
} from "../../../../lib/project-crew-assignment";
import {
  isWorkerType,
  projectConfigurationSchema,
  toWorkerRates,
} from "../../../../lib/project-validation";
import { buildJobsiteGeocodeQuery } from "../../../../lib/jobsite-address";
import { resolveProjectTimeZone } from "../../../../services/jobsite-geocoding";

export async function GET(): Promise<Response> {
  try {
    const principal = await requireCompanyRole(["admin"]);
    await connectMongo();

    const projects = await Project.find({ companyId: principal.companyId })
      .sort({ updatedAt: -1 })
      .lean();

    return Response.json(projects);
  } catch (error) {
    return priceResearchApiError(error, "Unable to load company projects.");
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const principal = await requireCompanyRole(["admin"]);
    await connectMongo();

    const input = projectConfigurationSchema.parse(await request.json());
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
          const supervisor = await UserProfile.findOne({
            _id: input.supervisorId,
            companyId: principal.companyId,
            role: "supervisor",
            isActive: { $ne: false },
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
                  companyId: principal.companyId,
                  role: "worker",
                  isActive: { $ne: false },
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
          await lockNewProjectCrewAssignments({
            companyId: principal.companyId,
            supervisorId,
            workerIds,
            session,
          });

          const now = new Date();
          const laborRatesUsd = toWorkerRates(input.laborRatesUsd);
          const laborRateHistory = Object.entries(laborRatesUsd).map(
            ([workerType, rateUsd]) => {
              if (!isWorkerType(workerType) || rateUsd === undefined) {
                throw new Error("Invalid labor rate configuration.");
              }

              return {
                workerType,
                rateUsd,
                effectiveAt: now,
                confirmedByAdminId: principal.userId,
              };
            },
          );

          const [project] = await Project.create(
            [
              {
                ...input,
                _id: randomUUID(),
                companyId: principal.companyId,
                status: "planning",
                isDemoSeed: false,
                supervisorId,
                assignedWorkerIds: workerIds,
                laborRatesUsd,
                timeZoneHistory: [
                  {
                    timeZone,
                    effectiveAt: now,
                    confirmedByAdminId: principal.userId,
                  },
                ],
                timeZone,
                laborRateHistory,
                createdByAdminId: principal.userId,
              },
            ],
            { session },
          );

          if (!project) {
            throw new Error("Project creation transaction returned no document.");
          }
          return Response.json(project, { status: 201 });
        },
      );
      if (!response) {
        throw new Error("Project creation transaction returned no response.");
      }
      return response;
    } finally {
      await session.endSession();
    }
  } catch (error) {
    if (error instanceof ProjectCrewAssignmentConflict) {
      return Response.json({ error: error.message }, { status: 409 });
    }
    return priceResearchApiError(error, "Unable to create the project.");
  }
}
