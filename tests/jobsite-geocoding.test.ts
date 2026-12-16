import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cacheFindOne: vi.fn(),
  cacheFindOneAndUpdate: vi.fn(),
  requestGateFindOneAndUpdate: vi.fn(),
  requestGateCreate: vi.fn(),
  ensureGeocodeCacheIndexes: vi.fn(),
  timeZoneFind: vi.fn(),
}));

vi.mock("../src/lib/models/geocode-cache", () => ({
  GeocodeCache: {
    findOne: mocks.cacheFindOne,
    findOneAndUpdate: mocks.cacheFindOneAndUpdate,
  },
  NominatimRequestGate: {
    findOneAndUpdate: mocks.requestGateFindOneAndUpdate,
    create: mocks.requestGateCreate,
  },
  ensureGeocodeCacheIndexes: mocks.ensureGeocodeCacheIndexes,
}));

vi.mock("geo-tz", () => ({
  find: mocks.timeZoneFind,
}));

import {
  getUniqueJobsiteTimeZone,
  lookupJobsiteAddress,
  resolveProjectTimeZone,
} from "../src/services/jobsite-geocoding";

const fetchMock = vi.fn<typeof fetch>();

describe("jobsite geocoding service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    mocks.cacheFindOne.mockReturnValue({
      lean: vi.fn().mockResolvedValue(null),
    });
    mocks.cacheFindOneAndUpdate.mockReturnValue({
      lean: vi.fn().mockResolvedValue(null),
    });
    mocks.requestGateFindOneAndUpdate.mockReturnValue({
      lean: vi.fn().mockResolvedValue(null),
    });
    mocks.requestGateCreate.mockResolvedValue({});
    mocks.ensureGeocodeCacheIndexes.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each([
    [["America/Chicago"], "America/Chicago"],
    [["America/Chicago", "America/Indiana/Indianapolis"], null],
    [[], null],
  ])(
    "returns a time zone only when the location resolves unambiguously",
    (timeZones, expected) => {
      mocks.timeZoneFind.mockReturnValue(timeZones);

      expect(getUniqueJobsiteTimeZone(41.88, -87.63)).toBe(expected);
      expect(mocks.timeZoneFind).toHaveBeenCalledWith(41.88, -87.63);
    },
  );

  it("resolves a project time zone from the first geocoded jobsite", async () => {
    mocks.cacheFindOne.mockReturnValue({
      lean: vi.fn().mockResolvedValue({
        locations: [
          {
            latitude: 41.88,
            longitude: -87.63,
            displayName: "123 Jobsite Avenue, Chicago, Illinois",
          },
        ],
      }),
    });
    mocks.timeZoneFind.mockReturnValue(["America/Chicago"]);

    await expect(
      resolveProjectTimeZone("123 Jobsite Avenue 60601 IL"),
    ).resolves.toEqual({ ok: true, timeZone: "America/Chicago" });
  });

  it.each([
    [
      [],
      "No jobsite location could be resolved from the provided address.",
    ],
    [
      [
        {
          latitude: 41.88,
          longitude: -87.63,
          displayName: "123 Jobsite Avenue, Chicago, Illinois",
        },
      ],
      "Unable to determine a unique time zone for this jobsite.",
    ],
  ])(
    "rejects a project location without one unique time zone",
    async (locations, error) => {
      mocks.cacheFindOne.mockReturnValue({
        lean: vi.fn().mockResolvedValue({ locations }),
      });
      mocks.timeZoneFind.mockReturnValue([
        "America/Chicago",
        "America/Indiana/Indianapolis",
      ]);

      await expect(
        resolveProjectTimeZone("123 Jobsite Avenue 60601 IL"),
      ).resolves.toEqual({ ok: false, status: 400, error });
    },
  );

  it("uses a fresh cached result without calling Nominatim", async () => {
    const locations = [
      {
        latitude: 41.88,
        longitude: -87.63,
        displayName: "123 Jobsite Avenue, Chicago, Illinois",
      },
    ];
    mocks.cacheFindOne.mockReturnValue({
      lean: vi.fn().mockResolvedValue({
        locations,
        expiresAt: new Date(Date.now() + 60_000),
      }),
    });

    await expect(
      lookupJobsiteAddress("123 Jobsite Avenue 60601 IL"),
    ).resolves.toEqual({ ok: true, locations });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.requestGateCreate).not.toHaveBeenCalled();
  });

  it("uses the shared request slot, calls Nominatim with a timeout, and caches matches", async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            lat: "41.88",
            lon: "-87.63",
            display_name: "123 Jobsite Avenue, Chicago, Illinois",
          },
        ]),
        { status: 200 },
      ),
    );

    const result = await lookupJobsiteAddress("123 Jobsite Avenue 60601 IL");

    expect(result).toEqual({
      ok: true,
      locations: [
        {
          latitude: 41.88,
          longitude: -87.63,
          displayName: "123 Jobsite Avenue, Chicago, Illinois",
        },
      ],
    });
    expect(timeoutSpy).toHaveBeenCalledWith(5000);
    const requestUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(requestUrl.origin).toBe("https://nominatim.openstreetmap.org");
    expect(requestUrl.pathname).toBe("/search");
    expect(requestUrl.searchParams.get("format")).toBe("jsonv2");
    expect(requestUrl.searchParams.get("countrycodes")).toBe("us");
    expect(requestUrl.searchParams.get("limit")).toBe("5");
    expect(requestUrl.searchParams.get("q")).toBe(
      "123 Jobsite Avenue 60601 IL",
    );
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
      Accept: "application/json",
      "User-Agent": expect.stringContaining("Crewcome"),
    });
    expect(mocks.cacheFindOneAndUpdate).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        $set: {
          locations: result.ok ? result.locations : [],
          expiresAt: expect.any(Date),
        },
      }),
      expect.objectContaining({ upsert: true }),
    );
  });

  it("starts the shared request interval after the cache lookup completes", async () => {
    vi.useFakeTimers();
    const cacheStartedAt = new Date("2026-01-01T00:00:00.000Z");
    const cacheCompletedAt = new Date(cacheStartedAt.getTime() + 100);
    vi.setSystemTime(cacheStartedAt);
    mocks.cacheFindOne.mockReturnValue({
      lean: vi.fn().mockImplementation(async () => {
        vi.setSystemTime(cacheCompletedAt);
        return null;
      }),
    });
    fetchMock.mockResolvedValue(new Response("[]", { status: 200 }));

    await lookupJobsiteAddress("123 Jobsite Avenue 60601 IL");

    expect(mocks.requestGateCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        nextAllowedAt: new Date(cacheCompletedAt.getTime() + 1000),
      }),
    );
  });

  it("does not exceed the shared request limit when another instance owns the slot", async () => {
    mocks.requestGateCreate.mockRejectedValue(
      Object.assign(new Error("duplicate key"), { code: 11000 }),
    );

    await expect(
      lookupJobsiteAddress("123 Jobsite Avenue 60601 IL"),
    ).resolves.toMatchObject({ ok: false, status: 429 });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns a recoverable result when the upstream request fails", async () => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockRejectedValue(new Error("Network unavailable"));

    await expect(
      lookupJobsiteAddress("123 Jobsite Avenue 60601 IL"),
    ).resolves.toMatchObject({ ok: false, status: 503 });

    expect(logError).toHaveBeenCalled();
    expect(mocks.cacheFindOneAndUpdate).not.toHaveBeenCalled();
  });
});
