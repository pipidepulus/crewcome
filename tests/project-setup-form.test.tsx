import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: navigation.push }),
}));
vi.mock("../src/components/admin/project-geofence-editor", () => ({
  ProjectGeofenceEditor: ({
    onLocateOnMap,
  }: {
    onLocateOnMap: () => void;
  }) => (
    <div>
      <button type="button" onClick={onLocateOnMap}>
        Locate on map
      </button>
      <div role="region" aria-label="Project perimeter drawing map" />
    </div>
  ),
}));

import {
  ProjectSetupForm,
  readApiError,
} from "../src/components/admin/project-setup-form";
import { buildJobsiteGeocodeQuery } from "../src/lib/jobsite-address";

describe("project setup form", () => {
  const teamProfiles = [
    {
      id: "aaaaaaaaaaaaaaaaaaaaaaaa",
      name: "Field Supervisor",
      email: "supervisor@example.com",
      role: "supervisor" as const,
    },
    {
      id: "bbbbbbbbbbbbbbbbbbbbbbbb",
      name: "Concrete Worker",
      email: "worker@example.com",
      role: "worker" as const,
      trade: "general_laborer" as const,
      workerType: "general_laborer" as const,
    },
  ];

  it.each([
    ["123 Jobsite Avenue", "60601", "il", "123 Jobsite Avenue 60601 IL"],
    ["", "", "il", "IL"],
    ["", "", "", ""],
  ])(
    "builds a lookup query from the provided address fields",
    (address, zipCode, stateCode, expected) => {
      expect(buildJobsiteGeocodeQuery(address, zipCode, stateCode)).toBe(
        expected,
      );
    },
  );

  it("includes field names and reasons from API validation errors", () => {
    expect(
      readApiError({
        error: "Invalid request",
        details: [
          { path: ["usZipCode"], message: "Invalid ZIP code." },
          {
            path: ["geofence", "coordinates", 0, 0],
            message: "Expected a number.",
          },
        ],
      }, true),
    ).toBe(
      "Invalid request\n• ZIP code: Invalid ZIP code.\n• Project perimeter (coordinates.0.0): Expected a number.",
    );
  });

  it("preserves API errors that do not include validation details", () => {
    expect(
      readApiError({ error: "Select a supervisor from your company." }),
    ).toBe("Select a supervisor from your company.");
  });

  it("does not expose validation details to other API error callers by default", () => {
    expect(
      readApiError({
        error: "Invalid request",
        details: [{ path: ["q"], message: "Invalid query." }],
      }),
    ).toBe("Invalid request");
  });

  it("collects project details, one supervisor, crew, rates, and a perimeter", () => {
    const markup = renderToStaticMarkup(
      <ProjectSetupForm teamProfiles={teamProfiles} />,
    );

    expect(markup).toContain("Project name");
    expect(markup).toContain("Project code");
    expect(markup).toContain("Site address");
    expect(markup).toContain("name=\"address\"");
    expect(markup).toContain("Locate on map");
    expect(markup).toContain("ZIP code");
    expect(markup).toContain("State");
    expect(markup).toContain("Project time zone");
    expect(markup).toContain("Project perimeter drawing map");
    expect(markup).toContain("Select one supervisor");
    expect(markup).toContain("Field Supervisor");
    expect(markup).toContain("supervisor@example.com");
    expect(markup).toContain("Concrete Worker");
    expect(markup).toContain("worker@example.com");
    expect(markup).toContain("General Laborer");
    expect(markup).toContain("+ Add supervisor / worker");
    expect(markup).toContain("Create project");
  });

  it("requires a site address and displays the automatically derived time zone read-only", () => {
    const markup = renderToStaticMarkup(
      <ProjectSetupForm teamProfiles={teamProfiles} />,
    );

    const addressInput = markup.match(/<input[^>]*name="address"[^>]*>/)?.[0];
    const timeZoneInput = markup.match(/<input[^>]*name="timeZone"[^>]*>/)?.[0];

    expect(addressInput).toContain('required=""');
    expect(timeZoneInput).toContain('readOnly=""');
    expect(timeZoneInput).not.toContain('required=""');
    expect(markup).toContain("Automatically determined from the jobsite address");
  });

  it("prepopulates existing project settings without changing create mode", () => {
    const markup = renderToStaticMarkup(
      <ProjectSetupForm
        teamProfiles={teamProfiles}
        initialProject={{
          id: "project_1",
          name: "Warehouse",
          code: "WH-01",
          address: "123 Jobsite Avenue",
          usZipCode: "60601",
          usStateCode: "IL",
          timeZone: "America/Chicago",
          supervisorId: "aaaaaaaaaaaaaaaaaaaaaaaa",
          assignedWorkerIds: ["bbbbbbbbbbbbbbbbbbbbbbbb"],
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
          subZones: [],
          laborRatesUsd: { general_laborer: 24 },
          updatedAt: "2026-03-07T12:00:00.000Z",
        }}
      />,
    );

    expect(markup).toContain("Project settings");
    expect(markup).toContain('value="Warehouse"');
    expect(markup).toContain('value="WH-01"');
    expect(markup).toContain('value="123 Jobsite Avenue"');
    expect(markup).toContain('value="60601"');
    expect(markup).toContain('value="IL"');
    expect(markup).toContain('value="America/Chicago"');
    expect(markup).toContain('value="24"');
    expect(markup).toContain("Save project settings");
  });
});
