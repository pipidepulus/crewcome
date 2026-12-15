import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: mocks.auth,
}));

vi.mock("next/navigation", () => ({
  redirect: (destination: string) => {
    mocks.redirect(destination);
    throw new Error("NEXT_REDIRECT");
  },
}));

import SignInPage from "../src/app/sign-in/[[...sign-in]]/page";

beforeEach(() => {
  vi.clearAllMocks();
});

it("routes an existing session through role-based access resolution", async () => {
  mocks.auth.mockResolvedValue({ userId: "user_1" });

  await expect(SignInPage()).rejects.toThrow("NEXT_REDIRECT");

  expect(mocks.redirect).toHaveBeenCalledWith("/access");
});
