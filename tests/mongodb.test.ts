import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({
  construct: vi.fn(),
  connect: vi.fn(),
  close: vi.fn(),
  setClient: vi.fn(),
  createConnection: vi.fn(),
  mongooseConnect: vi.fn(),
}));

vi.mock("mongoose", () => ({
  default: {
    connect: database.mongooseConnect,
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

vi.mock("../src/lib/models/user-profile", () => ({
  ensureUserProfileIndexes: vi.fn().mockResolvedValue(undefined),
}));

describe("MongoDB connection", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    Reflect.deleteProperty(globalThis, "__crewcomeMongoConnectionCache");
    Reflect.deleteProperty(globalThis, "__crewcomeMongooseCache");
    database.connect.mockResolvedValue(undefined);
    database.close.mockResolvedValue(undefined);
    database.mongooseConnect.mockResolvedValue({ name: "mongoose-connected" });
    database.setClient.mockReturnValue({ name: "connected" });
    database.createConnection.mockReturnValue({ setClient: database.setClient });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("reports missing configuration without opening a connection", async () => {
    vi.stubEnv("MONGODB_URI", "");
    const { connectDatabase } = await import("../src/lib/mongodb");
    await expect(connectDatabase()).rejects.toThrow("MONGODB_URI");
    expect(database.construct).not.toHaveBeenCalled();
  });

  it("shares a connection between concurrent callers", async () => {
    vi.stubEnv("MONGODB_URI", "mongodb://localhost/test");
    const { connectDatabase } = await import("../src/lib/mongodb");
    const [first, second] = await Promise.all([connectDatabase(), connectDatabase()]);
    expect(first).toBe(second);
    expect(database.construct).toHaveBeenCalledTimes(1);
    expect(database.construct).toHaveBeenCalledWith("mongodb://localhost/test", {
      maxPoolSize: 10,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 30000,
    });
    expect(database.connect).toHaveBeenCalledTimes(1);
    expect(database.setClient).toHaveBeenCalledTimes(1);
  });

  it("reuses the MongoClient connection after a module reload", async () => {
    vi.stubEnv("MONGODB_URI", "mongodb://localhost/test");
    const firstModule = await import("../src/lib/mongodb");
    const first = await firstModule.connectDatabase();

    vi.resetModules();
    const reloadedModule = await import("../src/lib/mongodb");
    const second = await reloadedModule.connectDatabase();

    expect(second).toBe(first);
    expect(database.construct).toHaveBeenCalledTimes(1);
    expect(database.connect).toHaveBeenCalledTimes(1);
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

  it("retries a failed initial Mongoose connection with a five-connection pool", async () => {
    vi.stubEnv("MONGODB_URI", "mongodb://localhost/test");
    const mongooseInstance = { name: "mongoose-connected" };
    database.mongooseConnect
      .mockRejectedValueOnce(new Error("Connection failed"))
      .mockResolvedValueOnce(mongooseInstance);
    const { default: connectToDatabase } = await import("../src/lib/connect-mongodb");

    await expect(connectToDatabase()).rejects.toThrow("Connection failed");
    await expect(connectToDatabase()).resolves.toBe(mongooseInstance);

    expect(database.mongooseConnect).toHaveBeenCalledTimes(2);
    expect(database.mongooseConnect).toHaveBeenNthCalledWith(
      1,
      "mongodb://localhost/test",
      expect.objectContaining({ maxPoolSize: 5 }),
    );
  });

  it("closes the client when connection fails", async () => {
    vi.stubEnv("MONGODB_URI", "mongodb://localhost/test");
    database.connect.mockImplementationOnce(() => { throw new Error("Connection failed"); });
    const { connectDatabase } = await import("../src/lib/mongodb");
    await expect(connectDatabase()).rejects.toThrow("Connection failed");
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

  it("uses a separate journal connection with standard client options", async () => {
    vi.stubEnv("MONGODB_URI", "mongodb://localhost/application");
    vi.stubEnv("MONGODB_JOURNAL_URI", "mongodb://localhost/journal");
    const { connectJournalDatabase } = await import("../src/lib/membership-journal-database");
    const [first, second] = await Promise.all([connectJournalDatabase(), connectJournalDatabase()]);
    expect(first).toBe(second);
    expect(database.construct).toHaveBeenCalledTimes(1);
    const [uri, options] = database.construct.mock.calls[0];
    expect(uri).toBe("mongodb://localhost/journal");
    expect(options.serverSelectionTimeoutMS).toBe(5000);
    expect(options.socketTimeoutMS).toBe(5000);
    expect(options.waitQueueTimeoutMS).toBe(5000);
    expect(database.connect).toHaveBeenCalledTimes(1);
  });

  it("never falls back to the application database when journal configuration is missing", async () => {
    vi.stubEnv("MONGODB_URI", "mongodb://localhost/application");
    vi.stubEnv("MONGODB_JOURNAL_URI", "");
    const { connectJournalDatabase } = await import("../src/lib/membership-journal-database");
    await expect(connectJournalDatabase()).rejects.toThrow("MONGODB_JOURNAL_URI");
    expect(database.construct).not.toHaveBeenCalled();
  });

  it("cleans up and retries a failed journal connection", async () => {
    vi.stubEnv("MONGODB_JOURNAL_URI", "mongodb://localhost/journal");
    database.connect.mockRejectedValueOnce(new Error("Journal connection failed"));
    const { connectJournalDatabase } = await import("../src/lib/membership-journal-database");
    await expect(connectJournalDatabase()).rejects.toThrow("Journal connection failed");
    expect(database.close).toHaveBeenCalledTimes(1);
    await expect(connectJournalDatabase()).resolves.toEqual({ name: "connected" });
    expect(database.construct).toHaveBeenCalledTimes(2);
  });

  it("opens the journal collection on the journal connection", async () => {
    vi.stubEnv("MONGODB_JOURNAL_URI", "mongodb://localhost/journal");
    const collection = vi.fn().mockReturnValue({ insertOne: vi.fn(), findOne: vi.fn(), find: vi.fn() });
    database.setClient.mockReturnValue({ db: { collection } });
    const { openMembershipJournal } = await import("../src/lib/membership-journal-database");
    const journal = await openMembershipJournal();
    expect(collection).toHaveBeenCalledWith("membershipjournal");
    expect(journal.append).toBeTypeOf("function");
  });
});
