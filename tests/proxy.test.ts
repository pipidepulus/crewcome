import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { describe, expect, it, vi } from "vitest";
import { clerkMiddleware } from "@clerk/nextjs/server";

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

  it("does not protect matched routes unless a route handler opts in", () => {
    expect(clerkMiddleware).toHaveBeenCalledWith();
  });

  it("keeps the public landing independent of Clerk configuration", () => {
    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: "/" })).toBe(
      false,
    );
  });

  it.each([
    "/manifest.json",
    "/manifest.webmanifest",
    "/sw.js",
    "/icons/app.png",
    "/icons/app.svg",
    "/icons/app.webp",
    "/icons/app.ico",
    "/styles.css",
    "/app.js",
    "/maplibre/maplibre-gl-worker.mjs",
  ])("skips static PWA asset %s", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url })).toBe(
      false,
    );
  });

  it.each([
    "/api/v1/projects/photo.png",
    "/api/v1/projects/maplibre-gl-worker.mjs",
  ])(
    "keeps API routes matched when their paths have static asset extensions: %s",
    (url) => {
      expect(
        unstable_doesMiddlewareMatch({
          config,
          nextConfig: {},
          url,
        }),
      ).toBe(true);
    },
  );
});
