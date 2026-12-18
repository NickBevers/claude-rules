#!/usr/bin/env node
// Web capture for the review board, with a saved login session.
//
//   node web.mjs login <url>              Opens a real browser window. Log in there.
//                                         Saves the session once the browser reaches
//                                         <url> again, or when you close the window.
//   node web.mjs check <url>              Says whether the saved session still works.
//   node web.mjs shots <captures.json>    Captures every entry into $REVIEW_DIR/shots/.
//                                         When the session has expired it opens one
//                                         login window before starting, waits, and
//                                         carries on. NO_LOGIN=1 turns that off.
//       --concurrency N                   Runs N captures at once (default 1, or the
//                                         inventory's "concurrency").
//       --failed-only                     Retakes only what failed or is missing in
//                                         $REVIEW_DIR, from its capture-log.json.
//       --mode <name>                     (shots and round) Prepares the app with a mode
//                                         from the inventory's "app" section, see withApp.
//                                         --mode none uses the app as it is running now.
//   node web.mjs logout <url>             Deletes the saved session for that host.
//   node web.mjs round [project-dir|url]  Starts a new review round in the workspace:
//                                         makes rounds/<date>/ and captures everything
//                                         in its captures.json. Prints the round folder
//                                         on the last line.
//   node web.mjs discover <url> [project-dir]
//                                         Finds the site's pages and writes a draft
//                                         captures.json (captures.draft.json when one
//                                         exists; --force overwrites). --max N per kind.
//                                         With a saved login it opens only the start page;
//                                         --crawl-logged-in follows links as that account.
//   node web.mjs workspace [project-dir|url]
//                                         Prints the workspace folder, creating it.
//
// The workspace is <project>/.ui-review/ for a local project (with a .gitignore
// of "*" so git ignores it), or ~/Documents/ui-reviews/<host>/ for a site that
// is only reviewed by its URL. Without an argument it uses the current folder.
//
// Sessions live in ~/.config/ui-review-board/auth/<host>.json (mode 600), never in
// the review folder, because that folder is a record people may share.
//
// captures.json is a list. Only name and url are required:
//   [{ "name": "01-plan-top", "url": "https://host/mijn-plan",
//      "width": 1440, "height": 900, "scale": 1, "fullPage": true,
//      "colorScheme": "light" | "dark",
//      "steps": [ { "click": "text=Bewerk" }, { "hover": "css=nav a" },
//                 { "press": "Tab" }, { "scroll": 600 | "bottom" },
//                 { "wait": 500 }, { "waitFor": "css=.loaded" },
//                 { "scrollIn": "css=.grid-body", "x": "end" } ] }]
// "ready" is an optional selector to wait for after the page loads.
// "status" is the HTTP status a page is expected to return, such as 404 for a not-found
// page. Other statuses of 400 and up fail the capture.
// Top-level "defaults" can be given by using an object instead:
//   { "defaults": { "width": 390, "height": 844, "scale": 3 }, "captures": [ ... ] }
// The same state at several sizes: define "sizes" once and list "widths" per entry.
// Each width becomes NNN-<name>-<width>, numbered in one run.
//   { "concurrency": 4,
//     "sizes": { "phone": { "width": 390, "height": 844, "scale": 2 },
//                "1280": { "width": 1280, "height": 800 } },
//     "captures": [ { "name": "plan", "url": "...", "widths": ["phone", "1280"],
//                     "steps": [ ... ], "stepsFrom": { "1024": [ ... ] },
//                     "reloadPerWidth": true } ] }
// A page without steps loads once and is resized through its widths. A state
// reached by steps loads fresh at every width unless "reloadPerWidth" is false.
// "stepsFrom" replaces the steps from that width upwards. Touch emulation is on
// below 600px at a scale above 1, or when an entry sets "touch".
// Selectors are Playwright selectors. Steps never type into fields or submit forms.
//
// Captures are full page by default: the whole scroll height in one PNG, so a
// page never needs top and scrolled captures. Set "fullPage": false for a capture
// of the viewport only, for example an open menu or a sticky bar after a scroll.
// Before a full-page capture it scrolls to the bottom and back, so lazy images
// and scroll-triggered content are loaded. The viewport of every capture is kept
// in $REVIEW_DIR/viewports.json, which the board uses to show tall pages at the
// right size.

import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

const AUTH_DIR = join(homedir(), '.config', 'ui-review-board', 'auth');
const LOGIN_PATH = /\/(login|signin|sign-in|auth|sso|oauth|session|wachtwoord|inloggen)(\/|$|\?)/i;

