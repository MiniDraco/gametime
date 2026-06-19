"use client";

import { useEffect, useRef, useState } from "react";
import { brand } from "@gametime/branding";
import { connectGameSocket, type GameSocket } from "@/lib/game-socket";
import type { PokerTableState } from "@gametime/shared/messages";
import { Card } from "./Card";

export function PokerTable({
  userId,
  tableId,
  variant,
}: {
  userId: string;
  tableId: string;
  variant: "holdem" | "omaha" | "stud";
}) {
  const [state, setState] = useState<PokerTableState | null>(null);
  const [hole, setHole] = useState<string[]>([]);
  const [seated, setSeated] = useState(false);
  const [seatChoice, setSeatChoice] = useState(0);
  const [buyIn, setBuyIn] = useState<bigint>(2000n);
  const [raiseTo, setRaiseTo] = useState<bigint>(0n);
  const sockRef = useRef<GameSocket | null>(null);

  useEffect(() => {
    let alive = true;
    connectGameSocket().then((s) => {
      if (!alive) { s.close(); return; }
      sockRef.current = s;
      s.on("poker.state", (m) => {
        setState(m);
        if (m.yourHole) setHole(m.yourHole);
      });
    });
    return () => { alive = false; sockRef.current?.close(); };
  }, []);

  const send = sockRef.current?.send.bind(sockRef.current);

  const sit = () => {
    send?.({ type: "poker.sit", tableId, seat: seatChoice, buyInMinor: buyIn.toString() });
    setSeated(true);
  };

  const mySeat = state?.seats.find((s) => s.userId === userId);
  const mySeatNum = mySeat?.seat ?? seatChoice;
  const isMyTurn = mySeat !== undefined && state?.toActSeat === mySeatNum;
  const handId = state?.handId ?? "";

  return (
    <div className="felt mx-auto w-full max-w-5xl rounded-xl p-6">
      {/* Community board */}
      <div className="flex justify-center gap-2 py-4">
        {variant !== "stud" &&
          Array.from({ length: 5 }).map((_, i) => (
            <Card key={i} card={state?.community[i]} hidden={!state?.community[i]} size="lg" />
          ))}
      </div>

      <div className="mt-2 text-center text-sm text-text-mid">
        Pot · <span className="font-mono text-text-hi">{state ? brand.formatMoney(BigInt(state.potMinor)) : brand.formatMoney(0n)}</span>
      </div>

      {/* Seat ring (simplified linear layout) */}
      <div className="mt-6 grid grid-cols-3 gap-3 md:grid-cols-6">
        {state?.seats.map((s) => {
          const isMe = s.userId === userId;
          const isToAct = state.toActSeat === s.seat;
          return (
            <div
              key={s.seat}
              className={`rounded-md border p-3 text-sm ${
                isToAct ? "border-brand-500 shadow-glow" : isMe ? "border-info" : "border-surface-3"
              } ${s.folded ? "opacity-40" : ""} bg-surface-1`}
            >
              <div className="text-xs uppercase tracking-wider text-text-lo">
                Seat {s.seat}{isMe && " · you"}
              </div>
              <div className="truncate text-text-hi">{s.displayName ?? "—"}</div>
              <div className="font-mono text-text-mid">{brand.formatMoney(BigInt(s.stackMinor))}</div>
              {BigInt(s.committedMinor) > 0n && (
                <div className="mt-1 text-xs text-brand-400">
                  Bet: {brand.formatMoney(BigInt(s.committedMinor))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Hole cards */}
      {seated && hole.length > 0 && (
        <div className="mt-6 flex justify-center gap-2">
          {hole.map((c, i) => <Card key={i} card={c} size="md" />)}
        </div>
      )}

      {/* Controls */}
      <div className="mt-6 flex flex-col items-center gap-3">
        {!seated ? (
          <div className="flex flex-col items-center gap-2">
            <div className="flex items-center gap-2 text-sm">
              <label className="text-text-mid">Seat</label>
              <input
                type="number" min={0} max={8} value={seatChoice}
                onChange={(e) => setSeatChoice(Number(e.target.value))}
                className="w-16 rounded border border-surface-3 bg-surface-2 px-2 py-1 text-text-hi"
              />
              <label className="text-text-mid">Buy-in</label>
              <input
                type="number" value={Number(buyIn)}
                onChange={(e) => setBuyIn(BigInt(e.target.value || 0))}
                className="w-24 rounded border border-surface-3 bg-surface-2 px-2 py-1 text-text-hi"
              />
            </div>
            <button
              onClick={sit}
              className="rounded-md bg-brand-500 px-6 py-2 font-medium text-ink hover:bg-brand-400"
            >
              {brand.copy.game.sitIn}
            </button>
          </div>
        ) : isMyTurn ? (
          <div className="flex flex-wrap justify-center gap-2">
            <ActBtn onClick={() => send?.({ type: "poker.fold", handId })}>{brand.copy.game.fold}</ActBtn>
            {state && BigInt(mySeat?.committedMinor ?? "0") < parseCurrent(state) ? (
              <ActBtn onClick={() => send?.({ type: "poker.call", handId })}>{brand.copy.game.call}</ActBtn>
            ) : (
              <ActBtn onClick={() => send?.({ type: "poker.check", handId })}>{brand.copy.game.check}</ActBtn>
            )}
            <input
              type="number" placeholder="raise to" value={Number(raiseTo)}
              onChange={(e) => setRaiseTo(BigInt(e.target.value || 0))}
              className="w-24 rounded border border-surface-3 bg-surface-2 px-2 py-1 text-text-hi"
            />
            <ActBtn onClick={() => send?.({ type: "poker.raise", handId, toMinor: raiseTo.toString() })}>
              {brand.copy.game.raise}
            </ActBtn>
            <ActBtn onClick={() => send?.({ type: "poker.allIn", handId })}>{brand.copy.game.allIn}</ActBtn>
          </div>
        ) : (
          <div className="text-text-mid">{state?.toActSeat !== null ? "Waiting for opponent…" : brand.copy.game.waitingForPlayers}</div>
        )}
      </div>
    </div>
  );
}

function ActBtn({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="rounded-md border border-surface-4 bg-surface-2 px-4 py-2 text-text-hi hover:border-brand-500">
      {children}
    </button>
  );
}

function parseCurrent(state: PokerTableState): bigint {
  // Compute "to call" by finding max committed among non-folded seats.
  let max = 0n;
  for (const s of state.seats) {
    if (s.folded) continue;
    const c = BigInt(s.committedMinor);
    if (c > max) max = c;
  }
  return max;
}
