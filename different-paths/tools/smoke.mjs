#!/usr/bin/env node
// Browser smoke test: serves the site, drives headless Chrome over the DevTools
// protocol through every section at two viewport sizes, and fails on any
// console error, blank canvas, overflowing section, or broken keyboard, hash
// or theme behaviour.
//
//   node --experimental-websocket tools/smoke.mjs [screenshot-dir]
//
// CHROME=<binary> overrides the browser (default: google-chrome).
// SMOKE_URL=<url ending in /> tests a deployed copy instead of serving this folder.

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = process.argv[2] ? path.resolve(process.argv[2]) : null;
const HTTP_PORT = 8791;
const CDP_PORT = 9351;
const REMOTE = process.env.SMOKE_URL || null;
const BASE = REMOTE || `http://127.0.0.1:${HTTP_PORT}/`;
const SECTIONS = ['top', 'paths', 'guidance', 'takeaways'];
// 16:9, a small 16:9, 16:10, and a maximised browser window on a 1920 x 1080 display.
const VIEWPORTS = [[1600, 900], [1280, 720], [1440, 900], [1920, 937]];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const failures = [];
const pageErrors = [];
function check(ok, message) {
  if (!ok) failures.push(message);
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${message}`);
}

const profile = mkdtempSync(path.join(tmpdir(), 'smoke-profile-'));
const server = REMOTE ? null : spawn('python3', ['-m', 'http.server', String(HTTP_PORT), '--bind', '127.0.0.1', '--directory', root], { stdio: 'ignore' });
const chrome = spawn(process.env.CHROME || 'google-chrome', [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore', detached: true });

async function cleanup() {
  if (server) server.kill();
  // Chrome's helper processes keep writing to the profile after the main
  // process exits, so stop the whole process group before deleting it.
  const exited = chrome.exitCode !== null || chrome.signalCode !== null ? null : once(chrome, 'exit');
  try {
    process.kill(-chrome.pid, 'SIGKILL');
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
  await exited;
  rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
}

async function retry(fn, what, tries = 100) {
  for (let i = 0; i < tries; i++) {
    try {
      const value = await fn();
      if (value) return value;
    } catch {
      // not up yet
    }
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function main() {
  await retry(async () => (await fetch(BASE)).ok, 'http server');
  const version = await retry(async () => (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).json(), 'chrome');
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });

  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      pageErrors.push(`exception: ${d.exception?.description || d.text}`);
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      pageErrors.push(`console.error: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
    } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      pageErrors.push(`log: ${msg.params.entry.text} ${msg.params.entry.url || ''}`);
    }
  });
  let sessionId;
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  };
  const ready = () => retry(() => evaluate('document.documentElement.dataset.ready === "1"'), 'page ready');
  // Go through a blank page so a URL that differs only in its hash still loads afresh.
  const load = async (url) => {
    await send('Page.navigate', { url: 'about:blank' });
    await send('Page.navigate', { url });
    await ready();
    await sleep(600);
  };
  const KEYS = {
    ArrowRight: { code: 'ArrowRight', vk: 39 }, ArrowLeft: { code: 'ArrowLeft', vk: 37 }, ' ': { code: 'Space', vk: 32 },
    Escape: { code: 'Escape', vk: 27 }, '?': { code: 'Slash', vk: 191, modifiers: 8 },
  };
  const press = async (key) => {
    const k = KEYS[key] || { code: key, vk: key.toUpperCase().charCodeAt(0) };
    const params = { key, code: k.code, windowsVirtualKeyCode: k.vk, modifiers: k.modifiers || 0 };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...params });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
    await sleep(350);
  };
  const screenshot = async (name) => {
    if (!outDir) return;
    mkdirSync(outDir, { recursive: true });
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const poll = async (expression, tries = 40) => {
    try {
      return await retry(() => evaluate(expression), expression, tries);
    } catch {
      return false;
    }
  };
  // In view = marked active and the scroll has settled on it.
  const inView = (id) => poll(`(() => {
    const s = document.getElementById('${id}');
    return s.classList.contains('active') && Math.abs(s.getBoundingClientRect().top) < 1.5;
  })()`);
  // The hash is written after a short debounce, so poll for it.
  const hashIs = (id) => poll(id === 'top' ? 'location.hash === ""' : `location.hash.startsWith('#${id}')`);
  const canvasColours = (id) => evaluate(`[...document.querySelectorAll('#${id} canvas')].map((c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const seen = new Set();
    for (let i = 0; i < d.length; i += 4 * 53) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    return seen.size;
  })`);
  // Nothing may overflow: the page sideways, the content box, or any card
  // (cards clip their content, so an overflow there would hide text).
  const fits = (id) => evaluate(`(() => {
    const tight = (n) => n.scrollHeight <= n.clientHeight + 1 && n.scrollWidth <= n.clientWidth + 1;
    const root = document.documentElement;
    const stage = document.querySelector('#${id} .stage');
    const r = stage.getBoundingClientRect();
    const bad = [];
    if (root.scrollWidth > root.clientWidth + 1) bad.push('page is wider than the viewport');
    if (!tight(stage)) {
      const out = [...stage.querySelectorAll('*')].filter((n) => {
        const b = n.getBoundingClientRect();
        return b.bottom > r.bottom + 0.5 || b.right > r.right + 0.5;
      }).slice(0, 4).map((n) => n.tagName.toLowerCase() + '.' + n.className);
      bad.push('content box overflows by ' + (stage.scrollWidth - stage.clientWidth) + ' x ' + (stage.scrollHeight - stage.clientHeight) + ' px: ' + out.join(', '));
    }
    if (r.top < document.getElementById('nav').getBoundingClientRect().bottom - 1 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1) bad.push('content box leaves the viewport');
    for (const card of stage.querySelectorAll('.card')) if (!tight(card)) bad.push('card overflows: ' + card.className);
    return bad;
  })()`);

  for (const [width, height] of VIEWPORTS) {
    const tag = `${width}x${height}`;
    console.log(tag);
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await load(BASE);
    check((await evaluate('document.querySelectorAll("#links a").length')) === SECTIONS.length, `${tag}: ${SECTIONS.length} navigation links`);
    for (let i = 0; i < SECTIONS.length; i++) {
      const id = SECTIONS[i];
      check(await inView(id), `${tag}/${id}: section is in view`);
      check(await hashIs(id), `${tag}/${id}: hash names the section`);
      check((await evaluate(`document.querySelector('#links a.on').dataset.go`)) === id, `${tag}/${id}: navigation marks the section`);
      // The entrance animations shift content; measure once they have finished.
      await evaluate('Promise.allSettled(document.getAnimations().map((a) => a.finished)).then(() => true)');
      const overflow = await fits(id);
      check(overflow.length === 0, `${tag}/${id}: fits without overflow${overflow.length ? ` (${overflow.join('; ')})` : ''}`);
      const presetCount = await evaluate(`document.querySelectorAll('#${id} .preset').length`);
      for (let p = 1; p <= presetCount; p++) {
        await press(String(p));
        await sleep(p === 1 ? 900 : 300);
        const colours = await canvasColours(id);
        check(colours.length > 0 && colours.every((n) => n >= 8), `${tag}/${id}: preset ${p} draws every canvas (${colours.join(', ')} colours)`);
        await screenshot(`${tag}-${i + 1}-${id}-preset${p}`);
      }
      if (!presetCount) {
        await sleep(700);
        const colours = await canvasColours(id);
        check(colours.every((n) => n >= 8), `${tag}/${id}: draws every canvas (${colours.join(', ') || 'none'})`);
        await screenshot(`${tag}-${i + 1}-${id}`);
      }
      if (i < SECTIONS.length - 1) await press('ArrowRight');
    }
    await press('ArrowLeft');
    check(await inView(SECTIONS[SECTIONS.length - 2]), `${tag}: ArrowLeft goes back one section`);
  }

  console.log('interaction');
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await load(`${BASE}#paths`);
  check(await inView('paths'), 'a hash opens its section');
  await press('2');
  await sleep(500);
  const hash = await evaluate('location.hash');
  check(hash.includes('N=8'), `preset 2 is written to the hash (${hash})`);
  await send('Page.reload');
  await ready();
  await sleep(600);
  const stepsShown = await evaluate(`[...document.querySelectorAll('#paths .ctl')].find((c) => c.textContent.includes('steps N')).querySelector('.ctl-value').textContent`);
  check(stepsShown === '8', `reload restores the state from the hash (steps N = ${stepsShown})`);
  await press(' ');
  check((await evaluate('document.querySelector("#paths .transport .btn").textContent')).includes('Pause'), 'Space starts playback');
  await press(' ');
  check((await evaluate('document.querySelector("#paths .transport .btn").textContent')).includes('Play'), 'Space pauses playback');
  const before = await evaluate('location.hash');
  await press('r');
  await sleep(400);
  const after = await evaluate('location.hash');
  check(before !== after && after.includes('ne=1'), `R redraws the noise (${after})`);

  console.log('mouse');
  // Click at a fraction (fx, 0.5) of the element an expression evaluates to.
  const click = async (expression, fx = 0.5) => {
    const [x, y] = await evaluate(`(() => {
      const r = (${expression}).getBoundingClientRect();
      return [r.left + ${fx} * r.width, r.top + r.height / 2];
    })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await sleep(350);
  };
  const wheel = (deltaY) => send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 800, y: 450, deltaX: 0, deltaY });
  await load(BASE);
  await click('document.querySelector(".cta .btn.primary")');
  check(await inView('paths'), 'the overview button scrolls to Paths');
  await click('document.querySelector("#paths [data-row=sampler] input")', 0.25);
  await sleep(400);
  const etaTitle = await evaluate('document.querySelector("#paths [data-title=\'1\']").textContent');
  check(etaTitle.includes('η-family') && (await evaluate('location.hash')).includes('eta=0.'), `clicking the η slider changes η (${etaTitle})`);
  await click('[...document.querySelectorAll("#paths .btn")].find((b) => b.textContent.includes("Redraw"))');
  check((await evaluate('location.hash')).includes('ne=1'), 'the Redraw noise button redraws the noise');
  await click('document.querySelector("#links a[data-go=guidance]")');
  check(await inView('guidance'), 'a navigation link scrolls to its section');
  await wheel(100);
  check(await inView('takeaways'), 'one wheel notch moves one section down');
  const tileAt = await evaluate(`(() => {
    const r = document.querySelector('#takeaways .t-shared').getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  })()`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: tileAt[0], y: tileAt[1] });
  await sleep(600);
  const lifted = await evaluate(`(() => {
    const tile = document.querySelector('#takeaways .t-shared');
    return [getComputedStyle(tile).transform, tile.matches(':hover'), matchMedia('(hover: hover)').matches].join(' | ');
  })()`);
  check(!lifted.startsWith('none'), `a card lifts under the pointer (transform | :hover | hover media: ${lifted})`);
  await sleep(700);
  for (const delta of [-60, -45, -30, -18, -9, -4, -2]) await wheel(delta);
  check(await inView('guidance'), 'a trackpad swipe moves one section up');
  await sleep(900);
  check(await inView('guidance'), 'its momentum tail does not move a second section');
  await click('document.getElementById("theme-btn")');
  check((await evaluate('document.documentElement.dataset.theme')) === 'dark', 'the Theme button switches the theme');
  // The cross-fade between themes takes pointer input until it ends.
  await sleep(800);
  await evaluate('Promise.allSettled(document.getAnimations().map((a) => a.finished)).then(() => true)');
  await click('document.getElementById("theme-btn")');
  check((await evaluate('document.documentElement.dataset.theme')) === 'light', 'and back');

  await press('?');
  check(await evaluate('document.getElementById("keys").open'), '? opens the shortcut list');
  await press('Escape');
  check(!(await evaluate('document.getElementById("keys").open')), 'Escape closes it');

  console.log('dark theme');
  await load(BASE);
  const lightBg = await evaluate('getComputedStyle(document.documentElement).getPropertyValue("--bg")');
  await press('t');
  await sleep(600);
  check((await evaluate('document.documentElement.dataset.theme')) === 'dark', 'T switches to the dark theme');
  check((await evaluate('getComputedStyle(document.documentElement).getPropertyValue("--bg")')) !== lightBg, 'the page colours change');
  check((await evaluate('location.search')).includes('theme=dark'), 'the theme is written to the URL');
  for (let i = 0; i < SECTIONS.length; i++) {
    const id = SECTIONS[i];
    check(await inView(id), `dark/${id}: section is in view`);
    await sleep(900);
    const colours = await canvasColours(id);
    check(colours.every((n) => n >= 8), `dark/${id}: draws every canvas (${colours.join(', ') || 'none'})`);
    await screenshot(`dark-${i + 1}-${id}`);
    if (i < SECTIONS.length - 1) await press('ArrowRight');
  }
  await load(`${BASE}?theme=dark#guidance?omega=1`);
  check((await evaluate('document.documentElement.dataset.theme')) === 'dark' && (await inView('guidance')), 'theme and section are restored from the URL');
  const omegaShown = await evaluate(`[...document.querySelectorAll('#guidance .ctl')].find((c) => c.textContent.includes('guidance weight')).querySelector('.ctl-value').textContent`);
  check(omegaShown === '1.0', `the section state is restored from the URL (ω = ${omegaShown})`);

  check(pageErrors.length === 0, `no console errors or exceptions${pageErrors.length ? `: ${pageErrors.join(' | ')}` : ''}`);
  ws.close();
}

try {
  await main();
} catch (error) {
  failures.push(String(error));
  console.error(error);
} finally {
  await cleanup();
}
console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nall checks passed');
process.exit(failures.length ? 1 : 0);
