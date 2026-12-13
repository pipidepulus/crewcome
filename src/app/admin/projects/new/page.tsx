import { ProjectSetupForm } from "../../../../components/admin/project-setup-form";
import { requireCompanyRole } from "../../../../lib/auth";
import connectToDatabase from "../../../../lib/connect-mongodb";
import { UserProfile } from "../../../../lib/models/user-profile";

export const dynamic = "force-dynamic";

export default async function NewAdminProjectPage() {
  const principal = await requireCompanyRole(["admin"]);
  await connectToDatabase();

  const profiles = await UserProfile.find({
    companyId: principal.companyId,
    role: { $in: ["supervisor", "worker"] },
  })
    .select("_id clerkUserId role workerType")
    .sort({ role: 1, clerkUserId: 1 })
    .lean();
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

  return <ProjectSetupForm teamProfiles={teamProfiles} />;
}
