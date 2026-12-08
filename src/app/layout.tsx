import type { Metadata } from "next";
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
      <body>{children}</body>
    </html>
  );
}
