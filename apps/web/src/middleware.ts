/**
 * Edge middleware: geo-block any traffic from non-permitted countries on
 * gameplay/deposit/withdrawal routes.
 *
 * Country comes from a CDN header where possible (Vercel/Cloudflare/Fly all
 * inject one), then falls back to the IP-based lookup configured in
 * `lib/compliance.ts`. NOTE: That fallback runs in the Edge runtime, which
 * is fine for HTTP-based geo providers (ipinfo, ipapi) but NOT for MaxMind's
 * GeoIP2 binary database — the operator must use a HTTP-only provider here
 * or move this check to the Node runtime.
 *
 * Fail-closed by design: empty `ALLOWED_COUNTRIES` → block.
 *
 * Routes excluded from the gate (login/register/legal/branding-asset/api-auth/
 * api-webhooks) so blocked users can still see the rejection page, contact
 * support, and read T&Cs.
 */
import { NextResponse, type NextRequest } from "next/server";

const PROTECTED_PREFIXES = [
  "/lobby",
  "/play",
  "/wallet",
  "/shop",
  "/history",
  "/admin",
  "/api/checkout",
  "/api/game-token",
];

const PUBLIC_PREFIXES = [
  "/login",
  "/register",
  "/forgot-password",
  "/reset",
  "/verify-email",
  "/legal",
  "/help",
  "/blocked",
  "/setup",
  "/robots.txt",
  "/sitemap.xml",
  "/api/auth",
  "/api/webhooks",
  "/api/branding-asset",
  "/api/health",
  "/api/log/",
  "/dev/",
  "/branding/assets",
  "/_next",
  "/favicon",
  "/og",
];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }
  if (!PROTECTED_PREFIXES.some((p) => pathname.startsWith(p)) && pathname !== "/") {
    return NextResponse.next();
  }

  const allowed = (process.env.ALLOWED_COUNTRIES ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  if (allowed.length === 0) {
    // Fail-closed: empty list = no traffic. Marketing landing still hits middleware
    // — operator should set the env var before exposing the public URL.
    return blockResponse(req);
  }

  const country =
    req.headers.get("x-vercel-ip-country") ||
    req.headers.get("cf-ipcountry") ||
    req.headers.get("fly-client-country") ||
    null;

  if (!country) {
    // No CDN header. Fail-closed by default. Set GEO_DEV_BYPASS=1 explicitly
    // to allow through in local development — relying on NODE_ENV alone is
    // dangerous (a single misset env in production removes the entire gate).
    if (process.env.GEO_DEV_BYPASS === "1") return NextResponse.next();
    return blockResponse(req);
  }

  if (!allowed.includes(country.toUpperCase())) {
    return blockResponse(req);
  }
  return NextResponse.next();
}

function blockResponse(req: NextRequest): NextResponse {
  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "geo_blocked" }, { status: 451 });
  }
  return NextResponse.redirect(new URL("/blocked", req.url));
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon|branding/assets).*)",
  ],
};
