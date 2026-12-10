import { MapDemo } from "../../components/map-demo";
import { syntheticDemo } from "../../lib/synthetic-demo";
import { validateGpsSubmission } from "../../lib/geo-validation";

export const dynamic = "force-dynamic";

const GPS_THRESHOLD_METERS = 50;

function sitePerimeter() {
  return syntheticDemo.map.features.find(
    (feature) => feature.properties.id === "site-perimeter",
  )?.geometry as GeoJSON.Polygon | undefined;
}

function statusLabel(status: string): string {
  switch (status) {
    case "VERIFIED_IN_ZONE":
      return "Verified in zone";
    case "LOW_GPS_ACCURACY":
      return "Low GPS accuracy";
    case "OUTSIDE_PERIMETER":
      return "Outside perimeter";
    default:
      return status;
  }
}

export default function DemoPage() {
  const perimeter = sitePerimeter();
  const gpsResults = syntheticDemo.gpsExamples.map((example) =>
    perimeter
      ? validateGpsSubmission({
          lng: example.lng,
          lat: example.lat,
          accuracyMeters: example.accuracyMeters,
          deviceCapturedAt: new Date(),
          zonePolygon: perimeter,
          thresholdMeters: GPS_THRESHOLD_METERS,
        })
      : null,
  );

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

        {perimeter && gpsResults.length > 0 ? (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">GPS review flags</h2>
            <p className="text-sm text-slate-600">
              On-demand GPS submissions are flagged for review, never blocked.
              Accuracy threshold: {GPS_THRESHOLD_METERS} meters.
            </p>
            <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200">
                    <th className="pb-2 font-semibold text-slate-900">Source</th>
                    <th className="pb-2 font-semibold text-slate-900">Status</th>
                    <th className="pb-2 font-semibold text-slate-900">Flags</th>
                    <th className="pb-2 font-semibold text-slate-900">Accuracy</th>
                    <th className="pb-2 font-semibold text-slate-900">Position</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {gpsResults
                    .filter((result): result is NonNullable<typeof result> => result !== null)
                    .map((result, index) => {
                      const example = syntheticDemo.gpsExamples[index];
                      return (
                      <tr key={index} className="hover:bg-stone-50">
                        <td className="py-2 text-slate-700">{example.source}</td>
                        <td className="py-2">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold ${
                              result.status === "VERIFIED_IN_ZONE"
                                ? "bg-green-100 text-green-800"
                                : result.status === "LOW_GPS_ACCURACY"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-red-100 text-red-800"
                            }`}
                          >
                            {statusLabel(result.status)}
                          </span>
                        </td>
                        <td className="py-2">
                          {result.flags.length === 0 ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            result.flags.map((flag) => (
                              <span
                                key={flag}
                                className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800"
                              >
                                {flag}
                              </span>
                            ))
                          )}
                        </td>
                        <td className="py-2 text-slate-700">
                          {result.accuracyMeters} m
                        </td>
                        <td className="py-2 text-slate-700">
                          {result.lat.toFixed(4)}, {result.lng.toFixed(4)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
      </div>
    </main>
  );
}
