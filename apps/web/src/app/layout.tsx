import type { Metadata } from "next";
import { themeToCssVars } from "@gametime/branding";
import { getConfig } from "@/lib/config";
import "../styles/globals.css";

/**
 * Metadata is dynamic — `siteName`, `description`, OG fields all come from
 * runtime config so a rebrand via /admin/config takes effect on next request.
 */
export async function generateMetadata(): Promise<Metadata> {
  const cfg = await getConfig();
  return {
    title: { default: cfg.siteName, template: `%s · ${cfg.siteName}` },
    description: cfg.description,
    openGraph: {
      title: cfg.siteName,
      description: cfg.description,
      url: `https://${cfg.domain}`,
      siteName: cfg.siteName,
      images: [{ url: `/branding/assets/og-default.svg` }],
      type: "website",
    },
    icons: { icon: "/branding/assets/favicon.svg" },
  };
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Theme tokens injected as CSS variables (still build-time at the moment).
  const cssVars = themeToCssVars();
  const styleString = Object.entries(cssVars)
    .map(([k, v]) => `${k}:${v}`)
    .join(";");

  return (
    <html lang="en" className="dark">
      <head>
        <style id="brand-vars" dangerouslySetInnerHTML={{ __html: `:root{${styleString}}` }} />
      </head>
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
