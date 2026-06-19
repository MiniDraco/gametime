"use client";

import { useEffect, useRef, useState } from "react";
import { brand } from "@gametime/branding";
import { connectGameSocket, type GameSocket } from "@/lib/game-socket";
import type { SlotsResult } from "@gametime/shared/messages";

const SYMBOL_GLYPH: Record<string, string> = {
  "7": "7️⃣", BAR: "▬", BELL: "🔔", CHERRY: "🍒", LEMON: "🍋", PLUM: "🟣", WILD: "★",
};
const STAKES_MINOR = [10n, 50n, 100n, 500n, 2000n];

export function SlotMachine({ machineId }: { machineId: string }) {
  const [reels, setReels] = useState<string[][] | null>(null);
  const [stake, setStake] = useState<bigint>(50n);
  const [lines, setLines] = useState<number>(9);
  const [last, setLast] = useState<SlotsResult | null>(null);
  const [spinning, setSpinning] = useState(false);
  const sockRef = useRef<GameSocket | null>(null);

  useEffect(() => {
    let alive = true;
    connectGameSocket().then((s) => {
      if (!alive) { s.close(); return; }
      sockRef.current = s;
      s.on("slots.result", (m) => {
        setReels(m.reels);
        setLast(m);
        setSpinning(false);
      });
    });
    return () => { alive = false; sockRef.current?.close(); };
  }, []);

  const spin = () => {
    if (spinning) return;
    setSpinning(true);
    sockRef.current?.send({ type: "slots.spin", machineId, stakeMinor: stake.toString(), lines });
  };

  // Render 3 rows × 5 reels.
  const grid = reels ?? Array.from({ length: 3 }, () => Array(5).fill("CHERRY"));

  return (
    <div className="mx-auto max-w-3xl rounded-xl border border-surface-3 bg-surface-1 p-6 shadow-card">
      <div className="grid grid-cols-5 gap-2 rounded-lg bg-surface-0 p-3">
        {grid.flat().map((sym, i) => (
          <div
            key={i}
            className={`flex h-20 items-center justify-center rounded-md border border-surface-3 bg-surface-2 text-3xl ${
              spinning ? "animate-pulse" : ""
            }`}
          >
            {SYMBOL_GLYPH[sym] ?? sym}
          </div>
        ))}
      </div>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-1 text-xs uppercase tracking-wider text-text-lo">Stake / spin</div>
          <div className="flex gap-2">
            {STAKES_MINOR.map((s) => (
              <button
                key={s.toString()}
                onClick={() => setStake(s)}
                className={`rounded-md border px-3 py-1.5 font-mono text-sm ${
                  stake === s
                    ? "border-brand-500 bg-brand-500/20 text-text-hi"
                    : "border-surface-3 text-text-mid hover:border-brand-500"
                }`}
              >
                {brand.formatMoney(s)}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-1 text-xs uppercase tracking-wider text-text-lo">Lines</div>
          <input
            type="number"
            min={1}
            max={9}
            value={lines}
            onChange={(e) => setLines(Math.max(1, Math.min(9, Number(e.target.value))))}
            className="w-20 rounded-md border border-surface-3 bg-surface-2 px-3 py-1.5 text-text-hi focus:border-brand-500 focus:outline-none"
          />
        </div>
        <button
          onClick={spin}
          disabled={spinning}
          className="rounded-md bg-brand-500 px-8 py-3 font-medium text-ink shadow-glow hover:bg-brand-400 disabled:opacity-50"
        >
          {brand.copy.game.spin}
        </button>
      </div>

      {last && (
        <div className="mt-4 rounded-md border border-surface-3 bg-surface-2 p-3 text-sm">
          {last.paylineHits.length > 0 ? (
            <>
              <div className="font-medium text-win">
                {brand.copy.game.handWinner("You", brand.formatMoney(BigInt(last.totalPayoutMinor)))}
              </div>
              <ul className="mt-1 text-text-mid">
                {last.paylineHits.map((h, i) => (
                  <li key={i}>
                    Line {h.line + 1}: {h.count}× {h.symbol} → {brand.formatMoney(BigInt(h.payoutMinor))}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="text-text-mid">No win this spin.</div>
          )}
          <div className="mt-2 text-xs text-text-lo">
            New balance: {brand.formatMoney(BigInt(last.newBalanceMinor))}
          </div>
        </div>
      )}
    </div>
  );
}
