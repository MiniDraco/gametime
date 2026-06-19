import type { MetadataRoute } from "next";
import { getConfig } from "@/lib/config";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const cfg = await getConfig();
  const base = `https://${cfg.domain}`;
  const pages = ["", "/help", "/legal/terms", "/legal/privacy", "/legal/responsible", "/legal/aml"];
  return pages.map((p) => ({
    url: `${base}${p}`,
    lastModified: new Date(),
    changeFrequency: "monthly",
    priority: p === "" ? 1 : 0.5,
  }));
}
