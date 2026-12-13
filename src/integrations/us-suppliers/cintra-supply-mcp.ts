import { z } from "zod";
import {
  firstPropertyKey,
  getMcpInputProperties,
  getMcpTool,
  isRecord,
  withMcpSession,
} from "./mcp-client";
import {
  asRecord,
  getProviderRows,
  getToolPayload,
  mapPricedRows,
  readText,
} from "./response-mapping";
import type { McpTool } from "./mcp-client";
import type { SupplierPriceResult } from "./types";

const CINTRA_MCP_ENDPOINT = "https://www.cintrasupply.com/mcp";

export const CintraRfqRequestSchema = z
  .object({
    confirmed: z.literal(true),
    query: z.string().trim().min(1).max(200),
    quantity: z.number().positive(),
    unit: z.string().trim().min(1).max(40),
    contactName: z.string().trim().min(1).max(120),
    contactEmail: z.string().trim().email().max(254),
  })
  .strict();

export type CintraRfqRequest = z.infer<typeof CintraRfqRequestSchema>;

export async function cintraSupplySearch(): Promise<SupplierPriceResult> {
  return {
    source: "cintra_supply_mcp",
    status: "requires-confirmation",
    checkedAt: new Date(),
    items: [],
    message:
      "Cintra Supply pricing requires a user-confirmed RFQ. No request has been sent.",
  };
}

export async function submitCintraSupplyRfq(
  input: CintraRfqRequest,
): Promise<SupplierPriceResult> {
  const request = CintraRfqRequestSchema.parse(input);
  const checkedAt = new Date();
  try {
    const payload = await withMcpSession(
      {
        endpoint: CINTRA_MCP_ENDPOINT,
        allowedTools: ["submit_rfq"],
      },
      async (client) => {
        const tool = getMcpTool(await client.listTools(), "submit_rfq");
        const args = buildCintraRfqArguments(tool, request);
        return getToolPayload(await client.callTool(tool.name, args));
      },
    );
    const root = asRecord(payload);
    const rfq = root ? asRecord(root.rfq) : undefined;
    const externalReference =
      (root && readText(root, ["rfq_id", "rfqId", "reference", "id"])) ??
      (rfq && readText(rfq, ["rfq_id", "rfqId", "reference", "id"]));
    if (!externalReference) {
      throw new Error("Cintra RFQ response did not include a request reference.");
    }

    return {
      source: "cintra_supply_mcp",
      status: "pending",
      checkedAt,
      items: [],
      externalReference,
      message: "Cintra RFQ submitted; supplier pricing is not yet available.",
    };
  } catch (cause) {
    return {
      source: "cintra_supply_mcp",
      status: "unavailable",
      checkedAt,
      items: [],
      error:
        cause instanceof Error ? cause.message : "Cintra RFQ submission failed.",
    };
  }
}

export async function getCintraSupplyQuote(
  reference: string,
): Promise<SupplierPriceResult> {
  const rfqReference = z.string().trim().min(1).max(200).parse(reference);
  const checkedAt = new Date();
  try {
    const payload = await withMcpSession(
      {
        endpoint: CINTRA_MCP_ENDPOINT,
        allowedTools: ["get_quote"],
      },
      async (client) => {
        const tool = getMcpTool(await client.listTools(), "get_quote");
        const args = buildQuoteLookupArguments(tool, rfqReference);
        return getToolPayload(await client.callTool(tool.name, args));
      },
    );
    const root = asRecord(payload);
    const status = root && readText(root, ["status", "state"])?.toLowerCase();
    const items = mapPricedRows(
      getProviderRows(payload),
      "supplier_quote",
      checkedAt,
      {
        priceFields: [
          "unit_price_usd",
          "unitPriceUsd",
          "price_usd",
          "priceUsd",
          "unit_price",
          "unitPrice",
          "price",
        ],
      },
    );

    if (items.length) {
      return {
        source: "cintra_supply_mcp",
        status: "available",
        checkedAt,
        items,
        externalReference: rfqReference,
      };
    }

    const pending = ["pending", "received", "submitted", "queued", "processing"];
    return {
      source: "cintra_supply_mcp",
      status: status && pending.includes(status) ? "pending" : "not-applicable",
      checkedAt,
      items: [],
      externalReference: rfqReference,
      message:
        "Cintra has not returned USD-priced quote lines for this request yet.",
    };
  } catch (cause) {
    return {
      source: "cintra_supply_mcp",
      status: "unavailable",
      checkedAt,
      items: [],
      externalReference: rfqReference,
      error:
        cause instanceof Error ? cause.message : "Cintra quote lookup failed.",
    };
  }
}

