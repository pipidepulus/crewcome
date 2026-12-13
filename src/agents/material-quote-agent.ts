import {
  openAIResponsesClient,
  type OpenAIResponsesClient,
  type OpenAIResponsesRequest,
} from "./client";
import {
  MaterialPriceResearchSummary,
  MaterialPriceResearchSummarySchema,
  type AgentResult,
} from "./schemas";
import type {
  SupplierItemPrice,
  SupplierPriceResult,
} from "../integrations/us-suppliers/types";

type MaterialResearchSource = Pick<
  SupplierPriceResult,
  "source" | "status" | "message"
> & {
  items: Array<Pick<SupplierItemPrice, "item" | "unit" | "kind">>;
};

interface MaterialResearchRequest {
  query: string;
  sources: MaterialResearchSource[];
}

/**
 * materialQuoteAgent summarizes provider-sourced price research. Price values
 * stay outside the model input and output; they are stored directly from the
 * provider adapters. One retry is allowed before reporting validation failure.
 */
export function materialQuoteAgent(client?: OpenAIResponsesClient) {
  const openAI = client ?? openAIResponsesClient();

  async function generateSummary(
    request: MaterialResearchRequest,
  ): Promise<AgentResult<MaterialPriceResearchSummary>> {
    const sourceOverview = request.sources.map((source) => ({
      source: source.source,
      status: source.status,
      message: source.message,
      items: source.items.map(({ item, unit, kind }) => ({ item, unit, kind })),
    }));
    const prompt = `You compile a concise internal, non-binding construction price-research report for Crewcome.\n\nSearch query: ${request.query}\nProvider results (prices are deliberately omitted): ${JSON.stringify(sourceOverview)}\n\nSummarize which sources returned usable item data and which sources are unavailable, pending, or not applicable. Do not calculate, infer, repeat, or invent prices. Do not claim a supplier-issued quote unless a provider result is explicitly a supplier_quote. Never place orders or manage inventory. Return only the summary and advisory flags in the requested schema.`;
    const aiRequest: OpenAIResponsesRequest = {
      model: process.env.AI_MODEL ?? "gpt-6-luna",
      input: [{ role: "user", content: [{ type: "input_text", text: prompt }] }],
      reasoningEffort: "low",
      text: {
        format: {
          type: "json_schema",
          name: "material_price_research_summary",
          strict: true,
          schema: {
            type: "object",
            properties: {
              summary: { type: "string" },
              advisoryFlags: {
                type: "array",
                items: { type: "string" },
              },
            },
            required: ["summary", "advisoryFlags"],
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
        const response = await openAI.generate(aiRequest);
        const rawText = response.output
          .map((m) => m.content.map((c) => c.text).join(""))
          .join("\n");
        const parsed = JSON.parse(rawText);
        const draft = MaterialPriceResearchSummarySchema.parse(parsed);
        return {
          draft,
          model: response.model,
          validated: true,
          retries,
          advisoryOnly: true,
        };
      } catch (error) {
        lastError = error;
        retries = attempt + 1;
        if (attempt === maxRetries) {
          throw new Error(
            `materialQuoteAgent: summary failed Zod validation after ${maxRetries + 1} attempt(s). Last error: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }

    throw new Error(
      `materialQuoteAgent: unexpected failure. Last error: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
    );
  }

  return { generateSummary };
}
