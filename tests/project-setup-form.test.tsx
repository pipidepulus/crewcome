import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: navigation.push }),
}));
vi.mock("../src/components/admin/project-geofence-editor", () => ({
  ProjectGeofenceEditor: () => (
    <div role="region" aria-label="Project perimeter drawing map" />
  ),
}));

import { ProjectSetupForm } from "../src/components/admin/project-setup-form";

describe("project setup form", () => {
  const teamProfiles = [
    {
      id: "aaaaaaaaaaaaaaaaaaaaaaaa",
      clerkUserId: "user_supervisor",
      role: "supervisor" as const,
    },
    {
      id: "bbbbbbbbbbbbbbbbbbbbbbbb",
      clerkUserId: "user_worker",
      role: "worker" as const,
      workerType: "general_laborer" as const,
    },
  ];

  it("collects project details, one supervisor, crew, rates, and a perimeter", () => {
    const markup = renderToStaticMarkup(
      <ProjectSetupForm teamProfiles={teamProfiles} />,
    );

    expect(markup).toContain("Project name");
    expect(markup).toContain("Project code");
    expect(markup).toContain("ZIP code");
    expect(markup).toContain("State");
    expect(markup).toContain("Project time zone");
    expect(markup).toContain("Project perimeter drawing map");
    expect(markup).toContain("Select one supervisor");
    expect(markup).toContain("user_supervisor");
    expect(markup).toContain("user_worker");
    expect(markup).toContain("General Laborer");
    expect(markup).toContain("Create project");
  });

  it("prepopulates existing project settings without changing create mode", () => {
    const markup = renderToStaticMarkup(
      <ProjectSetupForm
        teamProfiles={teamProfiles}
        initialProject={{
          id: "project_1",
          name: "Warehouse",
          code: "WH-01",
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
    expect(markup).toContain('value="60601"');
    expect(markup).toContain('value="IL"');
    expect(markup).toContain('value="America/Chicago"');
    expect(markup).toContain('value="24"');
    expect(markup).toContain("Save project settings");
  });
});
