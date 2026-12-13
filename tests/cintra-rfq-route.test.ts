import { beforeEach, expect, test, vi } from "vitest";

const dependencies = vi.hoisted(() => ({
  requireProjectAccess: vi.fn(),
  connectToDatabase: vi.fn(),
  findMaterialQuote: vi.fn(),
  claimCintraRfq: vi.fn(),
  submitCintraSupplyRfq: vi.fn(),
}));

vi.mock("@/lib/project-auth", () => ({
  requireProjectAccess: dependencies.requireProjectAccess,
}));
vi.mock("@/lib/project-access-repository", () => ({
  projectAccessRepository: {},
}));
vi.mock("@/lib/connect-mongodb", () => ({
  default: dependencies.connectToDatabase,
}));
vi.mock("@/lib/models/material-quote", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/models/material-quote")>()),
  MaterialQuote: {
    findOne: dependencies.findMaterialQuote,
    findOneAndUpdate: dependencies.claimCintraRfq,
  },
}));
vi.mock("@/integrations/us-suppliers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/integrations/us-suppliers")>()),
  submitCintraSupplyRfq: dependencies.submitCintraSupplyRfq,
}));

import { POST } from "../src/app/api/admin/projects/[id]/quotes/[quoteId]/cintra-rfq/route";

const quoteId = "0123456789abcdef01234567";
const checkedAt = new Date("2026-12-10T12:00:00.000Z");

function makeQuote(status = "requires-confirmation") {
  return {
    _id: { toString: () => quoteId },
    companyId: "company-1",
    projectId: "project-1",
    createdByUserId: "admin-1",
    title: "Concrete price research",
    query: "Portland cement",
    requestedQuantity: 24,
    requestedUnit: "bags",
    status: "draft",
    isNonBinding: true,
    aiSummary: "Cintra requires a confirmed RFQ.",
    advisoryFlags: [],
    aiModel: "gpt-6-luna",
    providerResults: [
      {
        source: "cintra_supply_mcp",
        status,
        checkedAt,
        items: [],
      },
    ],
    createdAt: checkedAt,
    updatedAt: checkedAt,
    save: vi.fn().mockResolvedValue(undefined),
  };
}

function makeRequest(body: unknown) {
  return new Request(
    `http://localhost/api/admin/projects/project-1/quotes/${quoteId}/cintra-rfq`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  dependencies.requireProjectAccess.mockResolvedValue({
    userId: "admin-1",
    companyId: "company-1",
    role: "admin",
    projectId: "project-1",
  });
  dependencies.connectToDatabase.mockResolvedValue(undefined);
  dependencies.claimCintraRfq.mockReturnValue({
    exec: vi.fn().mockResolvedValue(null),
  });
  dependencies.submitCintraSupplyRfq.mockResolvedValue({
    source: "cintra_supply_mcp",
    status: "pending",
    checkedAt,
    items: [],
    externalReference: "rfq-123",
    message: "Cintra RFQ submitted.",
  });
});

test("submits only after explicit confirmation and persists pending before the request", async () => {
  const quote = makeQuote();
  dependencies.findMaterialQuote.mockReturnValue({
    exec: vi.fn().mockResolvedValue(quote),
  });
  dependencies.claimCintraRfq.mockReturnValue({
    exec: vi.fn().mockImplementation(async () => {
      quote.providerResults[0].status = "pending";
      return quote;
    }),
  });
  dependencies.submitCintraSupplyRfq.mockImplementation(async (input) => {
    expect(quote.providerResults[0].status).toBe("pending");
    expect(input).toEqual({
      confirmed: true,
      query: "Portland cement",
      quantity: 24,
      unit: "bags",
      contactName: "Project admin",
      contactEmail: "admin@example.com",
    });
    return {
      source: "cintra_supply_mcp",
      status: "pending",
      checkedAt,
      items: [],
      externalReference: "rfq-123",
      message: "Cintra RFQ submitted.",
    };
  });

  const response = await POST(
    makeRequest({
      confirmed: true,
      contactName: "Project admin",
      contactEmail: "admin@example.com",
    }),
    {
      params: Promise.resolve({ id: "project-1", quoteId }),
    },
  );
  const body = await response.json();

  expect(response.status).toBe(202);
  expect(body.quote.providerResults[0]).toMatchObject({
    source: "cintra_supply_mcp",
    status: "pending",
    externalReference: "rfq-123",
  });
  expect(dependencies.claimCintraRfq).toHaveBeenCalledWith(
    expect.objectContaining({
      _id: quoteId,
      companyId: "company-1",
      projectId: "project-1",
      providerResults: {
        $elemMatch: {
          source: "cintra_supply_mcp",
          status: "requires-confirmation",
        },
      },
    }),
    expect.objectContaining({
      $set: expect.objectContaining({
        "providerResults.$.status": "pending",
      }),
    }),
    expect.objectContaining({ new: true }),
  );
  expect(quote.save).toHaveBeenCalledTimes(1);
  expect(dependencies.submitCintraSupplyRfq).toHaveBeenCalledTimes(1);
});

test("rejects unconfirmed or client-priced RFQ requests before contacting Cintra", async () => {
  const response = await POST(
    makeRequest({
      confirmed: false,
      contactName: "Project admin",
      contactEmail: "admin@example.com",
      priceUsd: 1,
    }),
    {
      params: Promise.resolve({ id: "project-1", quoteId }),
    },
  );

  expect(response.status).toBe(400);
  expect(dependencies.findMaterialQuote).not.toHaveBeenCalled();
  expect(dependencies.submitCintraSupplyRfq).not.toHaveBeenCalled();
});

test("blocks duplicate submissions once a Cintra request is pending", async () => {
  const quote = makeQuote("pending");
  dependencies.findMaterialQuote.mockReturnValue({
    exec: vi.fn().mockResolvedValue(quote),
  });

  const response = await POST(
    makeRequest({
      confirmed: true,
      contactName: "Project admin",
      contactEmail: "admin@example.com",
    }),
    {
      params: Promise.resolve({ id: "project-1", quoteId }),
    },
  );

  expect(response.status).toBe(409);
  expect(dependencies.submitCintraSupplyRfq).not.toHaveBeenCalled();
});

test("atomically claims a Cintra RFQ so concurrent confirmations submit only once", async () => {
  let readCount = 0;
  let releaseReads: (() => void) | undefined;
  const bothReadsReady = new Promise<void>((resolve) => {
    releaseReads = resolve;
  });
  dependencies.findMaterialQuote.mockImplementation(() => {
    const quote = makeQuote();
    return {
      exec: vi.fn(async () => {
        readCount += 1;
        if (readCount === 2) releaseReads?.();
        await bothReadsReady;
        return quote;
      }),
    };
  });

  let claimed = false;
  dependencies.claimCintraRfq.mockImplementation(() => ({
    exec: vi.fn().mockImplementation(async () => {
      if (claimed) return null;
      claimed = true;
      return makeQuote("pending");
    }),
  }));

  const sendRequest = () =>
    POST(
      makeRequest({
        confirmed: true,
        contactName: "Project admin",
        contactEmail: "admin@example.com",
      }),
      {
        params: Promise.resolve({ id: "project-1", quoteId }),
      },
    );
  const responses = await Promise.all([sendRequest(), sendRequest()]);

  expect(responses.map((response) => response.status).sort((a, b) => a - b)).toEqual([
    202,
    409,
  ]);
  expect(dependencies.claimCintraRfq).toHaveBeenCalledTimes(2);
  expect(dependencies.submitCintraSupplyRfq).toHaveBeenCalledTimes(1);
});
