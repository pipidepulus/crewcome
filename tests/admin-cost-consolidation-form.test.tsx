import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => navigation,
}));

import { DailyCostConsolidationForm } from "../src/components/admin/daily-cost-consolidation-form";

describe("daily cost consolidation form", () => {
  it("shows rate-derived cost and an audited allocation editor", () => {
    const markup = renderToStaticMarkup(
      <DailyCostConsolidationForm
        projectId="project_1"
        recordId="attendance_1"
        workDate="2026-03-07"
        workerLabel="Worker"
        expectedUpdatedAt="2026-03-08T12:00:00.000Z"
        approvedHours={3_600_000}
        shiftCost={{ status: "available", totalCostUsd: 24 }}
        allocations={[
          {
            workPackageId: "package_1",
            durationMs: 2_700_000,
          },
        ]}
        unallocatedHours={900_000}
        workPackages={[{ id: "package_1", name: "Foundation" }]}
        currentConsolidation={{
          status: "needs_review",
          packageCosts: [{ workPackageId: "package_1", costUsd: 18 }],
          unallocatedCostUsd: 6,
        }}
      />,
    );

    expect(markup).toContain("Daily labor cost");
    expect(markup).toContain("$24.00");
    expect(markup).toContain("Foundation");
    expect(markup).toContain("Reason for this confirmation");
    expect(markup).toContain("Confirm cost allocation");
  });

  it("does not offer confirmation when legacy shift-rate attribution is missing", () => {
    const markup = renderToStaticMarkup(
      <DailyCostConsolidationForm
        projectId="project_1"
        recordId="attendance_1"
        workDate="2026-03-07"
        workerLabel="Worker"
        expectedUpdatedAt="2026-03-08T12:00:00.000Z"
        approvedHours={3_600_000}
        shiftCost={{
          status: "unavailable",
          reason: "missing_shift_attribution",
          uncostedApprovedHoursMs: 3_600_000,
        }}
        allocations={[]}
        unallocatedHours={3_600_000}
        workPackages={[]}
      />,
    );

    expect(markup).toContain("Historical shift rates unavailable");
    expect(markup).not.toContain("Confirm cost allocation");
  });
});
