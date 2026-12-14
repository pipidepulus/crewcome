"use client";

import { useState } from "react";

export function SalesContact() {
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSending(true);
    // Sales contact is UI-only: no backend or external service is wired yet.
    await new Promise((resolve) => setTimeout(resolve, 800));
    setSending(false);
    setSubmitted(true);
  }

  if (submitted) {
    return (
      <section
        id="contact-sales"
        aria-labelledby="sales-contact-heading"
        className="rounded-xl border border-border bg-card p-6 shadow-sm sm:p-10"
        aria-live="polite"
      >
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
          Inquiry preview
        </p>
        <h2 id="sales-contact-heading" className="mt-3 text-2xl font-semibold">
          Thanks for your interest.
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
          This page did not send or store your details. A sales contact service
          is not connected yet.
        </p>
        <button
          onClick={() => setSubmitted(false)}
          className="mt-5 inline-flex min-h-10 items-center justify-center rounded-md border border-border bg-background px-4 py-2 text-sm font-semibold hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Return to the form
        </button>
      </section>
    );
  }

  return (
    <section
      id="contact-sales"
      aria-labelledby="sales-contact-heading"
      className="rounded-xl border border-border bg-card p-6 shadow-sm sm:p-10"
    >
      <div className="grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
            Contact sales
          </p>
          <h2 id="sales-contact-heading" className="mt-3 text-2xl font-semibold sm:text-3xl">
            Talk through your jobsite workflow.
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Share what your office and field teams need. The current form is a
            local preview only.
          </p>
          <p className="mt-4 rounded-md border border-border bg-muted p-3 text-sm leading-6 text-muted-foreground">
            This form does not send or store your details.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="grid gap-4 sm:grid-cols-2"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="sales-name" className="text-sm font-medium">
              Full name
            </label>
            <input
              id="sales-name"
              name="name"
              type="text"
              autoComplete="name"
              required
              className="min-h-11 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="sales-email" className="text-sm font-medium">
              Work email
            </label>
            <input
              id="sales-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              className="min-h-11 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <label htmlFor="sales-message" className="text-sm font-medium">
              What would you like to discuss?
            </label>
            <textarea
              id="sales-message"
              name="message"
              rows={4}
              className="rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <button
            type="submit"
            disabled={sending}
            className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 sm:col-span-2 sm:justify-self-start"
          >
            {sending ? "Preparing…" : "Send inquiry"}
          </button>
        </form>
      </div>
    </section>
  );
}
