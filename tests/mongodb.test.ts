import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({
  construct: vi.fn(),
  connect: vi.fn(),
  close: vi.fn(),
  setClient: vi.fn(),
  createConnection: vi.fn(),
  attach: vi.fn(),
  waitUntil: vi.fn(),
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
vi.mock("@vercel/functions", () => ({
  attachDatabasePool: database.attach,
  waitUntil: database.waitUntil,
}));

describe("MongoDB connection", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    database.connect.mockResolvedValue(undefined);
    database.close.mockResolvedValue(undefined);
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

  it("shares an attached connection between concurrent callers", async () => {
    vi.stubEnv("MONGODB_URI", "mongodb://localhost/test");
    const { connectDatabase } = await import("../src/lib/mongodb");
    const [first, second] = await Promise.all([connectDatabase(), connectDatabase()]);
    expect(first).toBe(second);
    expect(database.construct).toHaveBeenCalledTimes(1);
    expect(database.construct).toHaveBeenCalledWith("mongodb://localhost/test", {
      maxIdleTimeMS: 10000,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 5000,
    });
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

  it("uses a separate journal connection with bounded connection and socket waits", async () => {
    vi.stubEnv("MONGODB_URI", "mongodb://localhost/application");
    vi.stubEnv("MONGODB_JOURNAL_URI", "mongodb://localhost/journal");
    const { connectJournalDatabase } = await import("../src/lib/membership-journal-database");
    const [first, second] = await Promise.all([connectJournalDatabase(), connectJournalDatabase()]);
    expect(first).toBe(second);
    expect(database.construct).toHaveBeenCalledTimes(1);
    expect(database.construct).toHaveBeenCalledWith(
      "mongodb://localhost/journal",
      expect.objectContaining({
        serverSelectionTimeoutMS: 5000,
        waitQueueTimeoutMS: 5000,
        socketTimeoutMS: 5000,
      }),
    );
    expect(database.attach).toHaveBeenCalledTimes(1);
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

  it("times out a stalled journal connection and closes it before allowing a retry", async () => {
    vi.useFakeTimers();
    vi.stubEnv("MONGODB_JOURNAL_URI", "mongodb+srv://example.invalid/journal");
    let finishConnection: () => void = () => {};
    database.connect.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finishConnection = resolve;
    }));
    const { connectJournalDatabase } = await import("../src/lib/membership-journal-database");
    const first = connectJournalDatabase();
    const second = connectJournalDatabase();
    const firstFailure = expect(first).rejects.toThrow("connection timed out");
    const secondFailure = expect(second).rejects.toThrow("connection timed out");
    await vi.advanceTimersByTimeAsync(5000);
    await Promise.all([firstFailure, secondFailure]);
    expect(database.waitUntil).toHaveBeenCalledTimes(1);
    const cleanup: Promise<void> = database.waitUntil.mock.calls[0][0];
    await expect(connectJournalDatabase()).rejects.toThrow("cleanup is pending");
    expect(database.construct).toHaveBeenCalledTimes(1);
    expect(database.close).not.toHaveBeenCalled();

    finishConnection();
    await cleanup;
    expect(database.close).toHaveBeenCalledTimes(1);
    await expect(connectJournalDatabase()).resolves.toEqual({ name: "connected" });
    expect(database.construct).toHaveBeenCalledTimes(2);
  });

  it("blocks retries and reports a late cleanup failure", async () => {
    vi.useFakeTimers();
    vi.stubEnv("MONGODB_JOURNAL_URI", "mongodb+srv://example.invalid/journal");
    vi.spyOn(console, "error").mockImplementation(() => {});
    let finishConnection: () => void = () => {};
    database.connect.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finishConnection = resolve;
    }));
    database.close.mockRejectedValueOnce(new Error("Late cleanup failed"));
    const { connectJournalDatabase } = await import("../src/lib/membership-journal-database");
    const failure = expect(connectJournalDatabase()).rejects.toThrow("connection timed out");
    await vi.advanceTimersByTimeAsync(5000);
    await failure;
    finishConnection();
    await vi.waitFor(() => expect(console.error).toHaveBeenCalled());
    await expect(connectJournalDatabase()).rejects.toMatchObject({
      message: "Journal connection cleanup failed",
      cause: expect.objectContaining({ message: "Late cleanup failed" }),
    });
    expect(database.construct).toHaveBeenCalledTimes(1);
  });

  it("cleans up after a timed-out connection eventually fails", async () => {
    vi.useFakeTimers();
    vi.stubEnv("MONGODB_JOURNAL_URI", "mongodb+srv://example.invalid/journal");
    let failConnection: (error: Error) => void = () => {};
    database.connect.mockImplementationOnce(() => new Promise<void>((_, reject) => {
      failConnection = reject;
    }));
    const { connectJournalDatabase } = await import("../src/lib/membership-journal-database");
    const failure = expect(connectJournalDatabase()).rejects.toThrow("connection timed out");
    await vi.advanceTimersByTimeAsync(5000);
    await failure;
    failConnection(new Error("Late DNS failure"));
    await vi.waitFor(() => expect(database.close).toHaveBeenCalledTimes(1));
    await expect(connectJournalDatabase()).resolves.toEqual({ name: "connected" });
  });
});
