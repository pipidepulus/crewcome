import { notFound } from "next/navigation";
import {
  ProjectSetupForm,
  type ProjectSetupStep,
} from "../../../../../components/admin/project-setup-form";
import type { AdminWorkPackage } from "../../../../../components/admin/work-package-manager";
import { projectAccessRepository } from "../../../../../lib/project-access-repository";
import connectMongo from "../../../../../lib/connect-mongodb";
import { Project } from "../../../../../lib/models/project";
import { UserProfile } from "../../../../../lib/models/user-profile";
import { WorkPackage } from "../../../../../lib/models/work-package";
import { requirePageProjectAccess } from "../../../../../lib/page-auth";
import { getWorkPackageLaborPlanIssues } from "../../../../../lib/work-package-capacity";

export const dynamic = "force-dynamic";

export default async function AdminProjectSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ id }, query] = await Promise.all([
    params,
    searchParams ??
      Promise.resolve<
        Record<string, string | string[] | undefined>
      >({}),
  ]);
  const requestedStep: ProjectSetupStep =
    query.step === "packages" ||
    query.step === "schedule" ||
    query.step === "review"
      ? query.step
      : "details";
  const access = await requirePageProjectAccess(
    id,
    ["admin"],
    projectAccessRepository,
  );
  await connectMongo();

  const project = await Project.findOne({
    _id: access.projectId,
    companyId: access.companyId,
  }).lean();
  if (!project) notFound();

  const [profiles, workPackages] = await Promise.all([
    UserProfile.find({
      companyId: access.companyId,
      $or: [
        {
          role: { $in: ["supervisor", "worker"] },
          isActive: { $ne: false },
        },
        {
          _id: {
            $in: [
              project.supervisorId,
              ...(project.assignedWorkerIds ?? []),
            ],
          },
        },
      ],
    })
      .select("_id name email role trade workerType isActive")
      .sort({ role: 1, name: 1 })
      .lean(),
    WorkPackage.find({ projectId: access.projectId }).lean(),
  ]);

  const teamProfiles = profiles.flatMap((profile) =>
    profile.role === "supervisor" || profile.role === "worker"
      ? [
          {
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
            trade: profile.trade,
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
      laborSchedule: workPackage.laborSchedule ?? [],
      activityWindowStart: workPackage.activityWindowStart.toISOString(),
      activityWindowEnd: workPackage.activityWindowEnd.toISOString(),
      updatedAt: workPackage.updatedAt.toISOString(),
    }),
  );
  const scheduleIssues = getWorkPackageLaborPlanIssues({
    workPackages: managerWorkPackages.map((workPackage) => ({
      id: workPackage.id,
      name: workPackage.name,
      targetHours: workPackage.targetHours,
      primaryWorkerType: workPackage.primaryWorkerType,
      laborSchedule: workPackage.laborSchedule ?? [],
    })),
    workers: teamProfiles
      .filter(({ role }) => role === "worker")
      .map(({ id, trade, workerType }) => ({ id, trade, workerType })),
    assignedWorkerIds: project.assignedWorkerIds,
    maxDailyHoursPerWorker: project.maxDailyHoursPerWorker ?? 8,
  });
  const initialStep =
    requestedStep === "review" && scheduleIssues.length > 0
      ? "schedule"
      : requestedStep;

  return (
    <div className="space-y-10">
      <ProjectSetupForm
        teamProfiles={teamProfiles}
        initialProject={{
          id: project._id,
          name: project.name,
          code: project.code,
          address: project.address,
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
          maxDailyHoursPerWorker: project.maxDailyHoursPerWorker ?? 8,
          updatedAt: project.updatedAt.toISOString(),
        }}
        initialStep={initialStep}
        initialWorkPackages={managerWorkPackages}
      />
    </div>
  );
}
