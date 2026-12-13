import { expect, test, vi } from "vitest";
import { materialQuoteAgent } from "../src/agents/material-quote-agent";
import type {
  OpenAIResponsesClient,
  OpenAIResponsesRequest,
} from "../src/agents/client";

function makeResponse(payload: Record<string, unknown>) {
  return {
    model: "gpt-6-luna",
    output: [
      {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: JSON.stringify(payload) }],
      },
    ],
    usage: { inputTokens: 50, outputTokens: 30 },
  };
}

const request = {
  query: "ready-mix concrete",
  sources: [
    {
      source: "zinc_mcp" as const,
      status: "available" as const,
      items: [
        {
          item: "Ready-mix concrete",
          unit: "CY",
          kind: "catalog_price" as const,
        },
      ],
    },
  ],
};

test("summarizes provider metadata without sending or returning prices", async () => {
  const generate = vi.fn(async (request: OpenAIResponsesRequest) => {
    void request;
    return makeResponse({
      summary: "One provider returned a ready-mix catalog result.",
      advisoryFlags: [],
    });
  });
  const agent = materialQuoteAgent({
    generate: generate as unknown as OpenAIResponsesClient["generate"],
  });

  const result = await agent.generateSummary(request);
  const serializedRequest = JSON.stringify(generate.mock.calls[0]?.[0]);

  expect(result.draft).toEqual({
    summary: "One provider returned a ready-mix catalog result.",
    advisoryFlags: [],
  });
  expect(serializedRequest).not.toContain("priceUsd");
  expect(serializedRequest).not.toContain("unit_price");
  expect(generate).toHaveBeenCalledWith(
    expect.objectContaining({
      text: expect.objectContaining({
        format: expect.objectContaining({
          name: "material_price_research_summary",
          strict: true,
          schema: expect.objectContaining({ additionalProperties: false }),
        }),
      }),
    }),
  );
});

test("rejects model-authored price fields after the single retry", async () => {
  const generate = vi.fn(async (request: OpenAIResponsesRequest) => {
    void request;
    return makeResponse({
      summary: "A model-authored price must not be accepted.",
      advisoryFlags: [],
      priceUsd: 999,
    });
  });
  const agent = materialQuoteAgent({
    generate: generate as unknown as OpenAIResponsesClient["generate"],
  });

  await expect(agent.generateSummary(request)).rejects.toThrow(
    /failed Zod validation/,
  );
  expect(generate).toHaveBeenCalledTimes(2);
});

test("rejects price claims in model-authored summaries and advisory flags", async () => {
  for (const payload of [
    {
      summary: "A provider listed a unit price of $999 per bag.",
      advisoryFlags: [],
    },
    {
      summary: "One provider returned usable item data.",
      advisoryFlags: ["The estimated price is USD 999 per bag."],
    },
    {
      summary: "The unit costs 42 per bag.",
      advisoryFlags: [],
    },
    {
      summary: "Concrete mix is listed at 42 per bag.",
      advisoryFlags: [],
    },
    {
      summary: "It comes to 42 per bag.",
      advisoryFlags: [],
    },
    {
      summary: "One source returned item data.",
      advisoryFlags: ["The material costs forty-two dollars per bag."],
    },
  ]) {
    const generate = vi.fn(async (request: OpenAIResponsesRequest) => {
      void request;
      return makeResponse(payload);
    });
    const agent = materialQuoteAgent({
      generate: generate as unknown as OpenAIResponsesClient["generate"],
    });

    await expect(agent.generateSummary(request)).rejects.toThrow(
      /failed Zod validation/,
    );
    expect(generate).toHaveBeenCalledTimes(2);
  }
});
