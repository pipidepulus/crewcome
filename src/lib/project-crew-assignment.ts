import type { ClientSession } from "mongoose";
import { UserProfile } from "./models/user-profile";

export class ProjectCrewAssignmentConflict extends Error {
  constructor() {
    super("Project crew changed while it was being assigned. Reload and try again.");
    this.name = "ProjectCrewAssignmentConflict";
  }
}

export async function lockNewProjectCrewAssignments({
  companyId,
  supervisorId,
  workerIds,
  session,
}: {
  companyId: string;
  supervisorId?: string;
  workerIds: string[];
  session: ClientSession;
}): Promise<void> {
  const expectedProfileCount = new Set([
    ...(supervisorId ? [supervisorId] : []),
    ...workerIds,
  ]).size;
  if (expectedProfileCount === 0) return;

  const eligibleProfiles = [
    ...(supervisorId
      ? [{ _id: supervisorId, role: "supervisor" as const }]
      : []),
    ...(workerIds.length > 0
      ? [{ _id: { $in: workerIds }, role: "worker" as const }]
      : []),
  ];

  const result = await UserProfile.updateMany(
    {
      companyId,
      isActive: { $ne: false },
      $or: eligibleProfiles,
    },
    // Make new assignments contend with concurrent role changes on the same profile.
    { $inc: { __v: 1 } },
    { session, timestamps: false },
  );
  if (result.modifiedCount !== expectedProfileCount) {
    throw new ProjectCrewAssignmentConflict();
  }
}
