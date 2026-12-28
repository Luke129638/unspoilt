// Runs the built bookmarklet in fake YouTube pages (no extension APIs at all).
const fs = require("fs"); const { JSDOM } = require("jsdom");
const code = fs.readFileSync(require("path").join(__dirname, "..", "dist", "phone-browser") + "/unspoilt-runner.js", "utf8");
const bm = fs.readFileSync(require("path").join(__dirname, "..", "dist", "phone-browser") + "/unspoilt-bookmarklet.txt", "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0; const check = (n, c) => { console.log((c ? "PASS " : "FAIL ") + n); if (!c) fails++; };
const yt = (t) => `<ytd-comment-thread-renderer><ytd-comment-view-model><yt-attributed-string id="content-text">${t}</yt-attributed-string></ytd-comment-view-model></ytd-comment-thread-renderer>`;
(async () => {
  check("bookmarklet decodes back to the runner", decodeURIComponent(bm.slice("javascript:".length)) === code);
  // Firefox/iOS-like page: no chrome or browser globals at all
  let dom = new JSDOM(`<head></head><body><div id="comments">${yt("Thor was the best part")}${yt("great vid")}</div></body>`, { url: "https://m.youtube.com/watch?v=1", runScripts: "outside-only" });
  let w = dom.window; w.alert = (m) => { w.__alert = m; };
  // A new visitor is locked until they enter a code.
  const l = new JSDOM(`<head></head><body><div id="comments">${yt("Thor was the best part")}</div></body>`, { url: "https://m.youtube.com/watch?v=1", runScripts: "outside-only" }).window;
  l.eval(code); await sleep(150);
  check("without a code nothing is hidden", !l.document.querySelector("#content-text").classList.contains("unspoilt-hidden"));
  l.eval(code); await sleep(100); // tapping the bookmark again opens the panel
  check("without a code the panel offers the free trial", /Start your 7-day free trial/.test(l.document.body.textContent));
  w.localStorage.setItem("unspoilt-settings", JSON.stringify({ deviceId: "device-tests", license: { code: "ABCD-EFGH-JKLM", active: true, plan: "trial", until: Date.now() + 7 * 864e5, checkedAt: Date.now() } }));
  w.eval(code); await sleep(150);
  const c = [...w.document.querySelectorAll("#content-text")];
  check("runs with no extension APIs present", !!w.document.querySelector(".unspoilt-fab"));
  check("keyword spoiler hidden", c[0].classList.contains("unspoilt-hidden"));
  check("harmless comment shown", !c[1].classList.contains("unspoilt-hidden"));
  check("styles injected", [...w.document.querySelectorAll("style")].some((s) => s.textContent.includes("unspoilt-badge")));
  // running it again doesn't double up
  w.eval(code); await sleep(50);
  check("second run opens panel instead of loading twice", w.document.querySelectorAll(".unspoilt-fab").length === 1 && !w.document.querySelector(".unspoilt-panel").hidden);
  // turn on Bunker mode from the panel
  const bunkerBox = [...w.document.querySelectorAll(".unspoilt-panel label")].find((l) => l.textContent.includes("Bunker")).querySelector("input");
  bunkerBox.click(); await sleep(100);
  check("Bunker setting saved in site storage", JSON.parse(w.localStorage.getItem("unspoilt-settings")).bunker === true);
  // add a film
  const panel = w.document.querySelector(".unspoilt-panel");
  panel.querySelector("input[placeholder^=\"Add a film\"]").value = "The Mandalorian and Grogu";
  [...panel.querySelectorAll("button")].find((b) => b.textContent === "Add film").click(); await sleep(100);
  const saved = JSON.parse(w.localStorage.getItem("unspoilt-settings")).watchlist;
  check("film added with franchise words", saved.length === 2 && saved[1].franchise.includes("Star Wars"));
  w.document.getElementById("comments").insertAdjacentHTML("beforeend", yt("Grogu is so cute"));
  await sleep(500);
  check("new film's comments hidden straight away", [...w.document.querySelectorAll("#content-text")][2].classList.contains("unspoilt-hidden"));
  // the Go/Enter key on a phone keyboard adds the film too, and only once
  const box = w.document.querySelector(".unspoilt-panel input[placeholder^=\"Add a film\"]");
  check("film box shows a Go key", box.getAttribute("enterkeyhint") === "go");
  box.value = "Dune: Part Three";
  const enter = () => box.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  let pageSawEnter = false; w.document.addEventListener("keydown", () => { pageSawEnter = true; });
  enter(); enter(); await sleep(150);
  const afterEnter = JSON.parse(w.localStorage.getItem("unspoilt-settings")).watchlist;
  check("Enter in the film box adds the film once", afterEnter.length === 3 && afterEnter.filter((f) => /dune/i.test(f.title)).length === 1);
  check("Enter in the film box doesn't reach the page's shortcuts", !pageSawEnter);
  const codeBox = l.document.querySelector(".unspoilt-panel input[placeholder^=\"Unlock code\"]");
  check("unlock code box shows a Go key", codeBox && codeBox.getAttribute("enterkeyhint") === "go");
  // settings persist on next visit
  dom = new JSDOM(`<head></head><body>${yt("din djarin forever")}</body>`, { url: "https://m.youtube.com/", runScripts: "outside-only" });
  const w2 = dom.window; w2.localStorage.setItem("unspoilt-settings", w.localStorage.getItem("unspoilt-settings"));
  w2.eval(code); await sleep(150);
  check("settings remembered next time (Bunker on)", w2.document.querySelector(".unspoilt-fab") && JSON.parse(w2.localStorage.getItem("unspoilt-settings")).bunker);
  // wrong site
  dom = new JSDOM(`<body></body>`, { url: "https://example.com/", runScripts: "outside-only" });
  const w3 = dom.window; let msg = ""; w3.alert = (m) => { msg = m; }; w3.eval(code);
  check("explains itself on other sites", /YouTube and TikTok/.test(msg) && !w3.document.querySelector(".unspoilt-fab"));
  console.log(fails ? fails + " FAILED" : "ALL PASSED"); process.exit(fails ? 1 : 0);
})();
