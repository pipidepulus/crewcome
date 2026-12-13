import { z } from "zod";

const MCP_PROTOCOL_VERSION = "2025-03-26";
const DEFAULT_TIMEOUT_MS = 15_000;

const JsonRpcResponseSchema = z
  .object({
    jsonrpc: z.literal("2.0"),
    id: z.number().int(),
    result: z.unknown().optional(),
    error: z
      .object({
        code: z.number(),
        message: z.string(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const InitializeResultSchema = z
  .object({
    protocolVersion: z.string().min(1),
    capabilities: z.record(z.string(), z.unknown()),
    serverInfo: z
      .object({
        name: z.string().min(1),
        version: z.string().min(1),
      })
      .passthrough(),
  })
  .passthrough();

const ToolsListResultSchema = z.object({
  tools: z.array(
    z
      .object({
        name: z.string().min(1),
        description: z.string().optional(),
        inputSchema: z.unknown().optional(),
      })
      .passthrough(),
  ),
});

const ToolCallResultSchema = z
  .object({
    structuredContent: z.unknown().optional(),
    content: z.array(z.unknown()).optional(),
    isError: z.boolean().optional(),
  })
  .passthrough();

export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

export interface McpToolCallResult {
  structuredContent?: unknown;
  content?: unknown[];
  isError?: boolean;
}

export interface McpSessionClient {
  listTools(): Promise<McpTool[]>;
  callTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<McpToolCallResult>;
}

export interface McpSessionOptions {
  endpoint: string;
  allowedTools: readonly string[];
  bearerToken?: string;
  timeoutMs?: number;
}

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: number;
  method: string;
  params: Record<string, unknown>;
}

class StreamableHttpMcpSession implements McpSessionClient {
  private readonly endpoint: string;
  private readonly allowedTools: Set<string>;
  private readonly bearerToken?: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private requestId = 0;
  private sessionId?: string;
  private protocolVersion?: string;
  private advertisedTools?: Set<string>;

  constructor(options: McpSessionOptions) {
    const endpoint = new URL(options.endpoint);
    if (endpoint.protocol !== "https:" && endpoint.protocol !== "http:") {
      throw new Error("MCP endpoint must use HTTP or HTTPS.");
    }

    this.endpoint = endpoint.toString();
    this.allowedTools = new Set(options.allowedTools);
    this.bearerToken = options.bearerToken;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = globalThis.fetch;

    if (typeof this.fetchImpl !== "function") {
      throw new Error("This runtime does not provide the fetch API.");
    }
    if (!Number.isInteger(this.timeoutMs) || this.timeoutMs < 1) {
      throw new Error("MCP timeout must be a positive integer.");
    }
    if (this.allowedTools.size === 0) {
      throw new Error("MCP sessions must allow at least one tool.");
    }
  }

  async initialize(): Promise<void> {
    const result = InitializeResultSchema.parse(
      await this.request("initialize", {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "crewcome", version: "0.1.0" },
      }),
    );
    this.protocolVersion = result.protocolVersion;

    const response = await this.send({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });
    await response.body?.cancel();
  }

  async listTools(): Promise<McpTool[]> {
    if (!this.protocolVersion) {
      throw new Error("MCP session has not been initialized.");
    }

    const result = ToolsListResultSchema.parse(
      await this.request("tools/list", {}),
    );
    this.advertisedTools = new Set(result.tools.map((tool) => tool.name));
    return result.tools;
  }

  async callTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<McpToolCallResult> {
    if (!this.protocolVersion) {
      throw new Error("MCP session has not been initialized.");
    }
    if (!this.allowedTools.has(name)) {
      throw new Error(`MCP tool "${name}" is not in this provider's allowlist.`);
    }
    if (!this.advertisedTools?.has(name)) {
      throw new Error(`MCP tool "${name}" was not advertised by the server.`);
    }

    const result = ToolCallResultSchema.parse(
      await this.request("tools/call", { name, arguments: args }),
    );
    if (result.isError) {
      throw new Error(this.toolErrorMessage(result));
    }
    return result;
  }

  async close(): Promise<void> {
    if (!this.sessionId) {
      return;
    }

    const response = await this.fetchImpl(this.endpoint, {
      method: "DELETE",
      headers: this.buildHeaders(),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    this.sessionId = undefined;

    if (response.status === 404 || response.status === 405) {
      await response.body?.cancel();
      return;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`MCP session close failed with HTTP ${response.status}.`);
    }
    await response.body?.cancel();
  }

  private async request(
    method: string,
    params: Record<string, unknown>,
  ): Promise<unknown> {
    const request: JsonRpcRequest = {
      jsonrpc: "2.0",
      id: ++this.requestId,
      method,
      params,
    };
    const response = await this.send(request);
    const payload = await this.readResponse(response, request.id);
    const envelope = JsonRpcResponseSchema.parse(payload);

    if (envelope.id !== request.id) {
      throw new Error(`MCP ${method} response ID did not match its request.`);
    }
    if (envelope.error) {
      throw new Error(
        `MCP ${method} failed (${envelope.error.code}): ${envelope.error.message}`,
      );
    }
    if (!Object.hasOwn(envelope, "result")) {
      throw new Error(`MCP ${method} response did not contain a result.`);
    }
    return envelope.result;
  }

  private async send(body: unknown): Promise<Response> {
    const response = await this.fetchImpl(this.endpoint, {
      method: "POST",
      headers: this.buildHeaders(),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    this.sessionId =
      response.headers.get("mcp-session-id") ?? this.sessionId;

    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`MCP server returned HTTP ${response.status}.`);
    }
    return response;
  }

  private buildHeaders(): Headers {
    const headers = new Headers({
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
    });
    if (this.bearerToken) {
      headers.set("Authorization", `Bearer ${this.bearerToken}`);
    }
    if (this.sessionId) {
      headers.set("Mcp-Session-Id", this.sessionId);
    }
    if (this.protocolVersion) {
      headers.set("Mcp-Protocol-Version", this.protocolVersion);
    }
    return headers;
  }

  private async readResponse(
    response: Response,
    expectedId: number,
  ): Promise<unknown> {
    const contentType = response.headers
      .get("content-type")
      ?.split(";")[0]
      .trim()
      .toLowerCase();

    if (contentType === "application/json") {
      return response.json();
    }
    if (contentType === "text/event-stream") {
      const body = await response.text();
      const message = parseServerSentEvents(body).find(
        (event) => isRecord(event) && event.id === expectedId,
      );
      if (message === undefined) {
        throw new Error(`MCP SSE response did not contain request ${expectedId}.`);
      }
      return message;
    }
    await response.body?.cancel();
    throw new Error(
      `MCP server returned unsupported content type "${contentType ?? "missing"}".`,
    );
  }

  private toolErrorMessage(result: McpToolCallResult): string {
    const text = result.content?.find(
      (item) => isRecord(item) && item.type === "text",
    );
    if (isRecord(text) && typeof text.text === "string" && text.text.length) {
      return text.text;
    }
    return "MCP tool call returned an error.";
  }
}

export async function withMcpSession<T>(
  options: McpSessionOptions,
  operation: (client: McpSessionClient) => Promise<T>,
): Promise<T> {
  const client = new StreamableHttpMcpSession(options);
  try {
    await client.initialize();
    return await operation(client);
  } finally {
    await client.close();
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function getMcpInputProperties(
  inputSchema: unknown,
): Record<string, unknown> {
  if (!isRecord(inputSchema) || !isRecord(inputSchema.properties)) {
    throw new Error("MCP tool did not advertise an object input schema.");
  }
  return inputSchema.properties;
}

export function getMcpTool(tools: McpTool[], name: string): McpTool {
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) {
    throw new Error(`MCP server did not advertise required tool "${name}".`);
  }
  return tool;
}

export function buildSearchArguments(
  tool: McpTool,
  query: string,
  options: { region?: string; limit?: number } = {},
): Record<string, unknown> {
  const properties = getMcpInputProperties(tool.inputSchema);
  const queryKey = firstPropertyKey(properties, ["query", "q", "search_query"]);
  if (!queryKey) {
    throw new Error(`MCP tool "${tool.name}" has no query input.`);
  }

  const args: Record<string, unknown> = { [queryKey]: query };
  const regionKey = firstPropertyKey(properties, ["region", "country"]);
  if (options.region && regionKey) {
    args[regionKey] = options.region;
  }
  if (options.limit && Object.hasOwn(properties, "limit")) {
    args.limit = options.limit;
  }
  return args;
}

export function firstPropertyKey(
  properties: Record<string, unknown>,
  candidates: readonly string[],
): string | undefined {
  return candidates.find((candidate) => Object.hasOwn(properties, candidate));
}

export function extractMcpToolPayload(
  result: McpToolCallResult,
): unknown {
  if (result.structuredContent !== undefined) {
    return result.structuredContent;
  }

  const textBlock = result.content?.find(
    (item) => isRecord(item) && item.type === "text",
  );
  if (!isRecord(textBlock) || typeof textBlock.text !== "string") {
    throw new Error("MCP tool response contained no structured or text result.");
  }

  const text = textBlock.text.trim();
  if (!text) {
    throw new Error("MCP tool response contained empty text.");
  }
  if (text.startsWith("{") || text.startsWith("[")) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return text;
}

function parseServerSentEvents(body: string): unknown[] {
  const events: unknown[] = [];
  for (const block of body.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice("data:".length).trimStart())
      .join("\n");
    if (data && data !== "[DONE]") {
      events.push(JSON.parse(data));
    }
  }
  return events;
}
