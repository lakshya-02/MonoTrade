# Technical Handover & System Specification — Monopoly Online

Welcome, Claude! This document provides a complete engineering reference, architectural map, and prioritized developer backlog to transition the development of the **Monopoly Online** multiplayer board game.

This project is built from scratch with high-fidelity animations, a sleek dark glassmorphic UI, real-time Socket.IO synchronization, and synthesized Web Audio effects. It takes deep inspiration from `richup.io` but maintains a unique sci-fi/glassmorphic aesthetic.

---

## 📁 System Architecture & Directory Layout

The codebase is split into a **Node.js/Socket.IO backend** and a **Vite/Vanilla JS frontend**, structured as follows:

```
MonoPoloy Game/
├── index.html                  # Main SPA entry HTML with asset imports & viewport setup
├── vite.config.js              # Vite dev proxy configuration routing socket traffic to port 3000
├── package.json                # Project dependencies, dev servers, and build targets
├── server/                     # Authoritative Node.js Game Server
│   ├── index.js                # Express & Socket.IO network orchestrator & session manager
│   ├── gameEngine.js           # Full state machine logic, trade, auction, and rules compiler
│   ├── boardData.js            # Indian/Global high-fidelity property descriptions (0-39 spaces)
│   └── cardData.js             # Chance & Community Chest action decks
└── src/                        # SPA Frontend Architecture
    ├── main.js                 # SPA client entry-point, global state stores, and SPA hash router
    ├── audio/
    │   └── soundManager.js     # Synthesized Web Audio API sound effects (no external assets)
    ├── pages/
    │   ├── lobby.js            # Landing page, emoji avatar selector, and Waiting Room
    │   └── game.js             # Active game page, event wireframe, UI layouts & timing
    ├── styles/                 # Theme-tailored styles (loaded dynamically or via index.css)
    │   ├── index.css           # Global tokens, resets, variables, and animations
    │   ├── lobby.css           # Glassmorphic waiting card, rotating blobs, and grids
    │   ├── game.css            # 3-column SPA layout grid (Left: Events, Center: Board, Right: Player info)
    │   ├── board.css           # 11x11 responsive CSS Grid board layout
    │   └── dice.css            # 3D CSS transform-style: preserve-3d cube styles
    └── components/             # Dynamic JS Component Nodes
        ├── board.js            # Board drawer, token placements, and property markers
        ├── dice.js             # 3D cube rolls, dot-maps, and roll triggers
        ├── playerPanel.js      # Sidebar listing active players, balances, and offline indicators
        ├── eventLog.js         # Reactive game activities panel
        ├── chat.js             # High-fidelity real-time sidebar messaging
        ├── tradeModal.js       # Two-way property & currency trade generator
        ├── auctionModal.js     # Bid-raiser, quick increments, pass control & countdown timer
        └── propertyCard.js     # Glassmorphic deed details modal (Houses, hotel, rents, mortgage)
```

---

## ⚙️ Core Subsystem Details

### 1. Server-Authoritative State Engine
The client is **dumb**; all game logic (dice outcomes, player movement, bank balances, ownership transfers, house construction, and mortgage states) resides inside `server/gameEngine.js`. 
- Every player action (e.g., rolling dice, purchasing a property, placing an auction bid) is sent as a socket event to the server.
- The server validates the action against the current active phase, runs the state changes, and broadcasts the updated `gameState` via the `game-state-update` or specific resolution events.

### 2. Durability & Reconnection Protocols
To ensure the game is extremely resilient against page refreshes or network drops, a highly durably cached connection protocol was designed:
* **Per-Tab Identifiers**: The client generates a unique `playerId` on first boot, cached inside `sessionStorage.getItem('monopoly_player_id')`. Using `sessionStorage` instead of `localStorage` ensures that opening multiple tabs in the same browser generates distinct player sessions for local playtesting, while remaining completely durable against page refreshes.
* **Lobby Grace Period**: If a player disconnects while in the Waiting Room lobby, the server starts a **5-second grace period timer**. 
  - To prevent a Socket.IO circular serialization crash (which throws a `RangeError: Maximum call stack size exceeded` in `is-binary.js` if the Node.js `Timeout` is stored directly on the player object), these timers are kept inside a separate `lobbyDisconnectTimers` Map keyed by `${roomCode}_${playerId}`.
  - The offline player's lobby card dims immediately (`opacity: 0.55`) and displays an `(offline)` label.
  - If the player reconnects within 5 seconds, the disconnect timer is cleared, and their active lobby state is seamlessly restored. If they fail to return, they are removed from the lobby.
* **Active Game Reconnection**: If a player refreshes during an active game session:
  - The client re-establishes the socket connection and automatically emits `join-room` with their persistent `playerId` and the current `roomCode` gathered from the SPA hash URL (`#game/ROOMCODE`).
  - The server interceptor re-maps the new socket ID to the existing player record, sets `isConnected = true`, and emits `room-joined` back with the complete `gameState`.
  - The client SPA parses the state, completely rebuilds the board grid, places player tokens, sets up active trade or auction modal overlays, and displays a toast reading `⚡ Reconnected successfully!`.

