import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import ManualPage from "../src/app/manual/page";

describe("public user manual", () => {
  it("renders without a signed-in user or MongoDB profile", async () => {
    const markup = renderToStaticMarkup(await ManualPage());

    expect(markup).toContain("Crewcome field guide");
    expect(markup).toContain("This public manual is available without signing in");
    expect(markup).toContain('aria-label="Manual guides"');
    expect(markup).toContain('id="manual-tab-warehouse-demo"');
    expect(markup).toContain('aria-selected="true"');
    expect(markup.match(/role="tab"/g)).toHaveLength(5);
    expect(markup).toContain("Office Admin Guide");
    expect(markup).toContain("Jobsite Supervisor Guide");
    expect(markup).toContain("Field Worker Guide");
    expect(markup).toContain("Warehouse Demo Walkthrough");
    expect(markup).toContain("GPS &amp; Troubleshooting FAQ");
  });

  it("provides a direct link back to the public home page", async () => {
    const markup = renderToStaticMarkup(await ManualPage());

    expect(markup).toContain('href="/">← Back to home</a>');
  });

  it("explains role boundaries, GPS handling, offline limits, and demo status", async () => {
    const markup = renderToStaticMarkup(await ManualPage());

    expect(markup).not.toContain("Planned:");
    expect(markup).not.toContain("not available yet");
    expect(markup).toContain(
      "Worker production reports are reviewed in the Supervisor workspace",
    );
    expect(markup).toContain(
      "Actual production quantities are not available in Admin reports yet",
    );
    expect(markup).toContain("cannot approve or allocate their own hours");
    expect(markup).toContain("Approved hours = allocated hours + unallocated hours");
    expect(markup).toContain("Supervisor attendance punches are not available");
    expect(markup).toContain("Location is captured only when a punch or report is submitted");
    expect(markup).toContain("both flags are retained");
    expect(markup).toContain("Low-accuracy or outside-perimeter submissions are flagged, not blocked");
    expect(markup).toContain("Browser storage can evict pending submissions");
    expect(markup).toContain("40,000 SF");
    expect(markup).toContain("synthetic");
    expect(markup).toContain("does not place orders or manage inventory");
  });

  it("provides actionable instructions for each role and common failures", async () => {
    const markup = renderToStaticMarkup(await ManualPage());

    expect(markup).toContain("same verified email");
    expect(markup).toContain("Locate on map");
    expect(markup).toContain("CSV or JSON");
    expect(markup).toContain("Verify the price on the linked source");
    expect(markup).toContain("select the work date");
    expect(markup).toContain("enter a reason");
    expect(markup).toContain("Clock In");
    expect(markup).toContain("Quick-Fill requires an internet connection");
    expect(markup).toContain("do not clear browser data");
  });
});
