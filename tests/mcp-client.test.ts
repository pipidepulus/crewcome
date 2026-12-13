import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { withMcpSession } from "../src/integrations/us-suppliers/mcp-client";

const mockFetch = vi.fn<typeof fetch>();

beforeEach(() => {
  mockFetch.mockReset();
  vi.stubGlobal("fetch", mockFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("initializes Streamable HTTP, parses SSE results, and closes the MCP session", async () => {
  mockFetch.mockImplementation(async (_input, init) => {
    const method = init?.method ?? "POST";
    if (method === "DELETE") {
      return new Response(null, { status: 200 });
    }

    const request = JSON.parse(String(init?.body)) as {
      id?: number;
      method: string;
    };
    if (request.method === "initialize") {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: request.id,
          result: {
            protocolVersion: "2025-03-26",
            capabilities: { tools: {} },
            serverInfo: { name: "test-mcp", version: "1.0.0" },
          },
        }),
        {
          headers: {
            "content-type": "application/json",
            "mcp-session-id": "session-1",
          },
        },
      );
    }
    if (request.method === "notifications/initialized") {
      return new Response(null, { status: 202 });
    }
    if (request.method === "tools/list") {
      return new Response(
        `event: message\ndata: ${JSON.stringify({
          jsonrpc: "2.0",
          id: request.id,
          result: {
            tools: [
              {
                name: "search-products",
                inputSchema: {
                  type: "object",
                  properties: { query: { type: "string" } },
                },
              },
              { name: "accept_quote", inputSchema: { type: "object" } },
            ],
          },
        })}\n\n`,
        { headers: { "content-type": "text/event-stream" } },
      );
    }
    if (request.method === "tools/call") {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: request.id,
          result: {
            structuredContent: { items: [{ title: "Concrete", price: 9.5 }] },
            content: [],
          },
        }),
        { headers: { "content-type": "application/json" } },
      );
    }
    throw new Error(`Unexpected MCP method: ${request.method}`);
  });

  const result = await withMcpSession(
    {
      endpoint: "https://mcp.example/mcp",
      allowedTools: ["search-products"],
      bearerToken: "test-token",
    },
    async (client) => {
      const tools = await client.listTools();
      expect(tools.map((tool) => tool.name)).toContain("search-products");
      await expect(client.callTool("accept_quote", {})).rejects.toThrow(
        /allowlist/i,
      );
      return client.callTool("search-products", { query: "concrete" });
    },
  );

  expect(result.structuredContent).toEqual({
    items: [{ title: "Concrete", price: 9.5 }],
  });
  expect(mockFetch).toHaveBeenCalledTimes(5);

  const calls = mockFetch.mock.calls;
  const initHeaders = new Headers(calls[0][1]?.headers);
  expect(initHeaders.get("accept")).toContain("application/json");
  expect(initHeaders.get("accept")).toContain("text/event-stream");

  const toolCall = calls.find(([, init]) => {
    if (init?.method === "DELETE") return false;
    const body = JSON.parse(String(init?.body)) as { method: string };
    return body.method === "tools/call";
  });
  expect(toolCall).toBeDefined();
  const headers = new Headers(toolCall?.[1]?.headers);
  expect(headers.get("authorization")).toBe("Bearer test-token");
  expect(headers.get("mcp-session-id")).toBe("session-1");
  expect(headers.get("mcp-protocol-version")).toBe("2025-03-26");
});
