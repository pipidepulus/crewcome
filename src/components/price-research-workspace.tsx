"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  MaterialQuoteListResponseSchema,
  MaterialQuoteResponseSchema,
} from "@/lib/material-quote-dto";
import type { MaterialQuoteDto } from "@/lib/material-quote-dto";

const providerLabels = {
  zinc_mcp: "Zinc",
  cintra_supply_mcp: "Cintra Supply",
  ssg_mfg_mcp: "SSG MFG",
  serpapi_home_depot: "Home Depot (SerpAPI)",
  omnicost_mcp: "Omnicost (historical snapshot)",
} as const;

const statusLabels = {
  available: "Price data available",
  unavailable: "Unavailable",
  "not-applicable": "Not applicable",
  "requires-confirmation": "Needs separate confirmation",
  pending: "Pending supplier response",
} as const;

const kindLabels = {
  catalog_price: "Catalog price",
  catalog_benchmark: "Market benchmark",
  budgetary_estimate: "Budgetary estimate",
  supplier_quote: "Supplier quote",
} as const;

export function PriceResearchWorkspace({ projectId }: { projectId: string }) {
  const [quotes, setQuotes] = useState<MaterialQuoteDto[]>([]);
  const [quote, setQuote] = useState<MaterialQuoteDto | null>(null);
  const [title, setTitle] = useState("Price research");
  const [query, setQuery] = useState("");
  const [requestedQuantity, setRequestedQuantity] = useState("1");
  const [requestedUnit, setRequestedUnit] = useState("each");
  const [ssgPartSpec, setSsgPartSpec] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [cintraConfirmed, setCintraConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const quotesUrl = `/api/admin/projects/${encodeURIComponent(projectId)}/quotes`;

  function resetCintraRequestForm() {
    setContactName("");
    setContactEmail("");
    setCintraConfirmed(false);
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch(quotesUrl, { cache: "no-store" });
        const payload: unknown = await response.json();
        if (!response.ok) {
          throw responseError(payload, "Unable to load saved research.");
        }
        const parsed = MaterialQuoteListResponseSchema.safeParse(payload);
        if (!parsed.success) {
          throw new Error("The server returned an invalid price-research list.");
        }
        if (active) {
          setQuotes(parsed.data.quotes);
        }
      } catch (cause) {
        if (active) {
          setError(errorMessage(cause, "Unable to load saved research."));
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [quotesUrl]);

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    resetCintraRequestForm();
    setBusy(true);
    setError(null);
    try {
      const quantity = Number(requestedQuantity);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        throw new Error("Enter a quantity greater than zero.");
      }

      const partSpec = parsePartSpecification(ssgPartSpec);
      const response = await fetch(`${quotesUrl}/research`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title,
          query,
          requestedQuantity: quantity,
          requestedUnit,
          ...(partSpec ? { ssgPartSpec: partSpec } : {}),
        }),
      });
      const created = await readQuoteResponse(response);
      selectQuote(created);
      setQuotes((current) => [
        created,
        ...current.filter((item) => item.id !== created.id),
      ]);
    } catch (cause) {
      setError(errorMessage(cause, "Unable to run price research."));
    } finally {
      setBusy(false);
    }
  }

  async function handleSave() {
    if (!quote) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`${quotesUrl}/${quote.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title }),
      });
      updateQuote(await readQuoteResponse(response));
    } catch (cause) {
      setError(errorMessage(cause, "Unable to save the report."));
    } finally {
      setBusy(false);
    }
  }

  async function handleCintraRequest() {
    if (!quote) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`${quotesUrl}/${quote.id}/cintra-rfq`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          confirmed: cintraConfirmed,
          contactName,
          contactEmail,
        }),
      });
      updateQuote(await readQuoteResponse(response));
      setCintraConfirmed(false);
    } catch (cause) {
      setError(errorMessage(cause, "Unable to submit the Cintra RFQ."));
    } finally {
      setBusy(false);
    }
  }

  async function handleCintraRefresh() {
    if (!quote) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`${quotesUrl}/${quote.id}/cintra-quote`, {
        method: "POST",
      });
      updateQuote(await readQuoteResponse(response));
    } catch (cause) {
      setError(errorMessage(cause, "Unable to refresh the Cintra quote."));
    } finally {
      setBusy(false);
    }
  }

  function updateQuote(updated: MaterialQuoteDto) {
    setQuote(updated);
    setTitle(updated.title);
    setQuotes((current) => [
      updated,
      ...current.filter((item) => item.id !== updated.id),
    ]);
  }

  function selectQuote(selected: MaterialQuoteDto) {
    setQuote(selected);
    setTitle(selected.title);
    setQuery(selected.query);
    setRequestedQuantity(String(selected.requestedQuantity));
    setRequestedUnit(selected.requestedUnit);
    resetCintraRequestForm();
  }

  const cintraResult = quote?.providerResults.find(
    (provider) => provider.source === "cintra_supply_mcp",
  );

  return (
    <div className="space-y-8">
      <form
        onSubmit={handleSearch}
        className="grid gap-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
      >
        <h2 className="text-lg font-semibold">Search construction prices</h2>
        <p className="text-sm text-slate-600">
          Search results create a draft report. Prices are stored only from
          provider responses; the AI summarizes availability and does not
          calculate or change prices.
        </p>
        <label className="grid gap-1 text-sm font-medium">
          Report title
          <input
            required
            maxLength={120}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 font-normal"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Material or product
          <input
            required
            maxLength={200}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="For example, ready-mix concrete"
            className="rounded-md border border-slate-300 px-3 py-2 font-normal"
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-medium">
            Requested quantity
            <input
              required
              type="number"
              min="0.000001"
              step="any"
              value={requestedQuantity}
              onChange={(event) => setRequestedQuantity(event.target.value)}
              className="rounded-md border border-slate-300 px-3 py-2 font-normal"
            />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Unit
            <input
              required
              maxLength={40}
              value={requestedUnit}
              onChange={(event) => setRequestedUnit(event.target.value)}
              placeholder="bags, CY, each"
              className="rounded-md border border-slate-300 px-3 py-2 font-normal"
            />
          </label>
        </div>
        <label className="grid gap-1 text-sm font-medium">
          SSG custom-part specification (JSON, optional)
          <textarea
            value={ssgPartSpec}
            onChange={(event) => setSsgPartSpec(event.target.value)}
            rows={4}
            placeholder='{"template":"bracket","process":"metal-stamping","material":"steel-1008-crs","quantity":250}'
            className="rounded-md border border-slate-300 px-3 py-2 font-mono text-sm font-normal"
          />
          <span className="font-normal text-slate-500">
            SSG returns a budgetary estimate only when the part specification
            meets its advertised tool schema.
          </span>
        </label>
        <button
          type="submit"
          disabled={busy}
          className="w-fit rounded-md bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? "Working…" : "Search prices"}
        </button>
      </form>

      {error ? (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          {error}
        </p>
      ) : null}

      {quotes.length ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Project research reports</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {quotes.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => selectQuote(item)}
                  className="w-full rounded-md border border-slate-200 bg-white p-3 text-left hover:border-blue-500"
                >
                  <span className="block font-medium">{item.title}</span>
                  <span className="block text-sm text-slate-600">
                    {item.status === "saved" ? "Saved report" : "Draft"} ·{" "}
                    {item.query}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {quote ? (
        <section className="space-y-5 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">{quote.title}</h2>
              <p className="text-sm text-slate-600">
                {quote.requestedQuantity} {quote.requestedUnit} · {quote.query}
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-sm">
              {quote.status === "saved" ? "Saved" : "Draft"} · Non-binding
            </span>
          </div>
          <div className="rounded-md bg-blue-50 p-4 text-sm text-blue-950">
            <h3 className="mb-1 font-semibold">AI research summary</h3>
            <p>{quote.aiSummary}</p>
            {quote.advisoryFlags.length ? (
              <ul className="mt-2 list-disc pl-5">
                {quote.advisoryFlags.map((flag, index) => (
                  <li key={`${flag}-${index}`}>{flag}</li>
                ))}
              </ul>
            ) : null}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {quote.providerResults.map((provider) => (
              <article
                key={provider.source}
                className="rounded-md border border-slate-200 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">
                    {providerLabels[provider.source]}
                  </h3>
                  <span className="text-sm text-slate-600">
                    {statusLabels[provider.status]}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Checked {new Date(provider.checkedAt).toLocaleString()}
                </p>
                {provider.message ? (
                  <p className="mt-2 text-sm text-slate-700">
                    {provider.message}
                  </p>
                ) : null}
                {provider.error ? (
                  <p className="mt-2 text-sm text-red-700">{provider.error}</p>
                ) : null}
                {provider.items.length ? (
                  <ul className="mt-3 divide-y divide-slate-100">
                    {provider.items.map((item, index) => (
                      <li
                        key={`${provider.source}-${item.item}-${index}`}
                        className="py-2 text-sm"
                      >
                        <div className="flex flex-wrap justify-between gap-2">
                          <span className="font-medium">{item.item}</span>
                          <span>
                            {new Intl.NumberFormat("en-US", {
                              style: "currency",
                              currency: "USD",
                            }).format(item.priceUsd)}{" "}
                            / {item.unit}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap justify-between gap-2 text-xs text-slate-500">
                          <span>{kindLabels[item.kind]}</span>
                          <time dateTime={item.observedAt}>
                            Observed {new Date(item.observedAt).toLocaleString()}
                          </time>
                        </div>
                        {item.sourceUrl ? (
                          <a
                            href={item.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 inline-block text-blue-700 underline"
                          >
                            View source
                          </a>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </article>
            ))}
          </div>

          {cintraResult?.status === "requires-confirmation" ? (
            <section className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-4">
              <h3 className="font-semibold">Request pricing from Cintra Supply</h3>
              <p className="text-sm text-amber-950">
                This separate action sends the material description, quantity,
                unit, and contact details to Cintra Supply. It does not accept a
                quote or place an order.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-sm font-medium">
                  Contact name
                  <input
                    required
                    maxLength={120}
                    value={contactName}
                    onChange={(event) => setContactName(event.target.value)}
                    className="rounded-md border border-amber-400 bg-white px-3 py-2 font-normal"
                  />
                </label>
                <label className="grid gap-1 text-sm font-medium">
                  Contact email
                  <input
                    required
                    type="email"
                    maxLength={254}
                    value={contactEmail}
                    onChange={(event) => setContactEmail(event.target.value)}
                    className="rounded-md border border-amber-400 bg-white px-3 py-2 font-normal"
                  />
                </label>
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={cintraConfirmed}
                  onChange={(event) => setCintraConfirmed(event.target.checked)}
                  className="mt-1"
                />
                I confirm that Crewcome may send this request and contact
                information to Cintra Supply.
              </label>
              <button
                type="button"
                disabled={
                  busy ||
                  !cintraConfirmed ||
                  !contactName.trim() ||
                  !contactEmail.trim()
                }
                onClick={handleCintraRequest}
                className="rounded-md bg-amber-800 px-4 py-2 font-medium text-white hover:bg-amber-900 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Request Cintra pricing
              </button>
            </section>
          ) : null}

          {cintraResult?.status === "pending" ? (
            <section className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-4">
              <p className="text-sm text-amber-950">
                {cintraResult.message ??
                  "Cintra has not returned quote pricing yet."}
              </p>
              {cintraResult.externalReference ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCintraRefresh}
                  className="rounded-md border border-amber-700 px-4 py-2 text-sm font-medium text-amber-950 disabled:opacity-60"
                >
                  Refresh Cintra quote
                </button>
              ) : null}
            </section>
          ) : null}

          {quote.status === "draft" ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleSave}
              className="rounded-md bg-green-700 px-4 py-2 font-medium text-white hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Save quote snapshot
            </button>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function parsePartSpecification(value: string): Record<string, unknown> | undefined {
  if (!value.trim()) return undefined;
  const parsed: unknown = JSON.parse(value);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("SSG part specification must be a JSON object.");
  }
  const result = Object.fromEntries(Object.entries(parsed));
  if (!Object.keys(result).length) {
    throw new Error("SSG part specification must include at least one field.");
  }
  return result;
}

async function readQuoteResponse(response: Response): Promise<MaterialQuoteDto> {
  const payload: unknown = await response.json();
  if (!response.ok) {
    throw responseError(payload, "The price-research request failed.");
  }
  const parsed = MaterialQuoteResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error("The server returned an invalid price-research report.");
  }
  return parsed.data.quote;
}

function responseError(payload: unknown, fallback: string): Error {
  if (isRecord(payload) && typeof payload.error === "string" && payload.error.trim()) {
    return new Error(payload.error);
  }
  return new Error(fallback);
}

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
