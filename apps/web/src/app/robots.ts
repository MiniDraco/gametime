import type { MetadataRoute } from "next";
import { getConfig } from "@/lib/config";

/**
 * Crawl rules. Marketing + legal pages are indexable; everything else is
 * blocked. Operator can flip the policy by editing this file.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const cfg = await getConfig();
  return {
    rules: [
      { userAgent: "*", allow: ["/", "/legal", "/help"], disallow: ["/admin", "/wallet", "/play", "/api", "/setup", "/dev"] },
    ],
    sitemap: `https://${cfg.domain}/sitemap.xml`,
  };
}
