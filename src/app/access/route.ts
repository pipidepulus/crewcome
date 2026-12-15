import { AuthorizationError, requireCompanyRole } from "../../lib/auth";
import type { CompanyRole } from "../../lib/auth";

const destinations: Record<CompanyRole, string> = {
  admin: "/admin",
  supervisor: "/field",
  worker: "/field",
};

export async function GET() {
  try {
    const { role } = await requireCompanyRole(["admin", "supervisor", "worker"]);
    return new Response(null, {
      status: 307,
      headers: { Location: destinations[role], "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error;

    if (error.code === "FORBIDDEN") {
      return new Response(null, {
        status: 307,
        headers: {
          Location: "/sign-up?complete=1",
          "Cache-Control": "no-store",
        },
      });
    }

    const status = {
      UNAUTHENTICATED: 401,
      FORBIDDEN: 403,
      UNAVAILABLE: 503,
    }[error.code];
    return new Response(error.message, {
      status,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
