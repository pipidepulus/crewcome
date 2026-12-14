import { auth, clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/connect-mongodb";
import { Company } from "@/lib/models/company";
import { UserProfile } from "@/lib/models/user-profile";
import { registrationRepository } from "@/lib/registration-repository";
import { provisionRegistration } from "@/services/registration-provisioning";

const DEMO_COMPANY_NAME = "crewcome demo company";

async function ensureDemoCompany(): Promise<string> {
  await connectToDatabase();
  let company = await Company.findOne({ name: DEMO_COMPANY_NAME }).lean();
  if (!company) {
    const created = await Company.create({ name: DEMO_COMPANY_NAME, isActive: true });
    company = created.toObject();
  }
  return company._id.toString();
}

function buildClerkServices(clerkUserId: string) {
  return {
    getUser: async () => {
      const client = await clerkClient();
      const user = await client.users.getUser(clerkUserId);
      return {
        id: user.id,
        banned: user.banned,
        locked: user.locked,
        deprovisioned: user.deprovisioned,
        primaryEmailAddressId: user.primaryEmailAddressId ?? null,
        emailAddresses: user.emailAddresses.map((ea: { id: string; verification: { status: string } | null }) => ({
          id: ea.id,
          verification: ea.verification ? { status: ea.verification.status } : null,
        })),
      };
    },
    ensureEligible: (userId: string) => registrationRepository.ensureEligible(userId),
    claim: (userId: string) => registrationRepository.claim(userId),
    createUserProfile: async (_clerkUserId: string, role: string, companyId: string) => {
      await connectToDatabase();
      const existing = await UserProfile.findOne({ clerkUserId }).lean();
      if (existing) {
        return { id: existing._id.toString() };
      }
      const profile = await UserProfile.create({
        clerkUserId,
        role: role as "admin" | "supervisor" | "worker",
        companyId,
      });
      return { id: profile._id.toString() };
    },
    complete: (userId: string, profileId: string) =>
      registrationRepository.complete(userId, profileId),
    receiptAllows: (userId: string, profileId: string) =>
      registrationRepository.allows(userId, profileId),
    getReceiptState: (userId: string) => registrationRepository.getReceiptState(userId),
    removeUserProfile: async (clerkUserId: string) => {
      await connectToDatabase();
      await UserProfile.deleteOne({ clerkUserId });
    },
  };
}

export async function POST(request: Request) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    // Idempotency: if a profile already exists for this Clerk user, registration is complete.
    await connectToDatabase();
    const existing = await UserProfile.findOne({ clerkUserId: userId }).lean();
    if (existing) {
      return NextResponse.json(
        { message: "Already registered", profileId: existing._id.toString() },
        { status: 200 },
      );
    }

    const companyId = await ensureDemoCompany();
    const services = buildClerkServices(userId);
    await provisionRegistration(userId, companyId, services);

    const profile = await UserProfile.findOne({ clerkUserId: userId }).lean();
    if (!profile) {
      return NextResponse.json(
        { error: "Registration completed but profile not found" },
        { status: 500 },
      );
    }

    return NextResponse.json(
      {
        message: "Registered as admin",
        profileId: profile._id.toString(),
        companyId,
      },
      { status: 201 },
    );
  } catch (cause) {
    const message =
      cause instanceof Error ? cause.message : "Registration failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
