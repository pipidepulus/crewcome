import { AdminShell, type AdminProjectOption } from "../../components/admin/admin-shell";
import { requireCompanyRole } from "../../lib/auth";
import connectToDatabase from "../../lib/connect-mongodb";
import { Project } from "../../lib/models/project";

export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const principal = await requireCompanyRole(["admin"]);
  await connectToDatabase();

  const projectDocuments = await Project.find({
    companyId: principal.companyId,
  })
    .select("_id name code status")
    .sort({ updatedAt: -1 })
    .lean();
  const projects: AdminProjectOption[] = projectDocuments.map((project) => ({
    id: project._id,
    name: project.name,
    code: project.code,
    status: project.status,
  }));

  return <AdminShell projects={projects}>{children}</AdminShell>;
}
