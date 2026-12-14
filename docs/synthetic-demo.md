# Synthetic 40,000 SF Warehouse Demonstration Fixture

All values below are synthetic test/demo placeholders (`isDemoSeed: true`), representing an active project in execution so users can inspect maps, attendance, productivity, and USD direct labor cost reports immediately.

The roster and attendance rules below define reproducible individual demo
records consistent with the quantities, hours, and costs. Do not present
synthetic values as real-world evidence.

## Interactive Map Seed (GeoJSON)
- **Synthetic map anchor**: Latitude `29.840375`, longitude `-95.505224`
  (GeoJSON order: `[-95.505224, 29.840375]`), in the Northwest Houston
  industrial corridor. It remains the canonical anchor
  for the demo geometry and sample GPS fixtures; it is not a verified facility
  location, property boundary, or survey point.
- **Initial map view**: Fits the synthetic perimeter and outside-perimeter
  sample with `72px` padding and a maximum zoom of `17.2`. The `Map` /
  `Satellite` selector switches between OpenFreeMap streets and Esri imagery;
  navigation and imperial scale controls remain available.
- **Warehouse footprint**: Synthetic rectangle measuring 200 ft by 200 ft
  (40,000 SF).
- **Site Perimeter**: Synthetic perimeter enclosing the warehouse footprint and
  loading apron, badged `DEMO SITE` in the UI.
- **8 GeoJSON Sub-Zones**: Mapped 1:1 to the 8 work packages (`subZoneId` on each `WorkPackage`):
  1. `zone-grading` (Full site perimeter)
  2. `zone-slab` (Main 40,000 SF building footprint)
  3. `zone-steel` (Building structural bay grid)
  4. `zone-roof` (Building roof footprint)
  5. `zone-walls` (Perimeter wall elevation corridor)
  6. `zone-sprinkler` (Interior fire-protection main loop)
  7. `zone-docks` (6 loading dock bays along West apron)
  8. `zone-lighting` (Interior high-bay ceiling grid)
- **Sample GPS Pins**: On the latest fixture date, `2026-11-19`, `EL01` has a
  verified production sample, `SUP01` has an attendance sample with low GPS
  accuracy (`accuracyMeters: 78`), and `GL02` has an outside-perimeter
  production sample with a synthetic worker note.

### Synthetic polygons

The synthetic footprint is centered on the map anchor and aligned north-south;
it measures approximately 200 ft by 200 ft, with small differences possible
from coordinate rounding. The geometry is illustrative and does not establish
that a warehouse or property exists at that location. The site extends beyond
the footprint, with the loading-dock zone on the west side. The wall and
sprinkler zones are corridors represented by polygons with interior holes.
Sub-zones intentionally overlap where their activities occupy the same space.
These coordinates are not surveyed boundaries.

Each feature's `geometry` is a GeoJSON Polygon in `[longitude, latitude]`
order. Use the `site-perimeter` geometry for the project geofence and the
other eight geometries for the corresponding work-package sub-zones.

