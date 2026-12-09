import { MapDemo } from "../../components/map-demo";
import { syntheticDemo } from "../../lib/synthetic-demo";

export const dynamic = "force-dynamic";

export default function DemoPage() {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="space-y-3">
          <p className="text-sm font-semibold uppercase tracking-wide text-blue-800">
            Warehouse demo
          </p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            40,000 SF Distribution Warehouse
          </h1>
          <p className="text-base leading-7 text-slate-700">
            Interactive map of the synthetic demo site. Zones and perimeters are
            illustrative only; this is not a real project or surveyed property.
          </p>
        </header>

        <section className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
          <MapDemo className="w-full h-96" />
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Site reference</h2>
          <p className="text-sm text-slate-600">
            Reference point: {syntheticDemo.referencePoint.join(", ")}
          </p>
          <p className="text-sm text-slate-600">
            Time zone: {syntheticDemo.timeZone}
          </p>
          <p className="text-sm text-slate-600">
            Supervisor: {syntheticDemo.supervisorId}
          </p>
        </section>
      </div>
    </main>
  );
}
