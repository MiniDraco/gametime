/**
 * Visual theme tokens. Consumed two ways:
 *   1. Tailwind config reads this file to generate utility classes.
 *   2. The web app injects them as CSS variables on :root for runtime use.
 *
 * Change values here to re-theme the entire site. Add new tokens by
 * extending the relevant group; consumers tolerate unknown keys.
 */
export const theme = {
  /** Light/dark mode strategy. "class" toggles via .dark on <html>. */
  colorModeStrategy: "class" as "class" | "media",

  colors: {
    /** Brand primary — accent / CTA buttons. */
    brand: {
      50:  "#fff7ed",
      100: "#ffedd5",
      200: "#fed7aa",
      300: "#fdba74",
      400: "#fb923c",
      500: "#f97316",
      600: "#ea580c",
      700: "#c2410c",
      800: "#9a3412",
      900: "#7c2d12",
      950: "#431407",
    },
    /** Felt — card-table green used on game pages. */
    felt: {
      DEFAULT: "#0e6b3d",
      dark:    "#0a4d2c",
      rail:    "#5b3a1d",
      railDark:"#3a2613",
    },
    /** Neutral surface palette. */
    surface: {
      0: "#0b0d10",
      1: "#11141a",
      2: "#171b22",
      3: "#1f242d",
      4: "#2a313c",
    },
    text: {
      hi:  "#f5f7fa",
      mid: "#b9c0cc",
      lo:  "#7c8493",
      ink: "#0b0d10",
    },
    state: {
      win:    "#22c55e",
      loss:   "#ef4444",
      warn:   "#eab308",
      info:   "#3b82f6",
    },
    chip: {
      white:  "#f5f5f5",
      red:    "#dc2626",
      blue:   "#2563eb",
      green:  "#16a34a",
      black:  "#0a0a0a",
      purple: "#9333ea",
    },
  },

  font: {
    sans: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    display: '"Bebas Neue", "Inter", sans-serif',
    mono: '"JetBrains Mono", ui-monospace, "Cascadia Code", monospace',
  },

  radius: {
    sm:  "4px",
    md:  "8px",
    lg:  "14px",
    xl:  "22px",
    pill: "999px",
  },

  shadow: {
    card: "0 1px 2px rgba(0,0,0,.4), 0 4px 12px rgba(0,0,0,.35)",
    glow: "0 0 0 2px rgba(249,115,22,.4), 0 8px 28px rgba(249,115,22,.25)",
  },

  motion: {
    /** Card deal / chip slide durations, ms. */
    dealMs: 220,
    chipMs: 180,
    /** Toast / modal default. */
    uiMs: 160,
  },
} as const;

export type Theme = typeof theme;

/**
 * Flatten the theme into CSS custom properties.
 * Web app calls this in its root layout to inject into :root.
 */
export function themeToCssVars(t: Theme = theme): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (obj: unknown, path: string[]): void => {
    if (obj === null || typeof obj !== "object") {
      out[`--${path.join("-")}`] = String(obj);
      return;
    }
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const key = k === "DEFAULT" ? "" : k;
      walk(v, key ? [...path, key] : path);
    }
  };
  walk(t.colors, ["color"]);
  walk(t.font, ["font"]);
  walk(t.radius, ["radius"]);
  walk(t.shadow, ["shadow"]);
  return out;
}
