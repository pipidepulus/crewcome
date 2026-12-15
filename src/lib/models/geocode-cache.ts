import mongoose, { Schema, model, type Document, type Model } from "mongoose";

export interface GeocodeLocation {
  latitude: number;
  longitude: number;
  displayName: string;
}

interface GeocodeCacheDocument extends Document {
  queryHash: string;
  locations: GeocodeLocation[];
  expiresAt: Date;
}

interface NominatimRequestGateDocument extends Document<string> {
  _id: string;
  nextAllowedAt: Date;
}

const locationSchema = new Schema<GeocodeLocation>(
  {
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
    displayName: { type: String, required: true },
  },
  { _id: false },
);

const geocodeCacheSchema = new Schema<GeocodeCacheDocument>(
  {
    queryHash: { type: String, required: true, unique: true },
    locations: { type: [locationSchema], required: true, default: [] },
    expiresAt: { type: Date, required: true },
  },
  { collection: "jobsite_geocode_cache", versionKey: false },
);

geocodeCacheSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const requestGateSchema = new Schema<NominatimRequestGateDocument>(
  {
    _id: { type: String, required: true },
    nextAllowedAt: { type: Date, required: true },
  },
  { collection: "nominatim_request_gate", versionKey: false },
);

export const GeocodeCache: Model<GeocodeCacheDocument> =
  (mongoose.models as Record<string, Model<GeocodeCacheDocument>>)[
    "GeocodeCache"
  ] || model<GeocodeCacheDocument>("GeocodeCache", geocodeCacheSchema);

export const NominatimRequestGate: Model<NominatimRequestGateDocument> =
  (mongoose.models as Record<
    string,
    Model<NominatimRequestGateDocument>
  >)["NominatimRequestGate"] ||
  model<NominatimRequestGateDocument>(
    "NominatimRequestGate",
    requestGateSchema,
  );

let indexesPromise: Promise<void> | undefined;

export function ensureGeocodeCacheIndexes(): Promise<void> {
  if (!indexesPromise) {
    indexesPromise = Promise.all([
      GeocodeCache.createIndexes(),
      NominatimRequestGate.createIndexes(),
    ])
      .then(() => undefined)
      .catch((error: unknown) => {
        indexesPromise = undefined;
        throw error;
      });
  }
  return indexesPromise;
}
