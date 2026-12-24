# MonoTrade beta repair plan

**Status:** Authorized production promotion completed and live smoke passed.
The deployed candidate is the modified Codex checkout based on `7617f4c`; Lakshya's
current map was retained. Remote main remains `8d441a0` (seven commits ahead).
The upstream changes were reviewed and key fixes carried into this candidate;
full Git reconciliation is still pending. No Git push or force-push occurred.
The remaining unchecked gates below are explicit limitations, not a claim that
all security, persistence, device or hosting scenarios have been verified.

MonoTrade is an independent game. Preserve its current city map, original art,
stable IDs, documented rules and existing working features. Treat Skydive as a
limited usability audit, reproducing reported defects before assigning causes.
The latest user-provided design ZIP is the visual reference. No campus branding,
third-party game assets/code, or voice chat.

## 1. Security, state and compatibility

- Keep the existing authoritative engine, versioned room snapshots and atomic
  Redis compare-and-save/event publication. Clients display accepted results only.
- Treat a copied room link as open-seat admission, not authority to reclaim a
  player. Use server-issued room/seat-scoped rotating credentials, private delivery,
  stale-token rejection and socket identity/seat/room/phase checks on all commands.
  Never expose credentials in shared state, event payloads, URLs or logs.
- Bound inputs and command IDs, persist per-seat idempotency/replay guards with
  room state, and prevent retries from applying financial or rule effects twice.
  Declare each event audience: room, trade participants or one seat. Filter
  private data and reject unknown recipients.
- Bound admission, commands, chat and pending work; protect active play from
  admission abuse. Hosting-provider traffic controls are separate from application
  throttles and must not imply network-DDoS immunity. No paid changes or live
  stress tests without authorization.
- Reconcile roster, listeners and UI state on repeated practice-to-private room
  transitions. Valid refresh/rejoin restores the authoritative roster, balance,
  turn, ownership and pending action; expired recovery offers a complete rejoin/
  lobby path.
- Preserve active-room settings, snapshot data and older serialized-room reads;
  introduce fields with safe defaults and verify Redis restart, compatible
  mixed-version reads/writes and rollback before rollout.

## 2. Multiplayer rules and pace

- Render public starts and auctions from an absolute deadline and server time;
  resync on refresh, reconnect and visibility changes. The server resolves once,
  checks eligibility at expiry and handles due transitions before late commands.
- Default new rooms to five-second auction bids while preserving existing room
  settings. Reset only on a valid higher funded bid, revalidate before settlement,
  retain the existing hard limit, and transfer/debit once.
- Vote kick requires at least three connected solvent humans, eligible
  non-target voters only, strictly more than half of those voters, one vote per
  player and cancellation when eligibility changes. Keep existing safeguards.
- Preserve recipient-acceptance trades, rechecking funds, terms, ownership,
  eligibility and expiry at acceptance; transfer atomically. Audit cards, rent,
  jail, buildings, mortgage, bankruptcy, timeouts and victory against documented
  rules. Preserve solo practice and stable map semantics.

## 3. Visual design, usability and original assets

- Use the user-approved ZIP's dark purple/teal/gold direction, coherent backdrop,
  typography, rounded controls, action hierarchy and readable contrast. Keep one
  visual mode with no light/theme toggle unless the approved ZIP explicitly
  requires otherwise. Respect reduced motion, keyboard/focus and 200% zoom.
- Keep the current user-authored city map and its original illustrations. Use
  screenshot/ZIP design inspiration for rounded elongated tiles, compact price
  badges, circular inner-edge flags, readable side orientation, distinct groups
  and a spacious central dice area while retaining stable board IDs, deed/cost
  information, token identifiers, original artwork and authoritative gameplay.
  No exact copying of competitor layouts, proprietary asset/code or marks.
- Keep balances and active-turn indicators visible on desktop and compact screens;
  add owner initials/icons alongside clear ownership bands. Preserve tile/deed
  inspection, organized owned property groups and building/mortgage indications.
  Use trade side panels or phone sheets with readable terms and accept/decline.
