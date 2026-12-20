# MonoTrade

Run npm ci, then npm run dev. Vite serves the client on 5173 and proxies /api/socket to the Node server on 3000. Run npm test and npm run test:e2e with Chrome installed. Verify npm run build before pushing main to lakshya-02/MonoTrade, which deploys to the linked Vercel project.

## Multiplayer

server/index.js applies one command at a time to a room. Keep handlers synchronous and record absolute deadlines in room.deadlines. server/roomRuntime.js commits a versioned snapshot and publishes events atomically. Only the server may decide ownership, money, trades, rolls, or timers. Never send room snapshots or reconnect tokens to other players.

Production requires REDIS_URL. Local development uses memory unless this environment variable is present. Never expose it through Vite. Run node test/redis-recovery.js with REDIS_URL set to test two separate processes, including forced termination. Tests use a unique key prefix. Keep persisted engine data serializable and preserve compatibility when changing the snapshot format.

A running match expires after seven days without a write. When all active humans disconnect the game pauses. When others keep playing, a disconnected seat has 60 seconds to return. The browser keeps its reconnect token in session storage. The lobby grace period is 30 seconds.

## Art and gameplay

Use server/board.json for the 40 spaces and server/tokens.json for color choices. The room limit remains five. Verify mobile and desktop layouts, reduced motion, both themes and muted audio. Keep the lobby video silent. Purchase history belongs in Activity and beneath the dice.
