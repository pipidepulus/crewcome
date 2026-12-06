# AI Agents (Responses API) & USA-Only Material Suppliers

## Code-First Agent Architecture

OpenAI self-serve fine-tuning, Agent Builder, and reusable platform prompts (`/v1/prompts`) are retired. All agent behavior lives in versioned TypeScript under `src/agents/` and is regression-tested with **Promptfoo** + **Vitest** under `evals/`.

### Gateway & Model Routing (`src/agents/client.ts`, `src/agents/router.ts`)
- **Endpoint**: Vercel AI Gateway (`https://ai-gateway.vercel.sh/v1/responses`) using **BYOK** (single OpenAI key configured in Vercel AI Gateway; OIDC auth in production).
- **Default Model (`openai/gpt-6-luna`)**:
  - Used for Worker (`/field`) note/photo extraction, Supervisor (`/supervisor`) anomaly summaries, and standard Admin US material quote assembly (`text.format: json_schema, strict: true`).
  - `reasoning.effort`: `"none"` or `"low"` for fast extraction; `"medium"` for quoting.
- **How `openai/gpt-6-sol` is Activated**:
  - Uses the **exact same BYOK key and Responses API endpoint**, switching `model` to `"openai/gpt-6-sol"` when **both** `AI_ENABLE_SOL_ESCALATION=true` and `user.role === "admin"` hold, under any of 3 triggers:
    1. **Manual Admin Trigger**: Office Admin clicks **"Run Deep Executive Audit (GPT-6-Sol)"** in `/admin/projects/[id]` or `/admin/exports`.
    2. **Complexity Threshold**: Cross-project audit/export payload exceeds `500` records.
    3. **Confidence / Schema Fallback**: `gpt-6-luna` returns `confidence < 0.70` or fails Zod validation after 1 retry on an Admin workflow.

## Workflow Agents

1. **Field Report Triage Agent (`fieldTriageAgent`)**:
   - Input: Worker text/voice transcript + optional site photo.
   - Output (Zod strict): `{ workPackageId, completedQuantity, unit, notes, confidence }`.
   - Security: Untrusted field input is isolated as user content and cannot override developer rules or mutate DB directly.
2. **Attendance & Allocation Auditor Agent (`attendanceAuditorAgent`)**:
   - Input: Daily `AttendanceRecord[]`, `LaborAllocation[]`, and `ProductionReport[]`.
   - Output: Advisory anomaly list (`MISSING_CHECKOUT`, `LOW_GPS_ACCURACY`, `OUTSIDE_PERIMETER`, `HIGH_UNALLOCATED_LH`). Never auto-approves records.
3. **US Material Quoting Agent (`materialQuoteAgent` — Admin Only)**:
   - Uses tool calling against `src/integrations/us-suppliers/` to calculate takeoff quantities and fetch USD pricing or cost benchmarks, returning a non-binding `MaterialQuote` draft for Admin review.

## USA-Only Material Pricing & Takeoff Connectors (`src/integrations/us-suppliers/`)

MongoDB **never** stores a massive material price catalog. Providers are queried on demand (with optional short-lived 1h HTTP response cache), and **only confirmed `MaterialQuote` snapshots** are saved to MongoDB. Retail prices and cost benchmarks must be identified by source and freshness; a benchmark is not necessarily a live retail price.

Verify provider availability, terms, and commercial licensing before integration.
[EstimationPro's API documentation](https://estimationpro.ai/tools/api) states that its
free API is for non-commercial use and requires attribution. Do not use it commercially
unless the provider grants the necessary permission. Its item `lastVerified` value,
not the response's `meta.updated` value, indicates the item's freshness.

| Connector | Endpoint / Protocol | Cost / Auth | Role in Pipeline |
|---|---|---|---|
| **EstimationPro Free API** | `https://estimationpro.ai/api/v1` (`/costs`, `/trades`, `/multipliers`) | No API key; non-commercial use with attribution (100 req/day shared) | US trade cost benchmarks + state/metro multipliers |
| **SerpApi Home Depot US** | `https://serpapi.com/search?engine=home_depot` & SerpApi MCP | Free tier (250 searches/mo; 1h cached queries free) | Live Home Depot US retail SKU prices, store availability by `usZipCode` |
| **Zinc Hosted MCP** | `https://mcp.zinc.com/mcp` | API Key; expose read/search tools only | US retail catalog search across **The Home Depot** and **Lowe's** |
| **`macalc` MCP** | `https://macalculatriceenligne.com/api/mcp` | Free, no API key | Deterministic construction takeoff calculations (concrete, rebar, gravel, roofing, paint) |

The Zinc server also exposes order-related capabilities. The integration must
explicitly allowlist only the required read/search tools and never expose order tools.