- Give routine card outcomes short toasts and durable audience-appropriate log
  entries; reserve accessible dialogs for actual decisions. Smooth bounded token
  movement and snap to authoritative positions after reconnect/interruption.
- Preserve useful lobby settings, practice, tutorial/rules and keyboard shortcuts;
  improve lobby status, curated emoji and safe chat text, keeping in-progress draft
  until confirmed. Keep artwork provenance with the candidate; distinguish actual
  new assets from remote historical notes.

## 4. Integration, verification and release

Remote main contains seven additional commits, including original artwork,
security/release provenance and cross-browser changes. Review and reconcile it
without discarding the user's map changes, reverting other working functionality,
or replacing current artifacts with obsolete files. Preserve the remote
`docs/BETA-RELEASE.md`, `docs/ASSET-NOTES.md` and `docs/ASSET-MANIFEST.json`
as historical records during integration; previous results and asset inventories
do not certify this restarted candidate. Do not force-push or rewrite shared
history. Retain a recoverable worktree and compatible data rollback.

| Check | Required coverage |
| --- | --- |
| Seats and isolation | Two through five humans; separate rooms; copied links, stale credentials, competing reconnects, unauthorized sockets; room, trade and private-message audiences. |
| Recovery and state | Repeated practice-to-private Pip transitions; refresh during waiting, movement, auction and trade; valid/expired sessions; brief disconnects; disposable Redis restart and old snapshot compatibility. |
| Rules and concurrency | Duplicate commands; simultaneous/late/invalid bids and trades; vote kick with two and three surviving humans, duplicate voters and eligibility changes; no-bid auction, cards, jail, rent, building, mortgage, bankruptcy, timeout and victory. One authoritative effect. |
| Timers | Clock skew, refresh, simultaneous public starts, eligibility loss, five-second new default, preserved existing setting, valid-bid-only reset and one settlement. |
| Map/UI/accessibility | User map unchanged; desktop/mobile, 200% actual browser zoom, keyboard/focus, reduced motion, single ZIP-derived design, readable board labels/flags/prices/ownership, dice, contrast, chat/trade/history and sound. |
| Security and integration | Focused room/engine tests, dependency audit, bounded local requests, disposable Redis restart/concurrency and remote history integration review. No production credentials or public-site stress. |

Run focused regression tests, then:

```sh
npm test
npm run test:e2e
npm run build
```

Record revision, exact browser/device or emulation, results, skips and limitations.
Before shipping, exercise a local production-build private match and document any
remaining high-priority risk. The user explicitly authorized direct deployment
from the tested local checkout; that production promotion and a private live smoke
are recorded below. Full Git reconciliation remains a separate outstanding task.
Never overwrite active-room data with stale snapshots.

## Implementation and verification checklist

Only mark completed after implementation and applicable testing in this checkout.
Retain older test results as historical, not evidence of this final candidate.

### P0: security and state

- [ ] Reproduce audit defects and preserve current working features.
  Evidence (current candidate): Repeat Pip, stale/expired state, unrelated packet, command retry and offline draft regressions pass; not every reported defect independently reproduced. Current map and original identity retained.
- [x] Verify open-seat invites, rotating reclaim credentials, obsolete socket
  rejection, tab privacy limitations and socket/room/seat/phase authority.
  Evidence (current candidate): `protocol-repair.test.js`, `roomPresence.test.js` and audit browser regressions cover ordinary copied invite, active-seat rejection, rotation/stale credentials, reconnect exact seat, membership and cross-room commands. Codex review handoff-ack fix limits prior credential to disconnected seat for 120 seconds. This is not an absolute browser-tab isolation or every-command security proof.
- [x] Persist bounded command IDs and replay guards; prove exactly-once effects.
  Evidence (current candidate): Local socket, `roomRuntime.test.js`, `roomPresence.test.js` and audit browser checks verified receipt bound/high-water, lost-ack repeat, payload fingerprint binding/rejection and single tested mutation effects; real Redis multi-worker persistence remains separate.
