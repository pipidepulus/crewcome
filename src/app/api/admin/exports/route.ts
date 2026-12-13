import { requireCompanyRole } from "@/lib/auth";
import connectToDatabase from "@/lib/connect-mongodb";
import { AttendanceRecord } from "@/lib/models/attendance-record";
import { Project } from "@/lib/models/project";
import { ReportExportLog } from "@/lib/models/report-export-log";
import { WorkPackage } from "@/lib/models/work-package";
import { priceResearchApiError } from "@/lib/price-research-api";
import {
  buildReportExportTable,
  isValidReportDate,
  REPORT_EXPORT_TYPES,
  serializeReportExportCsv,
  serializeReportExportJson,
} from "@/services/report-export";
import { NextResponse } from "next/server";
import { z } from "zod";

const reportExportQuerySchema = z
  .object({
    reportType: z.enum(REPORT_EXPORT_TYPES),
    startDate: z.string().refine(isValidReportDate, {
      message: "Start date must be a valid YYYY-MM-DD date.",
    }),
    endDate: z.string().refine(isValidReportDate, {
      message: "End date must be a valid YYYY-MM-DD date.",
    }),
    format: z.enum(["preview", "csv", "json"]).default("preview"),
  })
  .superRefine(({ startDate, endDate }, context) => {
    if (startDate > endDate) {
      context.addIssue({
        code: "custom",
        message: "Start date must be on or before end date.",
        path: ["endDate"],
      });
    }
  });

export async function GET(request: Request): Promise<Response> {
  try {
    const principal = await requireCompanyRole(["admin"]);
    const url = new URL(request.url);
    const singleValueParameters = [
      "reportType",
      "startDate",
      "endDate",
      "format",
    ];
    if (
      singleValueParameters.some(
        (parameter) => url.searchParams.getAll(parameter).length > 1,
      )
    ) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const query = reportExportQuerySchema.parse({
      reportType: url.searchParams.get("reportType"),
      startDate: url.searchParams.get("startDate"),
      endDate: url.searchParams.get("endDate"),
      format: url.searchParams.get("format") ?? undefined,
    });
    const selectedProjectIds = [
      ...new Set(url.searchParams.getAll("projectId")),
    ];
    if (selectedProjectIds.some((projectId) => projectId.trim().length === 0)) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    await connectToDatabase();
    const projectFilter: {
      companyId: string;
      _id?: { $in: string[] };
    } = { companyId: principal.companyId };
    if (selectedProjectIds.length > 0) {
      projectFilter._id = { $in: selectedProjectIds };
    }

    const projectDocuments = await Project.find(projectFilter)
      .select("_id name code")
      .lean();
    if (
      selectedProjectIds.length > 0 &&
      projectDocuments.length !== selectedProjectIds.length
    ) {
      return NextResponse.json(
        { error: "One or more selected projects are unavailable." },
        { status: 400 },
      );
    }

    const projects = projectDocuments.map((project) => ({
      id: String(project._id),
      name: project.name,
      code: project.code,
    }));
    const projectIds = projects.map(({ id }) => id);
    const [workPackageDocuments, attendanceDocuments] = await Promise.all([
      WorkPackage.find({ projectId: { $in: projectIds } })
        .select(
          "projectId name unit plannedQuantity targetHours activityWindowStart activityWindowEnd",
        )
        .lean(),
      AttendanceRecord.find({
        projectId: { $in: projectIds },
        workDate: { $gte: query.startDate, $lte: query.endDate },
      })
        .select(
          "projectId workerId workDate approvedHours allocatedPackageHours unallocatedHours gpsFlags.lowAccuracy gpsFlags.outsidePerimeter shiftLaborAttributions laborCostConsolidation.status laborCostConsolidation.current",
        )
        .lean(),
    ]);

    const table = buildReportExportTable({
      reportType: query.reportType,
      dateRange: {
        startDate: query.startDate,
        endDate: query.endDate,
      },
      projects,
      workPackages: workPackageDocuments.map((workPackage) => ({
        id: String(workPackage._id),
        projectId: workPackage.projectId,
        name: workPackage.name,
        unit: workPackage.unit,
        plannedQuantity: workPackage.plannedQuantity,
        targetHours: workPackage.targetHours,
        activityWindowStart: workPackage.activityWindowStart,
        activityWindowEnd: workPackage.activityWindowEnd,
      })),
      attendanceRecords: attendanceDocuments.map((record) => ({
        projectId: record.projectId,
        workerId: record.workerId,
        workDate: record.workDate,
        approvedHours: record.approvedHours,
        allocatedPackageHours: record.allocatedPackageHours,
        unallocatedHours: record.unallocatedHours,
        gpsFlags: record.gpsFlags,
        shiftLaborAttributions: record.shiftLaborAttributions,
        laborCostConsolidation: record.laborCostConsolidation,
      })),
    });

    if (query.format === "preview") {
      return NextResponse.json(table, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    const content =
      query.format === "csv"
        ? serializeReportExportCsv(table)
        : serializeReportExportJson(table);
    await ReportExportLog.create({
      companyId: principal.companyId,
      exportedByAdminId: principal.userId,
      projectIds,
      reportType: query.reportType,
      format: query.format,
      dateRange: {
        startDate: query.startDate,
        endDate: query.endDate,
      },
    });

    const filename = `${query.reportType}-${query.startDate}-to-${query.endDate}.${query.format}`;
    return new Response(content, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Type":
          query.format === "csv"
            ? "text/csv; charset=utf-8"
            : "application/json; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (cause) {
    return priceResearchApiError(cause, "Unable to prepare the report export.");
  }
}
