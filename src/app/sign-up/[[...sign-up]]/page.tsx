"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export default function SignUpPage() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "submitting" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus("submitting");
    setMessage("");

    try {
      const response = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      const data = await response.json();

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
    <main className="max-w-md mx-auto py-12 px-4 sm:px-6 lg:px-8">
      <Card>
        <CardHeader>
          <CardTitle>Create your account</CardTitle>
          <CardDescription>
            Sign in with Clerk, then complete registration here. You will
            receive an admin role after your primary email is verified.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="email" className="text-sm font-medium text-slate-700">
                Email address
              </label>
              <Input
                id="email"
                type="email"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={status === "submitting"}
              />
              <p className="text-xs text-slate-500">
                This must match the verified primary email on your Clerk account.
              </p>
            </div>

            <p className="text-xs text-slate-500">
              Self-registration grants the admin role in the single company.
            </p>

            {status === "error" && (
              <p className="text-sm text-destructive">{message}</p>
            )}

            {status === "done" && (
              <p className="text-sm text-success">
                {message}. You can now sign in to the admin workspace.
              </p>
            )}

            <Button type="submit" disabled={status === "submitting" || status === "done"}>
              {status === "submitting" ? "Creating account…" : "Create account"}
            </Button>
          </form>
        </CardContent>
        <CardFooter>
          <p className="text-xs text-slate-500 mt-2">
            Requires a signed-in Clerk session and configured Clerk + MongoDB
            credentials.
          </p>
        </CardFooter>
      </Card>
    </main>
  );
}
