import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProductionReportCard } from "../src/components/supervisor/supervisor-jobsite-workspace";

const report = {
  _id: "report-1",
  workPackageId: "package-1",
  submittedByUserId: "worker-1",
  workDate: "2026-12-13",
  completedQuantity: 4,
  unit: "CY" as const,
  gps: {
    lat: 29.7,
    lng: -95.1,
    accuracyMeters: 8,
    deviceCapturedAt: "2026-12-13T10:00:00.000Z",
    serverReceivedAt: "2026-12-13T10:00:01.000Z",
  },
  geofenceStatus: "VERIFIED_IN_ZONE" as const,
  geofenceFlags: [],
  photoId: "507f1f77bcf86cd799439011",
  supervisorValidation: { status: "pending" as const },
  createdAt: "2026-12-13T10:00:01.000Z",
};

describe("supervisor production report photos", () => {
  it("renders a GridFS photo from the assigned project's scoped endpoint", () => {
    const photoEndpoint =
      "/api/v1/projects/project-1/production-reports/photos/507f1f77bcf86cd799439011";
    const markup = renderToStaticMarkup(
      <ProductionReportCard
        onReview={async () => true}
        projectId="project-1"
        report={report}
        saving={false}
        thresholdMeters={50}
        timeZone="America/Chicago"
        workPackageName="Foundation"
      />,
    );

    expect(markup).toContain(`src="${photoEndpoint}"`);
    expect(markup).toContain(`href="${photoEndpoint}"`);
    expect(markup).not.toContain("No photo reference was submitted.");
  });

  it("preserves external photo URL references for legacy reports", () => {
    const markup = renderToStaticMarkup(
      <ProductionReportCard
        onReview={async () => true}
        projectId="project-1"
        report={{ ...report, photoId: undefined, photoUrl: "https://example.com/photo.jpg" }}
        saving={false}
        thresholdMeters={50}
        timeZone="America/Chicago"
        workPackageName="Foundation"
      />,
    );

    expect(markup).toContain('href="https://example.com/photo.jpg"');
    expect(markup).toContain("Open submitted photo");
  });
});
