# AI Agents (Responses API) & Material Price Research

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
   - Uses the Responses API `web_search` tool to research the admin-selected materials from the predefined catalog. It returns only explicitly listed USD prices with source URLs returned by web search; it does not estimate prices, calculate totals, or convert units.

## Material quantity and quote calculations

The isolated calculators support rectangular measurements, length, supplied
weight or weight per compatible quantity, direct quantities, optional waste,
whole-package coverage, compatible units, and decimal-safe line totals in cents.
Measured quantities retain exact
rational precision when passed to line calculations. The calculators do not
build quotes or contact suppliers. The remaining items below
are specifications for future functions.
The active MVP price-research workspace does not use these takeoff
calculations. Admins select catalog materials and enter a quantity in each
material's fixed unit; the report lists source-displayed prices and does not
calculate extended prices or totals. Material labels and units come from the
application catalog; the model must not change them or rely on model-generated
arithmetic.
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

## US Construction Price Research

The admin-only, project-scoped workspace uses a fixed 16-item catalog in
`src/lib/material-research.ts`. Admins select one or more items and enter a
quantity in the catalog unit. The app sends one Responses API request with
`web_search` required, a US search location, and a limit of 16 web-search tool
calls. No supplier-specific credentials or MCP adapters are used.


### Price integrity and saved reports

- Each result must contain an explicit USD amount and a URL present in the
  Responses API web-search sources. The agent validates the requested material
  coverage, rejects non-USD or unsourced findings, and uses the returned source
  title rather than a model-authored title.
- Listed prices are stored as text exactly as reported by the model from the
  cited listing. The quantity is context only; the app does not multiply prices,
  calculate totals, add tax or shipping, compare listings, or convert units.
- The research route creates a project-scoped `MaterialQuote` draft with
  `researchMaterials`. The admin reviews the report and explicitly saves it
  with `isNonBinding: true`. Client-supplied prices are rejected.
- The UI displays each source as a prominent clickable link and advises admins
  to verify current availability, location, and terms at the source. Searches
  are user-triggered; there is no background refresh.
- Admins can rename a draft or saved report, but cannot edit its research
  findings, prices, sources, materials, or quantities. Deleting a report
  requires confirmation and is limited to the current project.
- The application no longer models or displays retired integration results.
  Existing database records are not deleted or migrated.

Supplier purchasing, quote acceptance, order placement, and inventory
management are out of scope.

### Documentation sources

The [OpenAI web search guide](https://developers.openai.com/api/docs/guides/tools-web-search?api-mode=responses)
documents the Responses API `web_search` tool, source metadata, citations, and
the `tool_choice` behavior used by this workflow.