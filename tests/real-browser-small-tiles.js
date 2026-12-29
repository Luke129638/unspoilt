// Real-browser check: a Bunker cover's words and button stay inside small video tiles.
// Needs Playwright (not in package.json): `node real-browser-small-tiles.js` after tools/build_all.sh.
const { chromium, devices } = require("playwright");
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
let fails = 0;
const check = (n, ok, extra) => { console.log((ok ? "PASS " : "FAIL ") + n + (ok ? "" : "  " + JSON.stringify(extra))); if (!ok) fails++; };
const settings = {
  bunker: true, mode: "keywords",
  watchlist: [{ title: "A Film With Quite a Long Name: The Second Part", keywords: ["Zorbleflax"], franchise: ["Zorbleflax"] }],
  license: { code: "AAAA-BBBB-CCCC", active: true, plan: "monthly", until: Date.now() + 9e8, checkedAt: Date.now() }
};
const sizes = [["100%", 72], ["100%", 80], ["100%", 90], ["100%", 94], ["100%", 110], ["100%", 126], ["110px", 176], ["150px", 240], ["100%", 240]];
const html = `<!doctype html><head><meta name="viewport" content="width=device-width"><title>vid</title></head><body style="margin:0">` +
  sizes.map(([w, h]) => `<ytm-compact-video-renderer style="display:block;margin-bottom:8px;width:${w};height:${h}px">Zorbleflax clip</ytm-compact-video-renderer>`).join("") + "</body>";

async function run(name, page) {
  await page.waitForSelector(".unspoilt-cover");
  await page.waitForTimeout(300);
  const covers = await page.evaluate(() => [...document.querySelectorAll(".unspoilt-cover")].map((c) => {
    const b = c.getBoundingClientRect();
    const kids = [...c.children].map((k) => k.getBoundingClientRect()).filter((r) => r.height);
    const out = (r) => Math.max(b.top - r.top, r.bottom - b.bottom, b.left - r.left, r.right - b.right);
    return { size: Math.round(b.width) + "x" + Math.round(b.height), out: Math.round(Math.max(...kids.map(out))),
      button: c.querySelector("button").getBoundingClientRect().height > 0, reason: c.querySelector(".unspoilt-cover-why").getBoundingClientRect().height > 0 };
  }));
  check(name + ": every tile is covered", covers.length === sizes.length, covers);
  check(name + ": nothing sticks out of its tile", covers.every((c) => c.out <= 0), covers.filter((c) => c.out > 0));
  check(name + ": 'Show anyway' is always there", covers.every((c) => c.button), covers);
  check(name + ": the reason still shows where there's room", covers.filter((c) => c.reason).length === 5, covers);
}

const serve = (ctx) => ctx.route(/.*/, (r) => /^https:\/\/(www|m)\.youtube\.com\/feed/.test(r.request().url())
  ? r.fulfill({ contentType: "text/html", body: html }) : r.fulfill({ status: 404, body: "" }));

(async () => {
  const ext = path.join(root, "extension");
  const ctx = await chromium.launchPersistentContext("", { channel: "chromium", headless: true, viewport: { width: 400, height: 800 }, args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext] });
  await serve(ctx);
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  await sw.evaluate((s) => chrome.storage.local.set(s), settings);
  const page = await ctx.newPage(); await page.goto("https://www.youtube.com/feed");
  await run("extension", page);
  await ctx.close();

  const browser = await chromium.launch();
  for (const device of ["iPhone SE", "iPhone 13"]) {
    const phone = await browser.newContext({ ...devices[device] }); // iPhone size, but not Safari's engine
    await serve(phone);
    const p = await phone.newPage(); await p.goto("https://m.youtube.com/feed");
    await p.evaluate((s) => localStorage.setItem("unspoilt-settings", JSON.stringify(s)), settings);
    await p.evaluate(fs.readFileSync(path.join(root, "dist/phone-browser/unspoilt-runner.js"), "utf8"));
    await run("phone version, " + device, p);
  }
  await browser.close();
  console.log(fails ? fails + " FAILED" : "ALL PASSED"); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
