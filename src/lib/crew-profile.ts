import { isWorkerType } from "./project-validation";
import type { CompanyRole, UserProfileDocument } from "./models/user-profile";
import type { WorkerType } from "./worker-types";

export interface CrewProfilePayload {
  id: string;
  name: string;
  email: string;
  role: CompanyRole;
  isActive: boolean;
  hasPwaLogin: boolean;
  trade?: WorkerType;
  workerType?: WorkerType;
}

export function serializeCrewProfile(
  profile: Pick<
    UserProfileDocument,
    | "_id"
    | "name"
    | "email"
    | "role"
    | "isActive"
    | "clerkUserId"
    | "trade"
    | "workerType"
  >,
): CrewProfilePayload {
  if (
    profile.role !== "admin" &&
    profile.role !== "supervisor" &&
    profile.role !== "worker"
  ) {
    throw new Error("Crew profile has an unsupported role.");
  }

  const workerType =
    typeof profile.trade === "string" && isWorkerType(profile.trade)
    ? profile.trade
    : typeof profile.workerType === "string" &&
        isWorkerType(profile.workerType)
      ? profile.workerType
      : undefined;

  return {
    id: profile._id.toString(),
    name:
      typeof profile.name === "string" && profile.name.trim()
        ? profile.name.trim()
        : "Legacy profile",
    email:
      typeof profile.email === "string" && profile.email.trim()
        ? profile.email.trim()
        : "Email unavailable",
    role: profile.role,
    isActive: profile.isActive !== false,
    hasPwaLogin:
      typeof profile.clerkUserId === "string" &&
      profile.clerkUserId.length > 0,
    ...(profile.role === "worker" && workerType
      ? { trade: workerType, workerType }
      : {}),
  };
}
