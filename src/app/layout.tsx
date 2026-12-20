import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { ui } from "@clerk/ui";
import { clerkAppearance } from "@/lib/clerk-appearance";
import { ManualNavigation } from "@/components/auth/manual-navigation";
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
          <ManualNavigation />
          {children}
        </ClerkProvider>
      </body>
    </html>
  );
}
