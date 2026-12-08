import { SignIn } from "@clerk/nextjs";
import { Suspense } from "react";

export default function SignInPage() {
  return (
    <main>
      <Suspense fallback={<p>Loading sign-in...</p>}>
        <SignIn
          signUpUrl="/sign-up"
          forceRedirectUrl="/access"
          transferable={false}
        />
      </Suspense>
    </main>
  );
}
