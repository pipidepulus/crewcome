import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs", () => ({
  SignIn: ({ signUpUrl, transferable = true }: { signUpUrl: string; transferable?: boolean }) => (
    <div>Clerk sign-in; registration: {signUpUrl}; transferable: {String(transferable)}</div>
  ),
}));

import SignInPage from "../src/app/sign-in/[[...sign-in]]/page";
import SignUpPage from "../src/app/sign-up/[[...sign-up]]/page";

describe("authentication pages", () => {
  it("uses Clerk for sign-in and directs registration to the application", () => {
    const markup = renderToStaticMarkup(<SignInPage />);
    expect(markup).toContain("Clerk sign-in; registration: /sign-up");
    expect(markup).toContain("transferable: false");
  });

  it("shows that registration is unavailable rather than creating an unprovisioned account", () => {
    expect(renderToStaticMarkup(<SignUpPage />)).toContain(
      "Registration is not available yet",
    );
  });
});
