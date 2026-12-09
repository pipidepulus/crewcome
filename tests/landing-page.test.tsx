import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import Home from "../src/app/page";

describe("public landing page", () => {
  it("introduces construction operations and benefits for each role", () => {
    const markup = renderToStaticMarkup(<Home />);

    expect(markup).toContain("Construction operations");
    expect(markup).toContain("Admins");
    expect(markup).toContain("Supervisors");
    expect(markup).toContain("Workers");
    expect(markup).toContain("<header");
    expect(markup).toContain("<main");
    expect(markup).toContain("<footer");
  });

  it("offers honest entry points and identifies unavailable features", () => {
    const markup = renderToStaticMarkup(<Home />);

    expect(markup).toContain('href="/sign-in"');
    expect(markup).toContain('href="/sign-up"');
    expect(markup).toContain("Registration is not available yet");
    expect(markup).toContain("Contact sales");
    expect(markup).toContain("Sales contact is not available yet");
    expect(markup).toContain('href="/manual"');
  });
});
