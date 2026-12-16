import { createHash } from "node:crypto";
import { find } from "geo-tz";
import {
  GeocodeCache,
  NominatimRequestGate,
  ensureGeocodeCacheIndexes,
  type GeocodeLocation,
} from "../lib/models/geocode-cache";

const NOMINATIM_SEARCH_URL =
  "https://nominatim.openstreetmap.org/search";
const REQUEST_GATE_ID = "nominatim";
const REQUEST_INTERVAL_MS = 1000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const USER_AGENT =
  "Crewcome/1.0 (+https://github.com/pipidepulus/crewcome)";

export type JobsiteGeocodeResult =
  | { ok: true; locations: GeocodeLocation[] }
  | { ok: false; status: 429 | 503; error: string };

export type JobsiteGeocodeLocationWithTimeZone = GeocodeLocation & {
  timeZone: string | null;
};

export type ProjectTimeZoneResolution =
  | { ok: true; timeZone: string }
  | { ok: false; status: 400 | 429 | 503; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

function parseLocations(payload: unknown): GeocodeLocation[] {
  if (!Array.isArray(payload)) {
    throw new Error("Nominatim returned an invalid response.");
  }

  return payload.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const latitude = Number(entry.lat);
    const longitude = Number(entry.lon);
    const displayName = entry.display_name;

    if (
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180 ||
      typeof displayName !== "string" ||
      displayName.trim().length === 0
    ) {
      return [];
    }

    return [{ latitude, longitude, displayName }];
  });
}

async function reserveRequestSlot(): Promise<boolean> {
  const now = new Date();
  const nextAllowedAt = new Date(now.getTime() + REQUEST_INTERVAL_MS);
  const updated = await NominatimRequestGate.findOneAndUpdate(
    {
      _id: REQUEST_GATE_ID,
      $or: [
        { nextAllowedAt: { $lte: now } },
        { nextAllowedAt: { $exists: false } },
      ],
    },
    { $set: { nextAllowedAt } },
    { new: true },
  ).lean();

  if (updated) return true;

  try {
    await NominatimRequestGate.create({
      _id: REQUEST_GATE_ID,
      nextAllowedAt,
    });
    return true;
  } catch (error) {
    if (isDuplicateKeyError(error)) return false;
    throw error;
  }
}

export async function lookupJobsiteAddress(
  query: string,
): Promise<JobsiteGeocodeResult> {
  const normalizedQuery = query.trim().replace(/\s+/g, " ");
  if (!normalizedQuery) {
    throw new Error("A jobsite address is required.");
  }

  await ensureGeocodeCacheIndexes();
  const now = new Date();
  const queryHash = createHash("sha256")
    .update(normalizedQuery.toLowerCase())
    .digest("hex");
  const cached = await GeocodeCache.findOne({
    queryHash,
    expiresAt: { $gt: now },
  }).lean();
  if (cached) {
    return { ok: true, locations: cached.locations };
  }

  if (!(await reserveRequestSlot())) {
    return {
      ok: false,
      status: 429,
      error: "Geocoding is rate limited. Try again in a moment.",
    };
  }

  const url = new URL(NOMINATIM_SEARCH_URL);
  url.search = new URLSearchParams({
    format: "jsonv2",
    countrycodes: "us",
    limit: "5",
    q: normalizedQuery,
  }).toString();

  let locations: GeocodeLocation[];
  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!response.ok) {
      console.error("Nominatim request failed", { status: response.status });
      return {
        ok: false,
        status: 503,
        error: "Geocoding is temporarily unavailable.",
      };
    }
    locations = parseLocations(await response.json());
  } catch (error) {
    console.error("Jobsite geocoding request failed", error);
    return {
      ok: false,
      status: 503,
      error: "Geocoding is temporarily unavailable.",
    };
  }

  await GeocodeCache.findOneAndUpdate(
    { queryHash },
    {
      $set: {
        locations,
        expiresAt: new Date(now.getTime() + CACHE_TTL_MS),
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();

  return { ok: true, locations };
}

export function getUniqueJobsiteTimeZone(
  latitude: number,
  longitude: number,
): string | null {
  const timeZones = [...new Set(find(latitude, longitude))];
  return timeZones.length === 1 ? (timeZones[0] ?? null) : null;
}

export async function lookupJobsiteAddressWithTimeZones(
  query: string,
): Promise<
  | { ok: true; locations: JobsiteGeocodeLocationWithTimeZone[] }
  | { ok: false; status: 429 | 503; error: string }
> {
  const result = await lookupJobsiteAddress(query);
  if (!result.ok) return result;

  return {
    ok: true,
    locations: result.locations.map((location) => ({
      ...location,
      timeZone: getUniqueJobsiteTimeZone(
        location.latitude,
        location.longitude,
      ),
    })),
  };
}

export async function resolveProjectTimeZone(
  query: string,
): Promise<ProjectTimeZoneResolution> {
  const result = await lookupJobsiteAddressWithTimeZones(query);
  if (!result.ok) return result;

  const location = result.locations[0];
  if (!location) {
    return {
      ok: false,
      status: 400,
      error: "No jobsite location could be resolved from the provided address.",
    };
  }
  if (!location.timeZone) {
    return {
      ok: false,
      status: 400,
      error: "Unable to determine a unique time zone for this jobsite.",
    };
  }

  return { ok: true, timeZone: location.timeZone };
}
