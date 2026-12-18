import { z } from "zod";
import { requireCompanyRole } from "../../../../../../lib/auth";
import connectMongo from "../../../../../../lib/connect-mongodb";
import {
  getCrewInvitationRedirectUrl,
  logCrewInvitationFailure,
  sendCrewInvitation,
} from "../../../../../../lib/crew-invitations";
import { UserProfile } from "../../../../../../lib/models/user-profile";
import { priceResearchApiError } from "../../../../../../lib/price-research-api";

const emailSchema = z.string().email();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const principal = await requireCompanyRole(["admin"]);
    await connectMongo();

    const { id } = await context.params;
    if (!/^[\da-f]{24}$/i.test(id)) {
      return Response.json(
        { error: "Crew profile not found in this company." },
        { status: 404 },
      );
    }

    const profile = await UserProfile.findOne({
      _id: id,
      companyId: principal.companyId,
    })
      .select("_id email role isActive clerkUserId")
      .lean();

    if (
      !profile ||
      (profile.role !== "supervisor" && profile.role !== "worker")
    ) {
      return Response.json(
        { error: "Crew profile not found in this company." },
        { status: 404 },
      );
    }
    if (profile.isActive === false) {
      return Response.json(
        { error: "Reactivate this crew profile before sending an invitation." },
        { status: 409 },
      );
    }
    if (profile.clerkUserId) {
      return Response.json(
        { error: "This crew profile already has an account." },
        { status: 409 },
      );
    }

    const email = emailSchema.safeParse(
      typeof profile.email === "string"
        ? profile.email.trim().toLowerCase()
        : "",
    );
    if (!email.success) {
      return Response.json(
        { error: "This crew profile does not have a usable email address." },
        { status: 409 },
      );
    }

    try {
      await sendCrewInvitation(email.data, {
        ignoreExisting: true,
        redirectUrl: getCrewInvitationRedirectUrl(request.url),
      });
    } catch (cause) {
      logCrewInvitationFailure(profile._id.toString(), cause);
      return Response.json(
        {
          error:
            "The invitation email could not be sent. The profile remains pending; try again.",
        },
        { status: 502 },
      );
    }

    return Response.json({ message: "Invitation email sent." });
  } catch (cause) {
    return priceResearchApiError(
      cause,
      "Unable to send the crew invitation.",
    );
  }
}
