/**
 * Playing card. Pure presentational. Accepts the 2-char code from
 * @gametime/shared/cards (e.g. "Ah", "Td"). Pass null/undefined for back.
 */
import { cn } from "@/lib/cn";

const SUIT_GLYPH: Record<string, string> = {
  c: "♣", d: "♦", h: "♥", s: "♠",
};
const RED = new Set(["d", "h"]);

export function Card({
  card,
  size = "md",
  hidden,
  className,
}: {
  card?: string;
  size?: "sm" | "md" | "lg";
  hidden?: boolean;
  className?: string;
}) {
  const dim = size === "sm" ? "h-14 w-10 text-base" : size === "lg" ? "h-28 w-20 text-3xl" : "h-20 w-14 text-xl";
  if (hidden || !card) {
    return (
      <div className={cn(
        "rounded-md border border-surface-3 bg-gradient-to-br from-brand-700 to-brand-900",
        "shadow-card",
        dim,
        className,
      )} />
    );
  }
  const rank = card[0]!;
  const suit = card[1]!;
  const isRed = RED.has(suit);
  return (
    <div className={cn(
      "flex flex-col items-center justify-between rounded-md border border-surface-3 bg-white px-1 py-1.5",
      "font-display shadow-card",
      isRed ? "text-loss" : "text-ink",
      dim,
      className,
    )}>
      <span className="self-start font-mono leading-none">{rank}</span>
      <span className="text-2xl leading-none">{SUIT_GLYPH[suit]}</span>
      <span className="self-end rotate-180 font-mono leading-none">{rank}</span>
    </div>
  );
}
