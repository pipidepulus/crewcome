import { notFound } from "next/navigation";
import connectMongo from "../../../../lib/connect-mongodb";
import { Project } from "../../../../lib/models/project";
import { WorkPackage } from "../../../../lib/models/work-package";
import { projectAccessRepository } from "../../../../lib/project-access-repository";
import { requirePageProjectAccess } from "../../../../lib/page-auth";
import { SupervisorJobsiteWorkspace } from "../../../../components/supervisor/supervisor-jobsite-workspace";

export const dynamic = "force-dynamic";

export default async function SupervisorJobsitePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const access = await requirePageProjectAccess(
    id,
    ["supervisor"],
    projectAccessRepository,
  );
  await connectMongo();

  const [project, workPackages] = await Promise.all([
    Project.findOne({
      _id: access.projectId,
      companyId: access.companyId,
    })
      .select(
        "_id name code status timeZone geofence gpsAccuracyThresholdMeters subZones",
      )
      .lean(),
    WorkPackage.find({ projectId: access.projectId })
      .select("_id name unit subZoneId")
      .sort({ name: 1 })
      .lean(),
  ]);

  if (!project) notFound();

  return (
    <SupervisorJobsiteWorkspace
      identity={{
        name: access.name?.trim() || access.email?.trim() || "Supervisor",
        email: access.email ?? "",
        role: "Supervisor",
      }}
      project={{
        id: project._id,
        name: project.name,
        code: project.code,
        status: project.status,
        timeZone: project.timeZone,
        geofence: project.geofence,
        gpsAccuracyThresholdMeters: project.gpsAccuracyThresholdMeters,
        subZones: project.subZones.map(({ zoneId, name, geometry }) => ({
          zoneId,
          name,
          geometry,
        })),
      }}
      workPackages={workPackages.map((workPackage) => ({
        id: workPackage._id.toString(),
        name: workPackage.name,
        unit: workPackage.unit,
        subZoneId: workPackage.subZoneId,
      }))}
    />
  );
}
