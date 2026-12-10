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
      <div className="rounded-3xl bg-stone-50 p-8 sm:p-12 border border-stone-200">
        <h2 className="text-2xl font-semibold">Thanks — we’ll be in touch.</h2>
        <p className="mt-2 text-sm text-slate-600">
          Your sales inquiry was recorded locally. A real sales contact
          endpoint is not connected yet.
        </p>
        <button
          onClick={() => setSubmitted(false)}
          className="mt-4 inline-flex items-center gap-2 rounded-md bg-orange-700 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-800"
        >
          Send another inquiry
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-3xl bg-orange-50 p-8 sm:p-12 border border-orange-200">
      <h2 className="text-2xl font-semibold">Interested in crewcome?</h2>
      <p className="mt-3 font-medium">Contact sales</p>
      <p className="mt-1 text-sm text-slate-600">
        Ask about the office CRM, field PWA, and demo warehouse for your team.
      </p>
      <form onSubmit={handleSubmit} className="mt-5 grid sm:grid-cols-2 gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="sales-name" className="text-xs font-semibold text-orange-800">
            Full name
          </label>
          <input
            id="sales-name"
            name="name"
            type="text"
            required
            className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="sales-email" className="text-xs font-semibold text-orange-800">
            Work email
          </label>
          <input
            id="sales-email"
            name="email"
            type="email"
            required
            className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <label htmlFor="sales-message" className="text-xs font-semibold text-orange-800">
            Message
          </label>
          <textarea
            id="sales-message"
            name="message"
            rows={3}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>
        <button
          type="submit"
          disabled={sending}
          className="mt-2 sm:mt-0 sm:col-span-2 inline-flex items-center justify-center gap-2 rounded-md bg-orange-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-orange-800 disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {sending ? "Sending…" : "Send inquiry"}
        </button>
      </form>
    </div>
  );
}
