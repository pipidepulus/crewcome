"use client";

import { SignUp, useUser } from "@clerk/nextjs";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";

function RegistrationCompletion() {
  const [status, setStatus] = useState<"idle" | "submitting" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const [destination, setDestination] = useState<"/admin" | "/field" | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;

    async function completeRegistration() {
      setStatus("submitting");
      setMessage("");

      try {
        const response = await fetch("/api/register", { method: "POST" });
        const data: {
          error?: string;
          message?: string;
          redirectTo?: string;
        } = await response.json();
        if (!active) return;

        if (!response.ok) {
          setStatus("error");
          setMessage(data.error || "Registration failed");
          return;
        }

        if (data.redirectTo !== "/admin" && data.redirectTo !== "/field") {
          setStatus("error");
          setMessage("Registration completed without a valid workspace destination.");
          return;
        }

        setStatus("done");
        setMessage(data.message || "Account created");
        setDestination(data.redirectTo);
        window.location.replace(data.redirectTo);
      } catch (cause) {
        if (!active) return;
        setStatus("error");
        setMessage(cause instanceof Error ? cause.message : "Registration failed");
      }
    }

    void completeRegistration();
    return () => {
      active = false;
    };
  }, [attempt]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Complete registration</CardTitle>
        <CardDescription>
          Your verified email will link a crew profile or set up the company
          administrator account.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            If an administrator already exists, they must register your email
            before you can access the company.
          </p>

          {status === "submitting" && (
            <p className="text-sm text-slate-600">
              Verifying your account and opening the right workspace…
            </p>
          )}

          {status === "error" && (
            <div className="space-y-2">
              <p className="text-sm text-destructive">{message}</p>
              <Button
                type="button"
                onClick={() => setAttempt((currentAttempt) => currentAttempt + 1)}
              >
                Try again
              </Button>
            </div>
          )}

          {status === "done" && (
            <div className="space-y-2">
              <p className="text-sm text-success">{message}</p>
              {destination && (
                <Link className="text-sm underline" href={destination}>
                  Open workspace
                </Link>
              )}
            </div>
          )}
        </div>
      </CardContent>
      <CardFooter>
        <p className="text-xs text-slate-500 mt-2">
          Requires a verified primary email and configured Clerk + MongoDB credentials.
        </p>
      </CardFooter>
    </Card>
  );
}

function SignUpContent() {
  const { isLoaded, isSignedIn } = useUser();

  if (!isLoaded) {
    return <p className="text-center">Loading account...</p>;
  }

  if (isSignedIn) {
    return <RegistrationCompletion />;
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2 text-center">
        <h1 className="text-2xl font-semibold text-slate-900">
          Create your account
        </h1>
        <p className="text-sm text-slate-600">
          Create a Clerk account and verify your primary email. Crew members
          must use the email registered by the company administrator.
        </p>
      </div>
      <div className="flex justify-center">
        <SignUp signInUrl="/sign-in" forceRedirectUrl="/sign-up" />
      </div>
    </div>
  );
}

export default function SignUpPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-lg space-y-6">
        <Link
          className="inline-flex text-sm text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline"
          href="/"
        >
          ← Back to home
        </Link>
        <Suspense fallback={<p className="text-center">Loading account...</p>}>
          <SignUpContent />
        </Suspense>
      </div>
    </main>
  );
}
