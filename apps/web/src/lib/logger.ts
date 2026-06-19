/**
 * Tiny structured logger. JSON in production for log aggregators; pretty
 * single-line in development.
 *
 * Usage:
 *   import { log } from "@/lib/logger";
 *   log.info({ userId, deposit: 5000 }, "deposit captured");
 *
 * In production, swap this implementation for pino + a transport. The API
 * stays the same so callers don't need to change.
 */
type Level = "debug" | "info" | "warn" | "error" | "fatal";
const PROD = process.env.NODE_ENV === "production";
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40, fatal: 50 };
const MIN: number = ORDER[(process.env.LOG_LEVEL as Level | undefined) ?? (PROD ? "info" : "debug")];

function emit(level: Level, ctx: object | string, msg?: string): void {
  if (ORDER[level] < MIN) return;
  const merged = typeof ctx === "string" ? { msg: ctx } : { ...ctx, msg: msg ?? "" };
  if (PROD) {
    console.log(JSON.stringify({ level, ts: new Date().toISOString(), ...merged }));
  } else {
    const colour = level === "error" || level === "fatal" ? "\x1b[31m" : level === "warn" ? "\x1b[33m" : "\x1b[36m";
    const reset = "\x1b[0m";
    const detail = Object.entries(merged).filter(([k]) => k !== "msg").map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(" ");
    console.log(`${colour}[${level}]${reset} ${merged.msg} ${detail}`);
  }
}

export const log = {
  debug: (ctx: object | string, msg?: string) => emit("debug", ctx, msg),
  info:  (ctx: object | string, msg?: string) => emit("info", ctx, msg),
  warn:  (ctx: object | string, msg?: string) => emit("warn", ctx, msg),
  error: (ctx: object | string, msg?: string) => emit("error", ctx, msg),
  fatal: (ctx: object | string, msg?: string) => emit("fatal", ctx, msg),
};
