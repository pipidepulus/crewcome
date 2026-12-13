import { projectAccessRepository } from "@/lib/project-access-repository";
import { requireProjectAccess } from "@/lib/project-auth";
import connectToDatabase from "@/lib/connect-mongodb";
import { AttendanceRecord } from "@/lib/models/attendance-record";
import { Project } from "@/lib/models/project";
import { WorkPackage } from "@/lib/models/work-package";
import { priceResearchApiError } from "@/lib/price-research-api";
import {
  buildProjectCostReport,
} from "@/services/project-cost-report";
import { NextResponse } from "next/server";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const { id: projectId } = await context.params;
    const access = await requireProjectAccess(
      projectId,
      ["admin"],
      projectAccessRepository,
    );
    await connectToDatabase();

    const project = await Project.findOne({
      _id: access.projectId,
      companyId: access.companyId,
    }).lean();
    if (!project) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    const [workPackages, attendanceRecords] = await Promise.all([
      WorkPackage.find({ projectId: access.projectId }).lean(),
      AttendanceRecord.find({ projectId: access.projectId }).lean(),
    ]);

    const report = buildProjectCostReport({
      project: {
        id: project._id,
        name: project.name,
        code: project.code,
        status: project.status,
        timeZone: project.timeZone,
        laborRatesUsd: project.laborRatesUsd,
      },
      workPackages: workPackages.map((workPackage) => ({
        primaryWorkerType: workPackage.primaryWorkerType,
        targetLaborHours: workPackage.targetHours,
      })),
      attendanceRecords: attendanceRecords.map((record) => ({
        workDate: record.workDate,
        approvedHours: record.approvedHours,
        shiftLaborAttributions: record.shiftLaborAttributions,
      })),
    });

    return NextResponse.json(report);
  } catch (cause) {
    return priceResearchApiError(cause, "Unable to load the project cost report.");
  }
}
