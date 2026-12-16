import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  getFieldReportDraft,
  updateFieldReportDraft,
} from "../src/lib/field-report-drafts";

vi.mock("../src/components/auth/session-controls", () => ({
  SessionControls: () => null,
}));

import { FieldWorkspace } from "../src/components/field/field-workspace";

describe("Field project isolation", () => {
  it("keeps notes and photos isolated to the project where they were entered", () => {
    const photoFile = new File(["jobsite photo"], "project-a.jpg", {
      type: "image/jpeg",
    });
    const projectADrafts = updateFieldReportDraft({}, "project-a", {
      notes: "Project A notes",
      photoFile,
    });

    expect(getFieldReportDraft(projectADrafts, "project-b")).toEqual({
      notes: "",
      photoFile: null,
    });
    expect(getFieldReportDraft(projectADrafts, "project-a")).toEqual({
      notes: "Project A notes",
      photoFile,
    });
  });

  it("initially selects a work package belonging to the active project", () => {
    const markup = renderToStaticMarkup(createElement(FieldWorkspace, {
      identity: { name: "Worker", email: "worker@example.test", role: "Worker" },
      projects: [{
        id: "project-a",
        name: "Project A",
        code: "A",
        timeZone: "America/Chicago",
        geofence: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
        gpsAccuracyThresholdMeters: 50,
      }],
      packages: [
        { id: "other", projectId: "project-b", name: "Other", unit: "CY" },
        { id: "package-a", projectId: "project-a", name: "Foundation", unit: "SF" },
      ],
    }));

    expect(markup).toContain('value="package-a" selected=""');
    expect(markup).toContain("(SF)");
    expect(markup).not.toContain("Other");
  });
});
