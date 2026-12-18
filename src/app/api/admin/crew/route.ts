import { z } from "zod";
import { requireCompanyRole } from "../../../../lib/auth";
import connectMongo from "../../../../lib/connect-mongodb";
import { priceResearchApiError } from "../../../../lib/price-research-api";
import { UserProfile } from "../../../../lib/models/user-profile";
import { serializeCrewProfile } from "../../../../lib/crew-profile";
import {
  getCrewInvitationRedirectUrl,
  logCrewInvitationFailure,
  sendCrewInvitation,
} from "../../../../lib/crew-invitations";
import { WORKER_TYPES } from "../../../../lib/worker-types";

const createCrewProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
    role: z.enum(["supervisor", "worker"]),
    trade: z.enum(WORKER_TYPES).optional(),
  })
  .strict()
  .superRefine((profile, context) => {
    if (profile.role === "worker" && !profile.trade) {
      context.addIssue({
        code: "custom",
        message: "Select a trade for worker profiles.",
        path: ["trade"],
      });
    }
    if (profile.role === "supervisor" && profile.trade) {
      context.addIssue({
        code: "custom",
        message: "Supervisor profiles do not have a trade.",
        path: ["trade"],
      });
    }
  });

function isDuplicateEmailError(cause: unknown): boolean {
  return (
    typeof cause === "object" &&
    cause !== null &&
    "code" in cause &&
    cause.code === 11000
  );
}

export async function GET(): Promise<Response> {
  try {
    const principal = await requireCompanyRole(["admin"]);
    await connectMongo();

    const profiles = await UserProfile.find({
      companyId: principal.companyId,
    })
      .select("_id name email role isActive clerkUserId trade workerType")
      .sort({ role: 1, name: 1 })
      .lean();

    return Response.json(profiles.map(serializeCrewProfile));
  } catch (cause) {
    return priceResearchApiError(cause, "Unable to load company crew.");
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const principal = await requireCompanyRole(["admin"]);
    await connectMongo();

    const input = createCrewProfileSchema.parse(await request.json());
    const profile = await UserProfile.create({
      companyId: principal.companyId,
      name: input.name,
      email: input.email,
      role: input.role,
      ...(input.role === "worker" && input.trade
        ? { trade: input.trade, workerType: input.trade }
        : {}),
      isActive: true,
    });

    try {
      await sendCrewInvitation(input.email, {
        redirectUrl: getCrewInvitationRedirectUrl(request.url),
      });
    } catch (cause) {
      const profileId = profile._id.toString();
      logCrewInvitationFailure(profileId, cause);
      return Response.json(
        {
          ...serializeCrewProfile(profile),
          error:
            "Crew profile was created, but the invitation email could not be sent. Retry from the crew list.",
        },
        { status: 502 },
      );
    }

    return Response.json(
      { ...serializeCrewProfile(profile), invitationSent: true },
      { status: 201 },
    );
  } catch (cause) {
    if (isDuplicateEmailError(cause)) {
      return Response.json(
        { error: "A crew profile with this email already exists in the company." },
        { status: 409 },
      );
    }
    return priceResearchApiError(cause, "Unable to create the crew profile.");
  }
}
