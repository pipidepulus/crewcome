import { AuthorizationError } from "../../lib/auth";
import { requirePageCompanyRole } from "../../lib/page-auth";
import { redirect } from "next/navigation";
import connectMongo from "../../lib/connect-mongodb";
import { Project } from "../../lib/models/project";
import { UserProfile } from "../../lib/models/user-profile";
import { WorkPackage } from "../../lib/models/work-package";
import { FieldWorkspace } from "../../components/field/field-workspace";
import { SupervisorProjectList } from "../../components/supervisor/supervisor-project-list";
import { requireProjectProfileId } from "../../lib/production-report-api";
import type { SessionIdentity } from "../../components/auth/session-controls";

export const dynamic = "force-dynamic";

export default async function FieldPage() {
  const principal = await requirePageCompanyRole(["admin", "supervisor", "worker"]);
  if (principal.role === "admin") {
    redirect("/admin");
  }

  if (principal.role === "supervisor") {
    const supervisorProfileId = await requireProjectProfileId(
      principal.userId,
      principal.companyId,
    );
    await connectMongo();
    const profile = await UserProfile.findOne({
      _id: supervisorProfileId,
      clerkUserId: principal.userId,
      companyId: principal.companyId,
      role: "supervisor",
      isActive: { $ne: false },
    })
      .select("name email")
      .lean();
    if (!profile) {
      throw new AuthorizationError(
        "FORBIDDEN",
        "An active supervisor profile is required.",
      );
    }
    const displayName = profile.name?.trim() || profile.email?.trim() || "";
    if (!displayName) {
      throw new AuthorizationError(
        "UNAVAILABLE",
        "Unable to load the current user identity.",
      );
    }
    const identity: SessionIdentity = {
      name: displayName,
      email: profile.email?.trim() ?? "",
      role: "Supervisor",
    };
    const projects = await Project.find({
      companyId: principal.companyId,
      supervisorId: supervisorProfileId,
      status: { $ne: "archived" },
    })
      .select("_id name code status usStateCode")
      .sort({ name: 1 })
      .lean();

    return (
      <SupervisorProjectList
        identity={identity}
        projects={projects.map((project) => ({
          id: project._id.toString(),
          name: project.name,
          code: project.code,
          status: project.status,
          usStateCode: project.usStateCode,
        }))}
      />
    );
  }

  await connectMongo();

  const profile = await UserProfile.findOne({
    clerkUserId: principal.userId,
    companyId: principal.companyId,
    role: "worker",
    isActive: { $ne: false },
  })
    .select("_id name email trade workerType")
    .lean();
  if (!profile) {
    throw new AuthorizationError(
      "FORBIDDEN",
      "An active worker profile is required.",
    );
  }

  const workerProfileId = profile._id.toString();
  const displayName = profile.name?.trim() || profile.email?.trim() || "";
  if (!displayName) {
    throw new AuthorizationError(
      "UNAVAILABLE",
      "Unable to load the current user identity.",
    );
  }
  const identity: SessionIdentity = {
    name: displayName,
    email: profile.email?.trim() ?? "",
    role: "Worker",
    ...(profile.trade ?? profile.workerType
      ? { trade: profile.trade ?? profile.workerType }
      : {}),
  };
  const projects = await Project.find({
    companyId: principal.companyId,
    assignedWorkerIds: workerProfileId,
    status: "active",
  })
    .select("_id name code timeZone geofence gpsAccuracyThresholdMeters")
    .sort({ name: 1 })
    .lean();
  const projectIds = projects.map((project) => project._id);
  const workPackages = projectIds.length
    ? await WorkPackage.find({ projectId: { $in: projectIds } })
        .select("_id projectId name unit")
        .sort({ name: 1 })
        .lean()
    : [];

  return (
    <FieldWorkspace
      identity={identity}
      projects={projects.map((project) => ({
        id: project._id,
        name: project.name,
        code: project.code,
        timeZone: project.timeZone,
        geofence: project.geofence,
        gpsAccuracyThresholdMeters: project.gpsAccuracyThresholdMeters,
      }))}
      packages={workPackages.map((workPackage) => ({
        id: workPackage._id.toString(),
        projectId: workPackage.projectId,
        name: workPackage.name,
        unit: workPackage.unit,
      }))}
    />
  );
}
