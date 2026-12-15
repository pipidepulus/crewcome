import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireCompanyRole: vi.fn(),
  connectMongo: vi.fn(),
  lookupJobsiteAddress: vi.fn(),
}));

vi.mock("../src/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/auth")>();
  return {
    ...actual,
    requireCompanyRole: mocks.requireCompanyRole,
  };
});

vi.mock("../src/lib/connect-mongodb", () => ({
  default: mocks.connectMongo,
}));

vi.mock("../src/services/jobsite-geocoding", () => ({
  lookupJobsiteAddress: mocks.lookupJobsiteAddress,
}));

import { GET } from "../src/app/api/admin/geocode/route";
import { AuthorizationError } from "../src/lib/auth";

function requestWithQuery(query: string): Request {
  const url = new URL("http://localhost/api/admin/geocode");
  url.searchParams.set("q", query);
  return new Request(url);
}

describe("admin geocode route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireCompanyRole.mockResolvedValue({
      userId: "clerk_admin_1",
      companyId: "company_1",
      role: "admin",
    });
    mocks.connectMongo.mockResolvedValue(undefined);
  });

  it("requires the admin role before calling the geocoding service", async () => {
    mocks.requireCompanyRole.mockRejectedValue(
      new AuthorizationError("FORBIDDEN", "Company role is not authorized"),
    );

    const response = await GET(requestWithQuery("123 Jobsite Avenue"));

    expect(response.status).toBe(403);
    expect(mocks.lookupJobsiteAddress).not.toHaveBeenCalled();
  });

  it("returns matched locations for the normalized search query", async () => {
    const locations = [
      {
        latitude: 41.88,
        longitude: -87.63,
        displayName: "123 Jobsite Avenue, Chicago, Illinois",
      },
    ];
    mocks.lookupJobsiteAddress.mockResolvedValue({ ok: true, locations });

    const response = await GET(
      requestWithQuery("  123 Jobsite Avenue 60601 IL  "),
    );

    expect(mocks.requireCompanyRole).toHaveBeenCalledWith(["admin"]);
    expect(mocks.lookupJobsiteAddress).toHaveBeenCalledWith(
      "123 Jobsite Avenue 60601 IL",
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ locations });
  });

  it("returns an empty location list when no match is found", async () => {
    mocks.lookupJobsiteAddress.mockResolvedValue({
      ok: true,
      locations: [],
    });

    const response = await GET(requestWithQuery("unknown address"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ locations: [] });
  });

  it("returns a recoverable error when the geocoding service is unavailable", async () => {
    mocks.lookupJobsiteAddress.mockResolvedValue({
      ok: false,
      status: 503,
      error: "Geocoding is temporarily unavailable.",
    });

    const response = await GET(requestWithQuery("123 Jobsite Avenue"));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "Geocoding is temporarily unavailable.",
    });
  });
});
