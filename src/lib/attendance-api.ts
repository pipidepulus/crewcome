import { ZodError } from "zod";
import { AuthorizationError } from "./auth";

export function attendanceApiError(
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

  console.error("Attendance API request failed", cause);
  return Response.json({ error: fallbackMessage }, { status: 500 });
}
