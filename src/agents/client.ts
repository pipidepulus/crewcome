import type {
  AiGatewayConfig,
  AiGatewayRequest,
  AiGatewayResponse,
  ModelName,
  ReasoningEffort,
  AiGatewayMessage,
} from "./types";

export type {
  AiGatewayConfig,
  AiGatewayRequest,
  AiGatewayResponse,
  ModelName,
  ReasoningEffort,
};

/**
 * Vercel AI Gateway BYOK client for the OpenAI Responses API.
 *
 * Only the `openai/gpt-6-luna` model is supported. Model switching is not
 * permitted: if output fails Zod validation after one retry, report the
 * failure instead of presenting it as a valid result (per docs/ai-and-suppliers.md).
 *
 * This client is designed to work without live credentials: when `OPENAI_API_KEY`
 * is not configured, `generate()` throws a descriptive error rather than
 * silently failing or returning fabricated output.
 *
 * Human-in-the-loop is mandatory: this client only proposes drafts. It never
 * auto-approves attendance, alters raw telemetry, mutates allocations, or places
 * supplier orders.
 */
export function aiGatewayClient(config: AiGatewayConfig) {
  const apiKey = process.env.OPENAI_API_KEY;

  async function generate(request: AiGatewayRequest): Promise<AiGatewayResponse> {
    if (!apiKey) {
      throw new Error(
        "OPENAI_API_KEY is not configured. AI Gateway requests require a live OpenAI key.",
      );
    }

    if (request.model !== "openai/gpt-6-luna") {
      throw new Error(
        `Model "${request.model}" is not supported. Only "openai/gpt-6-luna" is permitted.`,
      );
    }

    try {
      const response = await fetch(`${config.baseUrl}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: request.model,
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
      });

      if (!response.ok) {
        throw new Error(
          `AI Gateway returned ${response.status}: ${await response.text()}`,
        );
      }

      const data = await response.json();

      return {
        model: "openai/gpt-6-luna",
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
          ? `AI Gateway request failed: ${cause.message}`
          : "AI Gateway request failed: unknown error",
      );
    }
  }

  return {
    generate,
  };
}
