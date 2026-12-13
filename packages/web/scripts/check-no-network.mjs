#!/usr/bin/env node
/**
 * Browser check for the web converter: proves zero network requests after page load.
 *
 *  1. Serves packages/web/dist on 127.0.0.1 (random port) with a tiny Node server.
 *  2. Opens it in headless Chromium (puppeteer-core; set CHROME_PATH or let it find a local build).
 *  3. Records every request the page makes (CDP Network domain, incl. data:/blob: URLs).
 *  4. After `load`, uploads every fixture through the file input, waits for the conversion,
 *     opens a preview, downloads the zip, and probes fetch()/sendBeacon/WebSocket.
 *  5. Fails if any request was made after load, or if the probes were not blocked by CSP.
 *
 * Writes a JSON summary to stdout. Exit code 0 = pass.
 */
import { createServer } from "node:http";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const WEB = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(WEB, "dist");
const FIXTURES = fileURLToPath(new URL("../../../fixtures/", import.meta.url));
const DOWNLOADS = fileURLToPath(new URL("../../../.cache/web-check-downloads/", import.meta.url));

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const pw = join(homedir(), ".cache/ms-playwright");
  if (existsSync(pw)) {
    for (const d of readdirSync(pw).sort().reverse()) {
      for (const rel of ["chrome-linux/chrome", "chrome-linux/headless_shell"]) {
        const p = join(pw, d, rel);
        if (existsSync(p)) return p;
      }
    }
  }
  for (const p of ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"]) if (existsSync(p)) return p;
  throw new Error("No Chromium found; set CHROME_PATH.");
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };
const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const path = join(DIST, url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname));
  if (!path.startsWith(DIST) || !existsSync(path) || statSync(path).isDirectory()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" }).end(readFileSync(path));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const fixtures = [];
(function walk(d) {
  for (const n of readdirSync(d).sort()) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (!n.endsWith(".md")) fixtures.push(p);
  }
})(FIXTURES);

rmSync(DOWNLOADS, { recursive: true, force: true });
mkdirSync(DOWNLOADS, { recursive: true });

const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ["--no-sandbox", "--disable-gpu", "--no-first-run", "--disable-background-networking", "--disable-component-update", "--disable-sync"] });
const result = { origin, chrome: await browser.version(), beforeLoad: [], afterLoad: [], cspViolations: [], probes: {}, ui: {} };
let loaded = false;
try {
  const page = await browser.newPage();
  const cdp = await page.createCDPSession();
  await cdp.send("Network.enable");
  await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: DOWNLOADS, eventsEnabled: true });
  cdp.on("Network.requestWillBeSent", (e) => (loaded ? result.afterLoad : result.beforeLoad).push(`${e.request.method} ${e.request.url.slice(0, 120)}`));
  page.on("console", (m) => m.type() === "error" && result.cspViolations.push(`console: ${m.text().slice(0, 200)}`));
  await page.evaluateOnNewDocument(() => {
    document.addEventListener("securitypolicyviolation", (e) => ((window.__csp ??= []).push(`${e.violatedDirective} ${e.blockedURI}`)));
  });

  await page.goto(origin + "/", { waitUntil: "load" });
  await page.waitForSelector("body[data-ready=true]");
  await new Promise((r) => setTimeout(r, 500));
  loaded = true;

  const inputEl = await page.$("#file-input");
  await inputEl.uploadFile(...fixtures);
  await page.waitForSelector("body[data-state=done]", { timeout: 120000 });
  result.ui.status = await page.$eval("#status", (e) => e.textContent);
  result.ui.books = await page.$$eval("#books button", (b) => b.length);
  result.ui.betaVisible = await page.$eval("#beta", (e) => !e.hidden);
  result.ui.problems = await page.$$eval("#problems li.error", (l) => l.map((x) => x.textContent));
  await page.click("#books li:nth-child(2) button");
  result.ui.previewStartsWithFrontmatter = await page.$eval("#preview", (e) => e.textContent.startsWith("---\n"));
  if (process.env.SCREENSHOT) {
    await page.setViewport({ width: 1280, height: 900 });
    await page.screenshot({ path: process.env.SCREENSHOT, fullPage: false });
  }

  const done = new Promise((resolve) => cdp.on("Browser.downloadProgress", (e) => e.state === "completed" && resolve(e)));
  await page.click("#download");
  await Promise.race([done, new Promise((_, rej) => setTimeout(() => rej(new Error("download timeout")), 20000))]);
  const zips = readdirSync(DOWNLOADS).filter((n) => n.endsWith(".zip"));
  result.ui.zip = zips.map((n) => ({ name: n, bytes: statSync(join(DOWNLOADS, n)).size, magicPK: readFileSync(join(DOWNLOADS, n)).subarray(0, 2).toString() === "PK" }));

  // Probes: an upload attempt must be blocked by CSP before it reaches the network.
  result.probes = await page.evaluate(async () => {
    const out = {};
    try {
      await fetch("https://example.com/upload", { method: "POST", body: "x" });
      out.fetch = "NOT BLOCKED";
    } catch (e) {
      out.fetch = `blocked: ${e.name}`;
    }
    try {
      // sendBeacon returns true once queued; CSP blocks it afterwards (checked via violations + network log).
      out.beacon = navigator.sendBeacon("https://example.com/b", "x") ? "queued" : "refused";
    } catch (e) {
      out.beacon = `blocked: ${e.name}`;
    }
    try {
      new WebSocket("wss://example.com/");
      out.websocket = "constructed (see violations)";
    } catch (e) {
      out.websocket = `blocked: ${e.name}`;
    }
    await new Promise((r) => setTimeout(r, 300));
    out.violations = window.__csp ?? [];
    return out;
  });
  await new Promise((r) => setTimeout(r, 500));
} finally {
  await browser.close();
  server.close();
}

// blob: URLs (the zip download) are in-memory, not network.
const networkAfterLoad = result.afterLoad.filter((r) => !/^\w+ (blob|data):/.test(r));
const pass =
  networkAfterLoad.length === 0 &&
  result.ui.books > 10 &&
  result.ui.betaVisible &&
  result.ui.zip?.[0]?.magicPK &&
  /^blocked/.test(result.probes.fetch) &&
  ["https://example.com/upload", "https://example.com/b", "wss://example.com/"].every((u) => result.probes.violations.includes(`connect-src ${u}`));
result.networkAfterLoad = networkAfterLoad;
result.fixturesUploaded = fixtures.map((f) => relative(FIXTURES, f));
result.pass = Boolean(pass);
console.log(JSON.stringify(result, null, 2));
process.exit(pass ? 0 : 1);
