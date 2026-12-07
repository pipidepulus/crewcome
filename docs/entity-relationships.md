# Entity Relationships

These logical diagrams map the references in [data-models.md](data-models.md).
They describe the proposed MongoDB documents, not implemented collections or
enforced foreign keys. A required reference is shown as one target; this assumes
the application validates that the referenced document exists.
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

## Field records, quotes, and exports

```mermaid
erDiagram
    Project ||..o{ AttendanceRecord : has
    UserProfile ||..o{ AttendanceRecord : records_attendance
    Project ||..o{ LaborAllocation : has
    UserProfile ||..o{ LaborAllocation : receives_allocation
    UserProfile ||..o{ LaborAllocation : allocates
    LaborAllocation }o..o{ WorkPackage : allocates_hours_to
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

`LaborAllocation` references work packages through its embedded `allocations`
array. `ReportExportLog` references projects through `projectIds`. A quote's
`workPackageId` is optional; its `projectId` is required. The same user entity
appears in different roles: for example, the worker receiving an allocation
and the supervisor allocating it are separate references.

## Embedded data and indirect links

The following are embedded fields, not separate top-level entities in the
specified model:

- `Project`: geofence, subzones, and labor rates. A work package can refer to a
  subzone by `subZoneId`.
- `AttendanceRecord`: raw check-in and optional check-out, their GPS telemetry,
  and audit entries. Audit entries reference the acting supervisor.
- `LaborAllocation`: work-package allocation entries.
- `ProductionReport`: GPS telemetry, optional AI assistance, and supervisor
  validation, which may reference the validating supervisor.
- `MaterialQuote`: supplier sources and quote line items.

Attendance and allocation records are reconciled by project, worker, and work
date; neither interface contains a direct reference to the other. Approved hours
must equal allocated hours plus unallocated hours.

## Decisions still to define

- Whether attendance and allocation records are unique for each project, worker,
  and work date, and therefore what cardinality their reconciliation has.
- How references, user roles, project scope, and matching project ownership of
  related work packages are validated and enforced.
- How approvals and allocations remain reconciled when approved hours change.

The diagrams do not decide these questions or add constraints beyond the
current specification. See [model and reconciliation questions](data-models.md#open-model-and-reconciliation-questions)
and [implementation questions](architecture.md#open-implementation-questions)
for related pending decisions.