```json
{
  "type": "FeatureCollection",
  "features": [
    {"type":"Feature","properties":{"id":"site-perimeter"},"geometry":{"type":"Polygon","coordinates":[[[-95.50575968,29.83996254],[-95.50481436,29.83996254],[-95.50481436,29.84078746],[-95.50575968,29.84078746],[-95.50575968,29.83996254]]]}},
    {"type":"Feature","properties":{"id":"zone-grading"},"geometry":{"type":"Polygon","coordinates":[[[-95.50575968,29.83996254],[-95.50481436,29.83996254],[-95.50481436,29.84078746],[-95.50575968,29.84078746],[-95.50575968,29.83996254]]]}},
    {"type":"Feature","properties":{"id":"zone-slab"},"geometry":{"type":"Polygon","coordinates":[[[-95.50553911,29.84010003],[-95.50490889,29.84010003],[-95.50490889,29.84064997],[-95.50553911,29.84064997],[-95.50553911,29.84010003]]]}},
    {"type":"Feature","properties":{"id":"zone-steel"},"geometry":{"type":"Polygon","coordinates":[[[-95.50549184,29.84015502],[-95.50495616,29.84015502],[-95.50495616,29.84059498],[-95.50549184,29.84059498],[-95.50549184,29.84015502]]]}},
    {"type":"Feature","properties":{"id":"zone-roof"},"geometry":{"type":"Polygon","coordinates":[[[-95.50553911,29.84010003],[-95.50490889,29.84010003],[-95.50490889,29.84064997],[-95.50553911,29.84064997],[-95.50553911,29.84010003]]]}},
    {"type":"Feature","properties":{"id":"zone-walls"},"geometry":{"type":"Polygon","coordinates":[[[-95.50553911,29.84010003],[-95.50490889,29.84010003],[-95.50490889,29.84064997],[-95.50553911,29.84064997],[-95.50553911,29.84010003]],[[-95.50552335,29.84011378],[-95.50552335,29.84063622],[-95.50492465,29.84063622],[-95.50492465,29.84011378],[-95.50552335,29.84011378]]]}},
    {"type":"Feature","properties":{"id":"zone-sprinkler"},"geometry":{"type":"Polygon","coordinates":[[[-95.50546178,29.84016751],[-95.50498622,29.84016751],[-95.50498622,29.84058249],[-95.50546178,29.84058249],[-95.50546178,29.84016751]],[[-95.5054411,29.84018555],[-95.5054411,29.84056445],[-95.5050069,29.84056445],[-95.5050069,29.84018555],[-95.5054411,29.84018555]]]}},
    {"type":"Feature","properties":{"id":"zone-docks"},"geometry":{"type":"Polygon","coordinates":[[[-95.50569666,29.84014127],[-95.50553911,29.84014127],[-95.50553911,29.84060873],[-95.50569666,29.84060873],[-95.50569666,29.84014127]]]}},
    {"type":"Feature","properties":{"id":"zone-lighting"},"geometry":{"type":"Polygon","coordinates":[[[-95.50547212,29.84019457],[-95.50497588,29.84019457],[-95.50497588,29.84055543],[-95.50547212,29.84055543],[-95.50547212,29.84019457]]]}}
  ]
}
```

## Synthetic Direct Hourly Rates (USD/LH)

| Worker Type | Demo Rate |
|---|---:|
| General laborer | $22 |
| Heavy equipment operator | $30 |
| Concrete finisher | $32 |
| Ironworker / steel erector | $36 |
| Roofer | $30 |
| Exterior panel installer | $32 |
| Fire sprinkler fitter | $36 |
| Loading dock installer | $34 |
| Electrical / lighting installer | $34 |

## Synthetic Material Estimate Assumptions (USD)

These are illustrative composite estimates, not current supplier prices, live
quotes, or `MaterialQuote` snapshots. Material quantities use the matching
work-package unit and scale with package progress; pending work consumes zero,
partial work consumes the same fraction of its full allowance, and completed
work uses the full quantity.

| Work Package | Primary Material Assembly | Full Quantity | Illustrative Unit Estimate | Full Materials Estimate |
|---|---|---:|---:|---:|
| Site grading | Excavation & compacted fill | 12,000 CY | $18.00 / CY | $216,000 |
| Concrete slab | 4,000 PSI concrete & rebar | 40,000 SF | $7.50 / SF | $300,000 |
| Structural steel erection | Structural steel & fasteners | 240 ST | $2,800.00 / ST | $672,000 |
| Roof installation | Metal roof panels & insulation | 42,000 SF | $6.00 / SF | $252,000 |
| Exterior wall panels | Insulated wall panels | 24,000 SF | $8.00 / SF | $192,000 |
| Main sprinkler piping | Schedule 40 sprinkler pipe & fittings | 8,000 LF | $12.00 / LF | $96,000 |
| Complete loading docks | Dock levelers & bumpers | 6 EA | $12,000.00 / EA | $72,000 |
| High-bay light fixtures | LED high-bay fixtures | 240 EA | $275.00 / EA | $66,000 |
| **Total** | - | - | - | **$1,866,000** |

## Synthetic Personnel and Attendance

The project time zone is `America/Chicago`. The roster has 243 field personnel:
one supervisor and 242 workers. The admin is a separate user and does not
contribute hours. These display names and rates are demo placeholders, not
claims about actual people or compensation.

| Individual IDs | Display names | Application role | Worker type | Count |
|---|---|---|---|---:|
| `SUP01` | Demo Supervisor 01 | supervisor | General laborer | 1 |
| `GL01`–`GL18` | Demo General Laborer 01–18 | worker | General laborer | 18 |
| `EQ01`–`EQ14` | Demo Equipment Operator 01–14 | worker | Heavy equipment operator | 14 |
| `CF01`–`CF33` | Demo Concrete Finisher 01–33 | worker | Concrete finisher | 33 |
| `ST01`–`ST50` | Demo Steel Erector 01–50 | worker | Ironworker / steel erector | 50 |
| `RF01`–`RF48` | Demo Roofer 01–48 | worker | Roofer | 48 |
| `WP01`–`WP26` | Demo Panel Installer 01–26 | worker | Exterior panel installer | 26 |
| `SP01`–`SP34` | Demo Sprinkler Fitter 01–34 | worker | Fire sprinkler fitter | 34 |
| `DK01`–`DK08` | Demo Dock Installer 01–08 | worker | Loading dock installer | 8 |
| `EL01`–`EL11` | Demo Lighting Installer 01–11 | worker | Electrical / lighting installer | 11 |
| `ADM01` | Demo Admin 01 | admin | — | 1 |

