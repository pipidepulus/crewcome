# AI Agents (Responses API) & USA-Only Material Suppliers

## Code-First Agent Architecture

OpenAI self-serve fine-tuning, Agent Builder, and reusable platform prompts (`/v1/prompts`) are retired. All agent behavior lives in versioned TypeScript under `src/agents/` and is regression-tested with **Promptfoo** + **Vitest** under `evals/`.

### Gateway & Model Configuration (`src/agents/client.ts`)
- **Endpoint**: Vercel AI Gateway (`https://ai-gateway.vercel.sh/v1/responses`) using **BYOK** (single OpenAI key configured in Vercel AI Gateway; OIDC auth in production).
- **Only Model (`openai/gpt-6-luna`)**:
  - Used for Worker (`/field`) note/photo extraction, Supervisor (`/supervisor`) anomaly summaries, and all Admin AI workflows, including material quotes and executive audits (`text.format: json_schema, strict: true` for quote assembly).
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
   - Input: Daily portions of `AttendanceRecord[]`, `LaborAllocation[]`, and `ProductionReport[]`.
   - Output: Advisory anomaly list (`MISSING_CHECKOUT`, `LOW_GPS_ACCURACY`, `OUTSIDE_PERIMETER`, `HIGH_UNALLOCATED_LH`). Never auto-approves records.
3. **US Material Quoting Agent (`materialQuoteAgent` — Admin Only)**:
   - Extracts the requested scope and inputs, calls deterministic application functions to calculate quantities and costs, and uses `src/integrations/us-suppliers/` to fetch USD prices or cost benchmarks. It returns a non-binding `MaterialQuote` draft for Admin review.

## Material quantity and quote calculations

The isolated calculators support rectangular measurements, length, supplied
weight or weight per compatible quantity, direct quantities, optional waste,
whole-package coverage, compatible units, and decimal-safe line totals in cents.
Measured quantities retain exact
rational precision when passed to line calculations. The calculators do not
build quotes or contact suppliers. The remaining items below
are specifications for future functions.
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

## USA-Only Material Pricing & Takeoff Connectors (`src/integrations/us-suppliers/`)

MongoDB stores prices only within confirmed `MaterialQuote` snapshots, not as
standalone prices or price lists. Providers are queried on demand to prepare
quotes. Retail prices and cost benchmarks must be identified by source and
freshness; a benchmark is not necessarily a live retail price.

For each quote request, consult all documented pricing sources: EstimationPro,
SerpApi Home Depot US, and Zinc Hosted MCP. If a source cannot be queried
because of its terms, quota, or availability, identify it as unavailable rather
than silently omitting it.
These connections are for non-binding quotes only, not purchases.

### External purchase confirmation and quote follow-up

The admin may compare quotes and record a purchase completed outside the app,
including the items and actual prices paid. The confirmation does not place an
order or manage inventory, and quoted prices remain separate from actual paid
prices. Preserve both as historical records.

If a saved quote has no external purchase confirmation 12 hours after
`quotedAt`, alert the admin and request a new quote. The admin initiates any
new request; do not silently query suppliers or replace the old snapshot.
The isolated follow-up function determines whether that interval has elapsed;
it does not schedule or send alerts.
The 12-hour follow-up is not a supplier price guarantee and does not override
an earlier supplier expiration or provider terms.

