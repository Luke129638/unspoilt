// Real-browser check: runs the extension and the phone version in Chromium on stand-in YouTube
// pages, and checks what a person would see. jsdom (the other tests) never lays out or draws a page.
// Needs Playwright (not in package.json): `npm run test:browser` after tools/build_all.sh.
const { chromium, devices } = require("playwright");
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
let fails = 0;
const check = (n, ok, extra) => { console.log((ok ? "PASS " : "FAIL ") + n + (extra ? "  " + JSON.stringify(extra) : "")); if (!ok) fails++; };
const comment = (t) => `<ytd-comment-thread-renderer><ytd-comment-view-model><div id="content-text">${t}</div></ytd-comment-view-model></ytd-comment-thread-renderer>`;
const tile = (id, t) => `<ytd-rich-item-renderer style="display:block;height:140px"><a href="/watch?v=${id}">${t}</a></ytd-rich-item-renderer>`;
const html = `<!doctype html><head><meta name="viewport" content="width=device-width"><title>vid</title></head><body>
<ytd-watch-flexy><div id="movie_player" style="height:200px"><video></video></div></ytd-watch-flexy>
<ytd-watch-metadata><h1>My cooking vlog</h1><div id="desc">nice food</div></ytd-watch-metadata>
<div id="comments">${comment("Thor was great")}${comment("lovely <b>video</b>")}${comment("wow<br>Loki<br>nice")}</div><div id="feed"></div><span id="clock"></span></body>`;

async function run(name, page, setBunker) {
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const n = (t) => name + ": " + t;
  const seen = () => page.evaluate(() => [...document.querySelectorAll("#content-text")].map((e) => {
    const s = getComputedStyle(e);
    return s.visibility !== "visible" ? "invisible" : s.filter !== "none" ? "blurred" : "shown";
  }));
  await page.waitForTimeout(800);
  let v = await seen();
  check(n("spoiler blurred, ordinary comment readable, line breaks handled"), v.join() === "blurred,shown,blurred", v);

  // No frame may show an unchecked spoiler, or leave an ordinary comment blank for long.
  const late = await page.evaluate((h) => new Promise((res) => {
    document.querySelector("#comments").insertAdjacentHTML("beforeend", h);
    const [ok, bad] = [...document.querySelectorAll("#content-text")].slice(-2);
    let blank = 0, leaked = 0, i = 0;
    const f = () => {
      if (getComputedStyle(ok).visibility !== "visible") blank++;
      const s = getComputedStyle(bad); if (s.visibility === "visible" && s.filter === "none") leaked++;
      if (++i < 40) requestAnimationFrame(f); else res({ blank, leaked });
    };
    requestAnimationFrame(f);
  }), comment("late and harmless") + comment("late loki"));
  check(n("late comments: never leaked, not left blank"), late.leaked === 0 && late.blank <= 2, late);

  await setBunker(true); await page.waitForTimeout(400);
  const t = await page.evaluate((h) => new Promise((res) => {
    const c = document.querySelector("#clock"); setInterval(() => { c.textContent = performance.now(); }, 100); // a page that never sits still
    document.querySelector("#feed").innerHTML = h;
    const el = document.querySelector("ytd-rich-item-renderer"); let frames = 0;
    const f = () => el.classList.contains("unspoilt-covered") || frames > 200 ? res(frames) : (frames++, requestAnimationFrame(f));
    requestAnimationFrame(f);
  }), tile("aaa", "Avengers trailer reaction") + tile("bbb", "Pasta recipe"));
  check(n("Bunker cover is up before the tile is seen"), t <= 2, { frames: t });
  check(n("unrelated tile left alone"), await page.evaluate(() => !document.querySelectorAll("ytd-rich-item-renderer")[1].classList.contains("unspoilt-covered")));

  const tileCovered = () => page.evaluate(() => !!document.querySelector("ytd-rich-item-renderer > [data-unspoilt-cover]"));
  const same = await page.evaluate(async () => {
    const el = document.querySelector("ytd-rich-item-renderer"), c = el.querySelector("[data-unspoilt-cover]");
    el.querySelector("a").append(" 1K views"); await new Promise((r) => setTimeout(r, 700));
    return el.querySelector("[data-unspoilt-cover]") === c;
  });
  check(n("cover stays put when the view count changes"), same);
  await page.evaluate(() => document.querySelector("ytd-rich-item-renderer .unspoilt-badge").click());
  await page.evaluate(() => document.querySelector("ytd-rich-item-renderer a").append(" 2 minutes ago")); await page.waitForTimeout(700);
  check(n("'Show anyway' on a tile sticks"), !(await tileCovered()));
  await page.evaluate(() => { const a = document.querySelector("ytd-rich-item-renderer a"); a.href = "/watch?v=ccc"; a.textContent = "Avengers theory"; }); await page.waitForTimeout(700);
  check(n("a different video in the same tile is covered again"), await tileCovered());

  const player = () => page.evaluate(() => !!document.querySelector("#movie_player > [data-unspoilt-cover]"));
  await page.evaluate(() => { document.querySelector("ytd-watch-metadata h1").textContent = "Avengers breakdown"; }); await page.waitForTimeout(700);
  check(n("related video covered"), await player());
  await page.evaluate(() => document.querySelector("#movie_player .unspoilt-badge").click());
  await page.evaluate(() => { document.querySelector("#desc").textContent = "nice food, full description"; }); await page.waitForTimeout(700);
  check(n("'Show anyway' survives opening the description"), !(await player()));
  await page.evaluate(() => history.pushState({}, "", "/watch?v=2")); await page.waitForTimeout(700);
  check(n("the next related video is covered again"), await player());

  await setBunker(false);
  const perf = await page.evaluate(async (h) => {
    document.querySelector("#comments").innerHTML = h; await new Promise((r) => setTimeout(r, 1000));
    const g = []; let last = performance.now();
    await new Promise((r) => { let i = 0; const f = () => {
      const now = performance.now(); g.push(now - last); last = now;
      document.querySelector("#clock").textContent = now; window.scrollBy(0, 40);
      if (++i > 120) r(); else requestAnimationFrame(f);
    }; requestAnimationFrame(f); });
    g.sort((a, b) => a - b); return { median: Math.round(g[60]), p95: Math.round(g[114]), worst: Math.round(g[g.length - 1]) };
  }, Array.from({ length: 600 }, (_, i) => comment("harmless words " + i + " blah".repeat(30))).join(""));
  check(n("scrolling 600 comments stays smooth (ms per frame)"), perf.p95 <= 34, perf);
  check(n("no page errors"), errors.length === 0, errors.length ? errors : undefined);
}

