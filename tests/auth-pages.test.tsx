import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const clerkMocks = vi.hoisted(() => ({
  useUser: vi.fn(),
}));
const clerkServerMocks = vi.hoisted(() => ({
  auth: vi.fn(),
}));
const navigationMocks = vi.hoisted(() => ({
  usePathname: vi.fn(),
}));

vi.mock("@clerk/nextjs", () => ({
  ClerkProvider: ({
    appearance,
    children,
    ui,
  }: {
    appearance?: {
      options?: {
        unsafe_disableDevelopmentModeWarnings?: boolean;
      };
      elements?: {
        footerItem?: {
          display?: string;
        };
      };
    };
    children: ReactNode;
    ui?: string;
  }) => (
    <div
      data-clerk-provider="root"
      data-clerk-ui-pinned={String(ui === "pinned-ui")}
      data-development-mode-warnings-disabled={String(
        appearance?.options?.unsafe_disableDevelopmentModeWarnings === true,
      )}
      data-clerk-branding-hidden={String(
        appearance?.elements?.footerItem?.display === "none",
      )}
    >
      {children}
    </div>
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

vi.mock("@clerk/nextjs/server", () => ({
  auth: clerkServerMocks.auth,
}));

vi.mock("@clerk/ui", () => ({
  ui: "pinned-ui",
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  usePathname: navigationMocks.usePathname,
}));

import SignInPage from "../src/app/sign-in/[[...sign-in]]/page";
import SignInLayout from "../src/app/sign-in/layout";
import SignUpPage from "../src/app/sign-up/[[...sign-up]]/page";
import RootLayout from "../src/app/layout";

describe("authentication pages", () => {
  beforeEach(() => {
    clerkServerMocks.auth.mockResolvedValue({ userId: null });
    navigationMocks.usePathname.mockReturnValue("/admin");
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
    expect(markup).toContain('data-clerk-ui-pinned="true"');
    expect(markup).toContain('data-development-mode-warnings-disabled="true"');
    expect(markup).toContain('data-clerk-branding-hidden="true"');
  });

  it("keeps the manual available outside field and authentication routes", () => {
    const markup = renderToStaticMarkup(
      <RootLayout>
        <main>Current page</main>
      </RootLayout>,
    );

    expect(markup).toContain('href="/manual"');
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain("User manual");
    expect(markup).toContain("opens in a new tab");
    expect(markup).toContain("Current page");

    for (const pathname of [
      "/sign-in",
      "/sign-in/sso-callback",
      "/sign-up",
      "/sign-up/verify-email-address",
      "/field",
      "/supervisor/jobsites/project_1",
    ]) {
      navigationMocks.usePathname.mockReturnValue(pathname);
      const restrictedMarkup = renderToStaticMarkup(
        <RootLayout>
          <main>Current page</main>
        </RootLayout>,
      );
      expect(restrictedMarkup).not.toContain('href="/manual"');
      expect(restrictedMarkup).not.toContain("User manual");
    }
  });

  it("pins and hides Clerk branding in the sign-in layout provider", () => {
    const markup = renderToStaticMarkup(
      <SignInLayout>
        <span>Sign-in route</span>
      </SignInLayout>,
    );

    expect(markup).toContain('data-clerk-ui-pinned="true"');
    expect(markup).toContain('data-development-mode-warnings-disabled="true"');
    expect(markup).toContain('data-clerk-branding-hidden="true"');
  });

  it("uses Clerk for sign-in and directs registration to the application", async () => {
    const markup = renderToStaticMarkup(await SignInPage());
    expect(markup).toContain("Clerk sign-in; registration: /sign-up");
    expect(markup).toContain("transferable: false");
    expect(markup).toContain("redirect: /access");
    expect(markup).not.toContain('href="/"');
    expect(markup).not.toContain("← Back to home");
    expect(markup).toContain("max-w-lg");
  });

  it("uses Clerk sign-up for new accounts and returns users to registration completion", () => {
    const markup = renderToStaticMarkup(<SignUpPage />);
    expect(markup).toContain("Clerk sign-up; sign-in: /sign-in; redirect: /sign-up");
    expect(markup).toContain(
      "Create your account and verify your primary email.",
    );
    expect(markup).not.toContain("Create a Clerk account");
    expect(markup).not.toContain('href="/"');
    expect(markup).not.toContain("← Back to home");
    expect(markup).toContain("max-w-lg");
    expect(markup).not.toContain("rounded-xl border border-input");
  });

  it("shows admin registration completion to a signed-in Clerk user", () => {
    clerkMocks.useUser.mockReturnValue({
      isLoaded: true,
      isSignedIn: true,
      user: { id: "user_1" },
    });

    const markup = renderToStaticMarkup(<SignUpPage />);
    expect(markup).toContain("Complete registration");
    expect(markup).toContain(
      "Your primary email must be verified to finish registration.",
    );
    expect(markup).not.toContain("Clerk + MongoDB credentials");
    expect(markup).not.toContain('href="/"');
    expect(markup).not.toContain("← Back to home");
  });

  it("does not offer a home link while the account is loading", () => {
    clerkMocks.useUser.mockReturnValue({
      isLoaded: false,
      isSignedIn: false,
      user: null,
    });

    const markup = renderToStaticMarkup(<SignUpPage />);
    expect(markup).toContain("Loading account...");
    expect(markup).not.toContain('href="/"');
  });

  it("does not use a structural CSS selector for Clerk branding", () => {
    const globalCss = readFileSync(
      resolve(process.cwd(), "src/app/globals.css"),
      "utf8",
    );

    expect(globalCss).not.toContain(".cl-footer a[href*=\"clerk.com\"]");
  });
});