Each numbered ID and matching display name denotes a different individual; for
example, `GL03` is `Demo General Laborer 03`. `SUP01` is the project's single
assigned supervisor, and the 242 `worker` users are assigned workers. Create or link actual Clerk test users and matching MongoDB `UserProfile`
records before seeding project assignments. Store each application role in
`UserProfile.role`; Clerk organization roles are not used for app authorization.
These fixture IDs are not Clerk IDs or credentials.

### Reproducible shifts and allocations

For each date in the daily actuals table, generate one shift per person selected
below. All times are local to `America/Chicago`; convert them to instants using
the time zone rules for that date. Check in at 07:00 and check out after the
assigned hours, with no break interval in this synthetic fixture. Approved
hours equal elapsed hours. Do not create a shift for a person with zero hours.

1. For each active package on that date, split its approved LH into 20% general
   labor and 80% its primary worker type. Use the actual LH in the daily table,
   not the planned totals.
2. Process packages in the order shown in the daily actuals table. For each
   pool of the same worker type, accumulate its package hours in that order.
   The general labor pool is ordered `SUP01`, `GL01`, ..., `GL18`; each other
   pool uses its own numbered IDs in ascending order.
3. Assign up to 10 hours to each person in pool order, moving to the next
   person only when the previous person's 10-hour capacity is filled. A person
   whose 10-hour capacity spans two packages receives the corresponding split
   in one daily allocation. The final person may have a shorter shift. Every
   person's approved hours equal their package allocations; unallocated hours
   are zero.
4. Create an attendance interval and one daily allocation per selected person.
   `SUP01` reviews and allocates workers' hours; `ADM01` reviews and allocates
   `SUP01`'s hours. Record the actor and reason `Synthetic demo seed`, with
   approval at 17:05 and allocation at 17:10 local time on the work date.
   Retain the original check-in, check-out, and GPS telemetry. Rates are
   effective before the first demo shift and remain unchanged throughout.

For example, on **2026-11-05**, roof installation has 600 LH and wall panels
have 320 LH. The general labor pool covers 120 LH on the roof and 64 LH on the
walls: `SUP01` and `GL01`–`GL11` each work 07:00–17:00 on the roof;
`GL12`–`GL17` each work 07:00–17:00 on walls; and `GL18` works 07:00–11:00
on walls. `RF01`–`RF48` each work 10 hours on the roof. `WP01`–`WP25` each
work 10 hours on walls, and `WP26` works 07:00–13:00 on walls. The admin
approves and allocates the supervisor's 10 roof hours; the supervisor does so
for the workers.

## Work Packages, Cost Mix (20% General Laborer / 80% Primary Worker), & Totals

| Work Package | Planned Qty | Target LH | Actual Qty | Actual LH | Activity Window | Blended Rate | Target Labor Cost | Actual Labor Cost |
|---|---:|---:|---:|---:|---|---:|---:|---:|
| Site grading | 12,000 CY | 480 | 12,000 CY | 480 | 2026-10-05 to 2026-10-07 | $28.40 | $13,632 | $13,632 |
| Concrete slab | 40,000 SF | 1,600 | 40,000 SF | 1,500 | 2026-10-13 to 2026-10-16 | $30.00 | $48,000 | $45,000 |
| Structural steel erection | 240 ST | 2,400 | 240 ST | 2,450 | 2026-10-26 to 2026-10-29 | $33.20 | $79,680 | $81,340 |
| Roof installation | 42,000 SF | 2,100 | 42,000 SF | 2,170 | 2026-11-02 to 2026-11-05 | $28.40 | $59,640 | $61,628 |
| Exterior wall panels | 24,000 SF | 1,200 | 24,000 SF | 1,200 | 2026-11-02 to 2026-11-05 | $30.00 | $36,000 | $36,000 |
| Main sprinkler piping | 8,000 LF | 1,600 | 8,000 LF | 1,600 | 2026-11-09 to 2026-11-12 | $33.20 | $53,120 | $53,120 |
| Complete loading docks | 6 EA | 240 | 6 EA | 260 | 2026-11-09 to 2026-11-11 | $31.60 | $7,584 | $8,216 |
| High-bay light fixtures | 240 EA | 480 | 240 EA | 480 | 2026-11-16 to 2026-11-19 | $31.60 | $15,168 | $15,168 |
| **Total** | - | **10,100** | - | **10,140** | **+40 LH (+0.4%)** | - | **$312,824** | **$314,104** |

