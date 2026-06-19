"use client";

/**
 * Reality-check banner. Mandated by UKGC and recommended by other regulators.
 * Pops up periodically while the player is signed in to a gameplay route.
 * Shows session length + net wager so the player can ground themselves.
 *
 * Cadence (default 60 minutes) and net values are passed in by the layout
 * server component; the dialog itself is purely client-side. On dismissal
 * the next reminder is queued for `intervalMs` later, and the server is
 * notified so an audit row gets written.
 */
import { useEffect, useState } from "react";

const STORAGE_KEY = "gametime.realityCheck.lastShownAt";

export function RealityCheck({
  intervalMs = 60 * 60 * 1000,
  netLast24hFormatted,
  netSign,
  helplineLabel,
  helplineUrl,
}: {
  intervalMs?: number;
  /** Pre-formatted by the parent (e.g. "$12.34"). Functions can't cross the server/client boundary. */
  netLast24hFormatted: string;
  /** "+" or "-" for tone, "" when zero. */
  netSign: "+" | "-" | "";
  helplineLabel: string;
  helplineUrl: string;
}) {
  const [show, setShow] = useState(false);
  const [sessionStartMs] = useState(() => Date.now());

  useEffect(() => {
    const last = Number(localStorage.getItem(STORAGE_KEY) ?? 0);
    const now = Date.now();
    const due = now - last >= intervalMs;
    let timer: number | undefined;
    if (due) setShow(true);
    else timer = window.setTimeout(() => setShow(true), intervalMs - (now - last));
    return () => { if (timer) window.clearTimeout(timer); };
  }, [intervalMs]);

  if (!show) return null;

  const minutes = Math.round((Date.now() - sessionStartMs) / 60_000);

  const dismiss = async () => {
    localStorage.setItem(STORAGE_KEY, String(Date.now()));
    setShow(false);
    try { await fetch("/api/rg/reality-check", { method: "POST" }); } catch { /* offline OK */ }
  };

  const tone = netSign === "+" ? "text-win" : netSign === "-" ? "text-loss" : "text-text-mid";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
      <div className="w-full max-w-md rounded-lg border border-warn/40 bg-surface-1 p-6 shadow-card">
        <div className="text-xs uppercase tracking-wider text-warn">Reality check</div>
        <h2 className="mt-1 font-display text-2xl text-text-hi">Quick check-in</h2>
        <dl className="mt-4 space-y-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-text-mid">This session</dt>
            <dd className="font-mono text-text-hi">{minutes} min</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-text-mid">Net last 24h</dt>
            <dd className={`font-mono ${tone}`}>{netSign}{netLast24hFormatted}</dd>
          </div>
        </dl>
        <p className="mt-4 text-xs text-text-lo">
          Take a moment. If you'd like a break, visit{" "}
          <a className="underline text-text-hi" href="/wallet/limits">play limits</a>.
          Help is available at{" "}
          <a className="underline text-text-hi" href={helplineUrl} target="_blank" rel="noopener">{helplineLabel}</a>.
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <a href="/wallet/limits" className="rounded-md border border-warn/40 px-4 py-2 text-sm text-warn hover:bg-warn/10">
            Set a limit
          </a>
          <button onClick={dismiss} className="rounded-md bg-brand-500 px-4 py-2 text-sm font-medium text-ink hover:bg-brand-400">
            Continue playing
          </button>
        </div>
      </div>
    </div>
  );
}
