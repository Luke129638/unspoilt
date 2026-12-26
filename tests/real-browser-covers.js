// Real-browser check: Bunker covers must not move anything on the page. jsdom can't measure layout.
// Needs Playwright (not in package.json): `node real-browser-covers.js` after tools/build_all.sh.
const { chromium, devices } = require("playwright");
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
let fails = 0;
const check = (n, ok, extra) => { console.log((ok ? "PASS " : "FAIL ") + n + (ok ? "" : "  " + JSON.stringify(extra))); if (!ok) fails++; };
const settings = { bunker: true, deviceId: "device-tests", license: { code: "ABCD-EFGH-JKLM", active: true, plan: "monthly", until: Date.now() + 30 * 864e5, checkedAt: Date.now() } };

// A player pinned to the top, two tiles placed by the page, and two ordinary tiles.
const html = `<!doctype html><head><meta name="viewport" content="width=device-width"><style>
  body { margin: 0; padding-top: 220px } ytm-media-item { display: block; height: 180px }
  #player-container-id { position: fixed; top: 0; left: 0; right: 0; height: 220px }
  .grid { position: relative; height: 400px } .grid ytm-media-item { position: absolute; width: 300px }
  body #static { position: static }</style></head><body>
  <div id="player-container-id"></div>
  <ytm-slim-video-metadata-section-renderer><h2>Avengers breakdown</h2></ytm-slim-video-metadata-section-renderer>
  <div class="grid"><ytm-media-item style="top:0">Avengers trailer</ytm-media-item><ytm-media-item style="top:200px">Avengers theory</ytm-media-item></div>
  <ytm-media-item>Avengers recap</ytm-media-item><ytm-media-item id="static">Avengers clip</ytm-media-item>
  <div style="height:3000px"></div></body>`;

async function run(name, page, start) {
  const boxes = () => page.evaluate(() => [...document.querySelectorAll("#player-container-id, ytm-media-item")].map((el) => {
    const at = (e) => { const r = e.getBoundingClientRect(); return [r.top, r.left, r.width, r.height].map(Math.round).join(); };
    const c = el.querySelector(":scope > [data-unspoilt-cover]");
    return { box: at(el), cover: c && at(c) };
  }));
  const before = await boxes();
  await start(); await page.waitForTimeout(900);
  const after = await boxes();
  check(name + ": every cover fits its box", after.every((b) => b.cover === b.box), after);
  check(name + ": nothing on the page moved", after.every((b, i) => b.box === before[i].box), { before, after });
  await page.evaluate(() => scrollTo(0, 500)); await page.waitForTimeout(100);
  check(name + ": a pinned player stays pinned while scrolling", (await boxes())[0].box === before[0].box);
}
const serve = (ctx) => ctx.route(/.*/, (r) => /^https:\/\/(www|m)\.youtube\.com\/watch/.test(r.request().url())
  ? r.fulfill({ contentType: "text/html", body: html }) : r.fulfill({ status: 404, body: "" }));

(async () => {
  const ext = path.join(root, "extension");
  const ctx = await chromium.launchPersistentContext("", { channel: "chromium", headless: true, args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext] });
  await serve(ctx);
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  const page = await ctx.newPage(); await page.goto("https://www.youtube.com/watch?v=1");
  await run("extension", page, () => sw.evaluate((s) => chrome.storage.local.set(s), settings));
  await ctx.close();

  const browser = await chromium.launch();
  const phone = await browser.newContext({ ...devices["iPhone 13"] }); // iPhone size, but not Safari's engine
  await serve(phone);
  const p = await phone.newPage(); await p.goto("https://m.youtube.com/watch?v=1");
  await p.evaluate((s) => localStorage.setItem("unspoilt-settings", JSON.stringify(s)), settings);
  await run("phone version", p, () => p.evaluate(fs.readFileSync(path.join(root, "dist/phone-browser/unspoilt-runner.js"), "utf8")));
  await browser.close();
  console.log(fails ? fails + " FAILED" : "ALL PASSED"); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
