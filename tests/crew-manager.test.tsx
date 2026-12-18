import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CrewManager } from "../src/components/admin/crew-manager";

describe("company crew manager", () => {
  it("shows company members, trade, and pending or active PWA status", () => {
    const markup = renderToStaticMarkup(
      <CrewManager
        initialMembers={[
          {
            id: "admin_1",
            name: "Company Admin",
            email: "admin@example.com",
            role: "admin",
            isActive: true,
            hasPwaLogin: true,
          },
          {
            id: "worker_1",
            name: "Riley Worker",
            email: "worker@example.com",
            role: "worker",
            isActive: true,
            hasPwaLogin: false,
            trade: "general_laborer",
            workerType: "general_laborer",
          },
          {
            id: "supervisor_1",
            name: "Sam Supervisor",
            email: "sam@example.com",
            role: "supervisor",
            isActive: true,
            hasPwaLogin: true,
          },
        ]}
      />,
    );

    expect(markup).toContain("Company members");
    expect(markup).toContain("Profession / Trade");
    expect(markup).toContain("Riley Worker");
    expect(markup).toContain("General Laborer");
    expect(markup).toContain("Pending PWA login");
    expect(markup).toContain("Active");
    expect(markup).toContain("Create crew profile");
    expect(markup.match(/Send invitation/g)).toHaveLength(1);
  });
});
