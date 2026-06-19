/**
 * Game catalogue surfaced in the lobby.
 *
 * Add a game by appending a row here AND implementing its engine in
 * apps/game-server/src/games/<id>/. The lobby card and routing are
 * generated from this list — no other web-side change needed.
 */
export const games = [
  {
    id: "holdem",
    kind: "poker" as const,
    label: "Texas Hold'em",
    short: "Hold'em",
    blurb: "The classic. No-limit and pot-limit cash tables.",
    minPlayers: 2,
    maxPlayers: 9,
    enabled: true,
    art: "art-holdem.svg",
  },
  {
    id: "omaha",
    kind: "poker" as const,
    label: "Pot-Limit Omaha",
    short: "PLO",
    blurb: "Four hole cards. Bigger pots, sharper edges.",
    minPlayers: 2,
    maxPlayers: 9,
    enabled: true,
    art: "art-omaha.svg",
  },
  {
    id: "stud",
    kind: "poker" as const,
    label: "7-Card Stud",
    short: "Stud",
    blurb: "Old-school stud. No community cards, fixed limit.",
    minPlayers: 2,
    maxPlayers: 8,
    enabled: true,
    art: "art-stud.svg",
  },
  {
    id: "blackjack",
    kind: "table" as const,
    label: "Blackjack",
    short: "BJ",
    blurb: "Vegas rules. 6-deck shoe, dealer stands on soft 17.",
    minPlayers: 1,
    maxPlayers: 1,
    enabled: true,
    art: "art-blackjack.svg",
  },
  {
    id: "slots",
    kind: "slots" as const,
    label: "Slots",
    short: "Slots",
    blurb: "5-reel video slots with a published RTP.",
    minPlayers: 1,
    maxPlayers: 1,
    enabled: true,
    art: "art-slots.svg",
  },
] as const;

export type GameId = (typeof games)[number]["id"];
export type GameKind = (typeof games)[number]["kind"];
export type GameMeta = (typeof games)[number];

export const gameById = Object.fromEntries(
  games.map((g) => [g.id, g]),
) as Record<GameId, GameMeta>;

export const enabledGames = games.filter((g) => g.enabled);
