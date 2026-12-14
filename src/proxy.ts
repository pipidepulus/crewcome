import { clerkMiddleware } from "@clerk/nextjs/server";

export default clerkMiddleware();

export const config = {
  matcher: [
    "/((?!$|_next/|favicon\\.ico|manifest\\.[^/]+$|sw\\.js$|.*\\.(?:png|svg|webp|ico|css|js|mjs)$).*)",
    "/api/:path*",
  ],
};
