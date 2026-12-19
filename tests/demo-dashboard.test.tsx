import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { syntheticDemo } from "../src/lib/synthetic-demo";

vi.mock("../src/components/map-demo", () => ({
  MapDemo: () => null,
}));

import DemoPage from "../src/app/demo/page";

function getSectionMarkup(markup: string, labelledBy: string): string {
  const start = markup.indexOf(`<section aria-labelledby="${labelledBy}"`);
  if (start === -1) {
    throw new Error(`Missing section labelled by ${labelledBy}`);
  }

  const end = markup.indexOf("</section>", start);
  if (end === -1) {
    throw new Error(`Unclosed section labelled by ${labelledBy}`);
  }

  return markup.slice(start, end);
}

describe("synthetic demo executive dashboard", () => {
  it("provides home and sign-up navigation and clearly identifies fixture data", () => {
    const markup = renderToStaticMarkup(DemoPage());

    expect(markup).toContain('href="/"');
    expect(markup).toContain("Back to home");
    expect(markup).toContain("Synthetic Demo");
    expect(markup).toContain('href="/sign-up"');
    expect(markup).toContain("Get started");
    expect(markup).toContain("All figures are synthetic fixture data.");
    expect(markup).not.toContain("not connected to MongoDB");
  });

  it("aligns KPI values when labels wrap onto multiple lines", () => {
    const markup = renderToStaticMarkup(DemoPage());

    expect(
      markup.match(
        /<h2 class="min-h-10 text-sm font-medium leading-5 text-slate-600">/g,
      ),
    ).toHaveLength(5);
  });

  it("shows package-count progress and keeps all eight production units distinct", () => {
    const markup = renderToStaticMarkup(DemoPage());

    expect(markup).toContain("Overall project progress");
    expect(markup).toContain("100%");
    expect(markup).toContain("8 of 8 work packages completed");
    expect(markup).toContain("Work-package status");
    expect(markup).toContain("8 completed");
    expect(markup).toContain("Hours worked today");
    expect(markup).toContain("110");
    expect(markup).toContain("GPS check-ins");
    expect(markup).toContain("0 verified");
    expect(markup).toContain("1 flagged");

    for (const workPackage of syntheticDemo.workPackages) {
      expect(markup).toContain(workPackage.name);
      expect(markup).toContain(`${workPackage.plannedQuantity.toLocaleString("en-US")} / ${workPackage.plannedQuantity.toLocaleString("en-US")} ${workPackage.unit}`);
    }
  });

  it("renders estimated package and daily labor costs with totals", () => {
    const markup = renderToStaticMarkup(DemoPage());

    expect(markup).toContain("Cost to date (Labor + Materials USD)");
    expect(markup).toContain("Labor (hrs / USD)");
    expect(markup).toContain("Materials spent");
    expect(markup).toContain("Total (USD)");
    expect(markup).toContain("Total today");
    expect(markup).toContain("synthetic estimates in USD");
    expect(markup).toContain("$314,104");
    expect(markup).toContain("$1,866,000");
    expect(markup).toContain("$2,180,104");
    expect(markup).toContain("$3,476");
  });

  it("centers material amounts at the same height as each row total", () => {
    const section = getSectionMarkup(
      renderToStaticMarkup(DemoPage()),
      "work-package-progress-heading",
    );
    const materialCells = section.match(
      /<td class="relative px-3 py-2\.5">/g,
    );
    const centeredAmounts = section.match(
      /class="mt-1 whitespace-nowrap text-xs font-semibold tabular-nums text-slate-700 lg:absolute lg:right-3 lg:top-1\/2 lg:mt-0 lg:w-20 lg:-translate-y-1\/2"/g,
    );
    const centeredTotals = section.match(
      /<td class="whitespace-nowrap px-3 py-2\.5 align-middle text-right font-semibold tabular-nums">/g,
    );

    expect(materialCells).toHaveLength(syntheticDemo.workPackages.length);
    expect(centeredAmounts).toHaveLength(syntheticDemo.workPackages.length);
    expect(centeredTotals).toHaveLength(syntheticDemo.workPackages.length);
  });

  it("right-aligns complete currency amounts in the Materials spent column", () => {
    const section = getSectionMarkup(
      renderToStaticMarkup(DemoPage()),
      "work-package-progress-heading",
    );
    const alignedAmounts = section.match(
      /class="ml-auto block w-20 whitespace-nowrap text-right"/g,
    );

    expect(alignedAmounts).toHaveLength(syntheticDemo.workPackages.length + 1);
    expect(section).toContain(
      '<span class="ml-auto block w-20 whitespace-nowrap text-right">$216,000</span>',
    );
  });

  it("shows the latest fixture day's individual shifts and GPS review states", () => {
    const markup = renderToStaticMarkup(DemoPage());
    const latestCrewIds = [
      "SUP01",
      "GL01",
      "GL02",
      "EL01",
      "EL02",
      "EL03",
      "EL04",
      "EL05",
      "EL06",
      "EL07",
      "EL08",
      "EL09",
    ];

    expect(markup).toContain("Today&#x27;s attendance &amp; hours worked");
    expect(markup).toContain("November 19, 2026");
    expect(markup).toContain("Shift");
    expect(markup).toContain("7:00 AM – 5:00 PM");
    expect(markup).toContain("Work-package");

    for (const personId of latestCrewIds) {
      const person = syntheticDemo.roster.find(({ id }) => id === personId);
      if (!person) throw new Error(`Missing synthetic demo person: ${personId}`);
      expect(markup).toContain(person.displayName);
    }

    expect(markup).toContain("Verified in zone");
    expect(markup).toContain("Low GPS accuracy");
    expect(markup).toContain("Outside perimeter");
    expect(markup).not.toContain("Active on site");
  });

  it("uses a wider responsive container for the dashboard", () => {
    const markup = renderToStaticMarkup(DemoPage());

    expect(markup).toContain(
      'class="mx-auto w-full max-w-6xl space-y-8 px-4 sm:px-6 lg:px-8"',
    );
  });

  it("fits work-package progress columns without desktop overflow", () => {
    const markup = renderToStaticMarkup(DemoPage());
    const section = getSectionMarkup(
      markup,
      "work-package-progress-heading",
    );

    expect(section).toContain("overflow-x-auto md:overflow-visible");
    expect(section).toContain('class="w-full table-fixed text-left text-sm"');
    expect(section).not.toContain("min-w-");
    expect(section).toContain("px-3 py-2.5");
    expect(section).toContain("tabular-nums");
    expect(section).toContain("break-words");
    expect(section).toContain("whitespace-nowrap");
    expect(section).toContain("text-right");
  });

  it("fits attendance columns and combines check-in and check-out as a shift", () => {
    const markup = renderToStaticMarkup(DemoPage());
    const section = getSectionMarkup(markup, "crew-hours-heading");

    expect(section).toContain("overflow-x-auto md:overflow-visible");
    expect(section).toContain('class="w-full table-fixed text-left text-xs"');
    expect(section).not.toContain("min-w-");
    expect(section).toContain("px-2.5 py-2 text-xs");
    expect(section).toContain(">Shift</th>");
    expect(section).not.toContain("Check-in");
    expect(section).not.toContain("Check-out");
    expect(section).toContain("GPS status (sample)");
    expect(section).toContain('colSpan="3"');
  });
});
