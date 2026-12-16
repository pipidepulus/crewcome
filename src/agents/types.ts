export type ModelName = string;

export type ReasoningEffort = "none" | "low" | "medium";

export interface JsonSchemaFormat {
  type: "json_schema";
  name: string;
  strict: true;
  schema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

export interface TextFormat {
  format?: JsonSchemaFormat;
}

export interface OpenAIWebSearchTool {
  type: "web_search";
  search_context_size?: "low" | "medium" | "high";
  user_location?: {
    type: "approximate";
    country?: string;
    city?: string;
    region?: string;
    timezone?: string;
  };
}

export interface OpenAIWebSearchSource {
  title: string;
  url: string;
}

export interface OpenAIResponsesAnnotation {
  type: string;
  title?: string;
  url?: string;
  start_index?: number;
  end_index?: number;
}

export interface OpenAIResponsesMessage {
  role: "system" | "user" | "assistant";
  content: Array<{
    type: "input_text";
    text: string;
  }>;
}

export interface OpenAIResponsesRequest {
  model: ModelName;
  input: OpenAIResponsesMessage[];
  reasoningEffort?: ReasoningEffort;
  text?: TextFormat;
  tools?: OpenAIWebSearchTool[];
  toolChoice?: "auto" | "required" | "none";
  include?: Array<"web_search_call.action.sources">;
  maxToolCalls?: number;
}

export interface OpenAIResponsesOutputMessage {
  type: "message";
  role: "assistant";
  content: Array<{
    type: "output_text";
    text: string;
    annotations?: OpenAIResponsesAnnotation[];
  }>;
}

export interface OpenAIResponsesUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface OpenAIResponsesResponse {
  model: ModelName;
  output: OpenAIResponsesOutputMessage[];
  usage: OpenAIResponsesUsage;
  webSearchUsed?: boolean;
  webSearchSources?: OpenAIWebSearchSource[];
}

export interface OpenAIResponsesClient {
  generate(request: OpenAIResponsesRequest): Promise<OpenAIResponsesResponse>;
}
