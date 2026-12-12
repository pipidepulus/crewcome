import { expect, test } from "vitest";
import {
  registerUser,
  type CompanyRole,
  type RegisterUserInput,
} from "../src/lib/registration-service";

function makeServices({
  userExists = true,
  primaryEmailVerified = true,
  createUserProfileSucceeds = true,
  saveReceiptSucceeds = true,
}: {
  userExists?: boolean;
  primaryEmailVerified?: boolean;
  createUserProfileSucceeds?: boolean;
  saveReceiptSucceeds?: boolean;
} = {}) {
  return {
    getUser: async (userId: string) => {
      if (!userExists) {
        throw new Error("User does not exist in Clerk");
      }
      return {
        id: userId,
        emailAddresses: [
          {
            id: "email-1",
            emailAddress: "user@example.com",
            verification: {
              status: primaryEmailVerified ? "verified" : "unverified",
            },
          },
        ],
      };
    },
    createUserProfile: async () => {
      if (!createUserProfileSucceeds) {
        throw new Error("User profile creation failed");
      }
      return {
        id: "profile-1",
        clerkUserId: "user-1",
        role: "admin",
        companyId: "company-1",
      } as { id: string; clerkUserId: string; role: CompanyRole; companyId: string };
    },
    saveReceipt: async () => {
      if (!saveReceiptSucceeds) {
        throw new Error("Receipt save failed");
      }
    },
  };
}

test("rejects registration when primary email is not verified", async () => {
  const input: RegisterUserInput = {
    userId: "user-1",
    email: "user@example.com",
    role: "admin",
    companyId: "company-1",
  };
  const services = makeServices({ primaryEmailVerified: false });
  const result = await registerUser(input, services);
  expect(result.success).toBe(false);
  expect(result.reason).toMatch(/Primary email must be verified/);
});

test("rejects registration when user does not exist", async () => {
  const input: RegisterUserInput = {
    userId: "user-1",
    email: "user@example.com",
    role: "admin",
    companyId: "company-1",
  };
  const services = makeServices({ userExists: false });
  const result = await registerUser(input, services);
  expect(result.success).toBe(false);
  expect(result.reason).toMatch(/User does not exist/);
});

test("successfully registers user with verified primary email", async () => {
  const input: RegisterUserInput = {
    userId: "user-1",
    email: "user@example.com",
    role: "admin",
    companyId: "company-1",
  };
  const receipts: Array<unknown> = [];
  const services = {
    ...makeServices(),
    saveReceipt: async (receipt: unknown) => {
      receipts.push(receipt);
    },
  };
  const result = await registerUser(input, services);
  expect(result.success).toBe(true);
  expect(result.profileId).toBe("profile-1");
  expect(receipts).toHaveLength(1);
});