- [x] Verify explicit room/participant/seat event audiences and private isolation.
  Evidence (current candidate): `protocol-repair.test.js`, `backend-regression.test.js`, unrelated-packet audit regression and full five-seat private trade/no-bystander check passed.
- [ ] Verify input/admission/action/chat/pending-work limits; document hosting
  provider controls and limitations without claiming network DDoS immunity.
  Evidence (current candidate): Unit/socket discovery, reconnect, distributed abuse and loopback limit tests pass; hosting traffic-control configuration and live shared-network flood behavior are not verified.
- [x] Prove repeat practice-to-private roster correctness, reconnect/refresh and
  complete expired-session recovery.
  Evidence (current candidate): `audit-regression.spec.js` repeat Pip, expiry, completed match refresh and copied invite/sequence passed; five-seat reconnect and live guest refresh exact seat/tokens passed.
- [ ] Preserve settings and old snapshots; verify disposable Redis restart and
  compatible old/new server data reads, rollback and active rooms.
  Evidence (current candidate): Legacy serialized room fixture retained settings/deadline; mocked Redis lease/liveness tests cover crash reconciliation. Real Redis restart, active mixed-version and rollback rehearsal unverified.

### P1: rules and pacing

- [x] Verify server-time public countdown/auction deadline, one transition under
  refresh, clock skew and competing actions.
  Evidence (current candidate): Countdown refresh/restart, early wake and once-only timer settle tests plus full match timed expiry, reconnect, competitive deadline extension and auction settlement passed. Tested local clock/timer cases do not establish all production skew/failover conditions.
- [x] Verify new five-second bid default, existing-room settings, valid-bid-only
  reset, funded award and exactly-once debit/deed.
  Evidence (current candidate): New 5s, legacy 6s, invalid/pass deadline unchanged, hard-cap rules, concurrent bids and funded settlement covered by protocol/room/runtime/engine suites; full private five-seat match completed 11 auctions.
- [x] Verify vote minimum three connected solvent humans, strict majority, one
  vote each and cancellation on eligibility change.
  Evidence (current candidate): `voting.test.js` and `protocol-repair.test.js` real socket 3/5-seat quorum, duplicate/final-pair rejection and eligibility-loss cancellation pass.
- [x] Verify trade acceptance revalidation and atomic transfer, duplicate/stale/
  invalid bids and trades, simultaneous proposals.
  Evidence (current candidate): Funds/terms/ownership/eligibility guards inspected; focused engine/socket tests cover accepted, invalid, duplicate and simultaneous proposals/actions; competitive property-and-cash trade and no private leak verified by five-seat match.
- [x] Audit cards, rent, jail, buildings, mortgage, bankruptcy, timeout and victory;
  preserve solo practice and configured economics.
  Evidence (current candidate): `rule-matrix.test.js` covers street/transport/utility rent, GO/tax, building/selling, mortgage and jail/debt, existing engine tests cover cards/bankruptcy; full match 30 rolls, 11 auctions, 4 bankruptcies, timed expiry and one agreed winner. Practice and configured rules retained. No exhaustive proof of every possible sequence.

### P2: ZIP visual integration and usability

- [x] Match approved ZIP dark purple/teal/gold design, single mode, readable
  contrast, keyboard/focus and reduced motion; preserve user-authored map and art.
  Evidence (current candidate): ZIP-inspired single reviewed dark scene/gradient/art changes, old light preference ignored, keyboard/mobile presentation, nine-target layout and reduced-motion checks in local Chromium and focused browser engines; current map verified in live smoke.
- [x] Verify rounded/elongated tiles, price badges, inner circular flags, side
  labels, dice center, stable IDs, token positions and deed inspection.
  Evidence (current candidate): Reviewed generated board/piece styling and scoped current-map tile labels; `visual-review.spec.js` verifies keyboard Cusco deed/mobile sheet and ownership marker fixture; target-resolution board and dice tests passed.
