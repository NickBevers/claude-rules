#!/usr/bin/env node
// Web capture for the review board, with a saved login session.
//
//   node web.mjs login <url>              Opens a real browser window. Log in there.
//                                         Saves the session once the browser reaches
//                                         <url> again, or when you close the window.
//   node web.mjs check <url>              Says whether the saved session still works.
//   node web.mjs shots <captures.json>    Captures every entry into $REVIEW_DIR/shots/.
//                                         When the session has expired it opens one
//                                         login window, waits, and carries on.
//                                         NO_LOGIN=1 turns that off.
//   node web.mjs logout <url>             Deletes the saved session for that host.
//   node web.mjs round [project-dir|url]  Starts a new review round in the workspace:
//                                         makes rounds/<date>/ and captures everything
//                                         in its captures.json. Prints the round folder
//                                         on the last line.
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
//                 { "wait": 500 }, { "waitFor": "css=.loaded" } ] }]
// Top-level "defaults" can be given by using an object instead:
//   { "defaults": { "width": 390, "height": 844, "scale": 3 }, "captures": [ ... ] }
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
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const AUTH_DIR = join(homedir(), '.config', 'ui-review-board', 'auth');
const LOGIN_PATH = /\/(login|signin|sign-in|auth|sso|oauth|session|wachtwoord|inloggen)(\/|$|\?)/i;

const [cmd, arg] = process.argv.slice(2);
const die = (msg) => { console.error(msg); process.exit(1); };
const authFile = (url) => join(AUTH_DIR, `${new URL(url).host}.json`);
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
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ storageState: file })).newPage();
  await page.goto(url, { waitUntil: 'networkidle' }).catch(() => {});
  const landed = page.url(), title = await page.title();
  await browser.close();
  if (looksLikeLogin(url, landed)) die(`LOGGED OUT: ${url} redirected to ${landed}. Run login again.`);
  console.log(`OK: ${landed} ("${title}")`);
}

async function runStep(page, s) {
  if (s.click) await page.locator(s.click).first().click();
  else if (s.hover) await page.locator(s.hover).first().hover();
  else if (s.press) await page.keyboard.press(s.press);
  else if (s.waitFor) await page.locator(s.waitFor).first().waitFor();
  else if (s.wait) await page.waitForTimeout(s.wait);
  else if (s.scroll === 'bottom') await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  else if (s.scroll !== undefined) await page.evaluate((y) => window.scrollBy(0, y), s.scroll);
  else throw new Error(`Unknown step ${JSON.stringify(s)}`);
  await page.waitForTimeout(s.settle ?? 400);
}

// Scroll through the page one viewport at a time and back to the top, so lazy
// images and content that appears on scroll are in the full-page capture.
async function loadWholePage(page) {
  const start = await page.evaluate(() => window.scrollY);
  await page.evaluate(async () => {
    const step = window.innerHeight * 0.8;
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 120));
    }
  });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.evaluate((y) => window.scrollTo(0, y), start);
}

