/**
 * Gate for the /setup wizard.
 *
 * Setup is allowed when:
 *   - No ADMIN/OWNER user exists yet (first run), OR
 *   - The request includes the SETUP_TOKEN env var as a header / query param
 *     (allows recovery by SSH-only operators who lost admin access).
 *
 * Once an admin exists AND the operator clicks "Finish setup", a
 * SiteConfig row `setup_complete: true` is written and the wizard refuses
 * further use unless the SETUP_TOKEN escape hatch is invoked.
 */
import { timingSafeEqual } from "node:crypto";
import { prisma } from "./prisma";

export async function setupAllowed(token?: string | null): Promise<boolean> {
  // Token bypass — constant-time compare so an attacker can't time-leak it.
  const expected = process.env.SETUP_TOKEN;
  if (expected && token) {
    const a = Buffer.from(token);
    const b = Buffer.from(expected);
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
  }

  const setupComplete = await prisma.siteConfig.findUnique({ where: { key: "setup_complete" } });
  if (setupComplete?.valueJson === true) return false;

  const adminCount = await prisma.user.count({ where: { role: { in: ["ADMIN", "OWNER"] } } });
  return adminCount === 0;
}

export async function markSetupComplete(actorId: string): Promise<void> {
  await prisma.siteConfig.upsert({
    where: { key: "setup_complete" },
    create: { key: "setup_complete", valueJson: true, updatedBy: actorId },
    update: { valueJson: true, updatedBy: actorId },
  });
}
