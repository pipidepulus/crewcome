import { AdminDashboard, type AdminDashboardReport } from "../../components/admin/admin-dashboard";
import { requirePageCompanyRole } from "../../lib/page-auth";
import connectToDatabase from "../../lib/connect-mongodb";
import { AttendanceRecord } from "../../lib/models/attendance-record";
import { Project } from "../../lib/models/project";
import { WorkPackage } from "../../lib/models/work-package";
import { buildProjectCostReport } from "../../services/project-cost-report";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const principal = await requirePageCompanyRole(["admin"]);
  await connectToDatabase();

  const projects = await Project.find({ companyId: principal.companyId })
    .select(
      "_id name code status statusBeforeArchive timeZone isDemoSeed laborRatesUsd",
    )
    .lean();

  if (projects.length === 0) {
    return <AdminDashboard reports={[]} />;
  }

  const projectIds = projects.map(({ _id }) => _id);
  const [workPackages, attendanceRecords] = await Promise.all([
    WorkPackage.find({ projectId: { $in: projectIds } }).lean(),
    AttendanceRecord.find({ projectId: { $in: projectIds } }).lean(),
  ]);
  const workPackagesByProject = new Map<
    string,
    (typeof workPackages)[number][]
  >();
  const attendanceByProject = new Map<
    string,
    (typeof attendanceRecords)[number][]
  >();

  for (const workPackage of workPackages) {
    const projectPackages = workPackagesByProject.get(workPackage.projectId) ?? [];
    projectPackages.push(workPackage);
    workPackagesByProject.set(workPackage.projectId, projectPackages);
  }
  for (const record of attendanceRecords) {
    const projectRecords = attendanceByProject.get(record.projectId) ?? [];
    projectRecords.push(record);
    attendanceByProject.set(record.projectId, projectRecords);
  }

  const now = new Date();
  const reports: AdminDashboardReport[] = projects.map((project) => ({
    ...buildProjectCostReport({
      project: {
        id: project._id,
        name: project.name,
        code: project.code,
        status: project.status,
        timeZone: project.timeZone,
        laborRatesUsd: project.laborRatesUsd,
      },
      workPackages: (workPackagesByProject.get(project._id) ?? []).map(
        ({ primaryWorkerType, targetHours }) => ({
          primaryWorkerType,
          targetLaborHours: targetHours,
        }),
      ),
      attendanceRecords: (attendanceByProject.get(project._id) ?? []).map(
        ({ workDate, approvedHours, shiftLaborAttributions }) => ({
          workDate,
          approvedHours,
          shiftLaborAttributions,
        }),
      ),
      now,
    }),
    isDemoSeed: project.isDemoSeed,
    ...(project.statusBeforeArchive
      ? { statusBeforeArchive: project.statusBeforeArchive }
      : {}),
  }));

  return <AdminDashboard reports={reports} />;
}
