# game-server

Authoritative real-time game engine for gametime. Single Node process serving Socket.IO. Owns:

- Hand lifecycle (deal, bet, fold, settle) for poker variants
- Round lifecycle for blackjack
- Spin lifecycle for slots
- RNG with commit/reveal (`src/core/rng.ts`)
- Wallet movements via the shared ledger (`src/core/ledger-client.ts`)

## Layout

```
src/
├── index.ts                # http + socket.io server, message dispatch
├── core/
│   ├── auth.ts             # verifies JWT minted by web app
│   ├── rng.ts              # CSPRNG + commit/reveal + audit log
│   └── ledger-client.ts    # postBet / postPayout / postRake helpers
├── middleware/
│   └── rateLimit.ts        # token-bucket per (user, ip)
└── games/
    ├── poker/
    │   ├── handler.ts      # routes poker.* messages
    │   ├── engine.ts       # TODO — betting + dealing for hold'em/omaha/stud
    │   ├── eval.ts         # TODO — 7-card hand evaluator
    │   └── room.ts         # TODO — table state, side pots, turn timers
    ├── blackjack/
    │   ├── handler.ts
    │   └── engine.ts       # TODO — shoe, dealer logic, splits, doubles
    └── slots/
        ├── handler.ts
        └── reels/          # TODO — certified paytables (per-machine)
```

## Status

The Socket.IO transport, auth, RNG primitives, ledger seam, and message dispatch are wired. Each game's engine is stubbed and currently replies `not_implemented` so the rest of the system can be exercised end-to-end.

Engines are next, in this order:
1. **Blackjack** — simplest game loop; proves the wallet/bet/payout cycle.
2. **Slots** — also single-player, exercises the certified-paytable seam.
3. **Texas Hold'em** — hardest, needs side pots + timers + disconnects.
4. **Pot-Limit Omaha** — reuse Hold'em's machinery, change deal size + bet sizing.
5. **7-Card Stud** — reuse evaluator, swap dealing pattern, add bring-in.

## Running

```bash
pnpm install
pnpm --filter @gametime/game-server dev
```

Requires the web app to be reachable at `APP_URL` (CORS) and a shared `GAME_SERVER_INTERNAL_TOKEN`.
