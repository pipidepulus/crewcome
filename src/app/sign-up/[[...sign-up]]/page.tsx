"use client";

import { SignUp, useUser } from "@clerk/nextjs";
import Link from "next/link";
import { Suspense, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";

function RegistrationCompletion() {
  const [status, setStatus] = useState<"idle" | "submitting" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setStatus("submitting");
    setMessage("");

    try {
      const response = await fetch("/api/register", {
        method: "POST",
      });
      const data: { error?: string; message?: string } = await response.json();

      if (!response.ok) {
        setStatus("error");
        setMessage(data.error || "Registration failed");
        return;
      }

      setStatus("done");
      setMessage(data.message || "Account created");
    } catch (cause) {
      setStatus("error");
      setMessage(cause instanceof Error ? cause.message : "Registration failed");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Complete registration</CardTitle>
        <CardDescription>
          Clerk verifies your primary email before this app creates your
          admin profile in the existing company.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <p className="text-xs text-slate-500">
            Self-registration grants the admin role in the single company.
          </p>

          {status === "error" && (
            <p className="text-sm text-destructive">{message}</p>
          )}

          {status === "done" && (
            <div className="space-y-2">
              <p className="text-sm text-success">{message}</p>
              <Link className="text-sm underline" href="/admin">
                Open admin workspace
              </Link>
            </div>
          )}

          <Button type="submit" disabled={status === "submitting" || status === "done"}>
            {status === "submitting" ? "Completing registration…" : "Complete registration"}
          </Button>
        </form>
      </CardContent>
      <CardFooter>
        <p className="text-xs text-slate-500 mt-2">
          Requires a verified primary email and configured Clerk + MongoDB
          credentials.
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
          Create an account with Clerk, verify your primary email, then
          complete registration to receive admin access to the existing
          company.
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
