import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { ui } from "@clerk/ui";
import Link from "next/link";
import { clerkAppearance } from "@/lib/clerk-appearance";
import "./globals.css";

export const metadata: Metadata = {
  title: "crewcome",
  description: "Construction operations for office and field teams.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <ClerkProvider ui={ui} appearance={clerkAppearance}>
          <nav
            aria-label="Help"
            className="border-b border-border bg-card px-4 py-2 text-right text-sm"
          >
            <Link
              href="/manual"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              User manual<span className="sr-only"> (opens in a new tab)</span>
            </Link>
          </nav>
          {children}
        </ClerkProvider>
      </body>
    </html>
  );
}
