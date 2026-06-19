/**
 * Serves branding assets, in this priority order:
 *   1. DB row (uploaded via /admin/config or the setup wizard)
 *   2. BRANDING_OVERRIDE_DIR (multi-tenant deploys)
 *   3. /branding/assets (the in-repo defaults)
 *
 * The next.config.ts rewrite maps /branding/assets/:path → this route.
 */
import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";

const ASSET_DIR = path.resolve(process.cwd(), "..", "..", "branding", "assets");
const OVERRIDE = process.env.BRANDING_OVERRIDE_DIR
  ? path.resolve(process.env.BRANDING_OVERRIDE_DIR, "assets")
  : null;

const MIME: Record<string, string> = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path: parts } = await params;
  if (parts.some((p) => p.includes("..") || p.includes("\\") || p.includes("/"))) {
    return new NextResponse("Bad request", { status: 400 });
  }
  const rel = parts.join("/");

  // 1. DB-uploaded asset.
  try {
    const row = await prisma.brandingAsset.findUnique({ where: { key: rel } });
    if (row) {
      return new NextResponse(row.data, {
        status: 200,
        headers: {
          "Content-Type": row.contentType,
          "Cache-Control": "public, max-age=60, must-revalidate",
          "ETag": `"${row.updatedAt.getTime()}"`,
        },
      });
    }
  } catch {
    // DB unavailable — fall through to file system.
  }

  // 2. + 3. File system roots.
  for (const root of [OVERRIDE, ASSET_DIR].filter(Boolean) as string[]) {
    try {
      const full = path.join(root, rel);
      if (!full.startsWith(root + path.sep) && full !== root) continue;
      const buf = await readFile(full);
      const ext = path.extname(rel).toLowerCase();
      return new NextResponse(buf, {
        status: 200,
        headers: {
          "Content-Type": MIME[ext] ?? "application/octet-stream",
          "Cache-Control": "public, max-age=3600, must-revalidate",
        },
      });
    } catch {
      continue;
    }
  }
  return new NextResponse("Not found", { status: 404 });
}
