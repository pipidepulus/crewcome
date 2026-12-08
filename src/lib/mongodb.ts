import { attachDatabasePool } from "@vercel/functions";
import mongoose from "mongoose";
import type { Connection } from "mongoose";

let connectionPromise: Promise<Connection> | undefined;

export async function connectDatabase(): Promise<Connection> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI is not configured");
  }

  if (!connectionPromise) {
    connectionPromise = (async () => {
      const client = new mongoose.mongo.MongoClient(uri, {
        maxIdleTimeMS: 10_000,
        minPoolSize: 0,
        serverSelectionTimeoutMS: 5_000,
      });
      try {
        attachDatabasePool(client);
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
}
