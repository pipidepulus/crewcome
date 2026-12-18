import { clerkClient } from "@clerk/nextjs/server";

export function getCrewInvitationRedirectUrl(requestUrl: string): string {
  const configuredAppUrl = process.env.APP_URL?.trim();
  const renderExternalUrl = process.env.RENDER_EXTERNAL_URL?.trim();
  const isProduction = process.env.NODE_ENV === "production";
  const publicAppUrl = configuredAppUrl || renderExternalUrl;

  if (!publicAppUrl && isProduction) {
    throw new Error(
      "APP_URL or RENDER_EXTERNAL_URL is required to send crew invitations in production.",
    );
  }

  const appUrl = new URL(publicAppUrl || requestUrl);
  if (isProduction && appUrl.protocol !== "https:") {
    throw new Error("APP_URL must use HTTPS in production.");
  }

  return new URL("/sign-up", appUrl).toString();
}

export async function sendCrewInvitation(
  emailAddress: string,
  options: { ignoreExisting?: boolean; redirectUrl: string },
): Promise<void> {
  const client = await clerkClient();
  await client.invitations.createInvitation({
    emailAddress,
    notify: true,
    redirectUrl: options.redirectUrl,
    ...(options.ignoreExisting ? { ignoreExisting: true } : {}),
  });
}

export function logCrewInvitationFailure(
  profileId: string,
  cause: unknown,
): void {
  console.error("Crew invitation email could not be sent.", {
    profileId,
    errorName: cause instanceof Error ? cause.name : "UnknownError",
  });
}
