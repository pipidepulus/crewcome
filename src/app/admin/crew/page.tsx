import { CrewManager } from "../../../components/admin/crew-manager";
import { requirePageCompanyRole } from "../../../lib/page-auth";
import connectMongo from "../../../lib/connect-mongodb";
import { serializeCrewProfile } from "../../../lib/crew-profile";
import { UserProfile } from "../../../lib/models/user-profile";

export const dynamic = "force-dynamic";

export default async function AdminCrewPage() {
  const principal = await requirePageCompanyRole(["admin"]);
  await connectMongo();

  const profiles = await UserProfile.find({
    companyId: principal.companyId,
  })
    .select("_id name email role isActive clerkUserId trade workerType")
    .sort({ role: 1, name: 1 })
    .lean();
  const initialMembers = profiles.flatMap((profile) =>
    profile.role === "admin" ||
    profile.role === "supervisor" ||
    profile.role === "worker"
      ? [serializeCrewProfile(profile)]
      : [],
  );

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
          Workspace
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">Crew</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Register supervisors and workers by email. They will receive an invitation to set up access to the field PWA.
        </p>
      </header>
      <CrewManager initialMembers={initialMembers} />
    </div>
  );
}
