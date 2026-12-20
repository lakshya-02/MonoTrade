# MonoTrade handoff

Continue in this checkout. Read the current diff and progress.md before editing. Preserve unrelated local work. MonoTrade is an original multiplayer property game. Richup inspired the spacing and interaction flow. Keep the existing assets, city map, two themes and guest play. Leave Discord and mandatory login out.

## First priority — reliable matches

The Vite client and Node game engine share this repository. Vercel project monotrade serves the client and api/socket.js exports the Socket.IO HTTP server. The client and server both use /api/socket over WebSocket. Room maps, timers, reconnect tokens and auction state currently live in process memory. Verify a full match across at least two function instances and beyond the 300-second connection window before describing hosting as durable. A short two-browser check cannot prove that. Evaluate a single authoritative persistent game host or a shared transactional room store with broadcasts, expiry, replay protection and one owner for each deadline. Preserve server validation and private room isolation. Obtain cost approval before provisioning paid infrastructure.

## Practice and game mechanics

1. Start with Practice vs Pip. Exercise buying, declining, the auction clock, rent, doubles, jail, debt, trades, surrender, a dropped connection and a rematch. Pip uses engine actions in server/practice.js. It buys, bids and answers trades. Consider building and initiating fair trades next. Keep solo practice available.
2. Verify the three-column desktop board and mobile drawers. Check the newest activity under the dice, the complete Activity panel, the property deed, bid increments and a two-sided exchange. Keep player actions available at small heights.
3. Review the local 720p lobby loop in public/lobby.mp4. It has audio after interaction. Mobile and reduced-motion modes use illustrated fallbacks. Preserve user mute and theme settings.
4. Use npm ci, npm run build, npm test and npm run dev. In a second terminal run npm run test:e2e against localhost:5173. Vite proxies to localhost:3000. The card fixture imports source directly, so run the full suite on Vite. For deployment checks set PLAYWRIGHT_BASE_URL to https://monotrade-pink.vercel.app and run the practice and two-player tests only. Verify public rooms using isolated test infrastructure. Do not overwrite the live deployment without release authorization.

Report the test evidence, remaining limits and changes in plain language.
