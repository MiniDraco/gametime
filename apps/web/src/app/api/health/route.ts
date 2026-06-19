/**
 * Liveness + readiness check.
 *
 *   /api/health        — 200 if web tier is up
 *   /api/health?deep=1 — additionally probes Postgres, the game-server, and
 *                        verifies the encryption key is present. 503 on any
 *                        failure. Used by load-balancer rolling deploys.
 *
 * Public on purpose; never returns secrets. Add it to the public-prefix list
 * in middleware so it bypasses auth and geo-block.
 */
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const deep = req.nextUrl.searchParams.get("deep") === "1";
  const result: Record<string, unknown> = {
    ok: true,
    ts: new Date().toISOString(),
    region: process.env.FLY_REGION ?? process.env.VERCEL_REGION ?? "local",
  };

  if (!deep) return NextResponse.json(result);

  let allOk = true;
  // DB probe.
  try {
    await prisma.$queryRaw`SELECT 1`;
    result.db = "ok";
  } catch (e) {
    result.db = `error: ${(e as Error).message}`;
    allOk = false;
  }
  // Game-server probe — hit its dedicated /healthz so we get a structured response.
  try {
    const url = `${process.env.GAME_SERVER_URL ?? "http://localhost:4000"}/healthz`;
    const r = await fetch(url, { method: "GET", signal: AbortSignal.timeout(2000) });
    result.gameServer = r.ok ? "ok" : `http ${r.status}`;
    if (!r.ok) allOk = false;
  } catch (e) {
    result.gameServer = `error: ${(e as Error).message}`;
    allOk = false;
  }
  // Encryption key configured (presence only — never echo the value).
  result.encryptionKey = process.env.CONFIG_ENCRYPTION_KEY ? "set" : "missing";
  if (!process.env.CONFIG_ENCRYPTION_KEY) allOk = false;

  result.ok = allOk;
  return NextResponse.json(result, { status: allOk ? 200 : 503 });
}
