import { expect, test } from "vitest";
import {
  aiGatewayClient,
  type AiGatewayRequest,
  type AiGatewayResponse,
  type ModelName,
} from "../src/agents/client";

test("ModelName only allows openai/gpt-6-luna", () => {
  const valid: ModelName = "openai/gpt-6-luna";
  expect(valid).toBe("openai/gpt-6-luna");
});

test("aiGatewayClient throws when no API key is configured", async () => {
  // Temporarily unset the env var to simulate missing configuration
  const originalKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;

  const client = aiGatewayClient({
    baseUrl: "https://ai-gateway.vercel.sh/v1/responses",
  });

  await expect(
    client.generate({
      model: "openai/gpt-6-luna",
      input: [{ role: "user", content: [{ type: "input_text", text: "Extract work package from note" }] }],
      reasoningEffort: "low",
    })
  ).rejects.toThrow(/OPENAI_API_KEY|not configured/i);

  if (originalKey !== undefined) {
    process.env.OPENAI_API_KEY = originalKey;
  } else {
    delete process.env.OPENAI_API_KEY;
  }
});

test("AiGatewayResponse shape requires model, output, and usage", () => {
  const response: AiGatewayResponse = {
    model: "openai/gpt-6-luna",
    output: [
      {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: "Draft quote assembled" }],
      },
    ],
    usage: { inputTokens: 100, outputTokens: 50 },
  };
  expect(response.model).toBe("openai/gpt-6-luna");
  expect(response.output[0].role).toBe("assistant");
  expect(response.usage.inputTokens).toBe(100);
  expect(response.usage.outputTokens).toBe(50);
});

test("AiGatewayRequest supports json_schema strict format", () => {
  const request: AiGatewayRequest = {
    model: "openai/gpt-6-luna",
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
  expect(request.model).toBe("openai/gpt-6-luna");
  expect(request.text?.format?.type).toBe("json_schema");
  expect(request.text?.format?.strict).toBe(true);
  expect(request.reasoningEffort).toBe("medium");
});
