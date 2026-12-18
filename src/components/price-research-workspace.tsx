"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  MaterialQuoteListResponseSchema,
  MaterialQuoteResponseSchema,
} from "@/lib/material-quote-dto";
import type { MaterialQuoteDto } from "@/lib/material-quote-dto";
import {
  MATERIAL_RESEARCH_CATALOG,
  type MaterialResearchMaterialId,
} from "@/lib/material-research";

export function PriceResearchWorkspace({ projectId }: { projectId: string }) {
  const [quotes, setQuotes] = useState<MaterialQuoteDto[]>([]);
  const [quote, setQuote] = useState<MaterialQuoteDto | null>(null);
  const [title, setTitle] = useState("Price research");
  const [reportTitle, setReportTitle] = useState("");
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [selectedQuantities, setSelectedQuantities] = useState<
    Partial<Record<MaterialResearchMaterialId, string>>
  >({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const quotesUrl = `/api/admin/projects/${encodeURIComponent(projectId)}/quotes`;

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
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const materials = MATERIAL_RESEARCH_CATALOG.flatMap((material) => {
        const quantityText = selectedQuantities[material.id];
        if (quantityText === undefined) return [];
        const quantity = Number(quantityText);
        if (!Number.isFinite(quantity) || quantity <= 0) {
          throw new Error(`Enter a valid quantity for ${material.label}.`);
        }
        return [{ materialId: material.id, quantity }];
      });
      if (!materials.length) {
        throw new Error("Select at least one construction material.");
      }

      const response = await fetch(`${quotesUrl}/research`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title, materials }),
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
    setStatusMessage(null);
    try {
      const response = await fetch(`${quotesUrl}/${quote.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: reportTitle }),
      });
      updateQuote(await readQuoteResponse(response));
    } catch (cause) {
      setError(errorMessage(cause, "Unable to save the report."));
    } finally {
      setBusy(false);
    }
  }

  async function handleRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!quote) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const response = await fetch(`${quotesUrl}/${quote.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: reportTitle, action: "rename" }),
      });
      updateQuote(await readQuoteResponse(response));
    } catch (cause) {
      setError(errorMessage(cause, "Unable to rename the report."));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (
      !quote ||
      !window.confirm(
        `Delete "${quote.title}"? This action cannot be undone.`,
      )
    ) {
      return;
    }

    const deletedQuoteId = quote.id;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const response = await fetch(`${quotesUrl}/${deletedQuoteId}`, {
        method: "DELETE",
      });
      await readDeleteResponse(response);
      setQuotes((current) =>
        current.filter((item) => item.id !== deletedQuoteId),
      );
      setQuote((current) =>
        current?.id === deletedQuoteId ? null : current,
      );
      setIsEditingTitle(false);
      setStatusMessage("Price-research report deleted.");
    } catch (cause) {
      setError(errorMessage(cause, "Unable to delete the report."));
    } finally {
      setBusy(false);
    }
  }

  function updateQuote(updated: MaterialQuoteDto) {
    setQuote(updated);
    setReportTitle(updated.title);
    setIsEditingTitle(false);
    setQuotes((current) => [
      updated,
      ...current.filter((item) => item.id !== updated.id),
    ]);
  }

  function selectQuote(selected: MaterialQuoteDto) {
    setQuote(selected);
    setReportTitle(selected.title);
    setIsEditingTitle(false);
    setStatusMessage(null);
    const quantities: Partial<Record<MaterialResearchMaterialId, string>> = {};
    for (const material of selected.researchMaterials ?? []) {
      quantities[material.materialId] = String(material.requestedQuantity);
    }
    setSelectedQuantities(quantities);
  }

  function toggleMaterial(
    materialId: MaterialResearchMaterialId,
    checked: boolean,
  ) {
    setSelectedQuantities((current) => {
      const next = { ...current };
      if (checked) {
        next[materialId] = current[materialId] ?? "1";
      } else {
        delete next[materialId];
      }
      return next;
    });
  }

  function setMaterialQuantity(
    materialId: MaterialResearchMaterialId,
    quantity: string,
  ) {
    setSelectedQuantities((current) => ({ ...current, [materialId]: quantity }));
  }

  const selectedCount = MATERIAL_RESEARCH_CATALOG.filter(
    (material) => selectedQuantities[material.id] !== undefined,
  ).length;

  return (
    <div className="space-y-8">
      <form
        onSubmit={handleSearch}
        className="grid gap-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
      >
        <h2 className="text-lg font-semibold">Research construction prices</h2>
        <p className="text-sm text-slate-600">
          Select materials and quantities. OpenAI searches public US listings;
          each displayed price links to its source. The report does not calculate
          totals or convert units.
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
        <fieldset className="grid gap-3">
          <legend className="text-sm font-semibold">Construction materials</legend>
          <p className="text-sm text-slate-600">
            Choose one or more items. Quantities use the catalog unit shown
            beside each material.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {MATERIAL_RESEARCH_CATALOG.map((material) => {
              const quantity = selectedQuantities[material.id] ?? "";
              const selected = selectedQuantities[material.id] !== undefined;
              return (
                <div
                  key={material.id}
                  className="grid gap-2 rounded-md border border-slate-200 p-3 sm:grid-cols-[minmax(0,1fr)_8rem]"
                >
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={(event) =>
                        toggleMaterial(material.id, event.target.checked)
                      }
                      className="mt-1"
                    />
                    <span>
                      <span className="block font-medium">{material.label}</span>
                      <span className="block text-xs text-slate-500">
                        Unit: {material.unit}
                      </span>
                    </span>
                  </label>
                  <label className="grid gap-1 text-xs font-medium">
                    Quantity ({material.unit})
                    <input
                      type="number"
                      min="0.000001"
                      step="any"
                      required={selected}
                      disabled={!selected || busy}
                      aria-label={`Quantity of ${material.label}`}
                      value={quantity}
                      onChange={(event) =>
                        setMaterialQuantity(material.id, event.target.value)
                      }
                      className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm font-normal disabled:bg-slate-100"
                    />
                  </label>
                </div>
              );
            })}
          </div>
        </fieldset>
        <button
          type="submit"
          disabled={busy || selectedCount === 0 || !title.trim()}
          className="w-fit rounded-md bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? "Researching…" : "Search selected materials"}
        </button>
      </form>

      {error ? (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          {error}
        </p>
      ) : null}
      {statusMessage ? (
        <p
          role="status"
          className="rounded-md bg-green-50 p-3 text-sm text-green-800"
        >
          {statusMessage}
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
                  disabled={busy}
                  onClick={() => selectQuote(item)}
                  className="w-full rounded-md border border-slate-200 bg-white p-3 text-left hover:border-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="block font-medium">{item.title}</span>
                  <span className="block text-sm text-slate-600">
                    {item.status === "saved" ? "Saved report" : "Draft"} ·{" "}
                    {researchScopeDescription(item)}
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
                {researchScopeDescription(quote)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-slate-100 px-3 py-1 text-sm">
                {quote.status === "saved" ? "Saved" : "Draft"} · Non-binding
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setReportTitle(quote.title);
                  setIsEditingTitle(true);
                }}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Edit title
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDelete}
                className="rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Delete report
              </button>
            </div>
          </div>
          {isEditingTitle ? (
            <form
              onSubmit={handleRename}
              className="flex flex-wrap items-end gap-3 rounded-md border border-slate-200 p-3"
            >
              <label className="grid min-w-64 flex-1 gap-1 text-sm font-medium">
                Report title
                <input
                  required
                  maxLength={120}
                  value={reportTitle}
                  onChange={(event) => setReportTitle(event.target.value)}
                  disabled={busy}
                  className="rounded-md border border-slate-300 px-3 py-2 font-normal"
                />
              </label>
              <button
                type="submit"
                disabled={
                  busy ||
                  !reportTitle.trim() ||
                  reportTitle.trim() === quote.title
                }
                className="rounded-md bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Save title
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setReportTitle(quote.title);
                  setIsEditingTitle(false);
                }}
                className="rounded-md border border-slate-300 px-4 py-2 font-medium hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Cancel
              </button>
            </form>
          ) : null}
          <div className="rounded-md bg-blue-50 p-4 text-sm text-blue-950">
            <h3 className="mb-1 font-semibold">Web research summary</h3>
            <p>{quote.aiSummary}</p>
            <p className="mt-2">
              Prices are shown as listed by their sources. Verify current
              availability, location, and terms at each linked page.
            </p>
            {quote.advisoryFlags.length ? (
              <ul className="mt-2 list-disc pl-5">
                {quote.advisoryFlags.map((flag, index) => (
                  <li key={`${flag}-${index}`}>{flag}</li>
                ))}
              </ul>
            ) : null}
          </div>

          {quote.researchMaterials?.length ? (
            <section className="space-y-4">
              <h3 className="text-lg font-semibold">Research by material</h3>
              <div className="grid gap-4 lg:grid-cols-2">
                {quote.researchMaterials.map((material) => (
                  <article
                    key={material.materialId}
                    className="rounded-md border border-slate-200 p-4"
                  >
                    <h4 className="font-semibold">{material.label}</h4>
                    <p className="text-sm text-slate-600">
                      Requested: {material.requestedQuantity}{" "}
                      {material.requestedUnit}
                    </p>
                    {material.status === "found" ? (
                      <ul className="mt-3 divide-y divide-slate-100">
                        {material.findings.map((finding, index) => (
                          <li
                            key={`${material.materialId}-${finding.sourceUrl}-${index}`}
                            className="py-3 text-sm"
                          >
                            <p className="font-medium">{finding.item}</p>
                            <p className="mt-1 text-base font-semibold">
                              {finding.priceText}
                            </p>
                            <a
                              href={finding.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-1 inline-block font-medium text-blue-700 underline"
                            >
                              {finding.sourceTitle}
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-3 text-sm text-slate-600">
                        No source-verified price findings are available for this material.
                      </p>
                    )}
                  </article>
                ))}
              </div>
            </section>
          ) : null}

          {quote.status === "draft" ? (
            <button
              type="button"
              disabled={busy || !reportTitle.trim()}
              onClick={handleSave}
              className="rounded-md bg-green-700 px-4 py-2 font-medium text-white hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
                Save research snapshot
            </button>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function researchScopeDescription(quote: MaterialQuoteDto): string {
  if (quote.researchMaterials?.length) {
    return quote.researchMaterials
      .map(
        (material) =>
          `${material.requestedQuantity} ${material.requestedUnit} · ${material.label}`,
      )
      .join(", ");
  }
  if (
    quote.query &&
    quote.requestedQuantity !== undefined &&
    quote.requestedUnit
  ) {
    return `${quote.requestedQuantity} ${quote.requestedUnit} · ${quote.query}`;
  }
  return "Historical price research";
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

async function readDeleteResponse(response: Response): Promise<void> {
  const payload: unknown = await response.json();
  if (!response.ok) {
    throw responseError(payload, "Unable to delete the report.");
  }
  if (!isRecord(payload) || payload.deleted !== true) {
    throw new Error("The server returned an invalid report-deletion response.");
  }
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