- [x] Keep balance/turn indicators visible and compact, strong ownership marks,
  grouped deeds and trade panel/mobile sheet.
  Evidence (current candidate): UI integration tests covered target layouts, mobile deed and ownership cue, trade flow, `gameRulesView` unit portfolio grouping and current reviewed scene.
- [ ] Verify card/toast/history audience, accessible decisions, bounded movement
  and authoritative snap after reconnect/interruption.
  Evidence (current candidate): Card modal/mobile drawer, reduced-motion dice/roll readiness, refresh and authoritative reconnect checks pass; audience isolation checked for private chat/trades. Full card/toast/history-specific audience and movement interruption matrix not independently established.
- [x] Verify safe emoji/chat drafts, tutorial/lobby/shortcut/settings, audio and
  original asset provenance. No institutional branding or voice.
  Evidence (current candidate): Offline draft/confirmed echo, IME, settings and sound browser suites passed. Selected piece artwork, Quick Play/private/practice Back button and cancel/accept leave dialog verified (`visual-review.spec.js`). No institutional branding/voice introduced; remote historical artwork inventory preserved in remote history and not claimed as current candidate manifest.

### Final gates and release

- [ ] Reconcile remote seven commits, keep user's map/working changes and preserve
  remote release/provenance history without force-push.
  Evidence (current candidate): Seven upstream commits reviewed, key fixes carried over, original map unchanged in candidate. Local checkout still modified `7617f4c`, remote `8d441a0`; no Git push or force-push; full reconciliation pending. Production used direct working-tree deployment.
- [x] Execute two-to-five-player, isolated room, copied/reclaim, authorization,
  private data, concurrency, vote and rule matrix above.
  Evidence (current candidate): 81/81 unit/socket tests, isolated two-human browser and five-human real Socket.IO tests, separate rooms, copied token/reclaim, private audience, bid/trade concurrency, quorum/cancellation and rule matrix all passed. Five-seat harness completed 30 rolls, 11 auctions and four bankruptcies; winner globally agreed.
- [ ] Exercise repeat practice-to-private, all refresh stages, stale/valid sessions,
  disposable Redis restart and legacy snapshot compatibility.
  Evidence (current candidate): Pip repeat, waiting/auction/active rejoin, valid/expired refresh, game-over recovery and legacy snapshot fixtures pass. Production guest refresh exact seat/tokens passed. Real Redis restart not tested; not every refresh stage exercised independently.
- [x] Test desktop/mobile/browser engines, actual 200% zoom, keyboard/focus, reduced
  motion, ZIP layout/map/assets, chat/trade/history and message contrast.
  Evidence (current candidate): Full Chromium 30/30; local production build 12/12; Firefox/WebKit focused 6/6 each; actual isolated Chromium tab 200% zoom. Automated mobile-sized layouts and live desktop/mobile-sized smoke passed; physical devices and full Firefox/WebKit matrix not covered.
- [x] Complete final dependency audit, focused unit/browser checks, npm test,
  npm run test:e2e and npm run build; report exact outcomes and skips.
  Evidence (current candidate): 81/81 unit/socket, full Chromium 30/30, production-build 12/12, Firefox 6/6 focused and WebKit 6/6 focused, actual Chromium zoom 200%; full and omit-dev npm audit zero known vulnerabilities; build/diff passed. No physical hardware or real Redis restart verified.
- [x] Verify production-build local private smoke; after authorized production
  Vercel rollout, verify actual deployed revision and private live match.
  Evidence (current candidate): Production-build local private checks passed. Authorized Vercel `dpl_6nKgVLgdFQzUfj1VoBaWydXDyCez` READY/promotion; target public HTTP 200 served exact `index-DVua6sLi.js` and `index-K1kk5UWI.css`. Private desktop/mobile-size create/join/start/roll/guest refresh/map/Back smoke passed. Cleanup confirmation pending. No production protection change; temporary bypass revoked and zero verified.
- [x] Replace obsolete campus plan with this MonoTrade beta plan in the
  restarted checkout. Preserve previous revision in Git history.

