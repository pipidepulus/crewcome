import type {
  OpenAIResponsesClient,
  OpenAIResponsesRequest,
  OpenAIResponsesResponse,
  ModelName,
  ReasoningEffort,
  OpenAIResponsesAnnotation,
  OpenAIWebSearchSource,
} from "./types";

export type {
  OpenAIResponsesClient,
  OpenAIResponsesRequest,
  OpenAIResponsesResponse,
  ModelName,
  ReasoningEffort,
  OpenAIResponsesAnnotation,
  OpenAIWebSearchSource,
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
          ...(request.tools && { tools: request.tools }),
          ...(request.toolChoice && { tool_choice: request.toolChoice }),
          ...(request.include && { include: request.include }),
          ...(request.maxToolCalls !== undefined && {
            max_tool_calls: request.maxToolCalls,
          }),
        }),
        signal: AbortSignal.timeout(OPENAI_REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        throw new Error(
          `OpenAI Responses API returned ${response.status}: ${await response.text()}`,
        );
      }

      const data: unknown = await response.json();
      if (!isRecord(data)) {
        throw new Error("OpenAI Responses API returned an invalid response.");
      }
      const parsedOutput = parseResponseOutput(data.output);
      const usage = isRecord(data.usage) ? data.usage : {};

      return {
        model: typeof data.model === "string" ? data.model : model,
        output: parsedOutput.messages,
        usage: {
          inputTokens:
            typeof usage.input_tokens === "number" ? usage.input_tokens : 0,
          outputTokens:
            typeof usage.output_tokens === "number" ? usage.output_tokens : 0,
        },
        webSearchUsed: parsedOutput.webSearchUsed,
        webSearchSources: parsedOutput.sources,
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

function parseResponseOutput(output: unknown): {
  messages: OpenAIResponsesResponse["output"];
  webSearchUsed: boolean;
  sources: OpenAIWebSearchSource[];
} {
  const messages: OpenAIResponsesResponse["output"] = [];
  const sourcesByUrl = new Map<string, OpenAIWebSearchSource>();
  let webSearchUsed = false;

  if (!Array.isArray(output)) {
    return { messages, webSearchUsed, sources: [] };
  }

  for (const item of output) {
    if (!isRecord(item)) continue;

    if (item.type === "web_search_call") {
      if (item.status === "completed") {
        webSearchUsed = true;
      }
      const action = isRecord(item.action) ? item.action : undefined;
      if (action && Array.isArray(action.sources)) {
        for (const source of action.sources) {
          addSource(sourcesByUrl, source);
        }
      }
      continue;
    }

    if (
      item.type !== "message" ||
      item.role !== "assistant" ||
      !Array.isArray(item.content)
    ) {
      continue;
    }

    const content: OpenAIResponsesResponse["output"][number]["content"] = [];
    for (const part of item.content) {
      if (
        !isRecord(part) ||
        part.type !== "output_text" ||
        typeof part.text !== "string"
      ) {
        continue;
      }

      const annotations = parseAnnotations(part.annotations);
      for (const annotation of annotations) {
        if (annotation.type === "url_citation") {
          addSource(sourcesByUrl, annotation);
        }
      }
      content.push({
        type: "output_text",
        text: part.text,
        ...(annotations.length ? { annotations } : {}),
      });
    }

    messages.push({ type: "message", role: "assistant", content });
  }

  return {
    messages,
    webSearchUsed,
    sources: [...sourcesByUrl.values()],
  };
}

function parseAnnotations(value: unknown): OpenAIResponsesAnnotation[] {
  if (!Array.isArray(value)) return [];

  const annotations: OpenAIResponsesAnnotation[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.type !== "string") continue;
    annotations.push({
      type: item.type,
      ...(typeof item.title === "string" ? { title: item.title } : {}),
      ...(typeof item.url === "string" ? { url: item.url } : {}),
      ...(typeof item.start_index === "number"
        ? { start_index: item.start_index }
        : {}),
      ...(typeof item.end_index === "number"
        ? { end_index: item.end_index }
        : {}),
    });
  }
  return annotations;
}

function addSource(
  sources: Map<string, OpenAIWebSearchSource>,
  value: unknown,
): void {
  if (!isRecord(value)) return;
  if (typeof value.url !== "string" || typeof value.title !== "string") return;
  try {
    const url = new URL(value.url);
    if (url.protocol !== "http:" && url.protocol !== "https:") return;
  } catch {
    return;
  }
  sources.set(value.url, { title: value.title, url: value.url });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
