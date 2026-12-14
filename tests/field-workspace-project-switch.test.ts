import { describe, expect, it } from "vitest";
import {
  getFieldReportDraft,
  updateFieldReportDraft,
} from "../src/lib/field-report-drafts";

describe("Field report drafts", () => {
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
});
