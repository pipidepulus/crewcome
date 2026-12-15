import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/components/admin/project-site-map", () => ({
  ProjectSiteMap: () => <div role="region" aria-label="Project site map" />,
}));
vi.mock("@clerk/nextjs", () => ({
  useClerk: () => ({ signOut: vi.fn() }),
}));

import { SupervisorJobsiteWorkspace } from "../src/components/supervisor/supervisor-jobsite-workspace";

describe("supervisor jobsite workspace", () => {
  it("renders the four scoped work tabs and reconciliation bar", () => {
    const markup = renderToStaticMarkup(
      <SupervisorJobsiteWorkspace
        identity={{
          name: "Sam Supervisor",
          email: "sam@example.com",
          role: "Supervisor",
        }}
        project={{
          id: "project-1",
          name: "Warehouse",
          code: "WH-01",
          status: "active",
          timeZone: "America/Chicago",
          geofence: {
            type: "Polygon",
            coordinates: [
              [
                [-87.63, 41.88],
                [-87.62, 41.88],
                [-87.62, 41.89],
                [-87.63, 41.88],
              ],
            ],
          },
          gpsAccuracyThresholdMeters: 50,
          subZones: [
            {
              zoneId: "zone-1",
              name: "North pad",
              geometry: {
                type: "Polygon",
                coordinates: [
                  [
                    [-87.63, 41.88],
                    [-87.62, 41.88],
                    [-87.62, 41.89],
                    [-87.63, 41.88],
                  ],
                ],
              },
            },
          ],
        }}
        workPackages={[
          { id: "package-1", name: "Foundation", unit: "CY" },
        ]}
      />,
    );

    expect(markup).toContain("Warehouse");
    expect(markup).toContain("Sam Supervisor");
    expect(markup).toContain("sam@example.com");
    expect(markup).toContain("Log out");
    const headerClass = markup.match(/<header class="([^"]*)"/)?.[1] ?? "";
    expect(headerClass.split(/\s+/)).toEqual(
      expect.arrayContaining(["sticky", "top-0"]),
    );
    expect(markup).toContain('role="tablist"');
    expect(markup.match(/role="tab"/g)).toHaveLength(4);
    expect(markup).toContain("Hours Allocation");
    expect(markup).toContain("Daily labor reconciliation");
    expect(markup).toContain("supervisor hours excluded");
    expect(markup).toContain("Project site map");
  });
});