function buildCintraRfqArguments(
  tool: McpTool,
  request: CintraRfqRequest,
): Record<string, unknown> {
  const properties = getMcpInputProperties(tool.inputSchema);
  const args: Record<string, unknown> = {};
  const contactKey = firstPropertyKey(properties, [
    "contact",
    "contact_info",
    "contactInfo",
  ]);
  if (contactKey && isRecord(properties[contactKey])) {
    const contactProperties = getMcpInputProperties(properties[contactKey]);
    const nameKey = firstPropertyKey(contactProperties, [
      "name",
      "contact_name",
      "contactName",
    ]);
    const emailKey = firstPropertyKey(contactProperties, [
      "email",
      "contact_email",
      "contactEmail",
    ]);
    if (!nameKey || !emailKey) {
      throw new Error("Cintra MCP contact schema lacks name or email fields.");
    }
    args[contactKey] = {
      [nameKey]: request.contactName,
      [emailKey]: request.contactEmail,
    };
  } else {
    const nameKey = firstPropertyKey(properties, [
      "contact_name",
      "contactName",
      "name",
    ]);
    const emailKey = firstPropertyKey(properties, [
      "contact_email",
      "contactEmail",
      "email",
    ]);
    if (!nameKey || !emailKey) {
      throw new Error("Cintra MCP tool schema lacks contact name or email fields.");
    }
    args[nameKey] = request.contactName;
    args[emailKey] = request.contactEmail;
  }

  const partsKey = firstPropertyKey(properties, ["parts", "lines", "items"]);
  if (!partsKey) {
    throw new Error("Cintra MCP tool schema lacks a parts or lines field.");
  }
  const partsSchema = asRecord(properties[partsKey]);
  const partSchema = partsSchema && asRecord(partsSchema.items);
  const partProperties = partSchema
    ? asRecord(partSchema.properties)
    : undefined;
  const descriptionKey = firstPropertyKey(partProperties ?? {}, [
    "description",
    "name",
    "item",
    "product",
  ]);
  const quantityKey = firstPropertyKey(partProperties ?? {}, [
    "quantity",
    "qty",
  ]);
  const unitKey = firstPropertyKey(partProperties ?? {}, [
    "unit",
    "unit_of_measure",
    "unitOfMeasure",
  ]);
  if (partSchema && (!descriptionKey || !quantityKey)) {
    throw new Error("Cintra MCP part schema lacks description or quantity fields.");
  }

  args[partsKey] = [
    {
      [descriptionKey ?? "description"]: request.query,
      [quantityKey ?? "quantity"]: request.quantity,
      [unitKey ?? "unit"]: request.unit,
    },
  ];
  return args;
}

function buildQuoteLookupArguments(
  tool: McpTool,
  reference: string,
): Record<string, unknown> {
  const properties = getMcpInputProperties(tool.inputSchema);
  const referenceKey = firstPropertyKey(properties, [
    "rfq_id",
    "rfqId",
    "reference",
    "quote_id",
    "quoteId",
    "id",
  ]);
  if (!referenceKey) {
    throw new Error("Cintra quote lookup schema lacks a request reference.");
  }
  return { [referenceKey]: reference };
}
