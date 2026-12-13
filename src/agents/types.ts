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
}

export interface OpenAIResponsesOutputMessage {
  type: "message";
  role: "assistant";
  content: Array<{
    type: "output_text";
    text: string;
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
}

export interface OpenAIResponsesClient {
  generate(request: OpenAIResponsesRequest): Promise<OpenAIResponsesResponse>;
}
