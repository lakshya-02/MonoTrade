# MonoTrade agent guide

One canonical working checkout is the Documents/ChatGPT/MonoPoly project that matched the live Vercel build on 24 Dec 2026. Do not open or recreate the older Desktop `MonoPoloy Game` checkout. Its alternate art, documentation, and unmerged source are preserved in a local archive branch and backup. See `docs/MONOTRADE-frontend-polish.md` and `docs/MONOTRADE-consolidation.md` for scope and verification.

## Development and deployment

Run `npm ci` only when dependencies need restoring, then `npm run dev`. Default Vite client port is 5173 and Node server is 3000; override the local test ports using `VITE_PORT`, `SERVER_PORT`, and `PORT`. Keep `REDIS_URL` unset for local memory tests; production requires Redis. Run `npm test`, `npm run test:e2e`, and `npm run build`. Source-import fixtures require the Vite dev server; production-build smoke tests use the built static app via the Node server. Focused WebKit/Firefox, mobile widths and real Chromium browser zoom complement tests; do not claim hardware coverage. Never expose secrets or switch credentials. Do not push, deploy, buy credits, or change hosting settings without Lakshya's authorization. After deployment, verify the actual public asset hashes and live gameplay.

## Multiplayer and privacy

Server is authoritative for rolls, money, ownership, trade, turn and auction deadlines. `server/index.js` handles commands against authenticated socket/seat membership; `server/roomRuntime.js` writes versioned state and publishes scoped events. Preserve reconnect rotation and acknowledgement, command payload fingerprints, worker lease checks, bounded rate limits and room/seat/participant audiences. Chat receipts are short lived and retry by the same ID only after supported server capability. Never broadcast private messages or seat credentials. Do not automatically retry an unconfirmed mutation or use copied room links to reclaim seats. For Redis restart tests, use a disposable instance, never production. New rooms use taxRuleVersion=1 for server-sampled $150–250 Income Tax and $50–150 Luxury Tax in $10 steps; older rooms keep fixed tax. Persist engine snapshots compatibly and do not claim DDoS immunity.

## Art and UI

Use `server/board.json` for 40 spaces and `server/tokens.json` for identities (up to five players). Preserve the approved USA yellow property group, original artwork, Natural Earth-derived country silhouettes with national flag accents, all twelve visible pawn choices (legacy identities preserved), and single dark Jade & Gold palette unless Lakshya requests a change. Color-group and owner cues must remain distinguishable with visible symbols/initials. Keep compact board/chat, accessible separate rules/history, mobile inspector, mute and reduced motion. Validate keyboard focus, dialog behavior and desktop/mobile layouts. Do not copy proprietary RichUp assets or code. Preserve user changes and Git history; don't apply the archived alternative design wholesale.
