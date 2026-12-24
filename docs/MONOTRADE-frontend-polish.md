# MonoTrade frontend polish — 24 December 2026

## Design and scope
- Preserve the currently approved board, city order, gameplay engine, existing seat security/reconnect and current working-tree changes. Do not copy RichUp assets or code; this is original MonoTrade.
- Design choice: compact premium single dark tabletop with richer jade/gold/cream accents based on Skydive notes; keep color-group bands distinct and labels readable. Favor existing art and layout rather than a complete rewrite. The new board treatment stays rectangular by tile/edge, without geographic silhouettes; color groups (e.g. France) carry the identity. Prices use legible, tabular type; owned property adds a distinct dark token/initial badge and owner-color cue without hiding group identity.
- Lobby: compact game-mode cards and clear button hierarchy. Keep instructions separate from play, use existing How to play panel and add useful concise visual guidance. Waiting room: left panel and board-center spacing compact, settings/cash/turn stay discoverable, preserve keyboard and small-screen reflow. Keep Back/Leave where appropriate.
- Chat: one accessible emoji button opens the existing curated board-game emoji picker; no permanent row. Keep drafts and recipient privacy, show accurate server feedback, diagnose delivery confirmation instead of trusting a timer. Practice/private/public must never leak cross-room or private messages. Fresh live private and practice browser delivery passed; intermittent failure not yet reproduced.
- The audit is a sampled reference, not a mandate to re-implement existing features. Defer new rule/map variants and voice. No unauthorized deployment or Git push.

## Implementation checklist
- [x] Chat delivery: reproduce timeout/error paths, then fix and add focused regression checks for broadcast, practice, private routing, retry/draft handling and emoji picker keyboard/focus behavior.
- [x] Board: test ownership badge accessibility and loss/transfer, color grouping, price fit; refine tile styles and responsive layout without changing positions or rules.
- [x] Lobby and rules: improve hierarchy, compact waiting panels and rules guide; check Quick Play/back/practice, mobile and 200% zoom, contrast, reduced motion.
- [x] Integrate and review scoped diffs, run npm test/build and full Chromium plus focused Firefox/WebKit regression checks. Record limitations and only deploy with authorization.

## Verified local candidate
- Canonical folder: Documents/ChatGPT/MonoPoly. The pre-change production assets `index-030PEdcU.js` and `index-BFXuk7k8.css` matched this checkout byte-for-byte; Desktop/MonoPoloy Game did not.
- Compact emoji picker, actual sender/room-bound chat receipts and safe retries. Pip is not a private message recipient. Fresh original public-style broadcasts, private and practice deliveries succeeded; reported intermittent Everyone failure was not independently reproduced.
- 82/82 unit and socket tests; 43/43 complete Chromium E2E against fresh dev server; 26/27 production build selected browser tests, with one expected dev-only source import in card modal fixture (passed in complete dev suite). Board + lobby focused Firefox/WebKit passed, and real 200% Chromium zoom on production build passed. Build successful; physical devices and Redis Lua-backed integration not yet tested.
- Production Vercel remains at prior deployed candidate; no new GitHub push or rollout in this pass.

## Table craft pass (2026-12-24)

Unslop (Damir Sokolovsky, CC BY 4.0), No UI Slop, Game UI Frontend, Game Feel, Modern Web Guidance, Ponytail and Playwright informed a restrained visual pass: quiet matte jade, one cream lobby action, consistent outlined utility icons, improved control focus/press feedback, upright ivory settled dice, and clearer event text. Preserve original art, maps, room rules and emoji picker. Existing instrumental and existing gameplay effects are mixed separately without new media or dependencies. Pac-Man was not found as an installed skill. No physical-device testing.
## Full-width table and geographic tiles (2026-12-24)

Use the entire available desktop width; keep the board square, with 12px outer gutters and responsive left/right panels. Wide room settings use two columns. Rounded homepage hero, six selectable pawn colors (legacy players retain existing pawn identities), native selects with clear affordances. Replace Sweden's yellow group with Austin, Boston, Chicago from the prior USA variant; position, price, group, rents and ownership stay unchanged. Natural Earth public-domain geographic outlines identify the property groups, with a uniform outside-facing price baseline across city, rail, utility and tax tiles. Increase existing audio mix loudness and retain mute/volume preferences; no media generated.
## Gameplay craft pass (2026-12-24)

Seat cards now expose the current turn, cash and deed count with consistent group-color indicators. Tall portrait phones use the unused area below the board for server-backed recent moves and Game history. Deed, Chance/Chest, auction and trade surfaces use the original tabletop palette, readable cash/rent/offer hierarchies and rounded controls. Trade fixes retain authoritative settlement and deadline; the mobile acceptance button is no longer obscured by bottom navigation, and keyboard Escape restores focus. No changes to board economics or server rules; DVR not touched. Browser/physical-device distinction remains important.
## Player review follow-up (2026-12-24)

Restore the original muted 10-second lobby video and all twelve pawn colors. Give players control over video motion and retain a still fallback for reduced-motion or small displays. Keep country silhouettes and augment with matching flag accents. Add original illustrated tax characters. New rooms use versioned bounded random tax (Income $150–250, Luxury $50–150, $10 increments, same expected costs), sampled once by the authoritative server; legacy rooms keep fixed tax. The waiting preview, match tiles and deed use identical shared ranges. Actual paid amount remains server-recorded, including reconnect and duplicate command handling.