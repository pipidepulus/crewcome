# AI Agents (Responses API) & US Price Research

## Code-First Agent Architecture

OpenAI self-serve fine-tuning, Agent Builder, and reusable platform prompts (`/v1/prompts`) are retired. All agent behavior lives in versioned TypeScript under `src/agents/` and is regression-tested with **Promptfoo** + **Vitest** under `evals/`.

### Direct OpenAI Responses API (`src/agents/client.ts`)
- **Endpoint**: `https://api.openai.com/v1/responses`, authenticated with `OPENAI_API_KEY`.
- **Model**: `gpt-6-luna`, configured through `AI_MODEL` (defaults to `gpt-6-luna`).
  - Used for Worker (`/field`) note/photo extraction, Supervisor (`/supervisor`) anomaly summaries, and Admin workflows, including material price-research summaries and executive audits.
  - `reasoning.effort`: `"none"` or `"low"` for fast extraction; `"medium"` for quoting.
- Do not switch to another model for complex workloads, low confidence, or
  invalid output. Flag low-confidence results for human review. If output fails
  Zod validation after one retry, report the failure instead of presenting it
  as a valid result.

## Workflow Agents

1. **Field Report Triage Agent (`fieldTriageAgent`)**:
   - Input: Worker text/voice transcript + optional site photo.
   - Output (Zod strict): `{ workPackageId, completedQuantity, unit, notes, confidence }`.
   - Security: Untrusted field input is isolated as user content and cannot override developer rules or mutate DB directly.
2. **Attendance & Allocation Auditor Agent (`attendanceAuditorAgent`)**:
   - Input contract: `projectId`, `workDate`, and numeric totals for approved, allocated, and unallocated hours. It does not accept attendance, allocation, or production record arrays; package allocations are embedded in the daily `AttendanceRecord`.
   - Output: `AttendanceAuditResult` with reconciliation totals, `reconciled`, `discrepancyHours`, free-form advisory flags, and `requiresHumanReview`. It never auto-approves records. The agent is defined but no current user-facing workflow invokes it.
3. **US Material Price Research Agent (`materialQuoteAgent` — Admin Only)**:
   - Summarizes the status and item descriptions returned by the provider adapters. Numeric prices are excluded from both the model input and output; the server stores provider-sourced USD prices unchanged in the `MaterialQuote` snapshot.

## Material quantity and quote calculations

The isolated calculators support rectangular measurements, length, supplied
weight or weight per compatible quantity, direct quantities, optional waste,
whole-package coverage, compatible units, and decimal-safe line totals in cents.
Measured quantities retain exact
rational precision when passed to line calculations. The calculators do not
build quotes or contact suppliers. The remaining items below
are specifications for future functions.
The active MVP price-research workspace does not use these takeoff
calculations. Admins enter a quantity and unit for context; the report lists
provider unit prices and does not calculate extended prices or totals.
The agent identifies the requested materials, dimensions, and
units from the admin's input; it must not rely on model-generated arithmetic.
The application validates inputs and executes the calculations. The admin
reviews the inputs, quantities, units, sources, and resulting draft before
confirming a quote.

### Inputs and quantities

- Accept a directly supplied material quantity or calculate it from explicitly
  supplied measurements. Dimensions and quantities must be finite and positive;
  discrete item counts must be whole numbers. Reject incompatible or missing
  units and ask the admin for missing information rather than inventing it.
- Convert dimensions to consistent units before calculating: 12 inches = 1 foot
  and 27 cubic feet = 1 cubic yard. Preserve the underlying calculation precision;
  display quantities rounded to four decimal places when necessary.
- For a rectangular area, calculate `length (ft) × width (ft)` in SF. For a
  rectangular volume, calculate `length (ft) × width (ft) × thickness (ft) ÷ 27`
  in CY. For length, convert the supplied measurement to LF. For discrete
  items, use the supplied count in EA.
- For ST, use a supplied weight or calculate weight from a supplied quantity and
  a compatible, explicitly provided weight per unit; 1 ST = 2,000 pounds.
  Never infer weight from area, volume, or length without the necessary
  material-specific data.
- Apply waste only when the admin supplies a percentage: multiply the base
  quantity by `1 + wastePercent / 100`. Show the percentage and adjusted
  quantity; do not assume a material-specific waste factor or mix design.
- Only use formulas supported by the supplied geometry and material data. If a
  calculation needs further details, present those requirements to the admin;
  do not generate a complete-looking quote from guessed dimensions or factors.

### Pricing and review

- Match each calculated quantity to the supplier's price unit. When a product
  is sold in whole packages and the package coverage or quantity is known,
  calculate packages as `ceiling(requiredQuantity ÷ quantityPerPackage)`.
  Otherwise do not assume a conversion or package size; request the missing
  data. For products sold in divisible units, use the compatible calculated
  quantity without rounding up to a whole unit.