const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(name); return i < 0 ? undefined : argv.splice(i, name === '--failed-only' ? 1 : 2).at(1) ?? true; };
const options = { concurrency: flag('--concurrency'), failedOnly: Boolean(flag('--failed-only')), mode: flag('--mode'),
  quiet: Boolean(flag('--quiet')), force: Boolean(flag('--force')), max: flag('--max'), crawlLoggedIn: Boolean(flag('--crawl-logged-in')) };
// --quiet keeps the output to failures and one summary line, so an agent reading it spends few tokens.
const say = (...a) => { if (!options.quiet) console.log(...a); };
let tallCount = 0;
const [cmd, arg] = argv;
const die = (msg) => { console.error(msg); process.exit(1); };
const authFile = (url) => join(AUTH_DIR, `${new URL(url).host}.json`);
// A saved session whose expiring cookies have all run out. A page can still load with it
// (some apps send an expired session to an account picker), so check the cookies.
function sessionExpired(file) {
  try {
    const timed = JSON.parse(readFileSync(file, 'utf8')).cookies.filter((c) => c.expires > 0);
    return timed.length > 0 && timed.every((c) => c.expires * 1000 < Date.now());
  } catch { return false; }
}
const looksLikeLogin = (requested, landed) => {
  const a = new URL(requested), b = new URL(landed);
  return a.host !== b.host || (a.pathname !== b.pathname && LOGIN_PATH.test(b.pathname));
};

// Save the session without opening anything. Playwright's storageState() opens
// a hidden tab for every site the login passed through (SSO, OAuth), which shows
// up as flashing tabs in the login window. This reads the cookies directly, plus
// the localStorage of the page that is already open, and keeps what an earlier
// save found for other sites.
async function saveState(context, page, file) {
  mkdirSync(AUTH_DIR, { recursive: true, mode: 0o700 });
  const old = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const origins = new Map((old.origins || []).map((o) => [o.origin, o]));
  if (page && !page.isClosed()) {
    try {
      const origin = new URL(page.url()).origin;
      const localStorage = await page.evaluate(() =>
        Object.keys(window.localStorage).map((name) => ({ name, value: window.localStorage.getItem(name) })));
      if (origin.startsWith('http')) origins.set(origin, { origin, localStorage });
    } catch {}
  }
  const state = { cookies: await context.cookies(), origins: [...origins.values()] };
  writeFileSync(file, JSON.stringify(state, null, 1), { mode: 0o600 });
  chmodSync(file, 0o600);
}

// Opens one real browser window where the person logs in. Returns true once the
// browser is back on <url>, false when they close the window or after 10 minutes.
// Nothing in here touches the window: no new tabs, no reloads, no focus changes.
async function login(url) {
  const file = authFile(url);
  const target = new URL(url);
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({
    viewport: null,
    storageState: existsSync(file) ? file : undefined,
  });
  const page = await context.newPage();
  await page.goto(url).catch(() => {});
  console.log(`LOGIN NEEDED: log in to ${target.host} in the browser window that just opened. ` +
    'It closes by itself once you are in.');

  let done = false, ok = false;
  const finish = async (why) => {
    if (done) return; done = true;
    try { await saveState(context, page, file); } catch {}
    console.log(`Saved session (${why}) to ${file}`);
    await browser.close().catch(() => {});
  };
  page.on('close', () => finish('window closed'));
  browser.on('disconnected', () => { done = true; });

  // Keep the cookies saved while waiting, so quitting the browser by hand
  // still keeps a login that already happened. Reading cookies opens nothing.
  const timer = setInterval(() => { if (!done) saveState(context, page, file).catch(() => {}); }, 5000);

  const deadline = Date.now() + 10 * 60 * 1000;
  while (!done && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1000));
    if (done || page.isClosed()) break;
    let now;
    try { now = new URL(page.url()); } catch { continue; }
    if (now.host === target.host && now.pathname === target.pathname && !looksLikeLogin(url, page.url())) {
      await page.waitForLoadState('networkidle').catch(() => {});
      await new Promise((r) => setTimeout(r, 1500));
      if (!page.isClosed() && !looksLikeLogin(url, page.url())) { ok = true; await finish('logged in'); break; }
    }
  }
  clearInterval(timer);
  if (!done) await finish('timed out after 10 minutes');
  return ok;
}

async function check(url) {
  const file = authFile(url);
  if (!existsSync(file)) die(`No saved session for ${new URL(url).host}. Run: node web.mjs login ${url}`);
  if (sessionExpired(file)) die(`LOGGED OUT: the saved session for ${new URL(url).host} has expired. Run login again.`);
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ storageState: file })).newPage();
  await page.goto(url, { waitUntil: 'networkidle' }).catch(() => {});
  const landed = page.url(), title = await page.title();
  await browser.close();
  if (looksLikeLogin(url, landed)) die(`LOGGED OUT: ${url} redirected to ${landed}. Run login again.`);
  console.log(`OK: ${landed} ("${title}")`);
}

