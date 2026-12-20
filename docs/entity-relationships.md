# Entity Relationships

These logical diagrams map the references in [data-models.md](data-models.md).
They describe application-level references, not database-enforced foreign
keys. A required reference is shown as one target; the application validates
that the referenced document exists.
For a single standalone Mermaid diagram, see
[entity-relationships.mmd](entity-relationships.mmd).

## Organization and project assignments

```mermaid
erDiagram
    Company ||..o{ UserProfile : has
    Company ||..o{ Project : owns
    UserProfile ||..o{ Project : supervises
    UserProfile ||..o{ Project : creates
    UserProfile }o..o{ Project : assigned_to
    Project ||..o{ WorkPackage : contains
```

Each project has exactly one assigned supervisor and an array of assigned worker
IDs. The two relationships to `UserProfile` labeled `supervises` and `creates`
use `supervisorId` and `createdByAdminId`, respectively. Worker assignments use
`assignedWorkerIds`; they are not a separate collection in the current model.
Roles and assignment scope require application-level validation.
`UserProfile` stores application-specific fields, including the application
role, linked by `clerkUserId`. Clerk verifies identity; MongoDB
`UserProfile.role` is the source of truth for application authorization.
No Clerk role-synchronization webhook is used.

## Field records, quotes, and exports

```mermaid
erDiagram
    Project ||..o{ AttendanceRecord : has
    UserProfile ||..o{ AttendanceRecord : receives_attendance
    AttendanceRecord }o..o{ WorkPackage : allocates_hours_to
    Project ||..o{ AttendanceShift : has
    UserProfile ||..o{ AttendanceShift : works
    Project ||..o{ ProductionReport : has
    WorkPackage ||..o{ ProductionReport : measures
    UserProfile ||..o{ ProductionReport : submits
    Project ||..o{ MaterialQuote : has
    WorkPackage |o..o{ MaterialQuote : referenced_by
    UserProfile ||..o{ MaterialQuote : requests
    Company ||..o{ ReportExportLog : has
    UserProfile ||..o{ ReportExportLog : exports
    Project }o..o{ ReportExportLog : included_in
```

`AttendanceRecord` embeds its daily work-package allocations and audit history;
there is no standalone `LaborAllocation` collection. `ReportExportLog`
references projects through `projectIds`. A quote's `workPackageId` is
optional; its `projectId` is required. The same user entity appears in
different roles: the worker receiving an allocation and the authorized
supervisor or admin allocating it are separate references. The project's
assigned supervisor can also be the person receiving an allocation, without
being added to `assignedWorkerIds`.

## Embedded data and indirect links

The following are embedded fields, not separate top-level entities in the
specified model:

- `Project`: geofence, subzones, and labor rates. A work package can refer to a
  subzone by `subZoneId`.
- `AttendanceRecord`: one daily attendance aggregate, embedded package
  allocations, shift labor attribution, GPS flags, cost consolidation, and
  approval/allocation audit entries. It is not the source of truth for raw
  shift telemetry.
- `AttendanceShift`: a worker's source check-in/check-out timestamps and GPS
  telemetry, with derived `dailyPortions` for project-local work dates.
- `ProductionReport`: GPS telemetry, optional AI assistance, and supervisor
  validation, which may reference the validating supervisor.
- `MaterialQuote`: supplier sources and quote line items.

`ProductionReport` is stored in `production_reports`. Its project, work-package,
and submitting-user links are identifiers; GPS, geofence results, and
supervisor-validation data are embedded. The project-scoped API is
`GET`/`POST /api/v1/projects/{id}/production-reports` with supervisor review at
`PATCH /api/v1/projects/{id}/production-reports/{reportId}`.

The current model stores one `AttendanceRecord` per project, worker, and work
date, enforced by a unique compound index. Its approved hours must equal the
embedded package allocations plus unallocated hours; there is no separate
allocation record. Raw interval punches and their midnight-split daily portions
are stored on `AttendanceShift`; the supervisor's daily view derives recorded
duration suggestions from closed shifts. See
[daily hours reconciliation](data-models.md#daily-hours-reconciliation) for
approval changes, allocation corrections, audit, and atomic updates.

## Implementation checks

Enforce references, user roles, project scope, and matching project ownership
of related work packages. See [model checks](data-models.md#mvp-implementation-checks)
and [implementation checks](architecture.md#implementation-checks).
