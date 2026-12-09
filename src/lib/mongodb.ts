import { attachDatabasePool, waitUntil } from "@vercel/functions";
import mongoose from "mongoose";
import type { Connection } from "mongoose";

export function createDatabaseConnector(
  uriVariable: "MONGODB_URI" | "MONGODB_JOURNAL_URI",
  options: { waitQueueTimeoutMS?: number; socketTimeoutMS?: number; connectAttemptTimeoutMS?: number } = {},
): () => Promise<Connection> {
  let connectionPromise: Promise<Connection> | undefined;
  let cleanupPending = false;
  let cleanupFailure: Error | undefined;
  const { connectAttemptTimeoutMS, ...clientOptions } = options;

  return async function connect(): Promise<Connection> {
    if (cleanupFailure) throw cleanupFailure;
    if (cleanupPending) throw new Error("Journal connection cleanup is pending");
    const uri = process.env[uriVariable];
    if (!uri) {
      throw new Error(`${uriVariable} is not configured`);
    }

    if (!connectionPromise) {
      connectionPromise = (async () => {
        const client = new mongoose.mongo.MongoClient(uri, {
          maxIdleTimeMS: 10_000,
          minPoolSize: 0,
          serverSelectionTimeoutMS: 5_000,
          ...clientOptions,
        });
        let cleanupDeferred = false;
        try {
          attachDatabasePool(client);
          const attempt = client.connect();
          if (connectAttemptTimeoutMS === undefined) {
            await attempt;
          } else {
            const timeoutError = new Error("Journal connection timed out");
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
              await Promise.race([
                attempt,
                new Promise<never>((_, reject) => {
                  timer = setTimeout(() => reject(timeoutError), connectAttemptTimeoutMS);
                }),
              ]);
            } catch (cause) {
              if (cause === timeoutError) {
                cleanupPending = true;
                cleanupDeferred = true;
                const cleanup = attempt.then(
                  () => client.close(),
                  () => client.close(),
                ).then(
                  () => { cleanupPending = false; },
                  (error: unknown) => {
                    cleanupPending = false;
                    cleanupFailure = new Error("Journal connection cleanup failed", { cause: error });
                    console.error("Journal connection cleanup failed; retries are blocked.");
                  },
                );
                waitUntil(cleanup);
              }
              throw cause;
            } finally {
              if (timer !== undefined) clearTimeout(timer);
            }
          }
          return mongoose.createConnection().setClient(client);
        } catch (cause) {
          if (cleanupDeferred) throw cause;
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
