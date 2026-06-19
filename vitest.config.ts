import { defineConfig } from "vitest/config";
import path from "node:path";

/**
 * Repo-wide vitest config. Picks up *.test.ts under apps/ and packages/.
 * Path aliases mirror tsconfig.base.json so tests can import workspace packages.
 */
export default defineConfig({
  test: {
    include: ["apps/**/*.test.ts", "packages/**/*.test.ts"],
    environment: "node",
    globals: false,
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: [
        "apps/game-server/src/games/**/*.ts",
        "apps/game-server/src/core/**/*.ts",
        "apps/web/src/lib/ledger.ts",
        "apps/web/src/lib/compliance.ts",
      ],
    },
  },
  resolve: {
    alias: {
      "@gametime/branding": path.resolve(__dirname, "branding/src/index.ts"),
      "@gametime/shared": path.resolve(__dirname, "packages/shared/src/index.ts"),
      "@gametime/shared/cards": path.resolve(__dirname, "packages/shared/src/cards.ts"),
      "@gametime/shared/messages": path.resolve(__dirname, "packages/shared/src/messages.ts"),
    },
  },
});
