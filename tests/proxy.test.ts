import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({
  clerkMiddleware: vi.fn(() => vi.fn()),
}));

import { config } from "../src/proxy";

describe("Clerk proxy routing", () => {
  it.each([
    "/admin",
    "/admin/projects/example",
    "/supervisor",
    "/field/punch",
    "/manual",
    "/api/v1/projects",
    "/sign-in",
    "/sign-up",
    "/__clerk/example",
  ])("enables Clerk for %s", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url })).toBe(
      true,
    );
  });

  it("keeps the public landing independent of Clerk configuration", () => {
    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: "/" })).toBe(
      false,
    );
  });
});