// Waits until the page has had no requests in flight for `quiet` ms, or `cap` ms pass.
// Long-lived connections (websockets, Vite HMR, event streams) are not counted.
function trackRequests(page) {
  const inflight = new Set();
  page.on('request', (r) => { if (!['websocket', 'eventsource'].includes(r.resourceType())) inflight.add(r); });
  const done = (r) => inflight.delete(r);
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  page.networkQuiet = async (quiet = 300, cap = 5000) => {
    const end = Date.now() + cap;
    let calmSince = inflight.size ? 0 : Date.now();
    while (Date.now() < end) {
      if (inflight.size) calmSince = 0;
      else if (!calmSince) calmSince = Date.now();
      else if (Date.now() - calmSince >= quiet) return;
      await new Promise((r) => setTimeout(r, 50));
    }
  };
}

// Two animation frames, so layout from the last change has been painted.
const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

async function settle(page, ms) {
  await page.networkQuiet(250, 4000);
  await frames(page);
  if (ms) await page.waitForTimeout(ms);
}

async function runStep(page, s) {
  if (s.click) await page.locator(s.click).first().click();
  else if (s.hover) await page.locator(s.hover).first().hover();
  else if (s.press) await page.keyboard.press(s.press);
  else if (s.waitFor) await page.locator(s.waitFor).first().waitFor();
  else if (s.wait) await page.waitForTimeout(s.wait);
  else if (s.scrollIn) {
    // Scrolls a container, such as a grid body hiding columns off to the side.
    await page.locator(s.scrollIn).first().evaluate((el, { x, y }) => {
      if (x !== undefined) el.scrollLeft = x === 'end' ? el.scrollWidth : x;
      if (y !== undefined) el.scrollTop = y === 'end' ? el.scrollHeight : y;
    }, { x: s.x, y: s.y });
  }
  else if (s.scroll === 'bottom') await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  else if (s.scroll !== undefined) await page.evaluate((y) => window.scrollBy(0, y), s.scroll);
  else throw new Error(`Unknown step ${JSON.stringify(s)}`);
  // A waitFor already proves the state is there, so it needs no extra settle.
  if (!s.waitFor && !s.wait) await settle(page, s.settle ?? 150);
}

// Scroll through the page one viewport at a time and back to the top, so lazy
// images and content that appears on scroll are in the full-page capture.
// Pages that fit in the viewport are left alone.
async function loadWholePage(page) {
  const fits = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 2);
  if (fits) return;
  const start = await page.evaluate(() => window.scrollY);
  await page.evaluate(async () => {
    const step = window.innerHeight * 0.8;
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
  });
  await page.networkQuiet(250, 4000);
  await page.evaluate(() => Promise.race([
    Promise.all([...document.images].filter((i) => !i.complete).map((i) => i.decode().catch(() => {}))),
    new Promise((r) => setTimeout(r, 3000)),
  ]));
  await page.evaluate((y) => window.scrollTo(0, y), start);
}

// Turns the inventory into a flat list of captures. An entry with "widths" becomes
// one capture per width, named NNN-<name>-<width> and numbered in one run, with
// sizes taken from the top-level "sizes" map. "stepsFrom" swaps the steps from a
// width upwards, for example a click below 1024 and a hover above it.
function expand(raw) {
  const defaults = Array.isArray(raw) ? {} : raw.defaults || {};
  const list = Array.isArray(raw) ? raw : raw.captures;
  const sizes = Array.isArray(raw) ? {} : raw.sizes || {};
  const numbered = list.some((e) => e.widths);
  const base = { width: 1440, height: 900, scale: 1, colorScheme: 'light', fullPage: true, ...defaults };
  const out = [];
  const pad = () => String(out.length + 1).padStart(3, '0');
  list.forEach((e, state) => {
    const { widths, stepsFrom, sizes: _s, ...rest } = e;
    if (!widths) {
      out.push({ ...base, ...rest, name: numbered ? `${pad()}-${e.name}` : e.name, state, reload: true });
      return;
    }
    for (const w of widths) {
      const size = sizes[w] || { width: Number(w) };
      const c = { ...base, ...size, ...rest, name: `${pad()}-${e.name}-${w}`, state };
      const from = Object.keys(stepsFrom || {}).map(Number).filter((b) => c.width >= b).sort((a, b) => b - a)[0];
      if (from !== undefined) c.steps = stepsFrom[from];
      // A state reached by steps (an open drawer, a hover) is loaded fresh at each
      // width: resizing an open sheet across a breakpoint is not what a user sees.
      c.reload = e.reloadPerWidth ?? Boolean(c.steps?.length);
      out.push(c);
    }
  });
  for (const c of out) c.touch = c.touch ?? (c.width < 600 && c.scale > 1);
  return out;
}

