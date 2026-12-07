# Synthetic 40,000 SF Warehouse Demonstration Fixture

All values below are synthetic test/demo placeholders (`isDemoSeed: true`), representing an active project in execution so users can inspect maps, attendance, productivity, and USD direct labor cost reports immediately.

The exact seed geometry, users, and per-worker allocations remain to be defined.
They must be reproducible and consistent with the quantities, hours, and costs
below; do not present synthetic values as real-world evidence.

## Interactive Map Seed (GeoJSON)
- **Site Perimeter**: Synthetic 40,000 SF rectangular warehouse pad + loading apron in a US industrial park (coordinates anchored as synthetic demo geometry, badged `DEMO SITE` in UI).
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