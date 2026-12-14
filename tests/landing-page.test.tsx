import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import Home from "../src/app/page";

describe("public landing page", () => {
  it("guides construction teams from the product value to a clear next step", () => {
    const markup = renderToStaticMarkup(<Home />);

    expect(markup).toContain("Keep every jobsite connected to the office.");
    expect(markup).toContain("project setup, attendance, and production");
    expect(markup).toContain("admins review labor costs and company reports");
    expect(markup).not.toContain(
      "admins see labor cost and package progress",
    );
    expect(markup).toContain('href="#how-it-works"');
    expect(markup).toContain('href="#contact-sales"');
    expect(markup).toContain("Admins");
    expect(markup).toContain("Supervisors");
    expect(markup).toContain("Workers");
    expect(markup).toContain("<header");
    expect(markup).toContain("<main");
    expect(markup).toContain("<footer");
  });

  it("preserves honest account, sign-in, contact, and manual entry paths", () => {
    const markup = renderToStaticMarkup(<Home />);

    expect(markup).toContain('href="/sign-in"');
    expect(markup).toContain('href="/sign-up"');
    expect(markup).toContain("Create an admin account");
    expect(markup).not.toContain("Register your company");
    expect(markup).toContain("existing company");
    expect(markup).toContain("primary email is verified");
    expect(markup).toContain("Contact sales");
    expect(markup).toContain("Send inquiry");
    expect(markup).toContain("This form does not send or store your details.");
    expect(markup).toContain('href="/manual"');
  });
});
