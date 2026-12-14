import { AuthorizationError, requireCompanyRole } from "../../lib/auth";
import connectMongo from "../../lib/connect-mongodb";
import { Project } from "../../lib/models/project";
import { UserProfile } from "../../lib/models/user-profile";
import { WorkPackage } from "../../lib/models/work-package";
import { FieldWorkspace } from "../../components/field/field-workspace";

export const dynamic = "force-dynamic";

export default async function FieldPage() {
  const principal = await requireCompanyRole(["worker"]);
  await connectMongo();

  const profile = await UserProfile.findOne({
    clerkUserId: principal.userId,
    companyId: principal.companyId,
    role: "worker",
  })
    .select("_id")
    .lean();
  if (!profile) {
    throw new AuthorizationError(
      "FORBIDDEN",
      "An active worker profile is required.",
    );
  }

  const workerProfileId = profile._id.toString();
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