const license = { code: "ABCD-EFGH-JKLM", active: true, plan: "monthly", until: Date.now() + 30 * 864e5, checkedAt: Date.now() };
const serve = (ctx) => ctx.route(/.*/, (r) => /^https:\/\/(www|m)\.youtube\.com\/watch/.test(r.request().url())
  ? r.fulfill({ contentType: "text/html", body: html }) : r.fulfill({ status: 404, body: "" }));

(async () => {
  const ext = path.join(root, "extension");
  const ctx = await chromium.launchPersistentContext("", { channel: "chromium", headless: true, args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext] });
  await serve(ctx);
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  await sw.evaluate((l) => chrome.storage.local.set({ license: l }), license); // unlocked, as for someone with a plan
  const page = await ctx.newPage(); await page.goto("https://www.youtube.com/watch?v=1");
  await run("extension", page, (on) => sw.evaluate((b) => chrome.storage.local.set({ bunker: b }), on));
  await ctx.close();

  const browser = await chromium.launch();
  const phone = await browser.newContext({ ...devices["iPhone 13"] }); // iPhone size and touch, but not Safari's engine
  await serve(phone);
  const p = await phone.newPage(); await p.goto("https://m.youtube.com/watch?v=1");
  await p.evaluate((l) => localStorage.setItem("unspoilt-settings", JSON.stringify({ license: l, deviceId: "device-tests" })), license);
  await p.evaluate(fs.readFileSync(path.join(root, "dist/phone-browser/unspoilt-runner.js"), "utf8"));
  await run("phone version", p, (on) => p.evaluate(async (b) => {
    if (document.querySelector(".unspoilt-panel").hidden) window.__unspoiltPanel.open();
    await new Promise((r) => setTimeout(r, 300)); // the panel fills in a moment after opening
    const box = [...document.querySelectorAll(".unspoilt-panel label")].find((l) => l.textContent.includes("Bunker")).querySelector("input");
    if (box.checked !== b) box.click();
  }, on));
  await browser.close();
  console.log(fails ? fails + " FAILED" : "ALL PASSED"); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
