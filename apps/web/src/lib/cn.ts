/** Minimal classnames helper — no dep needed for the rare conditional. */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
