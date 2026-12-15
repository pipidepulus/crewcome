import { auth } from "@clerk/nextjs/server";
import { SignIn } from "@clerk/nextjs";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

export default async function SignInPage() {
  const { userId } = await auth();
  if (userId) {
    redirect("/access");
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-lg space-y-6">
        <Link
          className="inline-flex text-sm text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline"
          href="/"
        >
          ← Back to home
        </Link>
        <div className="flex justify-center">
          <Suspense fallback={<p className="text-center">Loading sign-in...</p>}>
            <SignIn
              signUpUrl="/sign-up"
              forceRedirectUrl="/access"
              transferable={false}
            />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
