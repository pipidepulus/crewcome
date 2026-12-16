import { requireCompanyRole } from "../../../../lib/auth";
import { priceResearchApiError } from "../../../../lib/price-research-api";
import connectMongo from "../../../../lib/connect-mongodb";
import { lookupJobsiteAddressWithTimeZones } from "../../../../services/jobsite-geocoding";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireCompanyRole(["admin"]);
    await connectMongo();

    const query = new URL(request.url).searchParams
      .get("q")
      ?.trim()
      .replace(/\s+/g, " ");
    if (!query) {
      return Response.json(
        { error: "Enter a jobsite address to locate." },
        { status: 400 },
      );
    }
    if (query.length > 200) {
      return Response.json(
        { error: "The jobsite address must be 200 characters or fewer." },
        { status: 400 },
      );
    }

    const result = await lookupJobsiteAddressWithTimeZones(query);
    if (!result.ok) {
      return Response.json(
        { error: result.error },
        { status: result.status },
      );
    }
    return Response.json({ locations: result.locations });
  } catch (error) {
    return priceResearchApiError(error, "Unable to locate the jobsite address.");
  }
}
