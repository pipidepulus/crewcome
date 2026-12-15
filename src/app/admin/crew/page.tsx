import { CrewManager } from "../../../components/admin/crew-manager";
import { requireCompanyRole } from "../../../lib/auth";
import connectMongo from "../../../lib/connect-mongodb";
import { UserProfile } from "../../../lib/models/user-profile";

export const dynamic = "force-dynamic";

export default async function AdminCrewPage() {
  const principal = await requireCompanyRole(["admin"]);
  await connectMongo();

  const profiles = await UserProfile.find({
    companyId: principal.companyId,
  })
    .select("_id name email role isActive clerkUserId trade workerType")
    .sort({ role: 1, name: 1 })
    .lean();
  const initialMembers = profiles.flatMap((profile) => {
    if (
      typeof profile.name !== "string" ||
      typeof profile.email !== "string" ||
      (profile.role !== "admin" &&
        profile.role !== "supervisor" &&
        profile.role !== "worker")
    ) {
      return [];
    }

    const trade = profile.trade ?? profile.workerType;
    return [
      {
        id: profile._id.toString(),
        name: profile.name,
        email: profile.email,
        role: profile.role,
        isActive: profile.isActive !== false,
        hasPwaLogin:
          typeof profile.clerkUserId === "string" &&
          profile.clerkUserId.length > 0,
        ...(trade ? { trade, workerType: trade } : {}),
      },
    ];
  });

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
          Workspace
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">Crew</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Register supervisors and workers by email so they can sign in to the field PWA.
        </p>
      </header>
      <CrewManager initialMembers={initialMembers} />
    </div>
  );
}
