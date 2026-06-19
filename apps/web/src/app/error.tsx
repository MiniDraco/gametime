"use client";

/**
 * Top-level error boundary. Renders a friendly recovery card and pings the
 * server with the error digest so it shows up in audit logs (without leaking
 * stack traces to the client).
 */
import { useEffect } from "react";
import { brand } from "@gametime/branding";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (error.digest) {
      void fetch("/api/log/client-error", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ digest: error.digest, message: error.message }),
      }).catch(() => undefined);
    }
  }, [error.digest, error.message]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-0 px-4">
      <div className="max-w-md text-center">
        <h1 className="font-display text-3xl text-text-hi">Something went wrong</h1>
        <p className="mt-2 text-text-mid">
          We've recorded the issue. Try again, or head back to the lobby.
        </p>
        {error.digest && (
          <p className="mt-2 font-mono text-xs text-text-lo">ref: {error.digest}</p>
        )}
        <div className="mt-6 flex justify-center gap-3">
          <button
            onClick={reset}
            className="rounded-md bg-brand-500 px-5 py-2 font-medium text-ink hover:bg-brand-400"
          >
            Try again
          </button>
          <a
            href="/lobby"
            className="rounded-md border border-surface-4 px-5 py-2 text-text-hi hover:border-brand-500"
          >
            Lobby
          </a>
        </div>
        <p className="mt-6 text-xs text-text-lo">
          Need help? <a className="underline" href={`mailto:${brand.config.support.email}`}>{brand.config.support.email}</a>
        </p>
      </div>
    </div>
  );
}