// Groups captures that can share one page load: the same state, URL, steps and
// browser context, without a reload per width. The page is loaded at the first
// width and resized for the rest.
function jobsOf(captures) {
  const jobs = [];
  for (const c of captures) {
    const last = jobs.at(-1)?.at(-1);
    const same = last && !c.reload && !last.reload && last.state === c.state && last.url === c.url &&
      JSON.stringify(last.steps || []) === JSON.stringify(c.steps || []) && contextKey(last) === contextKey(c);
    if (same) jobs.at(-1).push(c); else jobs.push([c]);
  }
  return jobs;
}
const contextKey = (c) => [new URL(c.url).host, c.scale, c.touch, c.colorScheme].join('|');

async function shots(listFile, { concurrency, failedOnly } = {}) {
  const dir = process.env.REVIEW_DIR || die('Set REVIEW_DIR to the review folder first');
  const raw = JSON.parse(readFileSync(listFile, 'utf8'));
  let captures = expand(raw);
  const workers = Math.max(1, Number(concurrency ?? raw.concurrency ?? 1));
  mkdirSync(join(dir, 'shots'), { recursive: true });

  const logFile = join(dir, 'capture-log.json');
  const log = existsSync(logFile) ? JSON.parse(readFileSync(logFile, 'utf8')) : {};
  if (failedOnly) {
    captures = captures.filter((c) => log[c.name]?.status !== 'ok' || !existsSync(join(dir, 'shots', `${c.name}.png`)));
    say(`Retaking ${captures.length} capture(s) that failed or are missing.`);
    if (!captures.length) return 0;
  }
  const vpFile = join(dir, 'viewports.json');
  const viewports = existsSync(vpFile) ? JSON.parse(readFileSync(vpFile, 'utf8')) : {};
  const saveLog = () => {
    writeFileSync(logFile, JSON.stringify(log, null, 1));
    writeFileSync(vpFile, JSON.stringify(viewports, null, 1));
  };

  const browser = await chromium.launch();
  const contexts = new Map();
  const contextFor = async (c) => {
    const key = contextKey(c);
    if (!contexts.has(key)) {
      const file = authFile(c.url);
      contexts.set(key, browser.newContext({
        storageState: existsSync(file) ? file : undefined,
        viewport: { width: c.width, height: c.height },
        deviceScaleFactor: c.scale,
        colorScheme: c.colorScheme,
        isMobile: c.touch,
        hasTouch: c.touch,
      }));
    }
    return contexts.get(key);
  };
  const resetContexts = async () => {
    for (const ctx of contexts.values()) await (await ctx).close().catch(() => {});
    contexts.clear();
  };

  // Check the session once, before the workers start, so at most one login
  // window opens and no worker is halfway through a capture when it does.
  {
    const first = captures[0];
    const page = await (await contextFor(first)).newPage();
    await page.goto(first.url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    const landed = page.url();
    await page.close();
    const saved = authFile(first.url);
    if (looksLikeLogin(first.url, landed) || (existsSync(saved) && sessionExpired(saved))) {
      await resetContexts();
      if (process.env.NO_LOGIN || !(await login(first.url))) {
        await browser.close();
        console.log('FAIL login was not finished, so the run stopped. Run it again when you can log in.');
        return captures.length;
      }
    }
  }

  const ms = (t) => Date.now() - t;
  const hashes = {};
  async function runJob(job) {
    const first = job[0];
    const page = await (await contextFor(first)).newPage();
    page.setDefaultTimeout(10000); // a wrong selector fails fast instead of after 30s
    trackRequests(page);
    try {
      let t = Date.now();
      await page.setViewportSize({ width: first.width, height: first.height });
      const res = await page.goto(first.url, { waitUntil: 'load', timeout: 30000 });
      if (looksLikeLogin(first.url, page.url())) throw new Error(`landed on ${page.url()}: the session ran out`);
      if (res && res.status() >= 400 && res.status() !== first.status) throw new Error(`HTTP ${res.status()} for ${first.url}`);
      if (first.ready) await page.locator(first.ready).first().waitFor({ timeout: 15000 });
      await settle(page, 0);
      const nav = ms(t);
      t = Date.now();
      for (const s of first.steps || []) await runStep(page, s);
      const steps = ms(t);
      for (const [i, c] of job.entries()) {
        if (log[c.name]?.run === runId && log[c.name].status === 'ok') continue; // done before a retry
        const start = Date.now();
        if (i > 0) {
          await page.setViewportSize({ width: c.width, height: c.height });
          await settle(page, 100);
        }
        t = Date.now();
        if (c.fullPage) await loadWholePage(page);
        const scroll = ms(t);
        if (c.settle) await page.waitForTimeout(c.settle);
        t = Date.now();
        const png = await page.screenshot({ path: join(dir, 'shots', `${c.name}.png`), fullPage: c.fullPage, animations: 'disabled' });
        const shot = ms(t);
        hashes[c.name] = createHash('sha1').update(png).digest('hex');
        viewports[`${c.name}.png`] = { width: c.width, height: c.height, scale: c.scale };
        const tall = png.readUInt32BE(20);
        if (tall > 16000 && ++tallCount && !options.quiet) console.log(`warn ${c.name}: ${tall}px tall. Some viewers cut very tall images; consider a lower scale.`);
        log[c.name] = { status: 'ok', run: runId, ms: { nav: i ? 0 : nav, steps: i ? 0 : steps, scroll, shot, total: ms(start) + (i ? 0 : nav + steps) } };
        saveLog();
        say(`ok   ${c.name}`);
      }
    } finally {
      await page.close().catch(() => {});
    }
  }

  const runId = new Date().toISOString();
  const queue = jobsOf(captures);
  const wall = Date.now();
  let failed = 0;
  await Promise.all(Array.from({ length: Math.min(workers, queue.length) }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      // One retry on a fresh page covers a slow server or a flaky click.
      for (let attempt = 1; ; attempt++) {
        try { await runJob(job); break; } catch (e) {
          const message = e.message.split('\n')[0];
          if (attempt < 2 && !/session ran out|HTTP 4/.test(message)) { say(`retry ${job[0].name}: ${message}`); continue; }
          for (const c of job) {
            if (log[c.name]?.run === runId && log[c.name]?.status === 'ok') continue;
            failed++;
            log[c.name] = { status: 'failed', run: runId, error: message };
            console.log(`FAIL ${c.name}: ${message}`);
          }
          saveLog();
          break;
        }
      }
    }
  }));
  await browser.close();

  // A capture reached by steps that matches the state before it at the same width
  // means the steps changed nothing. Remove it, like the old one-by-one check did.
  const byWidth = {};
  for (const c of expand(raw)) {
    const prev = byWidth[c.width];
    if (prev && c.steps?.length && hashes[c.name] && hashes[c.name] === hashes[prev.name]) {
      rmSync(join(dir, 'shots', `${c.name}.png`), { force: true });
      log[c.name] = { status: 'failed', run: runId, error: `identical to ${prev.name}, so removed. Check the steps.` };
      failed++;
      console.log(`FAIL ${c.name}: identical to ${prev.name}, so removed. Check the steps.`);
    }
    byWidth[c.width] = c;
  }
  saveLog();
  report(log, runId, ms(wall), workers);
  return failed;
}

