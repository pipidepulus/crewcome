import { expect, test, vi } from "vitest";
import {
  openAIResponsesClient,
  type OpenAIResponsesRequest,
  type OpenAIResponsesResponse,
  type ModelName,
} from "../src/agents/client";

test("openAIResponsesClient sends the configured model to the direct Responses API", async () => {
  const originalKey = process.env.OPENAI_API_KEY;
  const originalFetch = globalThis.fetch;
  const fetchMock = vi.fn<typeof fetch>(async () =>
    new Response(
      JSON.stringify({
        model: "gpt-6-luna",
        output: [
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: "{}" }],
          },
        ],
        usage: { input_tokens: 3, output_tokens: 2 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ),
  );
  const input = [
    { role: "user" as const, content: [{ type: "input_text" as const, text: "Test" }] },
  ];

  process.env.OPENAI_API_KEY = "test-openai-key";
  globalThis.fetch = fetchMock;

  try {
    const client = openAIResponsesClient();
    const response = await client.generate({ model: "gpt-6-luna", input });
    const [, options] = fetchMock.mock.calls[0] ?? [];

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.openai.com/v1/responses",
      expect.objectContaining({
        method: "POST",
        headers: {
          Authorization: "Bearer test-openai-key",
          "Content-Type": "application/json",
        },
      }),
    );
    expect(JSON.parse(String(options?.body))).toMatchObject({
      model: "gpt-6-luna",
      input,
    });
    expect(JSON.parse(String(options?.body))).not.toHaveProperty("tools");
    expect(JSON.parse(String(options?.body))).not.toHaveProperty("tool_choice");
    expect(JSON.parse(String(options?.body))).not.toHaveProperty("include");
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(response.model).toBe("gpt-6-luna");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = originalKey;
    }
  }
});

test("openAIResponsesClient sends required web search and preserves citation sources", async () => {
  const originalKey = process.env.OPENAI_API_KEY;
  const originalFetch = globalThis.fetch;
  const firstSource = {
    title: "Materials Supplier",
    url: "https://materials.example/products/concrete",
  };
  const sourceWithoutTitle = {
    url: "https://unlabeled-supplier.example/listing",
  };
  const annotationOnlyUrl = "https://annotation-only.example/page";
  const sources = [firstSource, sourceWithoutTitle];
  const fetchMock = vi.fn<typeof fetch>(async () =>
    new Response(
      JSON.stringify({
        model: "gpt-6-luna",
        output: [
          {
            type: "web_search_call",
            status: "completed",
            action: { type: "search", sources },
          },
          {
            type: "message",
            role: "assistant",
            content: [
              {
                type: "output_text",
                text: "{}",
                annotations: [
                  {
                    type: "url_citation",
                        title: firstSource.title,
                        url: firstSource.url,
                  },
                  {
                        type: "url_citation",
                        url: annotationOnlyUrl,
                  },
                ],
              },
            ],
          },
        ],
        usage: { input_tokens: 3, output_tokens: 2 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ),
  );

  process.env.OPENAI_API_KEY = "test-openai-key";
  globalThis.fetch = fetchMock;

  try {
    const client = openAIResponsesClient();
    const response = await client.generate({
      model: "gpt-6-luna",
      input: [
        {
          role: "user",
          content: [{ type: "input_text", text: "Research material prices" }],
        },
      ],
      tools: [
        {
          type: "web_search",
          search_context_size: "medium",
          user_location: { type: "approximate", country: "US" },
        },
      ],
      toolChoice: "required",
      include: ["web_search_call.action.sources"],
      maxToolCalls: 16,
    });
    const [, options] = fetchMock.mock.calls[0] ?? [];
    const requestBody = JSON.parse(String(options?.body));

    expect(requestBody).toMatchObject({
      tools: [
        {
          type: "web_search",
          search_context_size: "medium",
          user_location: { type: "approximate", country: "US" },
        },
      ],
      tool_choice: "required",
      include: ["web_search_call.action.sources"],
      max_tool_calls: 16,
    });
    expect(response.webSearchUsed).toBe(true);
    expect(response.webSearchSources).toEqual([
      firstSource,
      {
        title: "unlabeled-supplier.example",
        url: sourceWithoutTitle.url,
      },
    ]);
    expect(response.output).toHaveLength(1);
    expect(response.output[0]?.content[0]?.annotations).toEqual([
      {
        type: "url_citation",
        title: firstSource.title,
        url: firstSource.url,
      },
      {
        type: "url_citation",
        url: annotationOnlyUrl,
      },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = originalKey;
    }
  }
});

test("ModelName uses the direct OpenAI model ID", () => {
  const valid: ModelName = "gpt-6-luna";
  expect(valid).toBe("gpt-6-luna");
});

test("openAIResponsesClient throws when no API key is configured", async () => {
  const originalKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  const client = openAIResponsesClient();

  try {
    await expect(
      client.generate({
        model: "gpt-6-luna",
        input: [
          {
            role: "user",
            content: [{ type: "input_text", text: "Extract work package from note" }],
          },
        ],
        reasoningEffort: "low",
      }),
    ).rejects.toThrow(/OPENAI_API_KEY|not configured/i);
  } finally {
    if (originalKey !== undefined) {
      process.env.OPENAI_API_KEY = originalKey;
    } else {
      delete process.env.OPENAI_API_KEY;
    }
  }
});

test("OpenAIResponsesResponse shape requires model, output, and usage", () => {
  const response: OpenAIResponsesResponse = {
    model: "gpt-6-luna",
    output: [
      {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: "Draft quote assembled" }],
      },
    ],
    usage: { inputTokens: 100, outputTokens: 50 },
  };
  expect(response.model).toBe("gpt-6-luna");
  expect(response.output[0].role).toBe("assistant");
  expect(response.usage.inputTokens).toBe(100);
  expect(response.usage.outputTokens).toBe(50);
});

test("OpenAIResponsesRequest supports json_schema strict format", () => {
  const request: OpenAIResponsesRequest = {
    model: "gpt-6-luna",
    input: [{ role: "user", content: [{ type: "input_text", text: "Test input" }] }],
    reasoningEffort: "medium",
    text: {
      format: {
        type: "json_schema",
        name: "material_quote_draft",
        strict: true,
        schema: {
          type: "object",
          properties: {
            workPackageId: { type: "string" },
            completedQuantity: { type: "number" },
            unit: { type: "string" },
          },
          required: ["workPackageId", "completedQuantity", "unit"],
          additionalProperties: false,
        },
      },
    },
  };
  expect(request.model).toBe("gpt-6-luna");
  expect(request.text?.format?.type).toBe("json_schema");
  expect(request.text?.format?.strict).toBe(true);
  expect(request.reasoningEffort).toBe("medium");
});
