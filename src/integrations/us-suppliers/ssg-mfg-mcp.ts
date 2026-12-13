import { z } from "zod";
import {
  getMcpInputProperties,
  getMcpTool,
  isRecord,
  withMcpSession,
} from "./mcp-client";
import {
  getProviderRows,
  getToolPayload,
  mapPricedRows,
} from "./response-mapping";
import type { McpTool } from "./mcp-client";
import type { SupplierPriceResult } from "./types";

const SSG_MCP_ENDPOINT = "https://ssgmfg.com/api/mcp";

export const SsgPartSpecSchema = z
  .record(z.string(), z.unknown())
  .refine((value) => Object.keys(value).length > 0, {
    message: "A non-empty custom-part specification is required.",
  });

export type SsgPartSpec = z.infer<typeof SsgPartSpecSchema>;

type PartEstimateArguments =
  | { kind: "ready"; args: Record<string, unknown> }
  | { kind: "not-applicable"; message: string };

type PartEstimateResponse =
  | { kind: "estimate"; payload: unknown }
  | { kind: "not-applicable"; message: string };

export async function ssgMfgSearch(input: {
  query: string;
  partSpec?: SsgPartSpec;
}): Promise<SupplierPriceResult> {
  const checkedAt = new Date();
  if (input.partSpec === undefined) {
    return {
      source: "ssg_mfg_mcp",
      status: "not-applicable",
      checkedAt,
      items: [],
      message:
        "SSG pricing is for fully specified custom parts; no estimate was requested.",
    };
  }

  const parsedPartSpec = SsgPartSpecSchema.safeParse(input.partSpec);
  if (!parsedPartSpec.success) {
    return {
      source: "ssg_mfg_mcp",
      status: "not-applicable",
      checkedAt,
      items: [],
      message: "SSG pricing requires a non-empty custom-part specification.",
    };
  }

  try {
    const response: PartEstimateResponse = await withMcpSession(
      {
        endpoint: SSG_MCP_ENDPOINT,
        allowedTools: ["estimate_part"],
      },
      async (client) => {
        const tool = getMcpTool(await client.listTools(), "estimate_part");
        const prepared = buildPartEstimateArguments(
          tool,
          parsedPartSpec.data,
        );
        if (prepared.kind === "not-applicable") return prepared;
        return {
          kind: "estimate",
          payload: getToolPayload(
            await client.callTool(tool.name, prepared.args),
          ),
        };
      },
    );
    if (response.kind === "not-applicable") {
      return {
        source: "ssg_mfg_mcp",
        status: "not-applicable",
        checkedAt,
        items: [],
        message: response.message,
      };
    }

    const items = mapPricedRows(
      getProviderRows(response.payload),
      "budgetary_estimate",
      checkedAt,
      {
        priceFields: [
          "unit_price_usd",
          "unitPriceUsd",
          "price_usd",
          "priceUsd",
          "unit_price",
          "unitPrice",
        ],
      },
    );

    return {
      source: "ssg_mfg_mcp",
      status: items.length ? "available" : "not-applicable",
      checkedAt,
      items,
      ...(!items.length
        ? {
            message:
              "SSG returned no USD-priced budgetary estimate for this part specification.",
          }
        : {}),
    };
  } catch (cause) {
    return {
      source: "ssg_mfg_mcp",
      status: "unavailable",
      checkedAt,
      items: [],
      error: cause instanceof Error ? cause.message : "SSG MCP request failed.",
    };
  }
}

function buildPartEstimateArguments(
  tool: McpTool,
  partSpec: SsgPartSpec,
): PartEstimateArguments {
  const properties = getMcpInputProperties(tool.inputSchema);
  const unknownFields = Object.keys(partSpec).filter(
    (field) => !Object.hasOwn(properties, field),
  );
  if (unknownFields.length) {
    return {
      kind: "not-applicable",
      message: `SSG estimate schema does not accept part fields: ${unknownFields.join(", ")}.`,
    };
  }

  const inputSchema = tool.inputSchema;
  if (isRecord(inputSchema) && Array.isArray(inputSchema.required)) {
    const missingFields = inputSchema.required.filter(
      (field): field is string =>
        typeof field === "string" && !Object.hasOwn(partSpec, field),
    );
    if (missingFields.length) {
      return {
        kind: "not-applicable",
        message: `SSG pricing is not applicable: missing required fields: ${missingFields.join(", ")}.`,
      };
    }
  }
  return { kind: "ready", args: { ...partSpec } };
}
