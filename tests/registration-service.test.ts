import { expect, test } from "vitest";
import {
  registerUser,
  type RegisterUserInput,
} from "../src/lib/registration-service";

function makeServices({
  userExists = true,
  primaryEmailVerified = true,
  createMembershipSucceeds = true,
  saveReceiptSucceeds = true,
}: {
  userExists?: boolean;
  primaryEmailVerified?: boolean;
  createMembershipSucceeds?: boolean;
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
    organizationExists: async () => true,
    createMembership: async () => {
      if (!createMembershipSucceeds) {
        throw new Error("Clerk membership creation failed");
      }
      return { id: "membership-1", role: "org:admin" };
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
  expect(result.membershipId).toBe("membership-1");
  expect(receipts).toHaveLength(1);
});
