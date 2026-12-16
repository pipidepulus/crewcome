import { expect, test, vi } from "vitest";
import { materialQuoteAgent } from "../src/agents/material-quote-agent";
import type {
  OpenAIResponsesClient,
  OpenAIResponsesResponse,
} from "../src/agents/client";

const source = {
  title: "Materials Supplier",
  url: "https://materials.example/products/concrete",
};

const materials = [
  {
    materialId: "ready-mix-concrete-4000-psi" as const,
    label: "Ready-mix concrete, 4,000 PSI",
    quantity: 24,
    unit: "CY",
  },
];

function makeResponse(
  payload: Record<string, unknown>,
  overrides: Partial<OpenAIResponsesResponse> = {},
): OpenAIResponsesResponse {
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
    webSearchUsed: true,
    webSearchSources: [source],
    ...overrides,
  };
}

function draft(
  priceText = "$165.00 per cubic yard",
  sourceUrl = source.url,
) {
  return {
    summary: "The report lists public prices exactly as shown by their sources.",
    advisoryFlags: ["Prices and availability may change."],
    materials: [
      {
        materialId: "ready-mix-concrete-4000-psi",
        findings: [
          {
            item: "Ready-mix concrete, 4,000 PSI",
            priceText,
            sourceUrl,
          },
        ],
      },
    ],
  };
}

test("requires web search and returns only price findings linked to returned sources", async () => {
  const generate = vi.fn<OpenAIResponsesClient["generate"]>(async () =>
    makeResponse(draft()),
  );
  const agent = materialQuoteAgent({
    generate,
  });

  const result = await agent.generateResearch({ materials });
  const request = generate.mock.calls[0]?.[0];
  const prompt = request?.input[0]?.content[0]?.text ?? "";

  expect(result.draft.materials).toEqual([
    {
      materialId: "ready-mix-concrete-4000-psi",
      findings: [
        {
          item: "Ready-mix concrete, 4,000 PSI",
          priceText: "$165.00 per cubic yard",
          sourceTitle: "Materials Supplier",
          sourceUrl: source.url,
        },
      ],
    },
  ]);
  expect(request).toMatchObject({
    model: "gpt-6-luna",
    tools: [
      expect.objectContaining({
        type: "web_search",
        search_context_size: "medium",
        user_location: { type: "approximate", country: "US" },
      }),
    ],
    toolChoice: "required",
    include: ["web_search_call.action.sources"],
    maxToolCalls: 16,
    text: {
      format: expect.objectContaining({
        name: "material_web_price_research",
        strict: true,
      }),
    },
  });
  expect(JSON.stringify(request)).toContain("Ready-mix concrete, 4,000 PSI");
  expect(prompt).toContain('"quantity":24');
});

test("rejects a price citation not returned by the web-search response", async () => {
  const generate = vi.fn(async () => makeResponse(
    draft("$165.00 per cubic yard", "https://unrelated.example/price"),
  ));
  const agent = materialQuoteAgent({
    generate: generate as unknown as OpenAIResponsesClient["generate"],
  });

  await expect(agent.generateResearch({ materials })).rejects.toThrow(
    /not returned by web search/i,
  );
  expect(generate).toHaveBeenCalledTimes(2);
});

test("rejects prices without an explicit USD marker", async () => {
  const generate = vi.fn(async () => makeResponse(draft("165 per cubic yard")));
  const agent = materialQuoteAgent({
    generate: generate as unknown as OpenAIResponsesClient["generate"],
  });

  await expect(agent.generateResearch({ materials })).rejects.toThrow(
    /USD|price/i,
  );
  expect(generate).toHaveBeenCalledTimes(2);
});

test("requires a completed web-search call", async () => {
  const generate = vi.fn(async () =>
    makeResponse(draft(), { webSearchUsed: false }),
  );
  const agent = materialQuoteAgent({
    generate: generate as unknown as OpenAIResponsesClient["generate"],
  });

  await expect(agent.generateResearch({ materials })).rejects.toThrow(
    /web search/i,
  );
  expect(generate).toHaveBeenCalledTimes(2);
});

test("rejects missing or duplicate material results", async () => {
  const generate = vi.fn(async () =>
    makeResponse({
      ...draft(),
      materials: [
        {
          materialId: "ready-mix-concrete-4000-psi",
          findings: [],
        },
        {
          materialId: "ready-mix-concrete-4000-psi",
          findings: [],
        },
      ],
    }),
  );
  const agent = materialQuoteAgent({
    generate: generate as unknown as OpenAIResponsesClient["generate"],
  });

  await expect(agent.generateResearch({ materials })).rejects.toThrow(
    /material/i,
  );
  expect(generate).toHaveBeenCalledTimes(2);
});
