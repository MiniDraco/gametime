/**
 * NextAuth v5 configuration with Credentials (email + password) auth.
 *
 * Sign-in checks (in order):
 *   1. Credentials match a User with a passwordHash.
 *   2. Account not SUSPENDED, SELF_EXCLUDED, or in active COOLOFF window.
 *   3. User's stored country still in ALLOWED_COUNTRIES (re-checked here so a
 *      user who relocates is blocked, not just at signup).
 *
 * On success the JWT carries `role` so admin pages can role-gate without
 * another DB hit per request.
 */
import NextAuth, { type Session, type User, CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { redirect } from "next/navigation";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "./prisma";
import { geoBlock } from "./compliance";
import { is2faEnabled, verify2fa } from "./two-factor";

/**
 * Custom AuthError subclass so the login form can detect "needs 2FA" cleanly
 * via `error.code === "2fa_required"` instead of relying on the wrapped
 * generic CredentialsSignin error.
 */
export class TwoFactorRequiredError extends CredentialsSignin {
  code = "2fa_required";
}

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(10),
  totp: z.string().optional(),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  secret: process.env.AUTH_SECRET,
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        totp: { label: "2FA code", type: "text" },
      },
      async authorize(raw) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const { email, password, totp } = parsed.data;

        const user = await prisma.user.findUnique({
          where: { email },
          select: { id: true, email: true, passwordHash: true, role: true, status: true, countryCode: true, displayName: true, cooloffUntil: true, selfExcludedUntil: true, tokenVersion: true },
        });
        if (!user || !user.passwordHash) return null;

        const ok = await bcrypt.compare(password, user.passwordHash);
        if (!ok) return null;

        if (user.status === "SUSPENDED" || user.status === "CLOSED") return null;
        if (user.status === "SELF_EXCLUDED") {
          if (!user.selfExcludedUntil || user.selfExcludedUntil > new Date()) return null;
        }
        if (user.cooloffUntil && user.cooloffUntil > new Date()) return null;

        // Re-check geo using stored country (IP-level check happens in middleware).
        const geo = geoBlock(user.countryCode ?? null);
        if (!geo.ok) return null;

        // 2FA gate — required when enabled. Throwing the dedicated error
        // class lets `signInAction` redirect with `?error=2fa_required` so
        // the login page can show the 2FA prompt explicitly.
        if (await is2faEnabled(user.id)) {
          if (!totp || !(await verify2fa(user.id, totp))) {
            throw new TwoFactorRequiredError();
          }
        }

        await prisma.user.update({
          where: { id: user.id },
          data: { lastLoginAt: new Date() },
        });
        await prisma.auditLog.create({
          data: { action: "USER_LOGIN", actorId: user.id, subjectId: user.id },
        });

        return {
          id: user.id,
          email: user.email,
          name: user.displayName ?? null,
          role: user.role,
          tokenVersion: user.tokenVersion,
        } as User & { role: string; tokenVersion: number };
      },
    }),
  ],
  callbacks: {
    jwt: async ({ token, user }) => {
      if (user) {
        token.role = (user as User & { role?: string }).role ?? "PLAYER";
        token.tokenVersion = (user as User & { tokenVersion?: number }).tokenVersion ?? 0;
      }
      return token;
    },
    session: async ({ session, token }) => {
      if (session.user) {
        (session.user as Session["user"] & { id?: string; role?: string }).id =
          (token.sub as string | undefined) ?? "";
        (session.user as Session["user"] & { id?: string; role?: string }).role =
          (token as { role?: string }).role ?? "PLAYER";
      }
      // Token-version invalidation: reject the session whenever the JWT's
      // embedded tokenVersion is older than the current one in the DB. We
      // skip this check when the token has no version (legacy/initial JWT)
      // to avoid mass-logout on first deploy.
      const sub = token.sub as string | undefined;
      const embedded = (token as { tokenVersion?: number }).tokenVersion;
      if (sub && typeof embedded === "number") {
        const current = await prisma.user.findUnique({
          where: { id: sub },
          select: { tokenVersion: true },
        });
        if (!current || current.tokenVersion > embedded) {
          // Returning a session with no `user` causes downstream `auth()`
          // callers to treat the user as signed out.
          return { ...session, user: undefined as unknown as Session["user"] };
        }
      }
      return session;
    },
  },
});

export async function requireAdmin() {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (!session?.user || (role !== "ADMIN" && role !== "OWNER")) {
    redirect("/login?next=/admin");
  }
  return session;
}

export async function requireUser() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  return session;
}

/** Pull the userId from a verified session — convenience for server components. */
export function userIdFromSession(session: Awaited<ReturnType<typeof auth>>): string | null {
  return ((session?.user as { id?: string } | undefined)?.id) ?? null;
}
