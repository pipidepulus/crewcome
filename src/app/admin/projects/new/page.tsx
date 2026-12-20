import { ProjectSetupForm } from "../../../../components/admin/project-setup-form";
import { requirePageCompanyRole } from "../../../../lib/page-auth";
import connectToDatabase from "../../../../lib/connect-mongodb";
import { UserProfile } from "../../../../lib/models/user-profile";

export const dynamic = "force-dynamic";

export default async function NewAdminProjectPage() {
  const principal = await requirePageCompanyRole(["admin"]);
  await connectToDatabase();

  const profiles = await UserProfile.find({
    companyId: principal.companyId,
    role: { $in: ["supervisor", "worker"] },
    isActive: { $ne: false },
  })
    .select("_id name email role trade workerType")
    .sort({ role: 1, name: 1 })
    .lean();
  const teamProfiles = profiles.flatMap((profile) =>
    (profile.role === "supervisor" || profile.role === "worker") &&
    typeof profile.name === "string" &&
    typeof profile.email === "string" &&
    profile.isActive !== false
      ? [
          {
            id: profile._id.toString(),
            name: profile.name,
            email: profile.email,
            role: profile.role,
            trade: profile.trade,
            workerType: profile.workerType,
          },
        ]
      : [],
  );

  return <ProjectSetupForm teamProfiles={teamProfiles} />;
}