// Prints how long the run took and which captures were slowest.
function report(log, runId, wall, workers) {
  const runs = Object.entries(log).filter(([, v]) => v.run === runId && v.status === 'ok');
  const totals = runs.map(([, v]) => v.ms.total).sort((a, b) => a - b);
  const pct = (p) => totals[Math.min(totals.length - 1, Math.floor(p * totals.length))] ?? 0;
  const s = (x) => `${(x / 1000).toFixed(1)}s`;
  const failedNow = Object.values(log).filter((v) => v.run === runId && v.status === 'failed').length;
  if (options.quiet) {
    console.log(`Captured ${runs.length}, failed ${failedNow}, in ${s(wall)}.${tallCount ? ` ${tallCount} capture(s) over 16000px tall.` : ''}`);
    return;
  }
  console.log(`\nCaptured ${runs.length} in ${s(wall)} with ${workers} worker(s). Per capture: median ${s(pct(0.5))}, p95 ${s(pct(0.95))}.`);
  const slow = runs.sort((a, b) => b[1].ms.total - a[1].ms.total).slice(0, 10);
  if (slow.length) console.log('Slowest:');
  for (const [name, v] of slow) {
    const m = v.ms;
    console.log(`  ${s(m.total).padStart(6)}  ${name}  (load ${s(m.nav)}, steps ${s(m.steps)}, scroll ${s(m.scroll)}, shot ${s(m.shot)})`);
  }
}

// The project's review workspace: <project>/.ui-review/, ignored by git through
// its own .gitignore. It keeps the capture list between rounds, so a new round
// is one command instead of rebuilding the inventory.
function workspace(target) {
  let ws;
  if (target && /^https?:\/\//.test(target)) {
    ws = join(homedir(), 'Documents', 'ui-reviews', new URL(target).host);
  } else {
    const dir = resolve(target || process.cwd());
    const urlRoot = join(homedir(), 'Documents', 'ui-reviews');
    const isWorkspace = basename(dir) === '.ui-review' || dirname(dir) === urlRoot ||
      existsSync(join(dir, 'project.md')) || existsSync(join(dir, 'captures.json'));
    ws = isWorkspace ? dir : join(dir, '.ui-review');
  }
  mkdirSync(join(ws, 'rounds'), { recursive: true });
  if (ws.endsWith('.ui-review') && !existsSync(join(ws, '.gitignore'))) writeFileSync(join(ws, '.gitignore'), '*\n');
  return ws;
}

