# Synthetic 40,000 SF Warehouse Demonstration Fixture

All values below are synthetic test/demo placeholders (`isDemoSeed: true`), representing an active project in execution so users can inspect maps, attendance, productivity, and USD direct labor cost reports immediately.

The roster and attendance rules below define reproducible individual demo
records consistent with the quantities, hours, and costs. Do not present
synthetic values as real-world evidence.

## Interactive Map Seed (GeoJSON)
- **Location reference**: Near Brown Shipbuilding Industrial Park, Houston, Texas,
  at latitude `29.747968`, longitude `-95.167367` (GeoJSON order:
  `[-95.167367, 29.747968]`). This is a reference point, not a verified
  property boundary or an existing warehouse.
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
- **Sample GPS Pins**: Includes seeded `ProductionReport` and `AttendanceRecord` pins demonstrating `VERIFIED_IN_ZONE` (green), `LOW_GPS_ACCURACY` (amber, e.g., `accuracyMeters: 78`), and `OUTSIDE_PERIMETER` (red, with worker justification note).

### Synthetic polygons

The reference point is the center of the warehouse. The footprint is aligned
north-south and measures approximately 200 ft by 200 ft; coordinate rounding
can introduce small differences. The site extends beyond the footprint, with
the loading-dock zone on the west side. The wall and sprinkler zones are
corridors represented by polygons with interior holes. Sub-zones intentionally
overlap where their activities occupy the same space. These coordinates are
illustrative, not surveyed boundaries.

Each feature's `geometry` is a GeoJSON Polygon in `[longitude, latitude]`
order. Use the `site-perimeter` geometry for the project geofence and the
other eight geometries for the corresponding work-package sub-zones.

```json
{
  "type": "FeatureCollection",
  "features": [
    {"type":"Feature","properties":{"id":"site-perimeter"},"geometry":{"type":"Polygon","coordinates":[[[-95.16790268,29.74755554],[-95.16695736,29.74755554],[-95.16695736,29.74838046],[-95.16790268,29.74838046],[-95.16790268,29.74755554]]]}},
    {"type":"Feature","properties":{"id":"zone-grading"},"geometry":{"type":"Polygon","coordinates":[[[-95.16790268,29.74755554],[-95.16695736,29.74755554],[-95.16695736,29.74838046],[-95.16790268,29.74838046],[-95.16790268,29.74755554]]]}},
    {"type":"Feature","properties":{"id":"zone-slab"},"geometry":{"type":"Polygon","coordinates":[[[-95.16768211,29.74769303],[-95.16705189,29.74769303],[-95.16705189,29.74824297],[-95.16768211,29.74824297],[-95.16768211,29.74769303]]]}},
    {"type":"Feature","properties":{"id":"zone-steel"},"geometry":{"type":"Polygon","coordinates":[[[-95.16763484,29.74774802],[-95.16709916,29.74774802],[-95.16709916,29.74818798],[-95.16763484,29.74818798],[-95.16763484,29.74774802]]]}},
    {"type":"Feature","properties":{"id":"zone-roof"},"geometry":{"type":"Polygon","coordinates":[[[-95.16768211,29.74769303],[-95.16705189,29.74769303],[-95.16705189,29.74824297],[-95.16768211,29.74824297],[-95.16768211,29.74769303]]]}},
    {"type":"Feature","properties":{"id":"zone-walls"},"geometry":{"type":"Polygon","coordinates":[[[-95.16768211,29.74769303],[-95.16705189,29.74769303],[-95.16705189,29.74824297],[-95.16768211,29.74824297],[-95.16768211,29.74769303]],[[-95.16766635,29.74770678],[-95.16766635,29.74822922],[-95.16706765,29.74822922],[-95.16706765,29.74770678],[-95.16766635,29.74770678]]]}},
    {"type":"Feature","properties":{"id":"zone-sprinkler"},"geometry":{"type":"Polygon","coordinates":[[[-95.16760478,29.74776051],[-95.16712922,29.74776051],[-95.16712922,29.74817549],[-95.16760478,29.74817549],[-95.16760478,29.74776051]],[[-95.1675841,29.74777855],[-95.1675841,29.74815745],[-95.1671499,29.74815745],[-95.1671499,29.74777855],[-95.1675841,29.74777855]]]}},
    {"type":"Feature","properties":{"id":"zone-docks"},"geometry":{"type":"Polygon","coordinates":[[[-95.16783966,29.74773427],[-95.16768211,29.74773427],[-95.16768211,29.74820173],[-95.16783966,29.74820173],[-95.16783966,29.74773427]]]}},
    {"type":"Feature","properties":{"id":"zone-lighting"},"geometry":{"type":"Polygon","coordinates":[[[-95.16761512,29.74778757],[-95.16711888,29.74778757],[-95.16711888,29.74814843],[-95.16761512,29.74814843],[-95.16761512,29.74778757]]]}}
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

| Work Package | Planned Qty | Target LH | Actual Qty | Actual LH | Activity Window | Blended Rate | Target Cost | Actual Cost |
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