import {
  openAIResponsesClient,
  type OpenAIResponsesClient,
  type OpenAIResponsesRequest,
} from "./client";
import {
  MaterialWebResearchDraftSchema,
  type AgentResult,
  type MaterialWebResearchDraft,
  type MaterialWebResearchResult,
} from "./schemas";
import type { MaterialResearchMaterialId } from "../lib/material-research";

interface MaterialResearchInput {
  materialId: MaterialResearchMaterialId;
  label: string;
  quantity: number;
  unit: string;
}

interface MaterialResearchRequest {
  materials: MaterialResearchInput[];
}

/**
 * Searches public US listings and returns only explicit, cited prices.
 * The agent does not calculate totals, convert units, or issue supplier quotes.
 */
export function materialQuoteAgent(client?: OpenAIResponsesClient) {
  const openAI = client ?? openAIResponsesClient();

  async function generateResearch(
    request: MaterialResearchRequest,
  ): Promise<AgentResult<MaterialWebResearchResult>> {
    const prompt = `Prepare an internal, non-binding construction material price-research report for Crewcome.\n\nUse web_search to research every selected material on public US retail, distributor, or supplier websites. The current date is ${new Date().toISOString().slice(0, 10)}.\n\nFor each material, include at most three listings. Return a listed price only when the source explicitly displays a USD amount. Copy the displayed price and its sale basis as-is; do not estimate, infer, calculate totals, multiply by requested quantity, add taxes or shipping, convert units, or compare prices. The requested quantity is context only. Include only source URLs returned by web_search. If no explicit USD price is found, return an empty findings array for that material. Do not put price amounts in the summary or advisory flags. Do not describe a listing as a formal supplier quote.\n\nSelected materials: ${JSON.stringify(request.materials)}\n\nReturn exactly one materials entry for every selected materialId, including entries with no findings.`;
    const aiRequest: OpenAIResponsesRequest = {
      model: process.env.AI_MODEL ?? "gpt-6-luna",
      input: [{ role: "user", content: [{ type: "input_text", text: prompt }] }],
      reasoningEffort: "low",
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
      text: {
        format: {
          type: "json_schema",
          name: "material_web_price_research",
          strict: true,
          schema: {
            type: "object",
            properties: {
              summary: { type: "string" },
              advisoryFlags: {
                type: "array",
                items: { type: "string" },
              },
              materials: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    materialId: { type: "string" },
                    findings: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          item: { type: "string" },
                          priceText: { type: "string" },
                          sourceUrl: { type: "string" },
                        },
                        required: ["item", "priceText", "sourceUrl"],
                        additionalProperties: false,
                      },
                    },
                  },
                  required: ["materialId", "findings"],
                  additionalProperties: false,
                },
              },
            },
            required: ["summary", "advisoryFlags", "materials"],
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
        if (response.webSearchUsed !== true) {
          throw new Error("OpenAI response did not complete a web search.");
        }

        const rawText = response.output
          .map((message) => message.content.map((content) => content.text).join(""))
          .join("\n");
        const parsed = MaterialWebResearchDraftSchema.parse(
          JSON.parse(rawText),
        );
        validateMaterialCoverage(parsed, request.materials);

        const sourcesByUrl = new Map(
          (response.webSearchSources ?? []).map((source) => [
            source.url,
            source,
          ]),
        );
        const draft: MaterialWebResearchResult = {
          ...parsed,
          materials: parsed.materials.map((material) => ({
            ...material,
            findings: material.findings.map((finding) => {
              const source = sourcesByUrl.get(finding.sourceUrl);
              if (!source) {
                throw new Error(
                  `Price finding cites a URL not returned by web search: ${finding.sourceUrl}`,
                );
              }
              return {
                ...finding,
                sourceTitle: source.title,
              };
            }),
          })),
        };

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
            `materialQuoteAgent: web research failed validation after ${maxRetries + 1} attempt(s). Last error: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }

    throw new Error(
      `materialQuoteAgent: unexpected failure. Last error: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
    );
  }

  return { generateResearch };
}

function validateMaterialCoverage(
  draft: MaterialWebResearchDraft,
  requestedMaterials: MaterialResearchInput[],
): void {
  const requestedIds = new Set(
    requestedMaterials.map((material) => material.materialId),
  );
  const returnedIds = new Set(draft.materials.map((material) => material.materialId));

  if (
    returnedIds.size !== draft.materials.length ||
    requestedIds.size !== returnedIds.size ||
    [...requestedIds].some((materialId) => !returnedIds.has(materialId))
  ) {
    throw new Error(
      "Research output must contain exactly one result for every selected material.",
    );
  }
}
