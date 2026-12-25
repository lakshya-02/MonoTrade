# MonoTrade

[Play MonoTrade](https://monotrade-pink.vercel.app) · [Vercel deployments](https://vercel.com/lakshya-02s-projects/monotrade/deployments) · [Git connection](https://vercel.com/lakshya-02s-projects/monotrade/settings/git)

Play a property trading game with up to six players or practice against Pip. Start in the upper left, move clockwise, collect city sets and bid on properties. Negotiate trades, build houses and keep enough cash to pay rent.

<img src="docs/board.webp" width="600" alt="MonoTrade at dusk with hand-painted pieces, a city skyline and a central dice tray">

## Play

- **Public Room** automatically finds an eligible public room or creates one. The 60-second countdown starts when two players are connected and cancels if quorum is lost.
- **Private Room** opens a separate create/join flow. Private lobbies have an invite code, visible roster and host controls for capacity, starting cash, turn length and auctions.
- **Practice vs Pip** starts a match against the bot. For solo play, create a private room and select Solo practice in Room settings.
- **Controls** include Space to roll or end a turn, T for trades, C for chat and Escape to close the mobile drawer. Select a tile to inspect it.
- **Sound** starts after interaction. The speaker mutes all audio. In Room settings, turn off Background music to keep the sound effects. The instrumental loop *Evening Market* pauses when the tab is hidden.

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

## Persistence

The server decides rolls, turns, ownership and trades. Local rooms use memory by default. Set `REDIS_URL` in the server environment for persistence. Never expose this secret to the client or commit it. Use a separate database or `ROOM_NAMESPACE` for testing.

In production, Redis saves versioned snapshots and publishes updates to connected servers. A match expires after seven days without a write. Keep the original browser tab open for its reconnect credentials. A player can refresh the tab to return. If the other players continue playing, the disconnected seat has a 60-second grace period. When all active humans disconnect, the match pauses. Waiting rooms allow 30 seconds to reconnect.

## Deploy and manage access

The Vercel project **monotrade** tracks **lakshya-02/MonoTrade** on GitHub. The production branch is **main**. The project uses the repository root, Vite, the dist output directory and the Node entry point in `api/socket.js`. Production requires the server-side `REDIS_URL` supplied by the connected Redis store.

1. **Automatic deployment** — Push a tested commit to main. Check its GitHub deployment status and confirm the commit SHA in Vercel before testing the live game.
2. **Manual deployment** — Open Deployments, choose a production build and select Redeploy. To deploy a local checkout, sign in with the Vercel CLI, run `npx vercel link`, choose the existing monotrade project and run `npx vercel deploy --prod`. Local deployments can include uncommitted changes.
3. **Rollback** — Select a previous known-good deployment and use [Instant Rollback](https://vercel.com/docs/instant-rollback). Check room snapshot compatibility first. Rolling back code does not restore Redis data.
4. **Disconnect** — In the linked Git settings above, disconnect the repository to stop automatic builds. To revoke Vercel access to this repository as well, change repository access for the Vercel app in [GitHub installed apps](https://github.com/settings/installations). Keep other repositories selected if they still use Vercel.

After a release, create a private room in one browser, join in another, roll once and refresh the guest. Confirm both boards agree on balances, positions and turn order.
