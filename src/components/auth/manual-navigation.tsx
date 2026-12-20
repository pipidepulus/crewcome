"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const hiddenPathPrefixes = ["/sign-in", "/sign-up", "/field", "/supervisor"];

export function ManualNavigation() {
  const pathname = usePathname();
  const hideManualLink = hiddenPathPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (hideManualLink) return null;

  return (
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
  );
}
