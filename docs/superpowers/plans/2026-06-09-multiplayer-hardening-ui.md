# Multiplayer Hardening And UI Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Strengthen reconnect/kick reliability and improve the dark multiplayer board-game UI without rebuilding the existing Vite/Socket.IO game.

**Architecture:** Keep the current vanilla JS SPA, Express/Socket.IO server, and authoritative `GameEngine`. Add small testable server helpers for room policy, then integrate them into existing socket handlers. Polish UI through existing CSS/components.

**Tech Stack:** Node.js, Express, Socket.IO, Vite, vanilla JavaScript, `node:test`, Playwright/Chrome verification.

---

### Task 1: Audit And Baseline

**Files:**
- Read: `claude.md`
- Read: `package.json`
- Read: `server/index.js`
- Read: `server/gameEngine.js`
- Read: `src/pages/lobby.js`
- Read: `src/pages/game.js`
- Read: `src/components/board.js`

- [x] Confirm architecture and current systems.
- [x] Run `npm run build`.
- [x] Run `node --test test/gameEngine.behavior.test.js`.
- [x] Identify scoped high-risk gaps: reconnect identity, kick bans, host transfer, lobby/board UI polish.

### Task 2: Room Policy Tests

**Files:**
- Create: `test/roomPolicy.test.js`
- Create: `server/roomPolicy.js`

- [ ] Add failing tests for reconnect token generation/validation.
- [ ] Add failing tests for preventing kicked players from rejoining.
- [ ] Add failing tests for host transfer after host removal.
- [ ] Implement the minimal helper functions.
- [ ] Run `node --test test/roomPolicy.test.js`.

### Task 3: Socket Integration

**Files:**
- Modify: `server/index.js`
- Modify: `src/main.js`
- Modify: `src/pages/lobby.js`

- [ ] Store room-scoped reconnect tokens returned by the server.
- [ ] Send reconnect tokens when joining/rejoining.
- [ ] Validate existing-player reconnects server-side.
- [ ] Add room ban checks after kicks.
- [ ] Transfer host when the lobby host leaves.
- [ ] Emit clear status events for kick, reconnect failure, and host transfer.

### Task 4: UI Polish

**Files:**
- Modify: `src/styles/index.css`
- Modify: `src/styles/lobby.css`
- Modify: `src/styles/game.css`
- Modify: `src/pages/lobby.js`
- Modify: `src/pages/game.js`

- [ ] Refine the original landing page toward a compact dark board-game shell.
- [ ] Replace alert-only public room action with a clear disabled/coming-soon panel state.
- [ ] Improve lobby settings presentation and host-only disabled states.
- [ ] Keep board as visual focus and side panels compact.

### Task 5: Verification

**Files:**
- Test: `test/gameEngine.behavior.test.js`
- Test: `test/roomPolicy.test.js`

- [ ] Run `node --test test/gameEngine.behavior.test.js test/roomPolicy.test.js`.
- [ ] Run `npm run build`.
- [ ] Run Chrome/Playwright checks for landing, lobby, board, and console errors.
- [ ] Document any remaining limitations.
