"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export default function SignUpPage() {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "supervisor" | "worker">("admin");
  const [status, setStatus] = useState<"idle" | "submitting" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus("submitting");
    setMessage("");

    // Registration requires live Clerk + MongoDB credentials.
    // Until MONGODB_URI, CLERK_SECRET_KEY, and CLERK_ORGANIZATION_ID are
    // configured, registration remains unavailable.
    setMessage(
      "Registration is not available yet. Company membership provisioning " +
        "requires live Clerk and MongoDB credentials to be configured first."
    );
    setStatus("error");
  };

  return (
    <main className="max-w-md mx-auto py-12 px-4 sm:px-6 lg:px-8">
      <Card>
        <CardHeader>
          <CardTitle>Create your account</CardTitle>
          <CardDescription>
            Self-registration for the existing company. You will receive an
            admin role in the single organization after your primary email is
            verified.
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
            </div>

            <div className="space-y-2">
              <label htmlFor="role" className="text-sm font-medium text-slate-700">
                Role
              </label>
              <Input
                id="role"
                type="text"
                value={role}
                onChange={(e) => {
                  setRole((e.target.value as "admin" | "supervisor" | "worker") ?? "admin");
                }}
                disabled
                readOnly
              />
              <p className="text-xs text-slate-500">
                Self-registration grants the admin role in the single company
                organization.
              </p>
            </div>

            {status === "error" && (
              <p className="text-sm text-destructive">{message}</p>
            )}

            {status === "done" && (
              <p className="text-sm text-success">
                Account created. Please verify your primary email to activate
                your admin role.
              </p>
            )}
          </form>
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={status === "submitting" || status === "done"}>
            {status === "submitting" ? "Creating account…" : "Create account"}
          </Button>
          <p className="text-xs text-slate-500 mt-2">
            Registration requires live Clerk and MongoDB credentials. Contact
            your admin to configure them.
          </p>
        </CardFooter>
      </Card>
    </main>
  );
}
