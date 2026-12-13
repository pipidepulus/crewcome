import { notFound } from "next/navigation";
import { ProjectSetupForm } from "../../../../../components/admin/project-setup-form";
import {
  WorkPackageManager,
  type AdminWorkPackage,
} from "../../../../../components/admin/work-package-manager";
import { projectAccessRepository } from "../../../../../lib/project-access-repository";
import connectMongo from "../../../../../lib/connect-mongodb";
import { Project } from "../../../../../lib/models/project";
import { UserProfile } from "../../../../../lib/models/user-profile";
import { WorkPackage } from "../../../../../lib/models/work-package";
import { requireProjectAccess } from "../../../../../lib/project-auth";

export const dynamic = "force-dynamic";

export default async function AdminProjectSettingsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const access = await requireProjectAccess(
    id,
    ["admin"],
    projectAccessRepository,
  );
  await connectMongo();

  const [project, profiles, workPackages] = await Promise.all([
    Project.findOne({
      _id: access.projectId,
      companyId: access.companyId,
    }).lean(),
    UserProfile.find({
      companyId: access.companyId,
      role: { $in: ["supervisor", "worker"] },
    })
      .select("_id clerkUserId role workerType")
      .sort({ role: 1, clerkUserId: 1 })
      .lean(),
    WorkPackage.find({ projectId: access.projectId }).lean(),
  ]);
  if (!project) notFound();

  const teamProfiles = profiles.flatMap((profile) =>
    profile.role === "supervisor" || profile.role === "worker"
      ? [
          {
            id: profile._id.toString(),
            clerkUserId: profile.clerkUserId,
            role: profile.role,
            workerType: profile.workerType,
          },
        ]
      : [],
  );

  const managerWorkPackages: AdminWorkPackage[] = workPackages.map(
    (workPackage) => ({
      id: workPackage._id.toString(),
      name: workPackage.name,
      unit: workPackage.unit,
      plannedQuantity: workPackage.plannedQuantity,
      targetHours: workPackage.targetHours,
      ...(workPackage.primaryWorkerType
        ? { primaryWorkerType: workPackage.primaryWorkerType }
        : {}),
      ...(workPackage.subZoneId ? { subZoneId: workPackage.subZoneId } : {}),
      activityWindowStart: workPackage.activityWindowStart.toISOString(),
      activityWindowEnd: workPackage.activityWindowEnd.toISOString(),
      updatedAt: workPackage.updatedAt.toISOString(),
    }),
  );

  return (
    <div className="space-y-10">
      <ProjectSetupForm
        teamProfiles={teamProfiles}
        initialProject={{
          id: project._id,
          name: project.name,
          code: project.code,
          usZipCode: project.usZipCode,
          usStateCode: project.usStateCode,
          timeZone: project.timeZone,
          supervisorId: project.supervisorId,
          assignedWorkerIds: project.assignedWorkerIds,
          geofence: project.geofence,
          gpsAccuracyThresholdMeters: project.gpsAccuracyThresholdMeters,
          subZones: project.subZones.map(({ zoneId, name, geometry }) => ({
            zoneId,
            name,
            geometry,
          })),
          laborRatesUsd: project.laborRatesUsd,
          updatedAt: project.updatedAt.toISOString(),
        }}
      />
      <WorkPackageManager
        projectId={access.projectId}
        workPackages={managerWorkPackages}
        subZones={project.subZones.map(({ zoneId, name }) => ({
          zoneId,
          name,
        }))}
      />
    </div>
  );
}
