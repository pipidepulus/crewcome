import { redirect } from "next/navigation";
import connectMongo from "../../lib/connect-mongodb";
import { AuthorizationError } from "../../lib/auth";
import { requirePageCompanyRole } from "../../lib/page-auth";
import { Project } from "../../lib/models/project";
import { UserProfile } from "../../lib/models/user-profile";
import { requireProjectProfileId } from "../../lib/production-report-api";
import { SupervisorProjectList } from "../../components/supervisor/supervisor-project-list";
import type { SessionIdentity } from "../../components/auth/session-controls";

export const dynamic = "force-dynamic";

export default async function SupervisorPage() {
  const principal = await requirePageCompanyRole(["supervisor"]);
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

  if (projects.length === 1) {
    redirect(`/supervisor/jobsites/${encodeURIComponent(projects[0]._id)}`);
  }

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
