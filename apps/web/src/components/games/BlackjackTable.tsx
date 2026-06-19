"use client";

import { useEffect, useRef, useState } from "react";
import { brand } from "@gametime/branding";
import { connectGameSocket, type GameSocket } from "@/lib/game-socket";
import type { BlackjackState } from "@gametime/shared/messages";
import { Card } from "./Card";

const PRESET_STAKES_MINOR = [100n, 500n, 2000n, 10000n];

export function BlackjackTable() {
  const [state, setState] = useState<BlackjackState | null>(null);
  const [stake, setStake] = useState<bigint>(500n);
  const [error, setError] = useState<string | null>(null);
  const sockRef = useRef<GameSocket | null>(null);

  useEffect(() => {
    let alive = true;
    connectGameSocket().then((s) => {
      if (!alive) { s.close(); return; }
      sockRef.current = s;
      s.on("bj.state", (m) => setState(m));
      s.on("error", (m) => setError(m.message));
    }).catch((e) => setError(String(e)));
    return () => { alive = false; sockRef.current?.close(); };
  }, []);

  const phase = state?.phase ?? "betting";
  const activeHand = state?.hands.find((_, i) => i === 0); // simplified — 1 hand

  const send = sockRef.current?.send.bind(sockRef.current);

  return (
    <div className="felt mx-auto w-full max-w-4xl rounded-xl p-6">
      <div className="flex flex-col items-center gap-8">
        {/* Dealer */}
        <div className="flex flex-col items-center gap-2">
          <div className="text-xs uppercase tracking-wider text-text-mid">Dealer</div>
          <div className="flex gap-1">
            {state ? state.dealer.map((c, i) => <Card key={i} card={c} />) : <Card hidden />}
            {state && phase === "player" && <Card hidden />}
          </div>
        </div>

        {/* Player */}
        <div className="flex flex-col items-center gap-2">
          <div className="text-xs uppercase tracking-wider text-text-mid">You</div>
          <div className="flex gap-1">
            {(activeHand?.cards ?? []).map((c, i) => <Card key={i} card={c} />)}
            {!activeHand && [0, 1].map((i) => <Card key={i} hidden />)}
          </div>
          {activeHand?.result && activeHand.result !== "pending" && (
            <div className={`mt-2 rounded-md px-3 py-1 text-sm font-medium ${
              activeHand.result === "win" || activeHand.result === "blackjack"
                ? "bg-win/20 text-win"
                : activeHand.result === "push"
                ? "bg-info/20 text-info"
                : "bg-loss/20 text-loss"
            }`}>
              {activeHand.result.toUpperCase()}
              {activeHand.payoutMinor && ` · ${brand.formatMoney(BigInt(activeHand.payoutMinor))}`}
            </div>
          )}
        </div>

        {/* Controls */}
        <div className="w-full">
          {phase === "betting" || phase === "settled" ? (
            <div className="flex flex-col items-center gap-3">
              <div className="text-sm text-text-mid">Stake</div>
              <div className="flex gap-2">
                {PRESET_STAKES_MINOR.map((s) => (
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
              <button
                onClick={() => send?.({ type: "bj.deal", stakeMinor: stake.toString() })}
                className="mt-2 rounded-md bg-brand-500 px-6 py-2 font-medium text-ink hover:bg-brand-400"
              >
                {brand.copy.game.deal}
              </button>
            </div>
          ) : phase === "player" && activeHand ? (
            <div className="flex justify-center gap-2">
              <Btn onClick={() => send?.({ type: "bj.hit", roundId: state!.roundId, handIndex: 0 })}>
                {brand.copy.game.hit}
              </Btn>
              <Btn onClick={() => send?.({ type: "bj.stand", roundId: state!.roundId, handIndex: 0 })}>
                {brand.copy.game.stand}
              </Btn>
              {activeHand.cards.length === 2 && (
                <>
                  <Btn onClick={() => send?.({ type: "bj.double", roundId: state!.roundId, handIndex: 0 })}>
                    {brand.copy.game.double}
                  </Btn>
                  {activeHand.cards[0]?.[0] === activeHand.cards[1]?.[0] && (
                    <Btn onClick={() => send?.({ type: "bj.split", roundId: state!.roundId })}>
                      {brand.copy.game.split}
                    </Btn>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="text-center text-text-mid">Dealer is acting…</div>
          )}
        </div>

        {error && <div className="text-sm text-loss">{error}</div>}
      </div>
    </div>
  );
}

function Btn({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="rounded-md border border-surface-4 bg-surface-2 px-4 py-2 text-text-hi hover:border-brand-500"
    >
      {children}
    </button>
  );
}