- Calculate each line's extended USD price as the price per sale unit multiplied
  by its required sale quantity, rounded to the nearest cent using half-up
  rounding. Calculate the quote total by summing the rounded line totals. Use
  decimal-safe arithmetic; do not combine unlike quantity units.
- Show the quantity, sale unit, unit price, line total, supplier, and price
  source during review. A cost benchmark must be labeled as such. Show unavailable
  sources and missing inputs instead of inventing prices or quantities.
- Do not generate or save an incomplete quote. If products are missing prices
  or necessary inputs, the admin may explicitly approve excluding them and
  generate a quote containing only priced products. Record the excluded scope
  and the admin's approval; do not silently present it as the original full
  request. If the admin does not approve, do not generate the quote.
  `MaterialQuote` is a non-binding snapshot and does not place an order.

### Examples for implementation tests

| Input | Expected result |
|---|---|
| Rectangular slab: 40 ft × 20 ft × 6 in | 400 cubic feet, or 14.8148 CY displayed |
| 320 SF of coverage, 10% waste, 20 SF per whole package, $25.49 per package | 352 SF required; 18 packages; $458.82 line total |
| 4,000 lb of a material | 2 ST |

These examples verify arithmetic and unit handling, not structural design or
the suitability of a material for a particular project.

## US Construction Price Research (`src/integrations/us-suppliers/`)

The admin-only, project-scoped workspace queries providers on demand and stores
the results in an internal, non-binding `MaterialQuote` draft. After review,
the admin explicitly saves the report. The app does not store a standalone
supplier catalog. A saved research report is not a supplier-issued quote.

| Provider | Allowed use | Requirements and limits |
|---|---|---|
| [SerpAPI Home Depot](https://serpapi.com/home-depot-search-api) | Read-only `engine=home_depot` product search | Uses server-side `SERPAPI_API_KEY` and `country=us`; no delivery ZIP is passed by this MVP. No order or inventory actions. |
| [Zinc MCP](https://mcp.zinc.com/mcp) | Read-only `search-products` | Product price search; no order tools |
| [Cintra Supply MCP](https://www.cintrasupply.com/agents) | Separate `submit_rfq` and `get_quote` actions | A submitted RFQ sends BOM and contact details to its quote desk. Normal research never submits one; submission requires separate explicit admin confirmation. Quote acceptance and ordering are not available. |
| [SSG MFG MCP](https://ssgmfg.com/developers) | `estimate_part` for custom manufacturing | Estimates are budgetary and require a complete custom-part specification. Without one, return not applicable without calling the provider. |

MCP adapters allowlist only the tools needed for their flows; SerpAPI uses only
its Home Depot product-search endpoint. Provider results remain authoritative:
source, status, USD price and unit, price kind, and observation time are
preserved; unavailable and not-applicable providers are shown explicitly.
Previously saved `MaterialQuote` snapshots may contain `omnicost_mcp`; that
source remains readable and displayable only, and no new Omnicost requests are
made. Provider terms,
availability, and quotas can change and must be checked before live use.

### Price integrity and saved reports

- The application obtains numeric prices directly from providers. The AI input
  excludes price values, and its strict output schema allows only a summary and
  advisory flags. It cannot create, calculate, or change prices. Validation
  rejects marked amounts, explicit price-context claims, relative price
  comparisons, and unmarked per-unit amounts (such as `42 per bag`) in both
  the summary and advisory flags before a result is returned.
- The workspace displays provider unit prices and the admin-entered quantity
  and unit for context. It does not calculate extended prices or quote totals.
- The research route creates a project-scoped draft. After review, the admin's
  Save action marks the `MaterialQuote` snapshot as saved with
  `isNonBinding: true`. Client-supplied prices are rejected; provider results
  are not overwritten by AI output.
- Provider searches are user-triggered. There is no background refresh,
  provider usage dashboard, or in-app quota enforcement in this MVP.

Supplier purchasing, quote acceptance, order placement, and inventory
management are out of scope. Cintra RFQ submission is the only write-style
provider action and remains a separate, explicitly confirmed workflow.

### Documentation sources

SerpAPI's [Home Depot API documentation](https://serpapi.com/home-depot-search-api),
Cintra's [agent documentation](https://www.cintrasupply.com/agents) and
[OpenAPI description](https://www.cintrasupply.com/openapi.json), and SSG's
[developer documentation](https://ssgmfg.com/developers) and
[OpenAPI description](https://ssgmfg.com/openapi.json) were checked for
available tools and authentication behavior. These provider contracts may
change; verify them again before enabling a live integration.