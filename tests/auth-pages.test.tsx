import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs", () => ({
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
}));

import SignInPage from "../src/app/sign-in/[[...sign-in]]/page";
import SignUpPage from "../src/app/sign-up/[[...sign-up]]/page";

describe("authentication pages", () => {
  it("uses Clerk for sign-in and directs registration to the application", () => {
    const markup = renderToStaticMarkup(<SignInPage />);
    expect(markup).toContain("Clerk sign-in; registration: /sign-up");
    expect(markup).toContain("transferable: false");
    expect(markup).toContain("redirect: /access");
  });

  it("shows the registration form rather than creating an unprovisioned account", () => {
    const markup = renderToStaticMarkup(<SignUpPage />);
    expect(markup).toContain("Create your account");
    expect(markup).toContain("Email address");
    expect(markup).toContain("Create account");
  });
});