async function shots(listFile) {
  const dir = process.env.REVIEW_DIR || die('Set REVIEW_DIR to the review folder first');
  const raw = JSON.parse(readFileSync(listFile, 'utf8'));
  const defaults = Array.isArray(raw) ? {} : raw.defaults || {};
  const list = Array.isArray(raw) ? raw : raw.captures;
  mkdirSync(join(dir, 'shots'), { recursive: true });

  const browser = await chromium.launch();
  const contexts = new Map();
  const contextFor = async (c) => {
    const key = [new URL(c.url).host, c.width, c.height, c.scale, c.colorScheme].join('|');
    if (!contexts.has(key)) {
      const file = authFile(c.url);
      contexts.set(key, await browser.newContext({
        storageState: existsSync(file) ? file : undefined,
        viewport: { width: c.width, height: c.height },
        deviceScaleFactor: c.scale,
        colorScheme: c.colorScheme,
        isMobile: c.width < 600 && c.scale > 1,
        hasTouch: c.width < 600 && c.scale > 1,
      }));
    }
    return contexts.get(key);
  };

  const vpFile = join(dir, 'viewports.json');
  const viewports = existsSync(vpFile) ? JSON.parse(readFileSync(vpFile, 'utf8')) : {};
  let previous = null, failed = 0;
  // When a capture lands on a login page, open one login window, wait for the
  // person, and go on with the same capture. Only once per run: if it still
  // lands on a login page after that, stop instead of opening windows again.
  let triedLogin = false;
  const open = async (c) => {
    const page = await (await contextFor(c)).newPage();
    await page.goto(c.url, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
    return page;
  };
  for (const entry of list) {
    const c = { width: 1440, height: 900, scale: 1, colorScheme: 'light', fullPage: true, ...defaults, ...entry };
    const out = join(dir, 'shots', `${c.name}.png`);
    let page = await open(c);
    try {
      if (looksLikeLogin(c.url, page.url()) && !triedLogin && !process.env.NO_LOGIN) {
        triedLogin = true;
        await page.close();
        for (const ctx of contexts.values()) await ctx.close();
        contexts.clear();
        if (!(await login(c.url))) {
          console.log('FAIL login was not finished, so the run stopped. Run it again when you can log in.');
          failed += list.length;
          break;
        }
        page = await open(c);
      }
      if (looksLikeLogin(c.url, page.url())) {
        console.log(`FAIL ${c.name}: still lands on ${page.url()} after logging in. Stopping.`);
        failed += list.length;
        break;
      }
      for (const s of c.steps || []) await runStep(page, s);
      if (c.fullPage) await loadWholePage(page);
      await page.waitForTimeout(c.settle ?? 600);
      const png = await page.screenshot({ path: out, fullPage: c.fullPage, animations: 'disabled' });
      const hash = createHash('sha1').update(png).digest('hex');
      if (hash === previous) {
        rmSync(out);
        throw new Error('identical to the previous capture, so removed. Check the steps.');
      }
      previous = hash;
      viewports[`${c.name}.png`] = { width: c.width, height: c.height, scale: c.scale };
      const tall = png.readUInt32BE(20);
      if (tall > 16000) console.log(`warn ${c.name}: ${tall}px tall. Some viewers cut very tall images; consider a lower scale.`);
      console.log(`ok   ${c.name}`);
    } catch (e) {
      failed++;
      console.log(`FAIL ${c.name}: ${e.message.split('\n')[0]}`);
    } finally {
      await page.close().catch(() => {});
    }
  }
  await browser.close();
  writeFileSync(vpFile, JSON.stringify(viewports, null, 1));
  return failed;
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
    ws = basename(dir) === '.ui-review' || existsSync(join(dir, 'project.md')) ? dir : join(dir, '.ui-review');
  }
  mkdirSync(join(ws, 'rounds'), { recursive: true });
  if (ws.endsWith('.ui-review') && !existsSync(join(ws, '.gitignore'))) writeFileSync(join(ws, '.gitignore'), '*\n');
  return ws;
}

async function round(target) {
  const ws = workspace(target);
  const list = join(ws, 'captures.json');
  if (!existsSync(list)) die(`No ${list} yet. Write the inventory there first (see SKILL.md).`);
  const day = new Date().toISOString().slice(0, 10);
  let dir = join(ws, 'rounds', day), n = 2;
  while (existsSync(dir)) dir = join(ws, 'rounds', `${day}-${n++}`);
  mkdirSync(dir, { recursive: true });
  process.env.REVIEW_DIR = dir;
  const failed = await shots(list);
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
else if (cmd === 'check' && arg) await check(arg);
else if (cmd === 'shots' && arg) { if (await shots(arg)) process.exit(1); }
else if (cmd === 'logout' && arg) { rmSync(authFile(arg), { force: true }); console.log('Removed.'); }
else die('Usage: node web.mjs login|check|logout <url> | shots <captures.json> | round|workspace [project-dir|url]');
