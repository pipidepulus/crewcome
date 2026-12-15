import { randomUUID } from "node:crypto";
import { requireCompanyRole } from "../../../../lib/auth";
import connectMongo from "../../../../lib/connect-mongodb";
import { priceResearchApiError } from "../../../../lib/price-research-api";
import { Project } from "../../../../lib/models/project";
import { UserProfile } from "../../../../lib/models/user-profile";
import {
  isWorkerType,
  projectConfigurationSchema,
  toWorkerRates,
} from "../../../../lib/project-validation";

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
    const supervisor = await UserProfile.findOne({
      _id: input.supervisorId,
      companyId: principal.companyId,
      role: "supervisor",
      isActive: { $ne: false },
    }).lean();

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
          }).lean();

    if (workers.length !== input.assignedWorkerIds.length) {
      return Response.json(
        { error: "Every assigned worker must belong to your company." },
        { status: 400 },
      );
    }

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

    const project = await Project.create({
      ...input,
      _id: randomUUID(),
      companyId: principal.companyId,
      status: "planning",
      isDemoSeed: false,
      supervisorId: supervisor._id.toString(),
      assignedWorkerIds: workers.map(({ _id }) => _id.toString()),
      laborRatesUsd,
      timeZoneHistory: [
        {
          timeZone: input.timeZone,
          effectiveAt: now,
          confirmedByAdminId: principal.userId,
        },
      ],
      laborRateHistory,
      createdByAdminId: principal.userId,
    });

    return Response.json(project, { status: 201 });
  } catch (error) {
    return priceResearchApiError(error, "Unable to create the project.");
  }
}
