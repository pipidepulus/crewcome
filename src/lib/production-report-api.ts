import { ZodError } from "zod";
import { AuthorizationError } from "./auth";
import { projectAccessRepository } from "./project-access-repository";

export async function requireProjectProfileId(
  clerkUserId: string,
  companyId: string,
): Promise<string> {
  let profile;
  try {
    profile = await projectAccessRepository.findProfile(clerkUserId, companyId);
  } catch (cause) {
    throw new AuthorizationError(
      "UNAVAILABLE",
      "Unable to verify project access",
      { cause },
    );
  }

  if (
    !profile?.id ||
    profile.clerkUserId !== clerkUserId ||
    profile.companyId !== companyId
  ) {
    throw new AuthorizationError("FORBIDDEN", "Project assignment is required");
  }

  return profile.id;
}

export function productionReportApiError(
  cause: unknown,
  fallbackMessage: string,
): Response {
  if (cause instanceof AuthorizationError) {
    const status =
      cause.code === "UNAUTHENTICATED"
        ? 401
        : cause.code === "FORBIDDEN"
          ? 403
          : 503;
    return Response.json({ error: cause.message }, { status });
  }

  if (cause instanceof ZodError || cause instanceof SyntaxError) {
    return Response.json(
      {
        error: "Invalid request",
        details: cause instanceof ZodError ? cause.issues : undefined,
      },
      { status: 400 },
    );
  }

  console.error("Production report API request failed", cause);
  return Response.json({ error: fallbackMessage }, { status: 500 });
}
