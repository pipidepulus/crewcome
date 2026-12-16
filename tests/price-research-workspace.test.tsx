import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { PriceResearchWorkspace } from "../src/components/price-research-workspace";

test("renders a fixed checklist of 16 materials with a quantity input for each", () => {
  const markup = renderToStaticMarkup(
    <PriceResearchWorkspace projectId="project-1" />,
  );

  expect(markup.match(/type="checkbox"/g)).toHaveLength(16);
  expect(markup.match(/type="number"/g)).toHaveLength(16);
  for (const label of [
    "Ready-mix concrete, 4,000 PSI",
    "Concrete mix, 80-lb bag",
    "Portland cement, 94-lb bag",
    "#4 rebar, 20-ft bar",
    "SPF lumber, 2x4x8 ft",
    "1/2-in drywall, 4x8 ft",
    "#57 crushed stone",
    "3/4-in plywood, 4x8 ft",
    "7/16-in OSB, 4x8 ft",
    "SPF lumber, 2x6x8 ft",
    "Pressure-treated pine, 2x4x8 ft",
    "3-tab asphalt shingles",
    "R-13 fiberglass batt insulation, 15x93 in",
    "Type S mortar mix, 80-lb bag",
    "Schedule 40 PVC pipe, 2-in diameter, 10-ft length",
    "EMT conduit, 1/2-in diameter, 10-ft length",
  ]) {
    expect(markup).toContain(label);
  }
  expect(markup).not.toContain("Material or product");
  expect(markup).not.toContain("Cintra");
  expect(markup).not.toContain("SSG");
});
