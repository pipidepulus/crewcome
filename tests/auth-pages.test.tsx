import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const clerkMocks = vi.hoisted(() => ({
  useUser: vi.fn(),
}));

vi.mock("@clerk/nextjs", () => ({
  ClerkProvider: ({ children }: { children: ReactNode }) => (
    <div data-clerk-provider="root">{children}</div>
  ),
  SignIn: ({ signUpUrl, transferable = true, forceRedirectUrl }: {
    signUpUrl: string;
    transferable?: boolean;
    forceRedirectUrl: string;
  }) => (
    <div>
      Clerk sign-in; registration: {signUpUrl}; transferable: {String(transferable)};
      redirect: {forceRedirectUrl}
    </div>
  ),
  SignUp: ({ signInUrl, forceRedirectUrl }: {
    signInUrl: string;
    forceRedirectUrl: string;
  }) => (
    <div>
      Clerk sign-up; sign-in: {signInUrl}; redirect: {forceRedirectUrl}
    </div>
  ),
  useUser: clerkMocks.useUser,
}));

import SignInPage from "../src/app/sign-in/[[...sign-in]]/page";
import SignUpPage from "../src/app/sign-up/[[...sign-up]]/page";
import RootLayout from "../src/app/layout";

describe("authentication pages", () => {
  beforeEach(() => {
    clerkMocks.useUser.mockReturnValue({
      isLoaded: true,
      isSignedIn: false,
      user: null,
    });
  });

  it("provides Clerk context from the root layout", () => {
    const markup = renderToStaticMarkup(
      <RootLayout>
        <span>Authentication route</span>
      </RootLayout>,
    );

    expect(markup).toContain(
      '<div data-clerk-provider="root"><span>Authentication route</span></div>',
    );
  });

  it("uses Clerk for sign-in and directs registration to the application", () => {
    const markup = renderToStaticMarkup(<SignInPage />);
    expect(markup).toContain("Clerk sign-in; registration: /sign-up");
    expect(markup).toContain("transferable: false");
    expect(markup).toContain("redirect: /access");
  });

  it("uses Clerk sign-up for new accounts and returns users to registration completion", () => {
    const markup = renderToStaticMarkup(<SignUpPage />);
    expect(markup).toContain("Clerk sign-up; sign-in: /sign-in; redirect: /sign-up");
  });

  it("shows admin registration completion to a signed-in Clerk user", () => {
    clerkMocks.useUser.mockReturnValue({
      isLoaded: true,
      isSignedIn: true,
      user: { id: "user_1" },
    });

    const markup = renderToStaticMarkup(<SignUpPage />);
    expect(markup).toContain("Complete registration");
    expect(markup).toContain("verified primary email");
  });
});
