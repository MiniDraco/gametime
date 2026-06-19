export * from "./cards.js";
export * from "./messages.js";

/** Helpers used in both web and game-server. */
export const minorFromStr = (s: string): bigint => BigInt(s);
export const minorToStr = (b: bigint): string => b.toString();
