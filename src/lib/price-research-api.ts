import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthorizationError } from "./auth";

export function priceResearchApiError(
  cause: unknown,
  fallbackMessage: string,
): NextResponse {
  if (cause instanceof AuthorizationError) {
    const status =
      cause.code === "UNAUTHENTICATED"
        ? 401
        : cause.code === "FORBIDDEN"
          ? 403
          : 503;
    return NextResponse.json({ error: cause.message }, { status });
  }
  if (cause instanceof ZodError || cause instanceof SyntaxError) {
    return NextResponse.json(
      { error: "Invalid request", details: cause instanceof ZodError ? cause.issues : undefined },
      { status: 400 },
    );
  }

  console.error("Price research API request failed", cause);
  return NextResponse.json({ error: fallbackMessage }, { status: 500 });
}
