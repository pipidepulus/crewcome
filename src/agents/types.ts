export type ModelName = "openai/gpt-6-luna";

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

export interface AiGatewayMessage {
  role: "system" | "user" | "assistant";
  content: Array<{
    type: "input_text";
    text: string;
  }>;
}

export interface AiGatewayRequest {
  model: ModelName;
  input: AiGatewayMessage[];
  reasoningEffort?: ReasoningEffort;
  text?: TextFormat;
}

export interface AiGatewayOutputMessage {
  type: "message";
  role: "assistant";
  content: Array<{
    type: "output_text";
    text: string;
  }>;
}

export interface AiGatewayUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface AiGatewayResponse {
  model: ModelName;
  output: AiGatewayOutputMessage[];
  usage: AiGatewayUsage;
}

export interface AiGatewayConfig {
  baseUrl: string;
}
