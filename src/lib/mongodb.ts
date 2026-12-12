import mongoose from "mongoose";
import type { Connection } from "mongoose";

export function createDatabaseConnector(
  uriVariable: "MONGODB_URI" | "MONGODB_JOURNAL_URI",
  options: { waitQueueTimeoutMS?: number; socketTimeoutMS?: number; connectAttemptTimeoutMS?: number } = {},
): () => Promise<Connection> {
  let connectionPromise: Promise<Connection> | undefined;
  const clientOptions = options;

  return async function connect(): Promise<Connection> {
    const uri = process.env[uriVariable];
    if (!uri) {
      throw new Error(`${uriVariable} is not configured`);
    }

    if (!connectionPromise) {
      connectionPromise = (async () => {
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
        connectionPromise = undefined;
        throw cause;
      });
    }

    return connectionPromise;
  };
}

export const connectDatabase = createDatabaseConnector("MONGODB_URI");
