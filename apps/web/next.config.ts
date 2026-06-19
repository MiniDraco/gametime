import type { NextConfig } from "next";
import path from "node:path";

/**
 * The web app reads /branding/assets/* at runtime and at build time.
 * We expose the branding asset directory by symlinking it under public/
 * via a rewrite so `<img src={brand.asset("logo.svg")}>` resolves.
 */
const config: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@gametime/branding", "@gametime/shared"],

  async rewrites() {
    return [
      // Branding assets live outside /public; Next serves them via this rewrite.
      {
        source: "/branding/assets/:path*",
        destination: "/api/branding-asset/:path*",
      },
    ];
  },

  // Strict-Transport, frame-deny, CSP, etc. Operator should ALSO layer
  // Cloudflare / WAF rules on top in production for DDoS + bot mitigation.
  //
  // CSP notes:
  //   - 'unsafe-inline' is required for the theme-vars <style> tag injected
  //     by app/layout.tsx. To remove it, switch to a style-src nonce.
  //   - 'connect-src' includes the game-server URL via wildcard so the
  //     Socket.IO client can reach it. Tighten in production by setting the
  //     exact host.
  async headers() {
    const csp = [
      "default-src 'self'",
      "img-src 'self' data: blob:",
      "style-src 'self' 'unsafe-inline'",
      "script-src 'self' 'unsafe-inline'",                // Next inlines hydration scripts
      "font-src 'self' data:",
      "connect-src 'self' ws: wss: https:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
      "upgrade-insecure-requests",
    ].join("; ");

    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "geolocation=(), microphone=(), camera=(), payment=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Content-Security-Policy", value: csp },
        ],
      },
    ];
  },

  webpack: (cfg) => {
    cfg.resolve = cfg.resolve ?? {};
    cfg.resolve.alias = {
      ...(cfg.resolve.alias ?? {}),
      "@gametime/branding": path.resolve(__dirname, "../../branding/src/index.ts"),
      "@gametime/shared": path.resolve(__dirname, "../../packages/shared/src/index.ts"),
    };
    return cfg;
  },
};

export default config;
