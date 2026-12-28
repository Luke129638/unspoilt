// Real-browser check: the phone version's settings panel must fit on the screen, whichever way
// the phone is held. jsdom (the other tests) never lays out a page.
// Needs Playwright (not in package.json): `node real-browser-panel.js` after tools/build_all.sh.
const { chromium, devices } = require("playwright");
const fs = require("fs"), path = require("path");
const code = fs.readFileSync(path.join(__dirname, "..", "dist", "phone-browser", "unspoilt-runner.js"), "utf8");
const html = `<!doctype html><head><meta name="viewport" content="width=device-width"></head><body><div style="height:4000px">feed</div></body>`;
let fails = 0;
const check = (n, ok, extra) => { console.log((ok ? "PASS " : "FAIL ") + n + (ok ? "" : "  " + JSON.stringify(extra))); if (!ok) fails++; };

(async () => {
  const browser = await chromium.launch(); // phone sizes and touch, but not Safari's engine
  const small = (width, height) => ({ ...devices["iPhone 13"], viewport: { width, height } });
  const phones = { "iPhone 13": devices["iPhone 13"], "iPhone 13 sideways": devices["iPhone 13 landscape"],
    "small phone": small(320, 454), "small phone sideways": small(568, 232), "360-wide Android": small(360, 640) };
  for (const [name, device] of Object.entries(phones)) {
    const ctx = await browser.newContext(device);
    await ctx.route(/.*/, (r) => /youtube\.com\/watch/.test(r.request().url())
      ? r.fulfill({ contentType: "text/html", body: html }) : r.fulfill({ status: 404, body: "" }));
    const page = await ctx.newPage();
    await page.goto("https://m.youtube.com/watch?v=1");
    await page.evaluate(code);
    await page.waitForTimeout(200);
    await page.tap(".unspoilt-fab");
    await page.waitForTimeout(200);
    const seen = await page.evaluate(() => {
      const panel = document.querySelector(".unspoilt-panel");
      const p = panel.getBoundingClientRect(), fab = document.querySelector(".unspoilt-fab").getBoundingClientRect();
      const reachable = (el) => { // is this what a tap in its middle would hit?
        const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!hit && el.contains(hit);
      };
      const out = { top: p.top, left: p.left, right: innerWidth - p.right, bottom: innerHeight - p.bottom,
        close: reachable(panel.querySelector(".unspoilt-x")),
        note: getComputedStyle(document.querySelector(".unspoilt-paused")).display,
        clearOfButton: p.bottom <= fab.top || p.right <= fab.left };
      panel.scrollTop = panel.scrollHeight;
      out.add = reachable([...panel.querySelectorAll("button")].find((b) => b.textContent === "Add film"));
      return out;
    });
    check(name + ": the whole panel is on the screen", Math.min(seen.top, seen.left, seen.right, seen.bottom) >= 0, seen);
    check(name + ": its close button and Add film can be tapped", seen.close && seen.add, seen);
    check(name + ": it doesn't sit on the U button", seen.clearOfButton, seen);
    await page.evaluate(() => document.querySelector(".unspoilt-x").click());
    const after = await page.evaluate(() => getComputedStyle(document.querySelector(".unspoilt-paused")).display);
    check(name + ": the 'Unspoilt is off' note makes way while it's open", seen.note === "none" && after !== "none", { open: seen.note, closed: after });
    await ctx.close();
  }
  await browser.close();
  console.log(fails ? fails + " FAILED" : "ALL PASSED"); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
