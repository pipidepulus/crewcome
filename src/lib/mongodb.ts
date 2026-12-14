import mongoose from "mongoose";
import type { Connection } from "mongoose";

type DatabaseUriVariable = "MONGODB_URI" | "MONGODB_JOURNAL_URI";
type CachedConnection = { uri: string; promise: Promise<Connection> | undefined };
type MongoConnectionCache = Partial<Record<DatabaseUriVariable, CachedConnection>>;

declare global {
  var __crewcomeMongoConnectionCache: MongoConnectionCache | undefined;
}

export function createDatabaseConnector(
  uriVariable: DatabaseUriVariable,
  options: { waitQueueTimeoutMS?: number; socketTimeoutMS?: number; connectAttemptTimeoutMS?: number } = {},
): () => Promise<Connection> {
  const clientOptions = options;

  return async function connect(): Promise<Connection> {
    const uri = process.env[uriVariable];
    if (!uri) {
      throw new Error(`${uriVariable} is not configured`);
    }

    const connectionCache = (globalThis.__crewcomeMongoConnectionCache ??= {});
    const cached = connectionCache[uriVariable];
    if (cached?.uri === uri && cached.promise) {
      return cached.promise;
    }

    const cacheEntry: CachedConnection = { uri, promise: undefined };
    const connectionPromise = (async () => {
      const client = new mongoose.mongo.MongoClient(uri, {
        maxPoolSize: 10,
        minPoolSize: 0,
        serverSelectionTimeoutMS: 5_000,
        socketTimeoutMS: 30_000,
        ...clientOptions,
      });
      try {
        await client.connect();
        return mongoose.createConnection().setClient(client);
      } catch (cause) {
        try {
          await client.close();
        } catch (closeError) {
          throw new AggregateError([cause, closeError], "Database connection and cleanup failed");
        }
        throw cause;
      }
    })().catch((cause: unknown) => {
      if (connectionCache[uriVariable] === cacheEntry) {
        delete connectionCache[uriVariable];
      }
      throw cause;
    });

    cacheEntry.promise = connectionPromise;
    connectionCache[uriVariable] = cacheEntry;
    return connectionPromise;
  };
}

export const connectDatabase = createDatabaseConnector("MONGODB_URI");
