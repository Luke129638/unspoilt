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
  // Changing a setting redraws the panel: nothing half-typed may be lost.
  const button = (t, n = 0) => [...panel.querySelectorAll("button")].filter((b) => b.textContent === t)[n];
  const titleBox = () => panel.querySelector("input[placeholder^=\"Add a film\"]");
  check("the film box is empty after adding", titleBox().value === "");
  titleBox().value = "Half a tit";
  button("Edit", 1).click();
  panel.querySelectorAll("textarea")[2].value = "Grogu, half typ";
  const boxNow = () => [...panel.querySelectorAll("label")].find((l) => l.textContent.includes("Bunker")).querySelector("input");
  boxNow().click(); await sleep(50); boxNow().click(); await sleep(50);
  check("a half-typed film title survives switching a mode", titleBox().value === "Half a tit");
  check("an open editor survives switching a mode", !panel.querySelectorAll("textarea")[2].parentNode.hidden && panel.querySelectorAll("textarea")[2].value === "Grogu, half typ");
  check("closed editors stay closed", panel.querySelectorAll("textarea")[0].parentNode.hidden);
  button("Save words", 1).click(); await sleep(50);
  check("Save words saves and closes the editor", panel.querySelectorAll("textarea")[2].parentNode.hidden && JSON.parse(w.localStorage.getItem("unspoilt-settings")).watchlist[1].keywords[1] === "half typ");
  // Finding a film's words takes a moment: a film removed meanwhile must not come back.
  w.fetch = () => new Promise((r) => setTimeout(() => r({ ok: false }), 150));
  titleBox().value = "Another Film";
  button("Add film").click(); await sleep(20);
  button("Remove", 1).click(); await sleep(300);
  check("a film removed while another is added stays removed", JSON.parse(w.localStorage.getItem("unspoilt-settings")).watchlist.map((f) => f.title).join() === "Avengers: Doomsday,Another Film");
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
