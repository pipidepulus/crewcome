import { aiGatewayClient, type AiGatewayRequest } from "./client";
import {
  MaterialQuoteDraft,
  MaterialQuoteDraftSchema,
  type AgentConfig,
  type AgentResult,
} from "./schemas";

export interface GatewayClient {
  generate(request: AiGatewayRequest): Promise<{
    model: string;
    output: Array<{
      type: string;
      role: string;
      content: Array<{ type: string; text: string }>;
    }>;
    usage: { inputTokens: number; outputTokens: number };
  }>;
}

/**
 * materialQuoteAgent proposes non-binding material price quotes for a work
 * package. It never places orders or manages inventory. Output is assembled
 * with json_schema strict format and validated with Zod. One retry is allowed
 * before reporting failure.
 */
export function materialQuoteAgent(config: AgentConfig, client?: GatewayClient) {
  const gateway = client ?? aiGatewayClient(config);

  async function generateDraft(request: {
    workPackageId: string;
    completedQuantity: number;
    unit: "CY" | "SF" | "ST" | "LF" | "EA";
    supplierSource: "estimation-pro" | "serpapi-home-depot" | "zinc-mcp";
    notes?: string;
  }): Promise<AgentResult<MaterialQuoteDraft>> {
    const prompt = `You are a material quoting assistant for crewcome (construction operations).\nPropose a NON-BINDING material price draft for the following work package.\n\nWork package: ${request.workPackageId}\nCompleted quantity: ${request.completedQuantity}\nUnit: ${request.unit}\nSupplier source: ${request.supplierSource}\n${request.notes ? `Notes: ${request.notes}` : ""}\n\nReturn ONLY a JSON object matching this schema exactly. Do not place orders, do not manage inventory, do not invent prices from unavailable sources. If a price source is unavailable, report it in advisoryFlags with priceUsd 0 and isNonBinding true.`;
    const aiRequest: AiGatewayRequest = {
      model: process.env.AI_MODEL ?? "openai/gpt-6-luna",
      input: [{ role: "user", content: [{ type: "input_text", text: prompt }] }],
      reasoningEffort: "low",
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
              supplierSource: { type: "string" },
              priceUsd: { type: "number" },
              isNonBinding: { type: "boolean" },
              advisoryFlags: { type: "array", items: { type: "string" } },
            },
            required: [
              "workPackageId",
              "completedQuantity",
              "unit",
              "supplierSource",
              "priceUsd",
              "isNonBinding",
            ],
            additionalProperties: false,
          },
        },
      },
    };

    let lastError: unknown = null;
    let retries = 0;
    const maxRetries = 1;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const response = await gateway.generate(aiRequest);
        const rawText = response.output
          .map((m) => m.content.map((c) => c.text).join(""))
          .join("\n");
        const parsed = JSON.parse(rawText);
        const draft = MaterialQuoteDraftSchema.parse(parsed);
        return {
          draft,
          model: response.model as "openai/gpt-6-luna",
          validated: true,
          retries,
          advisoryOnly: true,
        };
      } catch (error) {
        lastError = error;
        retries = attempt + 1;
        if (attempt === maxRetries) {
          throw new Error(
            `materialQuoteAgent: model output failed Zod validation after ${maxRetries + 1} attempt(s). Last error: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }

    throw new Error(
      `materialQuoteAgent: unexpected failure. Last error: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
    );
  }

  return {
    generateDraft,
  };
}
