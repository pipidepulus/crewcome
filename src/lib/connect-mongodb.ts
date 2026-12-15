import mongoose from "mongoose";
import { ensureUserProfileIndexes } from "./models/user-profile";

type MongooseCache = {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
};

declare global {
  var __crewcomeMongooseCache: MongooseCache | undefined;
}

const cached = (globalThis.__crewcomeMongooseCache ??= {
  conn: null,
  promise: null,
});

async function connectToDatabase() {
  const MONGODB_URI = process.env.MONGODB_URI;
  if (!MONGODB_URI) {
    throw new Error(
      "MONGODB_URI is not configured. Add it to .env.local before connecting to MongoDB.",
    );
  }

  if (!cached.conn) {
    if (!cached.promise) {
      cached.promise = mongoose
        .connect(MONGODB_URI, {
          maxPoolSize: 5,
          minPoolSize: 0,
          serverSelectionTimeoutMS: 5_000,
          socketTimeoutMS: 30_000,
        })
        .then((mongooseInstance) => mongooseInstance)
        .catch((cause: unknown) => {
          cached.promise = null;
          throw cause;
        });
    }

    cached.conn = await cached.promise;
  }

  await ensureUserProfileIndexes();
  return cached.conn;
}

export default connectToDatabase;
