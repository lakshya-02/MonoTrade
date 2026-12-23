# MonoTrade beta repair plan

Scope reviewed against MonoTrade commit `a1c3aed`. These are proposed decisions and acceptance criteria. Recheck each against current main before implementing. Keep the public name MonoTrade. Any campus-inspired content must be fictional and use original artwork and names.

## A. Architecture and rules decisions

Keep the five-seat model. Vite serves the client. `src/main.js` and `src/network/transport.js` connect through Socket.IO at `/api/socket`. The Vercel function `api/socket.js` loads `server/index.js`. `server/roomRuntime.js` dispatches commands, serializes room state and atomically checks the Redis version, saves and publishes events. Local development uses memory by default. Keep one authoritative engine per room snapshot, including dice, cards, balances, deadlines, ownership and winners. Clients animate accepted results only.

No separate campus rulebook was supplied. Retain the current $1,500 default, $200 for passing GO, doubles and jail rules, buy-or-auction decisions, set bonuses, railroad and utility rent tables, and one solvent player winning multiplayer. Keep solo practice distinct. Before changing economics, confirm card-specific GO awards, whether a mortgaged sibling suppresses set rent, creditor treatment of improvements and the two-missed-turn elimination policy. Preserve existing rooms’ rules. Use engine tests as examples for the rules screen.

## B. Implementation order

Paths below use `server/` for backend modules and `src/` for client modules. Numbers refer to the beta findings.

### 1. Secure the authoritative foundation

- **7 • Seats and input.** `roomPolicy.js` already checks a rotating room/seat token. `index.js` receives proposed IDs. Treat a room link as discovery only. Bind new seats to server-issued guest identities, authorize each command against current socket membership, rotate credentials atomically on rejoin and reject prior sockets. Store the secret only in the issuing tab via `main.js`. Enforce payload bounds in `roomRuntime.js` before room reads. Test a copied invite, a stale token and concurrent reconnects. Only one socket should retain control.
- **8 • Voting.** `index.js` rounds half the non-target voters up, allowing a single deciding vote in a two-player game. In both server and `pages/game.js`, require at least three connected solvent humans, exclude the target and bots, and require strictly more than half of eligible voters. Retain the voter set. Cancel on membership changes, expire after 30 seconds, and apply a 60-second initiator cooldown. Record reason, count and outcome without credentials. Test self-votes, duplicates, disconnects and two remaining survivors. No invalid vote may bankrupt a player.
- **2 • Event audiences.** `index.js` sends trade proposals directly but broadcasts resolutions and dice results containing card text. Inventory every emitter including bot, timeout and rejoin paths against `transport.js`, `pages/game.js`, `components/chat.js` and `components/eventLog.js`. Use explicit room, participant-pair or individual recipients. Broadcast public financial effects only. Filter snapshots, logs and event payloads before publication. Default unknown private recipients to no delivery. Capture events with a bystander and another room. Neither may receive private data.
- **12 • Persistence and capacity.** Extend the existing `rollPolicy.js` request guard to state-changing commands using bounded per-seat command IDs persisted with the room revision. Preserve compare-and-save and retry only against current state. Enforce shared per-seat and per-source limits for joins, chat and actions. Configure provider traffic filtering and connection limits independently. App throttles cannot absorb a network DDoS. Track rejected commands, deadline lateness, Redis retries and reconnect failures without secrets. Test duplicate submissions across two workers and restart through `test/redis-recovery.js`. Verify recovery across the function duration configured in `vercel.json`.
- **1 • Lobby timing.** `pages/lobby.js` subtracts local wall time directly from `startsAt`. Include server time in all join and countdown packets. Establish a monotonic client countdown from the server delta and resync on visibility changes and reconnect. In `index.js`, start 15 seconds when two connected humans qualify, keep the deadline on additional joins, clear below two or on privacy change and restart from 15 when eligible again. Recheck at expiry. In `roomRuntime.js`, process due transitions before accepting late commands. Test clock skew of ±120 seconds, early wake, refresh and simultaneous starts. Exactly one match should launch.

### 2. Rules and multiplayer behavior

