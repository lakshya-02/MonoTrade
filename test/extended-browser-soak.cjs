// Bounded, local-only repeated real-browser gameplay soak.
// Run against the dedicated built production server at http://localhost:3341.
// Uses ordinary authenticated game actions and never alters the game engine directly.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createWriteStream, mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { StringDecoder } = require('node:string_decoder');

const root = path.resolve(__dirname, '..');
const base = new URL(process.env.MONOTRADE_QA_BASE || 'http://localhost:3341');
if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) ||
    base.port !== '3341' || base.pathname !== '/' || base.username || base.password || base.search || base.hash) {
  throw Error('Extended QA requires the dedicated local production backend, port 3341.');
}
const url = base.origin;
const MIN_SUCCESS_MS = 30 * 60_000;
const HARD_LIMIT_MS = 37 * 60_000 + 30_000; // leave margin for termination and server cleanup
const MAX_MATCH_MS = 6 * 60_000;

async function verifyFinalPair() {
  const { chromium } = require('playwright');
  const { expect } = require('@playwright/test');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const pages = [];
  const contexts = [];
  const pageErrors = [];
  const identities = [];
  const startTag = Date.now().toString(36).slice(-5);
  const request = (page, command, response, payload = {}) => page.evaluate(({ command, response, payload }) => new Promise((resolve, reject) => {
    const socket = window.state.socket;
    const timeout = setTimeout(() => {
      socket.off(response, receive);
      reject(Error('Timed out waiting for ' + response + ' after ' + command));
    }, 10_000);
    function receive(data) {
      clearTimeout(timeout);
      resolve(data);
    }
    socket.once(response, receive);
    socket.emit(command, payload);
  }), { command, response, payload });
  const capture = (page, response) => page.evaluate(event => {
    window.qaFinalPairEvent = null;
    window.state.socket.once(event, data => { window.qaFinalPairEvent = data; });
  }, response);
  const captured = async page => {
    await page.waitForFunction(() => !!window.qaFinalPairEvent, null, { timeout: 15_000 });
    return page.evaluate(() => window.qaFinalPairEvent);
  };
  try {
    for (let i = 0; i < 3; i++) {
      const ctx = await browser.newContext({ viewport: { width: i === 1 ? 390 : 1440, height: 900 }, reducedMotion: 'reduce' });
      contexts.push(ctx);
      const page = await ctx.newPage();
      pages.push(page);
      page.on('pageerror', error => pageErrors.push(error.message));
      const name = 'Pair' + startTag + i;
      if (i === 0) {
        await page.goto(url);
        await page.locator('#username-input').fill(name);
        await page.locator('#btn-private-rooms').click();
        await page.locator('#btn-create-private').click();
      } else {
        const code = (await pages[0].locator('.lobby-room-code').textContent()).trim();
        await page.goto(url + '/#lobby/' + code);
        await page.locator('#username-input').fill(name);
        await page.locator('#btn-join-submit').click();
      }
      await expect(page.locator('.lobby-room-code')).toBeVisible();
    }
    await expect(pages[0].locator('.room-roster-heading')).toContainText('3 /');
    await pages[0].locator('#btn-start-game').click();
    for (const page of pages) {
      await page.waitForURL(/#game\//);
      await expect(page.locator('.player-token')).toHaveCount(3);
      identities.push(await page.evaluate(() => window.gameState.myPlayerId));
    }
    assert.equal(new Set(identities).size, 3);

    // A real third seat concedes by the ordinary authenticated protocol, leaving exactly two.
    await Promise.all([capture(pages[0], 'player-bankrupt'), capture(pages[1], 'player-bankrupt')]);
    await pages[2].evaluate(() => window.state.socket.emit('declare-bankruptcy'));
    const bankrupt = await Promise.all([captured(pages[0]), captured(pages[1])]);
    for (const event of bankrupt) {
      assert.equal(event.playerId, identities[2]);
      assert.equal(event.gameState.players[identities[2]].isBankrupt, true);
    }
    const expectedSeats = identities.slice(0, 2).sort();
    const snapshot = async page => (await request(page, 'get-game-state', 'game-state-update')).gameState;
    const assertPairUnchanged = state => {
      assert.equal(state.gameOver, false, 'The protected match must not end during vote-kick attempts');
      const survivors = Object.values(state.players).filter(player => !player.isBankrupt).map(player => player.id).sort();
      assert.deepEqual(survivors, expectedSeats, 'Both last seats must remain solvent and in the match');
    };
    for (const page of pages.slice(0, 2)) assertPairUnchanged(await snapshot(page));

    // Probe both directions via normal socket commands, not callback stubs or direct engine calls.
    for (let i = 0; i < 2; i++) {
      const rejection = await request(pages[i], 'vote-kick', 'error', { targetPlayerId: identities[1 - i] });
      assert.match(rejection.message, /at least three|two eligible voters|last two|final pair|final two/i);
      for (const page of pages.slice(0, 2)) assertPairUnchanged(await snapshot(page));
      console.log('Protected final pair direction ' + (i + 1) + ': server rejected vote; both seats remain alive.');
    }
    await capture(pages[0], 'game:over');
    await pages[1].evaluate(() => window.state.socket.emit('declare-bankruptcy'));
    const final = await captured(pages[0]);
    assert.equal(final.winner, identities[0], 'Ordinary surrender, unlike a vote, correctly finishes the match');
    await expect(pages[0].locator('.victory-overlay')).toBeVisible();
    assert.deepEqual(pageErrors, []);
    console.log('FINAL-PAIR PASS: both directions rejected after third-seat surrender; normal surrender then produced winner.');
  } finally {
    await browser.close();
  }
}

async function main() {
  if (process.argv.includes('--pair-check')) return verifyFinalPair();
  const started = performance.now();
  const runName = 'extended-soak-' + new Date().toISOString().replace(/[:.]/g, '-');
  const directory = path.join(root, 'output');
  mkdirSync(directory, { recursive: true });
  const logFile = path.join(directory, runName + '.log');
  const log = createWriteStream(logFile, { flags: 'wx' });
  const stamp = message => {
    const line = '[' + new Date().toISOString() + '] ' + message + '\n';
    process.stdout.write(line);
    log.write(line);
  };
  const rounds = [];
  const totals = { rolls: 0, auctions: 0, debts: 0, trades: 0, reconnects: 0, rankings: 0, pageErrors: 0 };
  const elapsed = () => performance.now() - started;
  const left = () => HARD_LIMIT_MS - elapsed();
  let successfulMatchMS = 0;
  let consecutiveFailures = 0;
  const duration = ms => Math.round(ms / 1000);

  async function runChild(args, label, maxMS) {
    const roundStart = performance.now();
    const limit = Math.max(1, Math.min(maxMS, left()));
    return new Promise(resolve => {
      const child = spawn(process.execPath, args, {
        cwd: root,
        env: { ...process.env, MONOTRADE_QA_BASE: url, REDIS_URL: '' },
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let summary = null;
      let pairPass = false;
      let timedOut = false;
      let childError = null;
      const decoders = [new StringDecoder('utf8'), new StringDecoder('utf8')];
      const pending = ['', ''];
      function consume(line, stream) {
        line = line.replace(/\r$/, '');
        if (!line) return;
        stamp(label + (stream ? ' stderr: ' : ': ') + line);
        const prefix = 'COMPLETE FOUR-BROWSER MATCH TO DEBT WINNER ';
        if (line.startsWith(prefix)) {
          try { summary = JSON.parse(line.slice(prefix.length)); }
          catch (error) { childError = 'Malformed summary: ' + error.message; }
        }
        if (line.startsWith('FINAL-PAIR PASS:')) pairPass = true;
      }
      [child.stdout, child.stderr].forEach((stream, i) => stream.on('data', bytes => {
        pending[i] += decoders[i].write(bytes);
        const lines = pending[i].split('\n');
        pending[i] = lines.pop();
        for (const line of lines) consume(line, i);
      }));
      child.on('error', error => { childError = error.message; });
      const timer = setTimeout(() => {
        timedOut = true;
        stamp(label + ' reached its bounded timeout; terminating only this test child.');
        child.kill();
      }, limit);
      const forceFinish = setTimeout(() => {
        if (child.exitCode === null) child.kill('SIGKILL');
      }, limit + 4_000);
      let resolved = false;
      function finish(code, signal) {
        if (resolved) return;
        resolved = true;
        clearTimeout(timer);
        clearTimeout(forceFinish);
        for (let i = 0; i < pending.length; i++) consume(pending[i] + decoders[i].end(), i);
        resolve({ code, signal, summary, pairPass, timedOut, childError, wallMS: performance.now() - roundStart });
      }
      child.once('close', finish);
      // Process creation failure emits an error then closes; last-resort deadline avoids hanging the orchestrator.
      setTimeout(() => {
        if (!resolved) finish(null, 'orchestrator-hard-stop');
      }, limit + 8_000).unref();
    });
  }

  stamp('Local-only QA at ' + url + '. Private rooms, fresh browser sessions, no public traffic.');
  const pair = await runChild([__filename, '--pair-check'], 'Final-pair protection', 120_000);
  const pairPassed = pair.code === 0 && pair.pairPass;
  stamp('Final-pair protection result: ' + JSON.stringify({ passed: pairPassed, seconds: duration(pair.wallMS), code: pair.code, timedOut: pair.timedOut }));

  // No idle waiting: each complete match is followed immediately by a fresh four-browser room.
  const heartbeat = setInterval(() => stamp('SOAK PROGRESS ' + JSON.stringify({
    elapsedSeconds: duration(elapsed()),
    successfulMatchSeconds: duration(successfulMatchMS),
    passedMatches: rounds.filter(round => round.passed).length,
    failedMatches: rounds.filter(round => !round.passed).length,
    totals,
  })), 5 * 60_000);
  while (successfulMatchMS < MIN_SUCCESS_MS && left() > 10_000 && consecutiveFailures < 3) {
    const number = rounds.length + 1;
    stamp('Starting full match ' + number + '; successful match seconds=' + duration(successfulMatchMS));
    const result = await runChild([path.join(__dirname, 'four-browser-full-match.cjs')], 'Match ' + number, MAX_MATCH_MS);
    const metrics = result.summary;
    const passed = result.code === 0 && !result.timedOut && !result.childError && metrics &&
      metrics.debts === 3 && metrics.reconnects >= 1 && metrics.pageErrors === 0 && metrics.rankings === 4 &&
      Object.keys(totals).every(key => Number.isFinite(metrics[key]) && metrics[key] >= 0);
    rounds.push({ number, passed: Boolean(passed), seconds: duration(result.wallMS), code: result.code, signal: result.signal, timedOut: result.timedOut, childError: result.childError, metrics });
    if (passed) {
      consecutiveFailures = 0;
      successfulMatchMS += result.wallMS;
      for (const key of Object.keys(totals)) totals[key] += metrics[key];
    } else {
      consecutiveFailures++;
    }
    stamp('Match result ' + JSON.stringify(rounds.at(-1)));
  }
  clearInterval(heartbeat);
  const report = {
    pairPassed,
    reached30Minutes: successfulMatchMS >= MIN_SUCCESS_MS,
    elapsedSeconds: duration(elapsed()),
    successfulMatchSeconds: duration(successfulMatchMS),
    passedMatches: rounds.filter(round => round.passed).length,
    failedMatches: rounds.filter(round => !round.passed).length,
    totals,
    rounds,
  };
  stamp('EXTENDED SOAK SUMMARY ' + JSON.stringify(report));
  writeFileSync(path.join(directory, runName + '.json'), JSON.stringify(report, null, 2) + '\n');
  await new Promise(resolve => log.end(resolve));
  if (!pairPassed || !report.reached30Minutes || report.failedMatches !== 0) process.exitCode = 1;
}

main().catch(error => {
  console.error(error.stack);
  process.exitCode = 1;
});