### Final candidate evidence and deployment

- **Local candidate:** `7617f4c` plus uncommitted working-tree changes. Remote
  `origin/main` remains `8d441a0`. Seven upstream commits reviewed; key fixes
  carried over while retaining the user's current map. Full Git integration and
  shared release-history reconciliation remain pending; no push or force-push.
  Existing upstream release/provenance docs remain intact in remote history.
- **Tests:** `npm test` 81/81 unit and Socket.IO tests; full Chromium 30/30;
  local production-build 12/12; Firefox focused 6/6; WebKit focused 6/6;
  actual isolated Chromium tab zoom 200% reflow passed. These are automated
  browser and socket checks, not physical phone/Safari hardware coverage.
- **Full local match:** five real Socket.IO human seats driven by ordinary
  commands; timed expiry/reconnect, competitive bidding and private trade verified;
  30 rolls, 11 auctions and four bankruptcies, all five clients agreed on winner.
  `test/five-player.js` is the full-match harness.
- **Security review:** native Codex GPT-6.2-sol (medium, read-only) identified three
  blockers, fixed and covered by tests: 120-second reconnect handoff ack with
  previous credential restricted to disconnected seats; bound-payload fingerprint
  rejection for reused command IDs; expired worker lease/liveness reconciliation
  with mocked Redis. Real Redis restart/failover remains unverified. Both full and
  production-only (`--omit=dev`) npm audits reported zero known vulnerabilities;
  that result does not establish immunity from vulnerabilities or attack traffic.
  The production build and diff check passed.
- **Design:** ZIP-inspired dark purple/teal/gold single mode, generated art and
  rounded gradients. Original MonoTrade map and identities retained. Selected
  pawn artwork, visible Back controls and safe game-leave confirmation exercised.
- **Production:** Vercel deployment `dpl_6nKgVLgdFQzUfj1VoBaWydXDyCez` reported
  READY and was promoted to https://monotrade-pink.vercel.app under user approval.
  Public HTTP response was 200, serving the exact new assets
  `index-DVua6sLi.js` and `index-K1kk5UWI.css`. The deployment represents the tested
  modified checkout, not a newly pushed Git commit.
- **Live private smoke:** passed on isolated desktop/mobile-size browser sessions:
  create/join/start, two WebSocket connections, authoritative roll, exact guest
  seat/token recovery on refresh, current map and Back behavior. Private smoke
  cleanup confirmation is pending and must not be inferred from a passing smoke.
  Existing Vercel authentication stayed enabled; the single CLI-created temporary
  bypass was revoked and zero entries verified. No protection change.
- **Pending limits:** real Redis restart and mixed-version active-room rollout,
  hosting-provider traffic controls, physical devices, complete cross-browser
  matrix beyond focused Firefox/WebKit and every remaining edge/rule branch.
  Earlier Desktop, restart-baseline and remote-build test results are historical.


## Final mobile-polish release and live five-player check
- Deployed and promoted `dpl_6mCbPNXoywvwvyhfcYsSygXtUwns` at https://monotrade-pink.vercel.app/; exact public bundles matched local hashes. Mobile board fills 98% width; 40-space inspector and deed sheet, improved touch targets. Local 81/81 tests, focused Chrome 7/7, Firefox/WebKit 4/4 each, built smoke 4/4 and actual Chromium 200% zoom passed.
- Public isolated iPhone 13 browser simulation: 382x382 board, 40 inspectable cards, deed, Back confirmation and no page errors or overflow. Actual physical phone not tested.
- Final five isolated live browser clients completed a private UI match: accepted cash trade, actual authoritative dice roll, two competitive bids and auction settlement, refresh recovered guest seat and five tokens, four intentional QA surrenders produced host victory. Zero page errors; QA contexts closed. The earlier full competitive five-client socket match remains separate. No concrete blocker or further edits required.
- No Git push; real Redis restart, physical hardware, and provider traffic controls remain unverified.
