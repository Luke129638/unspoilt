// Real-browser check: the settings popup opens already filled in. No wrong plan or buttons first,
// no jump, and no switches sliding from off to on. jsdom has no layout or transitions.
// Needs Playwright (not in package.json): `node real-browser-popup.js`.
const { chromium } = require("playwright");
const path = require("path");
let fails = 0;
const check = (n, ok, extra) => { console.log((ok ? "PASS " : "FAIL ") + n + (ok ? "" : "  " + JSON.stringify(extra))); if (!ok) fails++; };
const settings = { bunker: true, mode: "keywords", deviceId: "device-tests", license: { code: "ABCD-EFGH-JKLM", active: true, plan: "monthly", until: Date.now() + 30 * 864e5, checkedAt: Date.now() } };
const comment = (t) => `<ytd-comment-thread-renderer><div id="content-text">${t}</div></ytd-comment-thread-renderer>`;
const video = `<!doctype html><title>vid</title><body>${comment("Thor").repeat(12)}${comment("nice").repeat(100)}</body>`;

(async () => {
  const ext = path.join(__dirname, "..", "extension");
  const ctx = await chromium.launchPersistentContext("", { channel: "chromium", headless: true, args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext] });
  await ctx.route(/^https?:/, (r) => /youtube\.com\/watch/.test(r.request().url()) ? r.fulfill({ contentType: "text/html", body: video }) : r.fulfill({ status: 404, body: "" }));
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  await new Promise((r) => setTimeout(r, 500)); // let the install step finish
  await sw.evaluate((s) => chrome.storage.local.set(s), settings);
  const site = await ctx.newPage(); await site.goto("https://www.youtube.com/watch?v=1"); await site.waitForTimeout(600);

  const popup = await ctx.newPage();
  await popup.addInitScript(() => { // what a person could see, frame by frame
    const seen = window.__seen = [], started = performance.now();
    const knob = (id) => new DOMMatrix(getComputedStyle(document.querySelector("#" + id + " + span"), "::before").transform).e;
    window.__knob = knob;
    const look = () => {
      if (document.querySelector("#add-status") && getComputedStyle(document.querySelector("#plan")).opacity !== "0") {
        seen.push({ at: Math.round(performance.now() - started), plan: document.querySelector("#plan-text").textContent, buy: !document.querySelector("#plan-buy").hidden,
          height: document.body.scrollHeight, films: document.querySelectorAll("#watchlist li").length, knobs: [knob("enabled"), knob("bunker")] });
      }
      if (seen.length < 40) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  for (const nth of ["first", "second"]) {
    await popup.goto(sw.url().replace("background.js", "popup.html")); await popup.waitForTimeout(1200);
    const seen = await popup.evaluate(() => window.__seen), a = seen[0];
    const n = (t) => nth + " opening: " + t;
    check(n("the popup appears promptly"), seen.length > 10 && a.at < 400, a);
    check(n("the right plan from the start, no 'Get Unspoilt' for someone who pays"), seen.every((s) => /monthly/.test(s.plan) && !s.buy), a);
    check(n("nothing jumps"), seen.every((s) => s.height === a.height && s.films === a.films), [a, seen[seen.length - 1]]);
    check(n("switches are already on"), seen.every((s) => s.knobs.every((k) => k === 18)), seen.slice(0, 6).map((s) => s.knobs));
  }
  const slide = await popup.evaluate(async () => {
    document.querySelector("#bunker").click(); const at = [];
    for (let i = 0; i < 30; i++) { await new Promise(requestAnimationFrame); at.push(window.__knob("bunker")); }
    return at;
  });
  check("a switch still slides when it's tapped", slide.some((x) => x > 1 && x < 17) && slide[slide.length - 1] === 0, slide);
  await ctx.close();
  console.log(fails ? fails + " FAILED" : "ALL PASSED"); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
