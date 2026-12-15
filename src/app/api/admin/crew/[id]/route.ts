import mongoose from "mongoose";
import { z } from "zod";
import { requireCompanyRole } from "../../../../../lib/auth";
import connectMongo from "../../../../../lib/connect-mongodb";
import { Project } from "../../../../../lib/models/project";
import { UserProfile } from "../../../../../lib/models/user-profile";
import { priceResearchApiError } from "../../../../../lib/price-research-api";
import { serializeCrewProfile } from "../../../../../lib/crew-profile";
import { isWorkerType } from "../../../../../lib/project-validation";
import { WORKER_TYPES } from "../../../../../lib/worker-types";

const updateCrewProfileSchema = z
  .object({
    role: z.enum(["supervisor", "worker"]).optional(),
    trade: z.enum(WORKER_TYPES).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine(
    (profile) =>
      profile.role !== undefined ||
      profile.trade !== undefined ||
      profile.isActive !== undefined,
    { message: "At least one crew profile field must be provided." },
  );

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const principal = await requireCompanyRole(["admin"]);
    await connectMongo();

    const { id } = await context.params;
    const input = updateCrewProfileSchema.parse(await request.json());
    const session = await mongoose.startSession();
    try {
      const response = await session.withTransaction(
        async (): Promise<Response> => {
          const existing = await UserProfile.findOne({
            _id: id,
            companyId: principal.companyId,
            role: { $in: ["supervisor", "worker"] },
          })
            .session(session)
            .select("_id role trade workerType")
            .lean();

          if (!existing) {
            return Response.json(
              { error: "Crew profile not found in this company." },
              { status: 404 },
            );
          }

          if (existing.role !== "supervisor" && existing.role !== "worker") {
            return Response.json(
              { error: "Crew profile not found in this company." },
              { status: 404 },
            );
          }

          const role = input.role ?? existing.role;
          const existingTrade =
            typeof existing.trade === "string" && isWorkerType(existing.trade)
              ? existing.trade
              : typeof existing.workerType === "string" &&
                  isWorkerType(existing.workerType)
                ? existing.workerType
                : undefined;
          const trade = input.trade ?? existingTrade;

          if (role === "worker" && !trade) {
            return Response.json(
              { error: "Select a trade before assigning the worker role." },
              { status: 400 },
            );
          }
          if (role === "supervisor" && input.trade) {
            return Response.json(
              { error: "Supervisor profiles do not have a trade." },
              { status: 400 },
            );
          }

          if (role !== existing.role || input.isActive === false) {
            const assignedProject = await Project.exists({
              companyId: principal.companyId,
              $or: [{ supervisorId: id }, { assignedWorkerIds: id }],
            }).session(session);
            if (assignedProject) {
              return Response.json(
                {
                  error:
                    "Reassign this crew member from all projects before changing their role or deactivating them.",
                },
                { status: 409 },
              );
            }
          }

          const update = {
            $set: {
              role,
              ...(input.isActive === undefined
                ? {}
                : { isActive: input.isActive }),
              ...(role === "worker" && trade
                ? { trade, workerType: trade }
                : {}),
            },
            ...(role === "supervisor"
              ? { $unset: { trade: "", workerType: "" } }
              : {}),
          };
          const updated = await UserProfile.findOneAndUpdate(
            {
              _id: id,
              companyId: principal.companyId,
              role: { $in: ["supervisor", "worker"] },
            },
            update,
            { new: true, runValidators: true, session },
          )
            .lean();

          if (!updated) {
            return Response.json(
              { error: "Crew profile not found in this company." },
              { status: 404 },
            );
          }

          return Response.json(serializeCrewProfile(updated));
        },
      );
      if (!response) {
        throw new Error("Crew profile transaction returned no response.");
      }
      return response;
    } finally {
      await session.endSession();
    }
  } catch (cause) {
    return priceResearchApiError(cause, "Unable to update the crew profile.");
  }
}
