import {
  openAIResponsesClient,
  type OpenAIResponsesClient,
  type OpenAIResponsesRequest,
} from "./client";
import {
  FieldTriageResult,
  FieldTriageResultSchema,
  type AgentResult,
} from "./schemas";

/**
 * fieldTriageAgent triages field worker reports (attendance, production,
 * safety, material, other). It proposes an advisory triage result only; it
 * never mutates allocations or auto-approves anything. Output is validated
 * with Zod. One retry is allowed before reporting failure.
 */
export function fieldTriageAgent(client?: OpenAIResponsesClient) {
  const openAI = client ?? openAIResponsesClient();

  async function generateTriage(request: {
    reportId: string;
    projectId: string;
    rawReport: string;
  }): Promise<AgentResult<FieldTriageResult>> {
    const prompt = `You are a field report triage assistant for crewcome (construction operations).\nTriage the following field worker report.\n\nReport ID: ${request.reportId}\nProject: ${request.projectId}\nRaw report: ${request.rawReport}\n\nReturn ONLY a JSON object matching this schema exactly. Assign severity and category based on the report content. Provide a concise summary and recommended action. Flag for supervisor review when severity is high or critical, or when safety is involved. You propose advisory flags only; you never auto-approve attendance, alter raw telemetry, mutate allocations, or place supplier orders.`;
    const aiRequest: OpenAIResponsesRequest = {
      model: process.env.AI_MODEL ?? "gpt-6-luna",
      input: [{ role: "user", content: [{ type: "input_text", text: prompt }] }],
      reasoningEffort: "low",
      text: {
        format: {
          type: "json_schema",
          name: "field_triage_result",
          strict: true,
          schema: {
            type: "object",
            properties: {
              reportId: { type: "string" },
              projectId: { type: "string" },
              severity: { type: "string", enum: ["low", "medium", "high", "critical"] },
              category: { type: "string", enum: ["attendance", "production", "safety", "material", "other"] },
              summary: { type: "string" },
              recommendedAction: { type: "string" },
              requiresSupervisorReview: { type: "boolean" },
              advisoryFlags: { type: "array", items: { type: "string" } },
            },
            required: [
              "reportId",
              "projectId",
              "severity",
              "category",
              "summary",
              "recommendedAction",
              "requiresSupervisorReview",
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
        const response = await openAI.generate(aiRequest);
        const rawText = response.output
          .map((m) => m.content.map((c) => c.text).join(""))
          .join("\n");
        const parsed = JSON.parse(rawText);
        const draft = FieldTriageResultSchema.parse(parsed);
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
            `fieldTriageAgent: model output failed Zod validation after ${maxRetries + 1} attempt(s). Last error: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }

    throw new Error(
      `fieldTriageAgent: unexpected failure. Last error: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
    );
  }

  return {
    generateTriage,
  };
}
