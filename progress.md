Original prompt: Fix only the main game page board/layout/dice/sidebar issues. Do not redesign login, lobby, or settings. Use existing game state/socket logic. Attached screenshots and asset sheet are references only.

Notes:
- Started by auditing current files/screenshots.

2026-06-17: Reworked main game page toward reference: left brand/share/chat, centered board, right controls/players/properties; old topbar hidden.

2026-06-17: Added final game-room stylesheet loaded after board/dice CSS, verified the main game route at 1920x1080, 1600x900, 1366x768, 1280x720, and 1024x768. Board stays square with no page overflow; Roll Dice works and log records the roll. Skill Playwright client was attempted but blocked by missing bundled Chromium, so project Playwright with installed Chrome channel was used for visual QA.

2026-06-17: Tightened the main-game side UI without changing the map: left share/chat and right players/properties no longer stretch through empty viewport space, action bar is now compact/floating, and rough emoji UI icons were normalized to CSS/SVG-style icons. Verified at 1366x768 with Chrome-channel Playwright; roll still works and no console errors were reported.

2026-06-17: Polished the active board visuals: center map texture is darker/cleaner, tile icon chips and color strips are more consistent, and board/sidebar player markers now use unified round badge SVGs. Verified solo play at 1366x768 with Chrome-channel Playwright before/after dice roll; no console errors.

2026-06-17: Replaced the rough selected player icon with a cleaner pawn-style badge, changed the active game brand to Monotrade, reduced the board-center title to a small MONO mark, and replaced the Free Parking symbol with a proper parking P sign. Added an in-game Vote kick flow using real Socket.IO/server state: votes are counted server-side, passed votes remove the target, block reconnect, bankrupt them in the engine, and log the outcome. Verified build, server syntax, solo game UI at 1366x768, vote-kick with two browser contexts, and viewport sweep at 1920x1080, 1600x900, 1366x768, 1280x720, and 1024x768 with no console errors.

2026-07-11: Audited the Vite/vanilla JS + Socket.IO architecture. Root roll failure was a fire-and-forget emit with no request state, acknowledgement, timeout, or error recovery; duplicate CSS/window drag handlers also fought the hard-coded board transform. Added request IDs, server roll rejection/deduplication, a bounded client roll state controller, deterministic dice orientation mapping, direct marker movement, scoped socket cleanup, and stable token assignment.

2026-07-11: Added the variable-driven CSS 2.5D board camera (pointer/touch drag, wheel/pinch zoom, keyboard and reset), confirmed-result dice animation, deterministic stacked markers, and consistent token SVGs across lobby, board, sidebar, chat, log, and trade UI. Production build passes and 16 unit/rule tests pass. Browser playtest and responsive evidence remain in progress.

2026-07-11: Completed Chrome playtesting. Six Playwright E2E scenarios pass across 1920x1080, 1600x900, 1440x900, 1366x768, 1280x720, 1024x768, plus a 1024x600 short-height modal/drawer pass. Fixed issues discovered only visually: cyclic board width collapse, 400px inherited reset rail, short-height card face/static-position overlap, responsive drawer horizontal scrolling, and reset-control overlap with Jail. Evidence is under output/playwright/.

2026-07-11: Measured a real local roll at 1366x768: click-to-socket emit 19.4ms, emit-to-authoritative result 10.2ms, confirmed dice settle 690.3ms, seven-space marker movement window 762.1ms, total click-to-settled marker 1484.6ms. No browser long tasks or console errors were recorded. Remaining warnings are Vite's CJS API deprecation, the intentionally external Socket.IO script build warning, and Node's typeless-ESM warning in unit tests.

2026-07-11: Started brand/logo redesign pass. Added a shared Monotrade SVG mark/lockup helper, switched lobby/game/board brand surfaces toward the shared identity, refreshed favicon/manifest metadata, and upgraded token badges to polished coin-style SVGs. Visual QA is in progress.

2026-07-11: Completed brand/logo redesign QA. Production build and 16 unit tests pass. Captured lobby, waiting room, and solo game screenshots under output/ui-qa/brand-*-final/fixed-1366x768.png with no browser console errors. The skill web_game_playwright_client was attempted but could not resolve its own Playwright dependency, so project Playwright with Chrome channel was used for visual QA.

2026-12-19 — MonoTrade tabletop refresh

Requested a simpler tabletop game with public play, private invites and a responsive interface. Preserved the in-progress flat board, replaced the lobby, added local illustrations and fonts, consolidated the sidebar, and implemented public matching and countdowns. Fixed turn deadlines, buyer authorization, auction and trade decisions, and returning to the lobby. Updated the production service worker.

Verified 27 unit tests, 9 Chrome scenarios and a production build. Additional local Chrome checks covered a five-player match ending through surrender and an isolated fixed-roll purchase and auction. The production dice source is unchanged. Physical phones, long-running public load, and deployment were outside these checks.

2026-12-19 — Lobby motion and tabletop artwork

Added original token illustrations, city and utility icons, a house-and-dice logo, local Fredoka and Nunito fonts and a saved light/dark preference. Animated the two islands, coins, flag, windows, clouds and background dice. The board uses a quieter skyline with a balloon. The roll now settles over 1.05 seconds and End turn waits for token movement. Property cards explain rent and use the same artwork.

The build, 27 unit checks and 10 Chrome scenarios passed. Additional checks covered the production purchase and auction paths, 320px to 1920px layouts, and still versus animated scenes on both sides of the lobby. Captured a gameplay preview and a standalone background loop in output. The game renders the layered artwork directly. Physical phone testing and external deployment remain unchecked.

MonoTrade Vercel release

Published https://monotrade-pink.vercel.app from this checkout. Vite bundles the Socket.IO client and api/socket.js serves WebSockets. Added Practice vs Pip, private room controls, responsive side panels, trade and auction changes, and lobby video with illustrated fallback. The final local build, 33 unit tests and 12 browser checks passed. Two deployed checks verified bot practice and guest reconnect, a cash trade, surrender and a fresh room. Live Chrome confirmed 720p video and reduced-motion pause. The production dependency audit returned zero known issues. Room state is still held in process memory. See ANTIGRAVITY.md before scaling out.
