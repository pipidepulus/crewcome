import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => navigation,
}));

import { WorkPackageManager } from "../src/components/admin/work-package-manager";

describe("project work package manager", () => {
  it("shows package units and an editor for new project work", () => {
    const markup = renderToStaticMarkup(
      <WorkPackageManager
        projectId="project_1"
        workPackages={[
          {
            id: "package_1",
            name: "Foundation",
            unit: "CY",
            plannedQuantity: 125,
            targetHours: 40,
            primaryWorkerType: "general_laborer",
            activityWindowStart: "2026-03-01T00:00:00.000Z",
            activityWindowEnd: "2026-03-31T00:00:00.000Z",
            updatedAt: "2026-03-08T12:00:00.000Z",
          },
        ]}
        subZones={[]}
      />,
    );

    expect(markup).toContain("Work packages");
    expect(markup).toContain("Foundation");
    expect(markup).toContain("125.00 CY");
    expect(markup).toContain("Create work package");
    expect(markup).toContain("Edit");
  });
});