### 3. Audio Synthesis (SoundManager)
All retro-arcade audio cues are created programmatically using the browser's **Web Audio API** (`src/audio/soundManager.js`). This eliminates external asset dependencies:
- **Dice Roll**: A filtered white noise burst with a rapid decay envelope simulating rolling dice.
- **Purchase**: A bright metallic "cha-ching" using two quick ascending sine wave oscillators (C5 then E5).
- **Rent**: Descending coin drop sounds with subtle pitch variation.
- **Victory**: Bright, triumphant ascending major chord chimes.
- **Button Click / Cards / Turn Start**: Soft, highly stylized chimes.

---

## 🔎 Dice Mount Rationale (Where is the Dice?)

If you enter the game and wonder **where the 3D dice are**, here is how they are mounted and how to resolve visual layout issues:

1. **Mounting Point**: The dice and the "🎲 Roll Dice" button are loaded directly inside the empty **center** of the 11x11 grid board.
2. **HTML Structure**: In `src/components/board.js`, `createBoard` appends a wrapper `<div class="board-center-dice" id="board-dice-slot"></div>` inside the `.board-center` element.
3. **Lifecycle Fix**: In the original implementation, the dice slot could not be mounted because `document.getElementById('board-dice-slot')` was called in `game.js` *before* the parent element was appended to the document body, returning `null`. This was resolved by querying the local document fragment before DOM insertion:
   ```javascript
   const diceSlot = page.querySelector('#board-dice-slot');
   if (diceSlot) {
       createDice(diceSlot);
   }
   ```
4. **Current Status**: On initial clean page load, the 3D cubes are mounted and ready. 
   > [!NOTE]
   > The "🎲 Roll Dice" button is context-sensitive. It is disabled by default unless it is explicitly your turn and the game phase is set to `roll`. On re-joining or during initialization ("Synchronising..." topbar state), the button remains disabled until the server updates the active turn.

---

## 🛠️ Prioritized Backlog of Pending Work

Here is the master list of tasks that require immediate attention to polish the game loops and handle corner cases:

### 🔴 Blocker: Interactive Board Tile Click Listeners
* **Problem**: Currently, clicking on any property space on the board does not open the deed card modal.
* **Why**: In `src/pages/game.js`, `createBoard` is called with a click callback:
  ```javascript
  createBoard(boardArea, gameState, (clickedSpace) => { ... });
  ```
  However, `createBoard` in `src/components/board.js` only takes **two** arguments (`container, gameState`) and completely ignores the callback! Furthermore, the individual tiles created in `buildTile` do not have any click event listeners bound.
* **Solution**: 
  1. Update `createBoard` in `src/components/board.js` to accept `clickCallback` as the third parameter:
     ```javascript
     export function createBoard(container, gameState, clickCallback)
     ```
  2. Inside `createBoard`, when iterating through the 40 spaces to build tiles, bind a click listener to the `el` of property tiles:
     ```javascript
     el.addEventListener('click', () => {
       if (clickCallback) clickCallback(space);
     });
     ```
  3. Ensure that non-purchasable tiles (like GO, Income Tax, Chance, Community Chest) either show customized informational cards or ignore clicks gracefully.

### 🟡 High Priority: Circular SVG Turn Timer Synchronization
* **Problem**: During active game reconnections, the client's circular countdown timer resets to `90` or gets out of sync with the server's authoritative 90-second turn timer.
* **Solution**: 
  - Ensure the server regularly broadcasts a tick interval or includes `turnTimer` in the standard game state updates.
  - In `src/pages/game.js`, update `updateLocalState` to read the server's remaining seconds directly and adjust the SVG dash-offset synchronously rather than relying purely on an isolated client-side `setInterval`.

### 🟢 Medium Priority: Auto-Dismissing Reconnection Toast UX
* **Problem**: The `⚡ Reconnected successfully!` banner is highly visible but sometimes lingers on the screen depending on connection stability.
* **Solution**: Refactor `showToast(text, duration)` inside `src/pages/game.js` to utilize highly reliable CSS transitions. Ensure that when a toast is spawned, it gets a reliable self-destruct timeout that triggers an `.out` class fade and safely cleans itself out of the DOM.

### 🟢 Low Priority: Simulated High-Latency Mechanics Verification
* **Problem**: Advanced loops like trading properties or multi-step bidding in auctions haven't been exhaustively stress-tested under high latency.
* **Solution**: Use Chrome DevTools Network conditions panel to throttle the connection to Slow 3G / high latency and verify that Socket.IO events queue correctly and that UI states (disabled bid buttons, pending approvals) prevent double-submissions.

---

## 🚀 Getting Started & Local Running Guide

To run the project locally and begin debugging, follow these simple steps in your shell:

1. **Install Dependencies**:
   ```powershell
   npm install
   ```
2. **Start Dev Server**:
   This runs the Node.js server on port `3000` and the Vite dev server on port `5173` concurrently:
   ```powershell
   npm run dev
   ```
3. **Open Playtest Tabs**:
   Navigate to `http://localhost:5173/` in two or more separate tabs/browser windows to test full multiplayer lobbies, invite link routing, and real-time board movements.

Happy coding, Claude! You are equipped to build the ultimate Monopoly multiplayer experience!