Verify provider availability, terms, and commercial licensing before integration.
[EstimationPro's API documentation](https://estimationpro.ai/tools/api) states that its
free API is for non-commercial use and requires attribution. Do not use it commercially
unless the provider grants the necessary permission. Its item `lastVerified` value,
not the response's `meta.updated` value, indicates the item's freshness.

| Connector | Endpoint / Protocol | Cost / Auth | Role in Pipeline |
|---|---|---|---|
| **EstimationPro Free API** | `https://estimationpro.ai/api/v1` (`/costs`, `/trades`, `/multipliers`) | No API key; non-commercial use with attribution; 100 requests/day per IP shared across these endpoints | US trade cost benchmarks + state/metro multipliers |
| **SerpApi Home Depot US** | `https://serpapi.com/search?engine=home_depot` & SerpApi MCP | Free tier: 250 searches/month; cached searches do not count | Live Home Depot US retail SKU prices, store availability by `usZipCode` |
| **Zinc Hosted MCP** | `https://mcp.zinc.com/mcp` | API Key; expose read/search tools only | US retail catalog search across **The Home Depot** and **Lowe's** |

The Zinc server also exposes order-related capabilities. The integration must
explicitly allowlist only the required read/search tools and never expose order tools.

## Provider quota controls

These are requirements for future integrations; no quota controls or supplier
adapters are implemented yet.

### Provider limits to verify

- [EstimationPro](https://estimationpro.ai/tools/api) documents a combined
  100 requests/day per IP for the listed endpoints, resetting at midnight UTC;
  it also documents a site-wide per-IP limit of 100 requests/minute. The
  `/index` endpoint has a separate daily limit. Its counters are per server
  instance and may not be reliable across requests. The API's non-commercial
  license and attribution requirement still apply.
- [SerpApi pricing](https://serpapi.com/pricing) lists 250 successful searches
  per month and guaranteed throughput of 50 successful searches/hour for the
  free plan. It states cached, errored, and failed searches do not count toward
  monthly searches. The hourly throughput is not a stated monthly quota.
  Verify the account's billing cycle, terms, and actual plan before use.
- Zinc limits and commercial terms are not specified here. Verify them before
  enabling the integration.

These values were checked against provider documentation on 2026-12-07. They
may change; do not treat them as permanent or as guaranteed available capacity.

### Required behavior

1. Configure each documented service's applicable plan, quota scopes, periods,
   and reset rules from verified terms. Record which settings are unknown; do not assume an
   undocumented quota is unlimited.
2. Track application-originated attempts and known billable consumption per
   provider and quota period across application instances. Account for
   concurrent requests atomically, including retries. Where a request's
   billable outcome is unknown, reserve capacity conservatively until it can
   be reconciled or the period ends.
3. Use provider-reported remaining capacity when available, and distinguish it
   from the application's estimates. Usage from other clients sharing an IP or
   account, provider-side counting, and inconsistent headers can make actual
   remaining capacity lower or unknown.
4. On `/admin/quotes` in MVP/development, show provider status, usage and
   limits when known, reset time when known, and warnings at 25%, 50%, 75%,
   and 90% of quota consumed. Label estimates and unknown values; do not
   display them as authoritative balances. Production does not require these
   quota warnings; verify its account terms and enforce any applicable limits.
5. Before each outbound request, enforce configured quota limits. At exhaustion or
   after a provider rate-limit response, stop requests to that provider and
   notify the admin; retry only when the applicable reset or retry guidance
   allows it. If quota state cannot be checked reliably, do not issue a request
   that could exceed the configured quota.
6. Do not present a stale or unavailable price as current, or a benchmark as
   a retail quote. If a provider is unavailable, clearly identify missing results and
   follow the admin-approved reduced-scope rule above; do not invent prices.
7. Never automatically upgrade a plan or renew early. Provider-side automatic
   billing or renewal settings must also be reviewed; the app cannot control
   charges configured outside it. Placing orders remains out of scope.

### Implementation checks

Production is expected to use authorized accounts, but unlimited capacity must be verified
against each provider's actual terms rather than assumed. Confirm each account's
quota, licensing, and billing settings before a customer demonstration. The
controls reduce surprises but cannot guarantee enough provider capacity or
prevent every external charge.

Verify whether provider terms permit the intended quote snapshot storage.
Verify the configured model's account availability, structured-output
validation and retry behavior, role permissions, and provider tool allowlists.
Create and run Promptfoo and Vitest evaluations for these behaviors.