- **11 • Rule parity.** Trace `gameEngine.js` through `board.json`, `boardData.js`, `cardData.js`, `practice.js` and command guards. Add fixtures for the third double, third failed jail roll, debt recovery, card moves, mortgaged rent, equal building, transfers and final bankruptcy. Verify conservation of player-to-player payments and unique ownership. Explain the approved outcomes and actual room settings in a keyboard-accessible rules dialog reachable from `pages/lobby.js` and `pages/game.js` using `utils/gameRulesView.js`.
- **3 • Auctions.** Current default is six seconds. Trial five seconds in new rooms after timed mobile checks. Update `roomPolicy.js`, `gameEngine.js`, `pages/lobby.js`, `pages/game.js` and `components/auctionModal.js` together. Preserve old settings. A valid higher funded integer bid resets the full window. First committed bid wins ties. Keep committed bids on disconnect, preserve the deadline while humans remain and revalidate funds before sale. Pause the turn clock while bidding. Resolve once on expiry or sole remaining leader. Test identical concurrent bids, pass, last-second refresh and late bids. Verify one debit, deed and new turn clock.
- **6 • Trade agreement.** `gameEngine.js` currently allows recipient acceptance of a sent proposal. Give each offer a revision and both parties explicit confirmation of the displayed terms. Counteroffers invalidate approvals. Revalidate ownership, funds, development restrictions, eligibility and expiry on final commit. Cancel stale deals. Update `index.js`, `practice.js` and `components/tradeModal.js` together. Use an adjacent panel or mobile sheet showing both cash and deed lists. Test a changed balance between confirmations and replayed acceptance. No partial transfer.
- **9 • Chat and voice.** Keep the 200-character bound in `index.js`. In `components/chat.js`, use text nodes, curated property and reaction emoji, visible recipient and accessible contrast. Reject invalid targets and throttle repeated messages. Verify private delivery, literal markup and muted users. No microphone capture or voice transport was found. Keep it off pending approval. If enabled, use opt-in WebRTC media, authorized room signaling, explicit mute and speaking indicators, stop tracks on exit and require consent before resuming. Test denied permission and reconnect.

### 3. Interface and accessibility

- **4 • Portfolio.** `pages/game.js` sorts by position. Share one grouping helper in `utils/gameRulesView.js` with `components/tradeModal.js` and `components/propertyCard.js`. Show named color sets in board order, completion counts, then railroads and utilities. Test shuffled acquisitions and transfers at desktop and phone widths. Preserve mortgage and improvement labels.
- **5 • Dialogs and themes.** Refine `components/cardModal.js`, `propertyCard.js`, `styles/index.css`, `lobby.css`, `game.css` and `game-room.css`. Use near-black surfaces, low-opacity dither away from text, rounded cards, one strong title, effect and action, and a short spring entrance. Preserve light surfaces, readable public messages, modal focus return and reduced motion. Test keyboard dismissal, stacked card and purchase decisions, 200% zoom and 4.5:1 body text in both themes.
- **10 • Movement.** Trace `controllers/diceRollController.js`, `components/board.js`, `utils/boardPositionMap.js`, `pages/game.js`, `styles/board.css` and `table-layout.css`. Animate consecutive tile centers with bounded total duration. Cancel on newer state, rejoin or resize and snap to the authoritative tile. Test GO wrap, jail jumps, rotation during movement, reduced motion and a late previous result.

### 4. Assets and polish

- **13 • Campus identity.** Prototype original library, canteen, shuttle and hostel illustrations in `public/pieces/` with consistent silhouettes and distinct pawn markings. Keep existing board IDs stable. Coordinate `tokens.json`, `utils/playerIdentity.js`, `tileIcons.js`, `brand.js`, `public/monotrade.svg`, `public/sw.js` and `audio/soundManager.js`. Keep the video silent, music optional and turn cues short. Check five overlapping pawns, theme contrast, missing assets and mute persistence. Obtain clearance for SRM branding, official marks and any recognizable campus imagery before public use.

## C. Release checks

These are checks to run, not results.

| Scenario | Starting point | Pass condition |
| --- | --- | --- |
| Two humans, two tabs, refresh | `test/game-ui.spec.js`, `roomPolicy.test.js` | Distinct seats, one reconnect owner, no two-player kick |
| Three to five humans plus bystander room | `publicRooms.test.js`, `settings.spec.js`, private Socket.IO match | One start, isolated messages, valid quorum, timed auction, trade, bankruptcy and one winner |
| Race, abuse and restart | `roomRuntime.test.js`, `redis-recovery.js`, `load.js` | Duplicate or expired actions rejected, persisted balances and deadlines recover. Use disposable Redis and isolated local loads |
| Solo and Pip | `practice.spec.js`, `mechanics.test.js`, `gameEngine.behavior.test.js` | Bid, card, rent, debt and next turn follow configured rules |
| Chrome, Firefox and WebKit | `game-ui.spec.js`, `lobby-layout.spec.js`, `sound.spec.js` | Both themes, portrait, landscape, keyboard, reduced motion and supported audio work |

Version new snapshot fields, default missing values safely and rehearse old-room reads on two workers. Deploy compatible readers before new writers. Avoid converting active rooms mid-game. Run focused tests, then `npm test`, `npm run test:e2e` against local dev and `npm run build`. Verify the GitHub SHA on Vercel and play a private match. For rollback, disable new writes first and restore the last compatible deployment. Never overwrite active room data with an earlier snapshot.

## D. Main game mode handoff

Implement the approved milestones in order against current main. Reproduce each defect, add a focused regression check and preserve existing room compatibility. Keep the public MonoTrade branding and avoid any institutional marks. Run the release matrix with real multiplayer clients, use private rooms for live smoke checks and keep load and abuse tests isolated. Report commit, deployment, observed results, skipped coverage and remaining risks.
