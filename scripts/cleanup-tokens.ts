/**
 * Removes stale password-reset and email-verification tokens.
 *   - tokens past their `expiresAt`
 *   - used tokens older than 30 days (keep recent for forensic trail)
 *
 * Run nightly via cron:
 *   pnpm tsx scripts/cleanup-tokens.ts
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [resetExpired, resetUsed, verifyExpired, verifyUsed] = await Promise.all([
    prisma.passwordResetToken.deleteMany({ where: { expiresAt: { lt: now }, usedAt: null } }),
    prisma.passwordResetToken.deleteMany({ where: { usedAt: { lt: thirtyDaysAgo } } }),
    prisma.emailVerificationToken.deleteMany({ where: { expiresAt: { lt: now }, usedAt: null } }),
    prisma.emailVerificationToken.deleteMany({ where: { usedAt: { lt: thirtyDaysAgo } } }),
  ]);

  console.log(`Deleted: reset (expired=${resetExpired.count} used-old=${resetUsed.count}), verify (expired=${verifyExpired.count} used-old=${verifyUsed.count}).`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
