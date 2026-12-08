import { beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({
  construct: vi.fn(),
  connect: vi.fn(),
  close: vi.fn(),
  setClient: vi.fn(),
  createConnection: vi.fn(),
  attach: vi.fn(),
}));

vi.mock("mongoose", () => ({
  default: {
    mongo: {
      MongoClient: class {
        constructor(uri: string, options: object) {
          database.construct(uri, options);
        }
        connect = database.connect;
        close = database.close;
      },
    },
    createConnection: database.createConnection,
  },
}));
vi.mock("@vercel/functions", () => ({ attachDatabasePool: database.attach }));

describe("MongoDB connection", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    database.connect.mockResolvedValue(undefined);
    database.close.mockResolvedValue(undefined);
    database.setClient.mockReturnValue({ name: "connected" });
    database.createConnection.mockReturnValue({ setClient: database.setClient });
  });

  it("reports missing configuration without opening a connection", async () => {
    vi.stubEnv("MONGODB_URI", "");
    const { connectDatabase } = await import("../src/lib/mongodb");
    await expect(connectDatabase()).rejects.toThrow("MONGODB_URI");
    expect(database.construct).not.toHaveBeenCalled();
  });

  it("shares an attached connection between concurrent callers", async () => {
    vi.stubEnv("MONGODB_URI", "mongodb://localhost/test");
    const { connectDatabase } = await import("../src/lib/mongodb");
    const [first, second] = await Promise.all([connectDatabase(), connectDatabase()]);
    expect(first).toBe(second);
    expect(database.construct).toHaveBeenCalledTimes(1);
    expect(database.attach).toHaveBeenCalledTimes(1);
    expect(database.connect).toHaveBeenCalledTimes(1);
    expect(database.setClient).toHaveBeenCalledTimes(1);
    expect(database.attach.mock.invocationCallOrder[0]).toBeLessThan(database.connect.mock.invocationCallOrder[0]);
  });

  it("closes and retries after a connection failure", async () => {
    vi.stubEnv("MONGODB_URI", "mongodb://localhost/test");
    database.connect.mockRejectedValueOnce(new Error("Connection failed"));
    const { connectDatabase } = await import("../src/lib/mongodb");
    await expect(connectDatabase()).rejects.toThrow("Connection failed");
    expect(database.close).toHaveBeenCalledTimes(1);
    await expect(connectDatabase()).resolves.toEqual({ name: "connected" });
    expect(database.construct).toHaveBeenCalledTimes(2);
  });

  it("closes the client when pool attachment fails", async () => {
    vi.stubEnv("MONGODB_URI", "mongodb://localhost/test");
    database.attach.mockImplementationOnce(() => { throw new Error("Pool attachment failed"); });
    const { connectDatabase } = await import("../src/lib/mongodb");
    await expect(connectDatabase()).rejects.toThrow("Pool attachment failed");
    expect(database.connect).not.toHaveBeenCalled();
    expect(database.close).toHaveBeenCalledTimes(1);
  });

  it("surfaces both connection and cleanup failures", async () => {
    vi.stubEnv("MONGODB_URI", "mongodb://localhost/test");
    const connectionError = new Error("Connection failed");
    const cleanupError = new Error("Cleanup failed");
    database.connect.mockRejectedValueOnce(connectionError);
    database.close.mockRejectedValueOnce(cleanupError);
    const { connectDatabase } = await import("../src/lib/mongodb");
    await expect(connectDatabase()).rejects.toMatchObject({
      errors: [connectionError, cleanupError],
    });
  });
});
