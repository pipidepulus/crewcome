import { createHash } from "node:crypto";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/connect-mongodb";
import { Company } from "@/lib/models/company";
import { UserProfile } from "@/lib/models/user-profile";
import { registrationRepository } from "@/lib/registration-repository";
import {
  provisionRegistration,
  RegistrationDeniedError,
  type PreRegisteredProfile,
} from "@/services/registration-provisioning";

const DEMO_COMPANY_NAME = "crewcome demo company";
const ADMIN_REGISTRATION_CLOSED_MESSAGE =
  "The company already has an administrator or setup is in progress. Ask an administrator to register your email first.";
const DEMO_COMPANY_ID = createHash("sha256")
  .update(`crewcome:${DEMO_COMPANY_NAME}`)
  .digest("hex")
  .slice(0, 24);

async function ensureDemoCompany(): Promise<string> {
  await connectToDatabase();
  const existing = await Company.findOne({ name: DEMO_COMPANY_NAME }).lean();
  if (existing) {
    return existing._id.toString();
  }

  const company = await Company.findOneAndUpdate(
    { _id: DEMO_COMPANY_ID },
    {
      $setOnInsert: {
        name: DEMO_COMPANY_NAME,
        isActive: true,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
  if (!company) {
    throw new Error("The demo company could not be created or loaded.");
  }
  if (company.name !== DEMO_COMPANY_NAME) {
    throw new Error("The demo company bootstrap identifier is already in use.");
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
        firstName: user.firstName ?? null,
        lastName: user.lastName ?? null,
        emailAddresses: user.emailAddresses.map((ea: {
          id: string;
          emailAddress: string;
          verification: { status: string } | null;
        }) => ({
          id: ea.id,
          emailAddress: ea.emailAddress,
          verification: ea.verification ? { status: ea.verification.status } : null,
        })),
      };
    },
    findPreRegisteredProfile: async (companyId: string, normalizedEmail: string) => {
      await connectToDatabase();
      const profile = await UserProfile.findOne({
        companyId,
        email: normalizedEmail,
        role: { $in: ["supervisor", "worker"] },
      })
        .select("_id companyId email clerkUserId role isActive trade workerType")
        .lean();
      if (
        !profile ||
        !profile.email ||
        (profile.role !== "supervisor" && profile.role !== "worker")
      ) {
        return null;
      }
      return {
        id: profile._id.toString(),
        companyId: profile.companyId,
        email: profile.email,
        clerkUserId: profile.clerkUserId ?? null,
        role: profile.role,
        isActive: profile.isActive !== false,
        trade: profile.trade ?? profile.workerType,
        workerType: profile.workerType,
      };
    },
    ensureEligible: (userId: string) => registrationRepository.ensureEligible(userId),
    claim: (userId: string) => registrationRepository.claim(userId),
    retryAttempted: (userId: string) => registrationRepository.retryAttempted(userId),
    createUserProfile: async (
      registeredClerkUserId: string,
      role: "admin" | "supervisor" | "worker",
      companyId: string,
      identity: { email: string; name: string },
    ) => {
      await connectToDatabase();
      const existing = await UserProfile.findOne({
        clerkUserId: registeredClerkUserId,
      }).lean();
      if (existing) {
        return { id: existing._id.toString() };
      }
      if (role === "admin") {
        const existingAdmin = await UserProfile.exists({
          companyId,
          role: "admin",
        });
        if (existingAdmin) {
          throw new RegistrationDeniedError(ADMIN_REGISTRATION_CLOSED_MESSAGE);
        }

        const reservation = await Company.updateOne(
          {
            _id: companyId,
            $or: [
              { adminBootstrapClerkUserId: { $exists: false } },
              { adminBootstrapClerkUserId: null },
              { adminBootstrapClerkUserId: registeredClerkUserId },
            ],
          },
          { $set: { adminBootstrapClerkUserId: registeredClerkUserId } },
        );
        if (reservation.matchedCount !== 1) {
          throw new RegistrationDeniedError(ADMIN_REGISTRATION_CLOSED_MESSAGE);
        }
      }

      const profile = await UserProfile.create({
        clerkUserId: registeredClerkUserId,
        role,
        companyId,
        ...identity,
        isActive: true,
      });
      return { id: profile._id.toString() };
    },
    linkPreRegisteredProfile: async (
      profile: PreRegisteredProfile,
      registeredClerkUserId: string,
    ) => {
      await connectToDatabase();
      if (profile.clerkUserId === registeredClerkUserId) {
        return { id: profile.id };
      }

      const result = await UserProfile.updateOne(
        {
          _id: profile.id,
          companyId: profile.companyId,
          email: profile.email,
          role: profile.role,
          isActive: { $ne: false },
          clerkUserId: { $in: [null] },
        },
        { $set: { clerkUserId: registeredClerkUserId } },
      );
      if (result.matchedCount === 1) {
        return { id: profile.id };
      }

      const linkedProfile = await UserProfile.findOne({ _id: profile.id })
        .select("_id clerkUserId isActive")
        .lean();
      if (linkedProfile?.clerkUserId === registeredClerkUserId) {
        return { id: profile.id };
      }
      if (linkedProfile?.isActive === false) {
        throw new RegistrationDeniedError(
          "This crew profile is inactive. Contact an administrator.",
        );
      }
      throw new RegistrationDeniedError(
        "This crew profile is already linked to another account.",
      );
    },
    complete: (userId: string, profileId: string) =>
      registrationRepository.complete(userId, profileId),
    receiptAllows: (userId: string, profileId: string) =>
      registrationRepository.allows(userId, profileId),
    getReceiptState: (userId: string) => registrationRepository.getReceiptState(userId),
    removeUserProfile: async (registeredClerkUserId: string) => {
      await connectToDatabase();
      const profile = await UserProfile.findOne({
        clerkUserId: registeredClerkUserId,
      })
        .select("_id companyId role")
        .lean();
      if (!profile) {
        await Company.updateOne(
          { adminBootstrapClerkUserId: registeredClerkUserId },
          { $unset: { adminBootstrapClerkUserId: "" } },
        );
        return;
      }

      if (profile.role === "admin") {
        await UserProfile.deleteOne({
          _id: profile._id,
          clerkUserId: registeredClerkUserId,
        });
        const remainingAdmin = await UserProfile.exists({
          companyId: profile.companyId,
          role: "admin",
        });
        if (!remainingAdmin) {
          await Company.updateOne(
            {
              _id: profile.companyId,
              adminBootstrapClerkUserId: registeredClerkUserId,
            },
            { $unset: { adminBootstrapClerkUserId: "" } },
          );
        }
        return;
      }

      await UserProfile.updateOne(
        { _id: profile._id, clerkUserId: registeredClerkUserId },
        { $unset: { clerkUserId: "" } },
      );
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
      if (existing.isActive === false) {
        throw new RegistrationDeniedError(
          "This profile is inactive. Contact an administrator.",
        );
      }
      const redirectTo = existing.role === "admin" ? "/admin" : "/field";
      return NextResponse.json(
        {
          message: "Already registered",
          profileId: existing._id.toString(),
          companyId: existing.companyId,
          role: existing.role,
          redirectTo,
        },
        { status: 200 },
      );
    }

    const companyId = await ensureDemoCompany();
    const services = buildClerkServices(userId);
    await provisionRegistration(userId, companyId, services);

    const profile = await UserProfile.findOne({ clerkUserId: userId }).lean();
    if (!profile) {
      console.error("Registration completed without a profile");
      return NextResponse.json(
        { error: "Registration failed" },
        { status: 500 },
      );
    }
    if (profile.isActive === false) {
      throw new RegistrationDeniedError(
        "This profile is inactive. Contact an administrator.",
      );
    }

    const redirectTo = profile.role === "admin" ? "/admin" : "/field";

    return NextResponse.json(
      {
        message: `Registered as ${profile.role}`,
        profileId: profile._id.toString(),
        companyId: profile.companyId,
        role: profile.role,
        redirectTo,
      },
      { status: 201 },
    );
  } catch (cause) {
    if (cause instanceof RegistrationDeniedError) {
      return NextResponse.json({ error: cause.message }, { status: 403 });
    }
    console.error("Registration failed", {
      type: cause instanceof Error ? cause.name : typeof cause,
    });
    return NextResponse.json({ error: "Registration failed" }, { status: 500 });
  }
}
