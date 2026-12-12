# Remove Clerk Organizations — single-company MVP

Branch: `feat/crewcome-mvp`.
Delivery: `ask-on-risk`; test runner: Vitest.

## Specs

- **S1** — "hay que quitar organization ID del código con referencia a clerk, ya que cobran y esto es un mvp." Remove `CLERK_ORGANIZATION_ID` and Clerk `orgId` enforcement from code.
- **S2** — "removing the Clerk Organizations requirement so the single-company MVP only uses `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`." Clerk is identity/session only; no organization API calls.
- **S3** — "storing `role` (`admin` | `supervisor` | `worker`) in MongoDB `UserProfile` under the single root `Company`." Role lives in MongoDB, not in Clerk organization memberships.
- **S4** — "Wait for my authorization before editing." Authorization granted; implementation proceeds.

## Tasks

- **T1 · S1,S3 · inline · done** · Create `Company` and `UserProfile` Mongoose models under `src/lib/models/`.
- **T2 · S1,S2 · inline · done** · Refactor `src/lib/auth.ts`: `requireUserRole` reads role from MongoDB `UserProfile`; remove `CLERK_ORGANIZATION_ID` and Clerk organizations API calls.
- **T3 · S1,S2 · inline · done** · Refactor `src/lib/project-auth.ts`: use `companyId` from profile; remove `clerkOrgId` company checks.
- **T4 · S1,S3 · inline · done** · Refactor `src/lib/registration-service.ts`: remove org existence check; create `UserProfile` instead of Clerk membership.
- **T5 · S1,S2 · inline · done** · Refactor `src/services/registration-provisioning.ts`: remove `organizationId` plumbing.
- **T6 · S1,S2 · inline · done** · Refactor `src/services/journaled-registration.ts`: remove `organizationId`.
- **T7 · S1,S2 · inline · done** · Refactor `src/lib/membership-journal.ts`: remove/replace `organizationId`.
- **T8 · S1,S2 · inline · done** · Refactor `src/lib/recovery-coordination.ts`: remove/replace `organizationId`.
- **T9 · S1,S2 · inline · done** · Update `src/app/sign-up/[[...sign-up]]/page.tsx`: remove organization references.
- **T10 · S1,S2 · inline · done** · Update `AGENTS.md`: remove Clerk org references; update authorization invariant.
- **T11 · S1,S2,S3 · inline · done** · Run `npm test`, `npm run build`, `npm run lint`, `npm run typecheck`; all pass (240 tests).

## Log

- **L1 — Original request:** Remove Clerk Organizations from the single-company MVP. Authorization granted by user.
- **L2 — Models:** Added `src/lib/models/company.ts` and `src/lib/models/user-profile.ts` following the same Mongoose pattern as `attendance-record.ts` and `work-package.ts`. `UserProfile` stores `clerkUserId`, `role` (`admin` \| `supervisor` \| `worker`), and `companyId`.
- **L3 — Auth refactor:** `src/lib/auth.ts` now reads the role from MongoDB `UserProfile` via an injectable `findUserProfile` function (defaults to `UserProfile.findOne({ clerkUserId })`). Removed `CLERK_ORGANIZATION_ID`, `clerkClient().organizations.getOrganizationMembershipList`, and Clerk role mapping (`org:admin`, etc.).
- **L4 — Project auth refactor:** `src/lib/project-auth.ts` now uses `companyId` from the principal instead of `organizationId`/`clerkOrgId`. `findCompany` looks up by `companyId` (`_id`), not by `clerkOrgId`.
- **L5 — Registration refactor:** `src/lib/registration-service.ts` creates a `UserProfile` in MongoDB instead of a Clerk membership. Removed `organizationExists` check.
- **L6 — Provisioning refactor:** `src/services/registration-provisioning.ts` uses `createUserProfile`/`removeUserProfile` instead of `createMembership`/`removeMembership`. Removed `organizationId` from all function signatures.
- **L7 — Journal refactor:** `src/services/journaled-registration.ts` and `src/lib/membership-journal.ts` use `companyId`/`profileId` instead of `organizationId`/`membershipId`.
- **L8 — Recovery refactor:** `src/lib/recovery-coordination.ts` uses `companyId` instead of `organizationId` in pending operations.
- **L9 — Sign-up page:** Removed role selector and organization references from the sign-up UI.
- **L10 — AGENTS.md:** Updated Auth & RBAC row and Authorization invariant to reflect Clerk=identity, MongoDB UserProfile=role.
- **L11 — Verification:** `npm test` (240 tests), `npm run build`, `npm run lint` (0 errors), `npm run typecheck` all pass.

Risk: item 2 (authentication and authorization — role source moved from Clerk Organizations to MongoDB UserProfile; live Clerk verification still deferred by user).
