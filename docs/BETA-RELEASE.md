# MonoTrade beta release

MonoTrade retains original branding. No college or third-party board-game marks are used in the refreshed artwork. This release keeps the existing server-authoritative game and persistence design; it is not a new client-only game.

## Beta findings addressed

- **Lobby:** synchronize countdown from server time, use a monotonic client clock, and recheck qualification and deadlines before starting.
- **Auction:** retain the six-second standard opener and bounded bid extensions, with a 15-second total ceiling for standard-mode auctions. The server settles once and preserves the next turn and funded bids.
- **Game integrity:** enforce turn, ownership, funds, bankruptcy and victory on the server. Keep the latest five-player safety and auction tests from main.
- **Debt settlement:** card payments to other players are settled immediately. Any resulting negative balance has to be resolved before the affected player makes their next roll. A successful liquidation resumes that roll without paying the recipient twice. A forced jail release does not discard subsequent rent debt, and the alert updates after partial liquidation.
- **Voting:** require a genuine majority of eligible peers and at least two votes; the final pair cannot vote-kick each other. No unilateral host kicks during an active match. Duplicate and expired votes cannot remove players.
- **Identity and privacy:** share links locate rooms, not seats. Existing seat recovery requires a room-scoped reconnect token; same-instance active seat takeovers are rejected and successful reconnects rotate tokens. Private chat and trade terms go only to the participants; public financial updates remain visible to the room. No public socket IDs or reconnect tokens in snapshots.
- **Abuse resistance:** bound allowed events, payloads, per-connection/room/worker request bursts, pending work, and room creation. Redis uses atomic versioned saves, public directory limits and a capacity registry; chat dispatch avoids rewriting a full room snapshot. These application controls are not a guarantee against distributed network attacks or coordinated anonymous accounts.
- **Presentation:** original city-district board illustration, logo, 12 counters and property-type icons; rounded cards and panels, subtle dither, dark and light themes, sorted color/type portfolio, side trade inbox, game emojis, and smooth, interruptible pawn/dice movement with reduced-motion support. Asset provenance: ASSET-NOTES.md.

## Architecture and release gates

Vite frontend, Node/Express and Socket.IO for real-time state, Redis for versioned authoritative room state and cross-instance events. Vercel hosts the existing production deployment. Local tests use memory or a disposable Redis database, never production credentials or abuse traffic. Real device/browser coverage is distinct from automated desktop and mobile-size Chrome tests. With the configured 300-second function duration, clients must support reconnect rather than assume an indefinitely open connection.

## Remaining work

Voice chat is not in this release. A dependable cross-network voice feature needs authenticated room signaling, an opt-in mic, per-user mute, explicit disconnect cleanup and private relay infrastructure (TURN) configured and tested. Do not simulate voice chat with a microphone button that does not establish a real connection. Provider-edge DDoS protection, anonymous identity/Sybil resistance, full physical mobile-device and multi-browser testing remain separate follow-up work. Do not grant or expose production credentials for testing.
## Reference benchmark (Richup.io)

Observed normal private-room gameplay in Chrome: three ordinary turns, purchases, rent and bot moves; property deed details; read-only room rules; a second tab with the same guest was refused while the original seat was active. A separate browser encountered a Cloudflare human-verification challenge. No intrusive access, source copying, automated request flood or security probes were performed.

Visual takeaways: large and readable dice, quiet board center, short recent-action log, consistent text hierarchy and colored property ownership markers. Preserve MonoTrade's original visual identity, rules, original artwork and accessibility. Further visual concepts are separate from the tested release.

Public sources: [Richup privacy policy](https://richup.io/privacy-policy), [friendships and blocks](https://blog.richup.io/richup-v1-15-friendships-and-blocks/). These describe DigitalOcean hosting, Cloudflare security/Turnstile, optional authentication and logged-in-only rooms. Exact internal implementation and attack resilience are not publicly established.

Next security milestones: Vercel edge rate monitoring and carefully tuned WebSocket upgrade limits ([official rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)); shared Redis admission/action budgets that protect active play during admission abuse; optional server-side [Turnstile token validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) for suspicious new sessions without challenging valid reconnects. Avoid IP-only hard blocks on campus NAT and measure false positives before enforcement. No public-site stress or attack tests.
### Follow-up: shared traffic budgets

Independent static review identified public-room polling as a competing admission workload. The candidate now separates discovery, fresh admissions, unauthenticated token-shaped reconnect probes, verified reconnects, and seated match actions. It uses bounded Redis bucket slots, server time, all-or-nothing charging and idle expiration; only current authorized socket membership or an exact existing token reaches the corresponding reserve. Public list replies use a short per-worker cached, redacted array; on throttle or temporary failure the callback returns bounded stale data or an empty array. Quick-play reads fresh authoritative state. Existing deadline and disconnect work is not charged. This design intentionally bounds capacity and can still throttle unrelated users under collisions or severe abuse; it is not network-level DDoS immunity. Monitor usage, shared-network fairness and Redis latency before tuning any limits. The existing WAF monitor logs rather than blocks, with no plan upgrade.

The original image assets now have a reproducible file inventory in ASSET-MANIFEST.json; the 23 WebP images were decoded, checked at 128×128 with transparency, and visually reviewed at gameplay sizes in light and dark themes.
### Cross-browser release validation

The game now explicitly displays the server-authoritative settled die face after the 3D roll. This corrects an observed WebKit compositor error that showed the wrong or blank face despite the correct result. A portable browser test checks all six visible face values and pip counts, overlapping/cancelled dice animations, and reduced-motion mode. Keyboard focus enters and leaves mobile drawers, and pending trades restore prior focus after resolution. The mobile drawer heading uses the theme's readable text color.

Validated 69 unit/integration tests, production build, the local 100-client load check, 27 Chromium/Chrome and 27 Firefox browser tests, and 26 executable WebKit tests. The Windows Playwright WebKit engine lacks Web Audio, so one music capability test is intentionally skipped; this does not establish physical Safari or iPhone audio behavior. The two randomized practice-auction browser tests were stabilized by re-reading state only when a genuinely superseded action disappears, without relaxing auction ownership or clock assertions. Ten consecutive real WebKit practice auction runs passed. Test artifacts and production smoke logs are not shipped as application assets.