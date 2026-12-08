import { ClerkProvider } from "@clerk/nextjs";

export const dynamic = "force-dynamic";

export default function SignInLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return <ClerkProvider>{children}</ClerkProvider>;
}
