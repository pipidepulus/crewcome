import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connect: vi.fn(),
  cleanup: vi.fn(),
}));

vi.mock("../src/lib/connect-mongodb", () => ({ default: mocks.connect }));
vi.mock("../src/lib/production-report-photo-cleanup", () => ({
  cleanupOrphanProductionReportPhotos: mocks.cleanup,
}));

import { GET } from "../src/app/api/cron/production-report-photo-cleanup/route";

describe("production photo cleanup cron", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("fails closed when the secret is missing or incorrect", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(new Request("http://localhost"))).status).toBe(503);
    vi.stubEnv("CRON_SECRET", "test-secret");
    expect((await GET(new Request("http://localhost", {
      headers: { authorization: "Bearer wrong" },
    }))).status).toBe(401);
    expect(mocks.connect).not.toHaveBeenCalled();
  });

  it("runs the cleanup for the configured secret", async () => {
    vi.stubEnv("CRON_SECRET", "test-secret");
    mocks.cleanup.mockResolvedValue({ deleted: 2, blockedByExternalPhotoUrls: false });
    const response = await GET(new Request("http://localhost", {
      headers: { authorization: "Bearer test-secret" },
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: 2, blockedByExternalPhotoUrls: false });
    expect(mocks.connect).toHaveBeenCalledOnce();
  });

  it("reports cleanup failures without exposing internal errors", async () => {
    vi.stubEnv("CRON_SECRET", "test-secret");
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.cleanup.mockRejectedValue(new Error("sensitive details"));
    const response = await GET(new Request("http://localhost", {
      headers: { authorization: "Bearer test-secret" },
    }));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("sensitive details");
  });
});
