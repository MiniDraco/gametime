import type { Config } from "tailwindcss";
import { theme } from "../../branding/src/theme";

/**
 * Tailwind reads its colours/fonts/radii directly from the branding theme.
 * Re-skinning the site is one edit in branding/src/theme.ts — no Tailwind change.
 */
const config: Config = {
  content: [
    "./src/app/**/*.{ts,tsx,mdx}",
    "./src/components/**/*.{ts,tsx,mdx}",
    "./src/lib/**/*.{ts,tsx}",
  ],
  darkMode: theme.colorModeStrategy,
  theme: {
    extend: {
      colors: {
        brand: theme.colors.brand,
        felt: {
          DEFAULT: theme.colors.felt.DEFAULT,
          dark: theme.colors.felt.dark,
          rail: theme.colors.felt.rail,
          railDark: theme.colors.felt.railDark,
        },
        surface: theme.colors.surface,
        ink: theme.colors.text.ink,
        "text-hi": theme.colors.text.hi,
        "text-mid": theme.colors.text.mid,
        "text-lo": theme.colors.text.lo,
        win: theme.colors.state.win,
        loss: theme.colors.state.loss,
        warn: theme.colors.state.warn,
        info: theme.colors.state.info,
      },
      fontFamily: {
        sans: theme.font.sans.split(","),
        display: theme.font.display.split(","),
        mono: theme.font.mono.split(","),
      },
      borderRadius: {
        sm: theme.radius.sm,
        md: theme.radius.md,
        lg: theme.radius.lg,
        xl: theme.radius.xl,
        pill: theme.radius.pill,
      },
      boxShadow: {
        card: theme.shadow.card,
        glow: theme.shadow.glow,
      },
    },
  },
  plugins: [],
};

export default config;
