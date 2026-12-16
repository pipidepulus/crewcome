import { timingSafeEqual } from "node:crypto";
import connectMongo from "../../../../lib/connect-mongodb";
import { cleanupOrphanProductionReportPhotos } from "../../../../lib/production-report-photo-cleanup";

export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("Production photo cleanup is not configured: CRON_SECRET is missing.");
    return Response.json({ error: "Cleanup is not configured." }, { status: 503 });
  }

  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    await connectMongo();
    const result = await cleanupOrphanProductionReportPhotos();
    if (result.blockedByExternalPhotoUrls) {
      console.warn("Production photo cleanup paused: reports contain external photo URLs.");
    }
    return Response.json(result);
  } catch (error) {
    console.error(
      "Production photo cleanup failed.",
      error instanceof Error ? error.name : typeof error,
    );
    return Response.json({ error: "Production photo cleanup failed." }, { status: 500 });
  }
}
