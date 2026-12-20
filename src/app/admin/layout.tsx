import { AdminShell, type AdminProjectOption } from "../../components/admin/admin-shell";
import { requirePageCompanyRole } from "../../lib/page-auth";
import connectToDatabase from "../../lib/connect-mongodb";
import { Project } from "../../lib/models/project";
import { redirect } from "next/navigation";
import type { SessionIdentity } from "../../components/auth/session-controls";

export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const principal = await requirePageCompanyRole(["admin", "supervisor", "worker"]);
  if (principal.role !== "admin") {
    redirect("/field");
  }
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
  const email = principal.email?.trim() ?? "";
  const profileName = principal.name?.trim();
  const name =
    profileName &&
    profileName !== principal.userId &&
    profileName.toLowerCase() !== "admin"
      ? profileName
      : email || "Admin";
  const identity: SessionIdentity = {
    name,
    email,
    role: "Admin",
  };

  return (
    <AdminShell projects={projects} identity={identity}>
      {children}
    </AdminShell>
  );
}