// Runs fn with the app prepared the way the chosen mode says. The inventory's
// "app" section names the modes; --mode picks one, otherwise "default" is used.
// Without an "app" section, or with --mode none, the app is assumed to be running.
//   "app": { "default": "dev",
//            "modes": { "dev": {},
//                       "prod": { "before": "npm run build", "start": "npm run preview",
//                                 "url": "http://localhost:4173", "after": "..." } } }
// "before" and "after" are shell commands run in the project folder. "after" always
// runs, also when "before" or the capture fails or the run is stopped, so make it
// safe to run twice. "start" runs in the background until the round ends; the run
// waits until "url" (or the first capture's URL) answers. "stop" is for a start
// command that moves the app to the background and returns; it always runs at the end.
async function withApp(listFile, fn) {
  const raw = JSON.parse(readFileSync(listFile, 'utf8'));
  const app = Array.isArray(raw) ? null : raw.app;
  const name = options.mode ?? app?.default;
  if (!app || !name || name === 'none') return fn();
  const mode = app.modes?.[name] || die(`No app mode "${name}". Known modes: ${Object.keys(app.modes || {}).join(', ') || 'none'}.`);
  const wsDir = dirname(resolve(listFile));
  const cwd = resolve(wsDir, mode.cwd ?? app.cwd ?? (basename(wsDir) === '.ui-review' ? '..' : '.'));
  const run = (cmd, what) => {
    say(`app ${name}: ${what}: ${cmd}`);
    return spawnSync(cmd, { cwd, shell: true, stdio: ['ignore', options.quiet ? 'ignore' : 'inherit', 'inherit'] }).status;
  };

  let server = null, cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (server && server.exitCode === null) { try { process.kill(-server.pid, 'SIGTERM'); } catch {} }
    if (mode.stop) run(mode.stop, 'stop');
    if (mode.after) run(mode.after, 'after');
  };
  process.once('exit', cleanup);
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => process.exit(130));

  try {
    if (mode.before && run(mode.before, 'before') !== 0) die(`app ${name}: "before" failed, so nothing was captured.`);
    if (mode.start) {
      const logFile = join(wsDir, `app-${name}.log`);
      const list = Array.isArray(raw) ? raw : raw.captures;
      const url = mode.url ?? list[0]?.url;
      const answers = () => fetch(url, { redirect: 'manual' }).then((r) => r.status < 500, () => false);
      // Something else on the port would pass the readiness check and end up in every capture.
      if (await answers()) die(`app ${name}: something already answers at ${url}. Stop it, or use another port or --mode none.`);
      say(`app ${name}: start: ${mode.start} (output in ${logFile})`);
      const out = openSync(logFile, 'w');
      server = spawn(mode.start, { cwd, shell: true, detached: true, stdio: ['ignore', out, out] });
      const end = Date.now() + (mode.startTimeout ?? 120) * 1000;
      // The port was free before, so a start that returns cleanly while the app
      // answers has moved itself to the background. "stop" ends it afterwards.
      const ended = async () => {
        if (server.exitCode === null) return false;
        if (server.exitCode === 0 && await answers()) {
          if (mode.stop) return 'background';
          die(`app ${name}: "start" returned and left the app running in the background. Add a "stop" command to the mode, or a flag that keeps "start" in the foreground. See ${logFile}.`);
        }
        die(`app ${name}: "start" exited with ${server.exitCode}. See ${logFile}.`);
      };
      for (;;) {
        if (await ended()) break;
        if (await answers()) {
          await new Promise((r) => setTimeout(r, 300));
          await ended();
          break;
        }
        if (Date.now() > end) die(`app ${name}: ${url} did not answer within ${mode.startTimeout ?? 120}s. See ${logFile}.`);
        await new Promise((r) => setTimeout(r, 500));
      }
      say(`app ${name}: ${url} is up`);
    }
    return await fn();
  } finally {
    cleanup();
  }
}

// Finds the pages of a site and writes a draft inventory, so a first round does not
// need a model to list them: sitemap.xml when there is one, otherwise same-site links
// followed from the start URL. Detail pages under one parent count as one kind and
// at most --max (5) of each kind are kept. With locale prefixes (/nl/, /en/) the start
// URL's locale is kept in full and only the home page of the others.
// Path words that suggest a link acts when visited. A crawl never opens these.
const UNSAFE = /(^|[\/_.-])(log-?out|sign-?out|delete|destroy|remove|unsubscribe|impersonate|approve|reject|decline|accept|confirm|cancel|archive|restore|publish|send|submit|export|download|import|sync|reset|revoke|invite|verify|activate|deactivate|toggle|duplicate|clone|pay|refund|checkout|order|token|callback|webhook|api)([\/_.-]|$)/i;
const ASSET = /\.(png|jpe?g|gif|svg|webp|avif|ico|pdf|zip|xml|txt|json|css|js|mjs|map|mp4|mp3|woff2?|ttf|rss|atom|md|ics|csv|vcf|docx?|xlsx?|pptx?|epub)$/i;
const LOCALE = /^[a-z]{2}(-[a-z]{2})?$/i;

