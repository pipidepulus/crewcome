import type {
  OpenAIResponsesClient,
  OpenAIResponsesRequest,
  OpenAIResponsesResponse,
  ModelName,
  ReasoningEffort,
} from "./types";

export type {
  OpenAIResponsesClient,
  OpenAIResponsesRequest,
  OpenAIResponsesResponse,
  ModelName,
  ReasoningEffort,
};

const OPENAI_RESPONSES_ENDPOINT = "https://api.openai.com/v1/responses";
const DEFAULT_MODEL = "gpt-6-luna";
const OPENAI_REQUEST_TIMEOUT_MS = 30_000;

/**
 * Direct OpenAI Responses API client. Missing credentials and provider errors
 * are surfaced rather than replaced with fabricated output.
 *
 * Human-in-the-loop is mandatory: this client only proposes drafts. It never
 * auto-approves attendance, alters raw telemetry, mutates allocations, or places
 * supplier orders.
 */
export function openAIResponsesClient(): OpenAIResponsesClient {
  const apiKey = process.env.OPENAI_API_KEY;

  async function generate(
    request: OpenAIResponsesRequest,
  ): Promise<OpenAIResponsesResponse> {
    if (!apiKey) {
      throw new Error(
        "OPENAI_API_KEY is not configured. OpenAI Responses API requests require an OpenAI key.",
      );
    }

    const model = request.model || process.env.AI_MODEL || DEFAULT_MODEL;

    try {
      const response = await fetch(OPENAI_RESPONSES_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          input: request.input,
          ...(request.reasoningEffort && {
            reasoning: { effort: request.reasoningEffort },
          }),
          ...(request.text && {
            text: {
              format: request.text.format,
            },
          }),
        }),
        signal: AbortSignal.timeout(OPENAI_REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        throw new Error(
          `OpenAI Responses API returned ${response.status}: ${await response.text()}`,
        );
      }

      const data = await response.json();

      return {
        model: data.model ?? model,
        output: (data.output ?? []).map((item: unknown) => {
          const typed = item as {
            type?: string;
            role?: string;
            content?: Array<{
              type?: string;
              text?: string;
            }>;
          };
          return {
            type: "message",
            role: "assistant",
            content: (typed.content ?? []).map((c) => ({
              type: "output_text",
              text: c.text ?? "",
            })),
          };
        }),
        usage: {
          inputTokens: data.usage?.input_tokens ?? 0,
          outputTokens: data.usage?.output_tokens ?? 0,
        },
      };
    } catch (cause) {
      throw new Error(
        cause instanceof Error
          ? `OpenAI Responses API request failed: ${cause.message}`
          : "OpenAI Responses API request failed: unknown error",
      );
    }
  }

  return { generate };
}