Labor costs use the fixture's 20% general-labor / 80% primary-worker mix and
the direct hourly rates above. Actual package hours are the sum of the daily
synthetic approved hours; the dashboard scales each full-package estimate by
its progress ratio.

## Daily Synthetic Actuals (Output / Approved LH)

| Work Package | Daily Actuals |
|---|---|
| Site grading | 2026-10-05: 4,000 CY / 170 LH; 2026-10-06: 3,600 CY / 150 LH; 2026-10-07: 4,400 CY / 160 LH |
| Concrete slab | 2026-10-13: 8,000 SF / 320 LH; 2026-10-14: 10,000 SF / 380 LH; 2026-10-15: 10,000 SF / 390 LH; 2026-10-16: 12,000 SF / 410 LH |
| Structural steel erection | 2026-10-26: 60 ST / 620 LH; 2026-10-27: 60 ST / 600 LH; 2026-10-28: 60 ST / 610 LH; 2026-10-29: 60 ST / 620 LH |
| Roof installation | 2026-11-02: 10,000 SF / 520 LH; 2026-11-03: 10,000 SF / 520 LH; 2026-11-04: 10,000 SF / 530 LH; 2026-11-05: 12,000 SF / 600 LH |
| Exterior wall panels | 2026-11-02: 6,000 SF / 280 LH; 2026-11-03: 6,000 SF / 300 LH; 2026-11-04: 6,000 SF / 300 LH; 2026-11-05: 6,000 SF / 320 LH |
| Main sprinkler piping | 2026-11-09: 2,000 LF / 420 LH; 2026-11-10: 2,000 LF / 400 LH; 2026-11-11: 2,000 LF / 390 LH; 2026-11-12: 2,000 LF / 390 LH |
| Complete loading docks | 2026-11-09: 2 EA / 90 LH; 2026-11-10: 2 EA / 80 LH; 2026-11-11: 2 EA / 90 LH |
| High-bay light fixtures | 2026-11-16: 60 EA / 130 LH; 2026-11-17: 60 EA / 120 LH; 2026-11-18: 60 EA / 120 LH; 2026-11-19: 60 EA / 110 LH |

## Executive Demo Dashboard Snapshot

The `/demo` dashboard uses the latest date present in the in-memory fixture,
`2026-11-19`, as its snapshot. It is a fixed synthetic workday, not the current
calendar day, and the page does not load records from MongoDB.

| Metric | Demo definition |
|---|---|
| Overall project progress | Completed packages divided by the 8 packages, by count. It is not a weighted physical-progress percentage across unlike units. |
| Work-package progress | Sum each package's synthetic daily quantities through the snapshot date, retaining its own unit. `Completed`, `In progress`, and `Pending` are display states derived from quantity versus planned quantity, not backend `ProductionReport` validation states. |
| Hours worked | Sum the snapshot day's approved synthetic shift durations in integer milliseconds, then display as hours. The fixture's shift values are represented in hours and reconcile with package allocations. |
| Work-package labor estimate | Full-package labor hours are derived from daily synthetic approved hours and scaled by the package progress ratio. Labor cost is estimated from hours at the fixture's blended direct rate. |
| Materials spent | Full material quantity and illustrative unit estimate are stored on each synthetic package. Quantity used and cost scale with package progress; values are not live purchasing data or supplier quotes. |
| Direct cost to date | Sum of labor cost and material estimate for each work-package row, aggregated from the dashboard package array. |
| Today's labor cost | Sum of each snapshot-day shift's approved hours multiplied by the person's synthetic worker-type rate. |
| GPS check-ins | Count attendance-source GPS samples for the snapshot date. `validateGpsSubmission` applies the fixture's 50-meter project threshold; production samples remain visible in the GPS review table but are not counted as check-ins. |

The snapshot contains 8 completed packages, 10,140 cumulative package labor
hours, $314,104 in estimated labor cost, $1,866,000 in estimated materials,
and $2,180,104 in direct cost to date. Its latest synthetic workday has 110
approved hours across 12 closed shifts and $3,476 in estimated labor cost.
The `SUP01` attendance row and the worker GPS statuses are illustrative
fixture data; live supervisor self-punch capture is not implemented. These
values must not be presented as live accounting, attendance, validated
production, supplier pricing, or persisted database records.