async function discover(start, target) {
  const base = new URL(start);
  const ws = workspace(target ?? start);
  const out = join(ws, 'captures.json');
  const dest = existsSync(out) && !options.force ? join(ws, 'captures.draft.json') : out;
  const max = Number(options.max ?? 5);
  const norm = (href) => {
    try {
      const u = new URL(href, base);
      if (u.origin !== base.origin || ASSET.test(u.pathname) || UNSAFE.test(u.pathname)) return null;
      u.hash = ''; u.search = '';
      return u.href;
    } catch { return null; }
  };

  const browser = await chromium.launch();
  const file = authFile(start);
  if (existsSync(file) && sessionExpired(file)) {
    die(`LOGIN NEEDED: the saved session for ${base.host} has expired. Run: node web.mjs login ${start}`);
  }
  const context = await browser.newContext({ storageState: existsSync(file) ? file : undefined });
  const sitemap = async (url, depth = 0) => {
    const res = await context.request.get(url, { timeout: 15000 }).catch(() => null);
    if (!res?.ok()) return [];
    const xml = await res.text();
    const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
    if (!/<sitemapindex/i.test(xml)) return locs;
    if (depth > 1) return [];
    const all = [];
    for (const loc of locs.slice(0, 20)) all.push(...await sitemap(loc, depth + 1));
    return all;
  };

  let source = 'sitemap.xml';
  let urls = (await sitemap(new URL('/sitemap.xml', base).href)).map(norm).filter(Boolean);
  const page = await context.newPage();
  const links = async (url) => {
    await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    if (looksLikeLogin(url, page.url())) {
      await browser.close();
      die(`LOGIN NEEDED: ${url} redirects to a login page. Run: node web.mjs login ${url}`);
    }
    // Apps render their links after load, so give them a moment to settle.
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    return page.$$eval('a[href]', (as) => as.map((a) => a.href));
  };
  // With a saved session the visits are made as a real account, where a link can act on
  // a plain visit. So nothing beyond the start page is opened: its links go into the draft
  // unvisited, for the person or agent to check. --crawl-logged-in overrides this.
  const loggedIn = existsSync(file);
  const crawl = !loggedIn || options.crawlLoggedIn;
  if (!urls.length) {
    // Apps often render their links with JavaScript, so this uses a real page.
    source = 'links';
    const seen = new Set([norm(start)]);
    const queue = [[norm(start), 0]];
    let visited = 0;
    while (queue.length && visited < (crawl ? 40 : 1)) {
      const [url, depth] = queue.shift();
      visited++;
      for (const href of (await links(url).catch(() => [])).map(norm).filter(Boolean)) {
        if (seen.has(href)) continue;
        seen.add(href);
        if (depth < 2) queue.push([href, depth + 1]);
      }
    }
    urls = [...seen];
  } else {
    await links(start).catch(() => {}); // only to check the session
  }

  // One locale in full, the others by their home page only.
  const segments = (href) => new URL(href).pathname.split('/').filter(Boolean);
  const startLocale = segments(norm(start) ?? start)[0];
  const localized = urls.filter((u) => LOCALE.test(segments(u)[0] ?? '')).length > urls.length / 2;
  const keepLocale = localized && LOCALE.test(startLocale ?? '') ? startLocale
    : localized ? segments(urls.find((u) => segments(u).length))[0] : null;
  if (keepLocale) urls = urls.filter((u) => segments(u)[0] === keepLocale || segments(u).length <= 1);

  // Pages under one parent are one kind once that parent has more than `max` of them.
  const generic = (s) => (/^\d+$|^[0-9a-f-]{8,}$|^\d{4}-\d{2}(-\d{2})?$/i.test(s) ? ':id' : s);
  const parentOf = (u) => { const s = segments(u).map(generic); return s.length > 1 ? s.slice(0, -1).join('/') : ''; };
  const leaves = new Map();
  for (const u of [...new Set(urls)].sort()) {
    const isParent = urls.some((o) => o !== u && o.startsWith(u.endsWith('/') ? u : `${u}/`));
    const key = isParent ? `section:${u}` : parentOf(u);
    if (!leaves.has(key)) leaves.set(key, []);
    leaves.get(key).push(u);
  }
  const kept = [];
  for (const [key, list] of leaves) {
    const top = key === '' || key.startsWith('section:') || (keepLocale && key === keepLocale);
    kept.push(...(top ? list : list.slice(0, max)));
  }
  const home = norm(new URL(keepLocale ? `/${keepLocale}/` : '/', base).href);
  const ordered = [...new Set([home, ...kept.sort()])].filter((u) => u && urls.includes(u)).slice(0, 80);
  if (home && !ordered.includes(home)) ordered.unshift(home);

  const slug = (u) => new URL(u).pathname.replace(/^\/|\/$/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'home';
  const captures = ordered.map((u) => ({ name: slug(u), url: u, widths: ['phone', 'tablet', 'desktop'] }));

  // A menu that only phones show, opened once.
  const phone = await browser.newContext({ storageState: existsSync(file) ? file : undefined,
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await phone.newPage();
  await p.goto(home ?? start, { waitUntil: 'load', timeout: 30000 }).catch(() => {});
  // A nav toggle mentions menu or nav in its label, id or aria-controls. Prefer one desktop hides.
  const findToggles = (page) => page.$$eval('button, summary, [role="button"], [aria-controls], [aria-expanded]', (els) =>
    els.filter((e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== 'hidden')
      .map((e) => ({ id: e.id, controls: e.getAttribute('aria-controls'),
        label: (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60) }))
      .filter((t) => /menu|menü|nav/i.test(`${t.label} ${t.id} ${t.controls ?? ''}`))).catch(() => []);
  const mobile = await findToggles(p);
  await p.setViewportSize({ width: 1440, height: 900 });
  const wide = new Set((await findToggles(p)).map((t) => `${t.id}|${t.label}`));
  const toggle = mobile.find((t) => !wide.has(`${t.id}|${t.label}`)) ?? mobile[0];
  let menu = null;
  if (toggle) {
    // Ids with digits are often generated per build, so they are not used as selectors.
    const stable = (id) => id && !/\d/.test(id);
    const click = stable(toggle.id) ? `css=#${toggle.id}` : `role=button[name="${toggle.label}"]`;
    menu = toggle.label || toggle.id;
    const steps = [{ click }];
    if (stable(toggle.controls)) steps.push({ waitFor: `css=#${toggle.controls}` });
    captures.splice(1, 0, { name: `${slug(home ?? start)}-menu-open`, url: home ?? start, widths: ['phone'], fullPage: false, steps });
  }
  await browser.close();

  const sizes = { phone: { width: 390, height: 844, scale: 2 }, tablet: { width: 768, height: 1024 }, desktop: { width: 1440, height: 900 } };
  writeFileSync(dest, JSON.stringify({ concurrency: 4, sizes, captures }, null, 1));
  if (!crawl) console.log('Logged in, so only the start page was opened. Its links are in the draft unvisited: ' +
    'check them before capturing, as a capture does open every URL.');
  console.log(`Found ${urls.length} page(s) via ${source}${keepLocale ? `, kept locale /${keepLocale}/` : ''}. ` +
    `Wrote ${captures.length} entries${menu ? ', including the phone menu' : ''} to ${dest}.`);
}

async function round(target) {
  const ws = workspace(target);
  const list = join(ws, 'captures.json');
  if (!existsSync(list)) die(`No ${list} yet. Write the inventory there first (see SKILL.md).`);
  let dir;
  // The round folder is made once the app is ready, so a failed start leaves none behind.
  const failed = await withApp(list, () => {
    const day = new Date().toISOString().slice(0, 10);
    let n = 2;
    dir = join(ws, 'rounds', day);
    while (existsSync(dir)) dir = join(ws, 'rounds', `${day}-${n++}`);
    mkdirSync(dir, { recursive: true });
    process.env.REVIEW_DIR = dir;
    return shots(list, options);
  });
  if (!readdirSync(join(dir, 'shots')).length) {
    rmSync(dir, { recursive: true, force: true });
    die('Nothing was captured, so the round folder was removed.');
  }
  console.log(`ROUND ${dir}`);
  if (failed) process.exit(1);
}

if (cmd === 'login' && arg) { if (!(await login(arg))) process.exit(1); }
else if (cmd === 'round') await round(arg);
else if (cmd === 'workspace') console.log(workspace(arg));
else if (cmd === 'discover' && arg) await discover(arg, argv[2]);
else if (cmd === 'check' && arg) await check(arg);
else if (cmd === 'shots' && arg) { if (await withApp(arg, () => shots(arg, options))) process.exit(1); }
else if (cmd === 'logout' && arg) { rmSync(authFile(arg), { force: true }); console.log('Removed.'); }
else die('Usage: node web.mjs login|check|logout <url> | discover <url> [project-dir] | shots <captures.json> | round|workspace [project-dir|url]');
