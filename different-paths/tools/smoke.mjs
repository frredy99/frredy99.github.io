#!/usr/bin/env node
// Browser smoke test: serves the site, drives headless Chrome over the DevTools
// protocol through every scene of every variant, and fails on any console
// error, blank canvas, overflowing scene, or broken keyboard / hash behaviour.
//
//   node --experimental-websocket tools/smoke.mjs [screenshot-dir]
//
// CHROME=<binary> overrides the browser (default: google-chrome).

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VARIANTS } from '../src/variants.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = process.argv[2] ? path.resolve(process.argv[2]) : null;
const HTTP_PORT = 8791;
const CDP_PORT = 9351;
const BASE = `http://127.0.0.1:${HTTP_PORT}/`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const failures = [];
const pageErrors = [];
function check(ok, message) {
  if (!ok) failures.push(message);
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${message}`);
}

const profile = mkdtempSync(path.join(tmpdir(), 'smoke-profile-'));
const server = spawn('python3', ['-m', 'http.server', String(HTTP_PORT), '--bind', '127.0.0.1', '--directory', root], { stdio: 'ignore' });
const chrome = spawn(process.env.CHROME || 'google-chrome', [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore', detached: true });

async function cleanup() {
  server.kill();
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
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  };
  const load = async (url) => {
    await send('Page.navigate', { url });
    await retry(() => evaluate('document.documentElement.dataset.ready === "1" && !!document.querySelector(".scene")'), `page ${url}`);
    await sleep(500);
  };
  const KEYCODES = { ArrowRight: 39, ArrowLeft: 37, ' ': 32 };
  const press = async (key) => {
    const params = { key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: KEYCODES[key] || key.toUpperCase().charCodeAt(0) };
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
  // The hash is written after a short debounce, so poll for it.
  const hashStartsWith = async (prefix) => {
    try {
      return await retry(async () => (await evaluate('location.hash')).startsWith(prefix), 'hash', 30);
    } catch {
      return false;
    }
  };
  const canvasColours = () => evaluate(`[...document.querySelectorAll('canvas')].map((c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const seen = new Set();
    for (let i = 0; i < d.length; i += 4 * 53) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    return seen.size;
  })`);
  const sceneFits = () => evaluate(`(() => {
    const s = document.querySelector('.scene');
    const stage = document.getElementById('stage');
    return s.scrollHeight <= s.clientHeight + 1 && s.scrollWidth <= s.clientWidth + 1
      && stage.scrollHeight <= stage.clientHeight + 1;
  })()`);

  for (const [variant, ids] of Object.entries(VARIANTS)) {
    console.log(`variant ${variant}`);
    const scenes = [...ids, 'summary'];
    await load(`${BASE}?v=${variant}`);
    check((await evaluate('document.querySelectorAll("#tabs .tab").length')) === scenes.length, `${variant}: ${scenes.length} tabs`);
    for (let i = 0; i < scenes.length; i++) {
      const id = scenes[i];
      check(await hashStartsWith(`#${id}`), `${variant}/${id}: hash names the scene`);
      check(await sceneFits(), `${variant}/${id}: fits the stage without overflow`);
      if (id !== 'summary') {
        const presetCount = await evaluate('document.querySelectorAll(".preset").length');
        for (let p = 1; p <= presetCount; p++) {
          await press(String(p));
          await sleep(p === 1 ? 900 : 300);
          const colours = await canvasColours();
          check(colours.length > 0 && colours.every((n) => n >= 8), `${variant}/${id}: preset ${p} draws every canvas (${colours.join(', ')} colours)`);
          await screenshot(`${variant}-${i + 1}-${id}-preset${p}`);
        }
      } else {
        await screenshot(`${variant}-${i + 1}-${id}`);
      }
      if (i < scenes.length - 1) await press('ArrowRight');
    }
    await press('ArrowLeft');
    check(await hashStartsWith(`#${scenes[scenes.length - 2]}`), `${variant}: ArrowLeft goes back one scene`);
  }

  console.log('interaction');
  await load(`${BASE}?v=V1#paths`);
  await press('2');
  await sleep(500);
  const hash = await evaluate('location.hash');
  check(hash.includes('N=8'), `preset 2 is written to the hash (${hash})`);
  await send('Page.reload');
  await retry(() => evaluate('document.documentElement.dataset.ready === "1" && !!document.querySelector(".scene")'), 'reload');
  await sleep(500);
  const stepsShown = await evaluate(`[...document.querySelectorAll('.ctl')].find((c) => c.textContent.includes('steps N')).querySelector('.ctl-value').textContent`);
  check(stepsShown === '8', `reload restores the state from the hash (steps N = ${stepsShown})`);
  await press(' ');
  check((await evaluate('document.querySelector(".transport .btn").textContent')).includes('Pause'), 'Space starts playback');
  await press(' ');
  check((await evaluate('document.querySelector(".transport .btn").textContent')).includes('Play'), 'Space pauses playback');
  const before = await evaluate('location.hash');
  await press('r');
  await sleep(400);
  const after = await evaluate('location.hash');
  check(before !== after && after.includes('ne=1'), `R redraws the noise (${after})`);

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
