# MonoTrade

[Play MonoTrade](https://monotrade-pink.vercel.app) · [Vercel deployments](https://vercel.com/lakshya-02s-projects/monotrade/deployments) · [Git connection](https://vercel.com/lakshya-02s-projects/monotrade/settings/git)

MonoTrade is a real-time, browser-based multiplayer property-trading game for 2–6 players, plus solo practice against Pip. Build city sets, trade with friends, manage cash, bid at auctions and compete to be the final solvent player. The board is designed to remain playable on compact laptops and touch screens.

<img src="docs/board-final.png" width="900" alt="MonoTrade midnight tabletop with city properties, player pawns, illuminated skyline and central ivory dice">

## Play

- **Public Room** automatically finds an eligible public room or creates one. The 60-second countdown starts when two players are connected and cancels if quorum is lost.
- **Private Room** opens a separate create/join flow. Private lobbies have an invite code, visible roster and host controls for capacity, starting cash, turn length and auctions.
- **Practice vs Pip** starts a match against the bot. For solo play, create a private room and select Solo practice in Room settings.
- **Controls** include Space to roll or end a turn, T for trades, C for chat and Escape to close the mobile drawer. Select a tile to inspect it.
- **Sound** starts after interaction. The speaker mutes all audio. In Room settings, turn off Background music to keep the sound effects. The new original 64-second instrumental score *Harbour Lanterns* pauses when the tab is hidden. Dice, pawn arrival, auction opening and accepted trades have distinct, synchronized cues.
- **Responsive presentation** includes animated or still cinematic scenery, readable city names and flags, numbered pawns, touch-friendly board inspection, safe-area-aware controls and a focused chat composer that stays visible when the viewport shrinks. Reduced-motion and mute preferences are respected.

## Technology and architecture

| Layer | Technology |
| --- | --- |
| Client | HTML/CSS, vanilla JavaScript, Vite, SVG and optimized raster artwork |
| Rendering and audio | CSS/SVG 2.5D board, Web Animations, Web Audio, local MP3 and silent lobby video |
| Realtime backend | Node.js, Express, Socket.IO over WebSocket |
| State and recovery | Server-authoritative room/game engine, memory store locally, Redis and ioredis for distributed snapshots and coordination |
| Verification | Node test runner, Playwright (Chrome, Firefox and WebKit), private-room smoke and isolated multiplayer tests |
| Deployment | GitHub main, Vercel, PWA manifest and service worker |

The client sends intent, not authoritative balances or dice results. The server validates the caller, room and turn, applies a command to the room snapshot, and then broadcasts the committed state to authorized clients. The browser animates that result. The Redis-backed runtime coordinates multiple workers and recovers valid seats after a disconnect.

## Run locally

Use Node.js 24 and npm. From the repository root run

~~~sh
npm ci
npm run dev
~~~

Open [localhost on port 5173](http://localhost:5173). Vite proxies the Socket.IO WebSocket at `/api/socket` to the Node server on port 3000. To serve the production build locally, stop the development process, run `npm run build` and then `npm start`.

## Check a change

| Command | What it checks |
| --- | --- |
| `npm test` | Rules, auction and trade validation, room policies, movement and dice |
| `npm run test:e2e` | Gameplay and layouts in Chrome. Install Google Chrome and keep `npm run dev` running in a second terminal. |
| `node test/load.js` | Local multiplayer burst with 20 rooms, 100 players and 20 reconnects using in-memory storage |
| `node test/five-player.js` | One private game through victory on localhost port 3000. Pass a deployment URL to test a server you operate. Five clients compare snapshots through a timeout, reconnect, auction and trade. Accepted cash transfers accelerate debt so four players can declare bankruptcy. |
| `npm run build` | Production bundle including audio and artwork |
| `npm audit` | Dependency advisories including development tooling |
| `node test/redis-recovery.js` | Cross-server play and forced restarts. Set `REDIS_URL` to a disposable test Redis database first. |

For Firefox and WebKit, run `npx playwright install firefox webkit` and set `PW_BROWSER` to `firefox` or `webkit` before running `npm run test:e2e`. Run each suite separately to isolate public matchmaking. Music playback tests require Web Audio.

### Release verification (26 December 2026)

- **103** unit and socket tests passed.
- **98** applicable Chrome cases passed across the complete resumed suite; eight Apple-specific cases were run in WebKit instead.
- **14** WebKit checks passed (including iPhone and iPad touch profiles), plus **7** focused Firefox cases. The Web Audio context interruption check is not supported by this Windows WebKit build.
- The latest local production build passed two-browser private admission, dice, purchase, trade, chat, history and Back. A five-player match reached a unanimous winner after 32 rolls, six auctions and four bankruptcies.
- An isolated 100-player test passed across 20 rooms and 20 reconnects. Redis recovery checks passed for cross-worker play, stale credentials, crash recovery and full disconnect recovery. The dependency audit reported zero known advisories.

Browser-engine and device-profile testing is not the same as testing on physical macOS, iOS or Android hardware. Only ordinary gameplay is used for production smoke testing.

## Persistence

The server decides rolls, turns, ownership and trades. Local rooms use memory by default. Set `REDIS_URL` in the server environment for persistence. Never expose this secret to the client or commit it. Use a separate database or `ROOM_NAMESPACE` for testing.

In production, Redis saves versioned snapshots and publishes updates to connected servers. A match expires after seven days without a write. Keep the original browser tab open for its reconnect credentials. A player can refresh the tab to return. If the other players continue playing, the disconnected seat has a 60-second grace period. When all active humans disconnect, the match pauses. Waiting rooms allow 30 seconds to reconnect.

## Security model

- Passwordless guest seats use random 192-bit room-scoped reconnect credentials. The server stores SHA-256 digests, performs timing-safe comparison and rotates reconnect credentials. A bounded encrypted handoff allows retry of a lost join response without storing a usable bearer in room snapshots or Redis worker notifications.
- Browser WebSocket admission checks allowed origins and requires secure origins in production; non-browser clients still need valid membership for game actions.
- Server authority and command receipts reject invalid, repeated or out-of-turn mutations. Host actions, private chat and trades are restricted to the correct participants, and revoked seats cannot reuse their credentials.
- Payload sizes, command admission and room-abuse budgets are bounded. These application-level protections are not a guarantee against network-level DDoS; deployment-level capacity and monitoring remain separate concerns.
- Do not commit server secrets or test against production at load. Use isolated Redis and loopback load tests. Versioned room credential migration is forward-compatible on read; verify rollback compatibility before deploying an older server.

## Artwork and audio

The updated skyline, atmospheric lighting, property shading and game cues preserve the existing midnight tabletop identity. *Harbour Lanterns* is an original procedurally rendered stereo score, composed without samples or borrowed melodies. The source generator is [scripts/generate-harbour-score.mjs](scripts/generate-harbour-score.mjs); an optional local MP3 encoder is used only for regeneration, not bundled in the game. Fonts retain their individual SIL Open Font License files in [public/fonts](public/fonts).

## Deploy and manage access

The Vercel project **monotrade** tracks **lakshya-02/MonoTrade** on GitHub. The production branch is **main**. The project uses the repository root, Vite, the dist output directory and the Node entry point in `api/socket.js`. Production requires the server-side `REDIS_URL` supplied by the connected Redis store.

1. **Automatic deployment** — Push a tested commit to main. Check its GitHub deployment status and confirm the commit SHA in Vercel before testing the live game.
2. **Manual deployment** — Open Deployments, choose a production build and select Redeploy. To deploy a local checkout, sign in with the Vercel CLI, run `npx vercel link`, choose the existing monotrade project and run `npx vercel deploy --prod`. Local deployments can include uncommitted changes.
3. **Rollback** — Select a previous known-good deployment and use [Instant Rollback](https://vercel.com/docs/instant-rollback). Check room snapshot compatibility first. Rolling back code does not restore Redis data.
4. **Disconnect** — In the linked Git settings above, disconnect the repository to stop automatic builds. To revoke Vercel access to this repository as well, change repository access for the Vercel app in [GitHub installed apps](https://github.com/settings/installations). Keep other repositories selected if they still use Vercel.

After a release, create a private room in one browser, join in another, roll once and refresh the guest. Confirm both boards agree on balances, positions and turn order.
