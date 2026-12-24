const fs = require("fs");
const vm = require("vm");
const { JSDOM } = require("jsdom");
const EXT = require("path").join(__dirname, "..", "extension") + "/";
const src = (f) => fs.readFileSync(EXT + f, "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, cond) => { console.log((cond ? "PASS " : "FAIL ") + name); if (!cond) failures++; };

function makeChrome(store, fetchImpl) {
  if (!store.locked) store = Object.assign(store, { license: { code: "ABCD-EFGH-JKLM", active: true, plan: "monthly", until: Date.now() + 30 * 864e5, checkedAt: Date.now() }, deviceId: "device-tests" }); // unlocked, unless a test asks for locked
  const storageListeners = [];
  const runtimeListeners = { bg: [], page: [] };
  const storage = {
    local: {
      async get(defs) { return { ...JSON.parse(JSON.stringify(defs)), ...JSON.parse(JSON.stringify(store)) }; },
      async set(patch) {
        const changes = {};
        for (const k in patch) { changes[k] = { oldValue: store[k], newValue: patch[k] }; store[k] = patch[k]; }
        storageListeners.forEach((l) => l(changes, "local"));
      }
    },
    onChanged: { addListener: (l) => storageListeners.push(l) }
  };
  // Background worker in its own context
  const bgCtx = { console, fetch: fetchImpl, JSON, Map, Error, String, Array, Date, Promise };
  bgCtx.self = bgCtx;
  bgCtx.chrome = { storage, runtime: { onMessage: { addListener: (l) => runtimeListeners.bg.push(l) }, onInstalled: { addListener() {} } } };
  vm.createContext(bgCtx);
  if (process.env.FIREFOX) {
    // Firefox: no importScripts; defaults.js is loaded first from the manifest's scripts list.
    vm.runInContext(src("defaults.js"), bgCtx);
  } else {
    bgCtx.importScripts = (f) => vm.runInContext(src(f), bgCtx);
  }
  vm.runInContext(src("background.js"), bgCtx);

  const pageChrome = {
    storage,
    runtime: {
      sendMessage: (msg) => new Promise((resolve) => {
        const keep = runtimeListeners.bg[0](msg, {}, resolve);
        if (keep !== true) resolve(undefined);
      }),
      onMessage: { addListener: (l) => runtimeListeners.page.push(l) }
    }
  };
  return { pageChrome, bgCtx, store, runtimeListeners };
}

function loadPage(url, html, chromeObj, asSafari) {
  const dom = new JSDOM(html, { url, runScripts: "outside-only" });
  const w = dom.window;
  if (asSafari) w.browser = chromeObj; else w.chrome = chromeObj;
  w.__paused = 0;
  w.HTMLMediaElement.prototype.pause = function () { w.__paused++; };
  // Like a real browser: innerText leaves out invisible text, and comments are invisible until checked.
  Object.defineProperty(w.HTMLElement.prototype, "innerText", { configurable: true, get() {
    return this.hasAttribute("data-unspoilt-clear") || this.classList.contains("unspoilt-hidden") ? this.textContent : "";
  } });
  for (const f of ["defaults.js", "rules.js", "content.js"]) w.eval(src(f));
  return w;
}

// Fake Claude: flags comments containing "dies" or "came back"
let apiCalls = [];
function fakeClaude(status = 200) {
  return async (url, opts) => {
    const body = JSON.parse(opts.body);
    apiCalls.push({ url, headers: opts.headers, body });
    if (status !== 200) return { ok: false, status, json: async () => ({ error: { message: "invalid x-api-key" } }) };
    if (body.system.includes("build word lists")) {
      return { ok: true, status: 200, json: async () => ({ content: [{ type: "text", text: '{"keywords":["Mos Pelgo","Grogu"],"franchise":["Star Wars","Disney+"]}' }] }) };
    }
    const ids = [...body.messages[0].content.matchAll(/\[(c\d+)\] ([^\n]*)/g)]
      .filter((m) => /dies|came back/i.test(m[2])).map((m) => m[1]);
    const json = JSON.stringify({ spoilers: ids.map((id) => ({ id, film: "Avengers: Doomsday", reason: "reveals a death" })) });
    return { ok: true, status: 200, json: async () => ({ content: [{ type: "text", text: "Here you go:\n" + json + "\nDone." }] }) };
  };
}

const ytComment = (t) => `<ytd-comment-thread-renderer><ytd-comment-view-model><div id="author">@fan</div><yt-attributed-string id="content-text">${t}</yt-attributed-string></ytd-comment-view-model></ytd-comment-thread-renderer>`;

(async () => {
  // ---- 1. YouTube, AI mode ----
  apiCalls = [];
  let env = makeChrome({ apiKey: "sk-test", mode: "ai" }, fakeClaude());
  let w = loadPage("https://www.youtube.com/watch?v=abc",
    `<ytd-watch-metadata><h1>Avengers Doomsday REACTION</h1></ytd-watch-metadata><div id="comments">
      ${ytComment("Loved it, best Marvel film in years")}
      ${ytComment("Can't believe Thor dies at the end")}
      ${ytComment("Steve came back and I screamed")}
    </div>`, env.pageChrome);
  await sleep(50);
  const els = () => [...w.document.querySelectorAll("#content-text")];
  check("named spoilers are hidden straight away, without waiting for the AI", els()[1].classList.contains("unspoilt-hidden") && !els()[1].classList.contains("unspoilt-pending"));
  check("other comments blurred while waiting for AI", els()[0].classList.contains("unspoilt-pending") && els()[2].classList.contains("unspoilt-pending"));
  await sleep(700);
  check("one API call for the batch", apiCalls.length === 1);
  check("API call has key + browser-access header", apiCalls[0].headers["x-api-key"] === "sk-test" && apiCalls[0].headers["anthropic-dangerously-direct-browser-access"] === "true");
  check("video title sent as context", apiCalls[0].body.messages[0].content.includes("Avengers Doomsday REACTION"));
  check("watchlist in system prompt", apiCalls[0].body.system.includes("Avengers: Doomsday"));
  check("safe comment unblurred", !els()[0].className.includes("unspoilt-"));
  check("spoiler 1 hidden", els()[1].classList.contains("unspoilt-hidden"));
  check("spoiler 2 hidden", els()[2].classList.contains("unspoilt-hidden"));
  const badges = w.document.querySelectorAll("[data-unspoilt-badge]");
  check("two badges shown", badges.length === 2);
  check("badge names film", badges[0].textContent.includes("Avengers: Doomsday"));

  // new comment loaded by scrolling
  w.document.getElementById("comments").insertAdjacentHTML("beforeend", ytComment("Wait, Cap dies too??"));
  await sleep(1000);
  check("comment added later is checked and hidden", els()[3].classList.contains("unspoilt-hidden"));
  check("second API call only for new comment", apiCalls.length === 2 && (apiCalls[1].body.messages[0].content.match(/\[c\d+\]/g) || []).length === 1);

  // click badge reveals
  badges[0].click();
  check("clicking badge reveals comment", !els()[1].classList.contains("unspoilt-hidden") && els()[1].classList.contains("unspoilt-revealed"));

  // YouTube reuses the element with new text (navigating to another video)
  els()[0].textContent = "Thor dies, what a twist";
  await sleep(1000);
  check("reused element with new text is re-checked", els()[0].classList.contains("unspoilt-hidden"));

  // stats message
  let stats;
  env.runtimeListeners.page[0]({ type: "stats" }, {}, (s) => (stats = s));
  check("stats reported", stats && stats.site === "youtube" && stats.hidden >= 4);

  // turning off clears everything
  await env.pageChrome.storage.local.set({ enabled: false });
  await sleep(50);
  check("turning off removes blur and badges", !w.document.querySelector(".unspoilt-hidden,[data-unspoilt-badge]"));

  // ---- 2. AI fails (bad key) -> keyword fallback ----
  apiCalls = [];
  env = makeChrome({ apiKey: "bad", mode: "ai" }, fakeClaude(401));
  w = loadPage("https://www.youtube.com/watch?v=x", `<div>${ytComment("Doctor Doom was terrifying")}${ytComment("nice video")}</div>`, env.pageChrome);
  await sleep(800);
  const e2 = [...w.document.querySelectorAll("#content-text")];
  check("on API error, keyword match still hidden", e2[0].classList.contains("unspoilt-hidden"));
  check("on API error, other comment shown", !e2[1].className.includes("unspoilt-"));
  check("error saved for popup", env.store.lastError && /invalid x-api-key/.test(env.store.lastError.message));

  // ---- 3. TikTok, keyword mode ----
  apiCalls = [];
  env = makeChrome({ mode: "keywords", watchlist: [{ title: "Andor", keywords: ["Cassian"] }] }, fakeClaude());
  w = loadPage("https://www.tiktok.com/@x/video/1",
    `<div class="DivCommentItemContainer"><p data-e2e="comment-level-1"><span>cassian's ending wrecked me</span></p></div>
     <div class="DivCommentItemContainer"><p data-e2e="comment-level-1"><span>first</span></p></div>
     <div><p data-e2e="comment-level-2" class="css-x-PCommentText">so good, andor forever</p></div>`, env.pageChrome);
  await sleep(100);
  const e3 = [...w.document.querySelectorAll('[data-e2e^="comment-level"]')];
  check("TikTok keyword match hidden (case-insensitive)", e3[0].classList.contains("unspoilt-hidden"));
  check("TikTok non-match shown", !e3[1].className.includes("unspoilt-"));
  check("TikTok reply matched by title, no double badge", e3[2].classList.contains("unspoilt-hidden") && w.document.querySelectorAll("[data-unspoilt-badge]").length === 2);
  check("keyword mode makes no API calls", apiCalls.length === 0);

  // ---- 4. keyword boundaries ----
  const kv = (t) => w.unspoiltKeywordVerdict(t, [{ title: "Dune", keywords: ["Paul"] }]).spoiler;
  check("keyword whole-word only (dunes / Pauline not matched)", !kv("sand dunes are nice") && !kv("Pauline is great") && kv("Dune part three!") && kv("paul's eyes"));

  // ---- 5. parser ----
  const p = env.bgCtx.__unspoiltBg.parseVerdicts('```json\n{"spoilers":[{"id":"c2","film":"X","reason":"y"}]}\n```');
  check("parser tolerates code fences", p.get("c2") && p.get("c2").spoiler === true && p.size === 1);
  let threw = false; try { env.bgCtx.__unspoiltBg.parseVerdicts("sorry"); } catch { threw = true; }
  check("parser rejects non-JSON reply", threw);


  // ---- 6. Default Doomsday words (keyword mode, fresh install) ----
  env = makeChrome({ mode: "keywords" }, fakeClaude());
  w = loadPage("https://www.youtube.com/watch?v=d", `<div>
    ${ytComment("Thor was incredible")}
    ${ytComment("#AvengersDoomsday hype!!")}
    ${ytComment("avengers doomsday was great")}
    ${ytComment("RDJ's best role")}
    ${ytComment("the thing is, I was late")}
    ${ytComment("nice video bro")}</div>`, env.pageChrome);
  await sleep(100);
  const e6 = [...w.document.querySelectorAll("#content-text")].map((e) => e.classList.contains("unspoilt-hidden"));
  check("default list hides character name (Thor)", e6[0]);
  check("default list hides run-together hashtag", e6[1]);
  check("title matches without the colon", e6[2]);
  check("cast short form with apostrophe (RDJ's)", e6[3]);
  check("everyday phrase not hidden", !e6[4]);
  check("unrelated comment not hidden", !e6[5]);
  check("franchise word alone NOT hidden outside Bunker mode", !w.unspoiltKeywordVerdict("Marvel is so back", w.UNSPOILT_DEFAULTS.watchlist).spoiler);

  // ---- 7. Bunker mode: home page tiles ----
  env = makeChrome({ mode: "keywords", bunker: true }, fakeClaude());
  const tile = (title) => `<ytd-rich-item-renderer><a id="video-title-link" aria-label="${title}"><img><video></video></a><span id="video-title">${title}</span></ytd-rich-item-renderer>`;
  w = loadPage("https://www.youtube.com/", `<div id="grid">${tile("Every MARVEL trailer ranked")}${tile("Easy pasta recipe")}${tile("#mcu theories you missed")}</div>`, env.pageChrome);
  await sleep(100);
  let tiles = [...w.document.querySelectorAll("ytd-rich-item-renderer")];
  check("Bunker: franchise video tile covered", tiles[0].classList.contains("unspoilt-covered") && tiles[0].querySelector("[data-unspoilt-cover]"));
  check("Bunker: unrelated tile untouched", !tiles[1].classList.contains("unspoilt-covered"));
  check("Bunker: hashtag tile covered", tiles[2].classList.contains("unspoilt-covered"));
  check("Bunker: preview video paused", w.__paused >= 2);
  const before = w.__paused;
  tiles[0].querySelector("video").dispatchEvent(new w.Event("play"));
  check("Bunker: autoplay inside cover gets re-paused", w.__paused === before + 1);
  tiles[0].querySelector("[data-unspoilt-cover] button").click();
  await sleep(2300); // let the safety-net rescan run
  check("Bunker: 'Show anyway' reveals and stays revealed after rescan", !tiles[0].classList.contains("unspoilt-covered"));
  check("Bunker: covered tile not re-covered in a loop", w.document.querySelectorAll("[data-unspoilt-cover]").length === 1);

  // ---- 8. Bunker mode: watch page ----
  env = makeChrome({ mode: "ai", apiKey: "sk", bunker: true }, fakeClaude());
  apiCalls = [];
  w = loadPage("https://www.youtube.com/watch?v=z", `
    <ytd-watch-flexy><div id="movie_player"><video></video><div class="controls"></div></div></ytd-watch-flexy>
    <ytd-watch-metadata><h1>Doomsday ENDING EXPLAINED</h1><div id="description">#marvel #breakdown</div></ytd-watch-metadata>
    <div id="comments">${ytComment("first!")}${ytComment("great edit")}</div>`, env.pageChrome);
  await sleep(200);
  const player = w.document.getElementById("movie_player");
  check("Bunker: player covered on related video", player.classList.contains("unspoilt-covered-player"));
  check("Bunker: every comment under related video hidden", [...w.document.querySelectorAll("#content-text")].every((e) => e.classList.contains("unspoilt-hidden")));
  check("Bunker: no AI spend on comments already hidden", apiCalls.length === 0);

  // turning Bunker off restores everything
  await env.pageChrome.storage.local.set({ bunker: false });
  await sleep(800);
  check("Bunker off: player uncovered", !player.classList.contains("unspoilt-covered"));
  check("Bunker off: harmless comments come back", ![...w.document.querySelectorAll("#content-text")][0].classList.contains("unspoilt-hidden"));

  // ---- 9. Bunker mode on TikTok feed ----
  env = makeChrome({ mode: "keywords", bunker: true }, fakeClaude());
  w = loadPage("https://www.tiktok.com/foryou", `
    <div data-e2e="recommend-list-item-container"><video></video><div data-e2e="video-desc">who else is seeing it this weekend #marvelstudios</div></div>
    <div data-e2e="recommend-list-item-container"><video></video><div data-e2e="video-desc">my cat vs the hoover</div></div>`, env.pageChrome);
  await sleep(100);
  const tk = [...w.document.querySelectorAll('[data-e2e="recommend-list-item-container"]')];
  check("Bunker TikTok: related feed video covered", tk[0].classList.contains("unspoilt-covered"));
  check("Bunker TikTok: unrelated feed video untouched", !tk[1].classList.contains("unspoilt-covered"));

  // ---- 9b. Bunker mode follows the video on screen, not the first or last one in the page ----
  // jsdom has no layout, so give it one: hidden elements have no boxes, feed videos are 800px apart.
  const layOut = (win) => {
    win.__scrollY = 0;
    const rect = (el) => {
      const feed = [...win.document.querySelectorAll("article")].indexOf(el.closest("article"));
      const top = feed < 0 ? 0 : feed * 800 - win.__scrollY;
      return { top, bottom: top + 800, left: 0, right: 100, width: 100, height: 800 };
    };
    win.Element.prototype.getBoundingClientRect = function () { return rect(this); };
    win.Element.prototype.getClientRects = function () { return this.closest("[hidden]") ? [] : [rect(this)]; };
  };
  const hiddenIn = (win, sel) => [...win.document.querySelectorAll(sel)].map((e) => e.classList.contains("unspoilt-hidden"));
  env = makeChrome({ mode: "keywords", bunker: true }, fakeClaude());
  const post = (d) => `<article data-e2e="recommend-list-item-container"><div class="DivVideoContainer"><video></video></div><div data-e2e="video-desc">${d}</div></article>`;
  w = loadPage("https://www.tiktok.com/foryou", post("#marvelstudios news") + post("my cat vs the hoover") + post("#mcu theory") + '<div id="panel"></div>', env.pageChrome);
  layOut(w);
  const openComments = async (n) => {
    w.__scrollY = n * 800;
    w.document.getElementById("panel").innerHTML = `<p data-e2e="comment-level-1">so good ${n}</p>`;
    await sleep(700);
    return hiddenIn(w, "#panel p")[0];
  };
  check("TikTok feed: comments hidden under a related video", await openComments(0));
  check("TikTok feed: one cover per video", w.document.querySelectorAll("article:first-child [data-unspoilt-cover]").length === 1);
  check("TikTok feed: comments readable under an unrelated video", !(await openComments(1)));
  check("TikTok feed: comments hidden again under the next related video", await openComments(2));

  env = makeChrome({ mode: "keywords", bunker: true }, fakeClaude());
  w = loadPage("https://www.youtube.com/watch?v=old", `<ytd-watch-flexy><ytd-watch-metadata><h1>MCU breakdown</h1></ytd-watch-metadata></ytd-watch-flexy><div id="comments">${ytComment("wow")}</div>`, env.pageChrome);
  layOut(w);
  await sleep(700);
  w.document.querySelector("ytd-watch-metadata").hidden = true;
  w.__unspoilt.scan();
  check("YouTube: comments stay hidden if only the title is tucked away", hiddenIn(w, "#content-text")[0]);
  w.document.querySelector("ytd-watch-metadata").hidden = false;
  w.history.pushState({}, "", "/shorts/new");
  w.__unspoilt.scan(); // the address changes a moment before the old page is hidden
  w.document.querySelector("ytd-watch-flexy").hidden = true;
  w.document.getElementById("comments").innerHTML = ytComment("nice pasta");
  await sleep(700);
  check("YouTube: comments readable on the next, unrelated Short", !hiddenIn(w, "#content-text")[0]);

  // ---- 10. Upgrade from v0.1 + word suggestions ----
  env = makeChrome({ apiKey: "sk", watchlist: [{ title: "Avengers: Doomsday", keywords: ["Doctor Doom"] }, { title: "The Mandalorian and Grogu", keywords: [] }] }, fakeClaude());
  await env.bgCtx.__unspoiltBg.upgradeWatchlist();
  const up = env.store.watchlist;
  check("upgrade: Doomsday gets full list", up[0].keywords.length > 30 && up[0].franchise.includes("Marvel") && up[0].keywords.filter((k) => k === "Doctor Doom").length === 1);
  check("upgrade: Star Wars film gets franchise words", up[1].franchise.includes("Star Wars") && up[1].franchise.includes("Lucasfilm"));
  const sug = await env.bgCtx.__unspoiltBg.suggestWords("Star Wars: Starfighter");
  check("AI word suggestions parsed", sug.keywords.includes("Grogu") && sug.franchise.includes("Star Wars"));

  // ---- 11. Safari: only the "browser" object exists; m.youtube.com layout ----
  env = makeChrome({ mode: "keywords", bunker: true }, fakeClaude());
  w = loadPage("https://m.youtube.com/watch?v=q", `
    <div id="player-container-id"><video></video></div>
    <ytm-slim-video-information-renderer><h2 class="slim-video-information-title">Thor scenes ranked</h2></ytm-slim-video-information-renderer>
    <ytm-video-with-context-renderer><h3>MCU trailer breakdown</h3></ytm-video-with-context-renderer>
    <ytm-comment-renderer><p class="comment-text">lol</p></ytm-comment-renderer>`, env.pageChrome, true);
  await sleep(150);
  check("Safari: runs with browser.* API only", typeof w.chrome === "undefined" && w.unspoiltApi === env.pageChrome);
  check("mobile YouTube: player covered", w.document.getElementById("player-container-id").classList.contains("unspoilt-covered-player"));
  check("mobile YouTube: comment hidden under related video", w.document.querySelector(".comment-text").classList.contains("unspoilt-hidden"));
  check("mobile YouTube: related video tile covered", w.document.querySelector("ytm-video-with-context-renderer").classList.contains("unspoilt-covered"));

  // ---- 12. Leak-proof guard ----
  apiCalls = [];
  env = makeChrome({ mode: "keywords" }, fakeClaude());
  w = loadPage("https://www.youtube.com/watch?v=g", `<head></head><body><div id="comments">${ytComment("great video")}${ytComment("Thor dies lol")}</div></body>`, env.pageChrome);
  const guard = w.document.querySelector("style[data-unspoilt-guard]");
  check("guard: style added at start", !!guard && guard.textContent.includes(":not([data-unspoilt-clear])") && guard.textContent.includes("visibility: hidden"));
  check("guard: covers every comment selector", ["ytd-comment-view-model #content-text", "ytd-comment-renderer #content-text"].every((sel) => guard.textContent.includes(sel)));
  let g = [...w.document.querySelectorAll("#content-text")];
  check("guard: nothing marked visible before it's checked", g.every((e) => !e.hasAttribute("data-unspoilt-clear")));
  await sleep(150);
  check("guard: clean comment switched visible", g[0].hasAttribute("data-unspoilt-clear"));
  check("guard: spoiler never switched visible", !g[1].hasAttribute("data-unspoilt-clear") && g[1].classList.contains("unspoilt-hidden"));
  // a slot reused for a new comment is hidden again before the next frame
  g[0].textContent = "Captain America dies too";
  await sleep(40);
  check("guard: reused slot re-hidden and re-checked within a frame", !g[0].hasAttribute("data-unspoilt-clear") && g[0].classList.contains("unspoilt-hidden"));
  // a brand-new comment loaded while scrolling
  w.document.getElementById("comments").insertAdjacentHTML("beforeend", ytComment("so good"));
  const fresh = [...w.document.querySelectorAll("#content-text")][2];
  check("guard: new comment starts hidden", !fresh.hasAttribute("data-unspoilt-clear"));
  await sleep(40);
  check("guard: new clean comment checked within a frame", fresh.hasAttribute("data-unspoilt-clear"));
  // revealing a spoiler shows it
  w.document.querySelector("[data-unspoilt-badge]").click();
  check("guard: 'show' switches the spoiler visible", [...w.document.querySelectorAll("#content-text")].some((e) => e.classList.contains("unspoilt-revealed") && e.hasAttribute("data-unspoilt-clear")));
  // YouTube draws emoji as pictures, so a comment of only emoji has no text at all
  const addComment = (html) => {
    w.document.body.insertAdjacentHTML("beforeend", ytComment(html));
    return [...w.document.querySelectorAll("#content-text")].pop();
  };
  const emoji = '<span><img alt="\u{1F525}"></span>';
  const emojiOnly = addComment(emoji), noAlt = addComment("<img>"), withSpoiler = addComment("Thor dies " + emoji), empty = addComment("");
  await sleep(60);
  check("emoji-only comment is shown", emojiOnly.hasAttribute("data-unspoilt-clear"));
  check("picture with no description is shown", noAlt.hasAttribute("data-unspoilt-clear"));
  check("spoiler with an emoji is still hidden", withSpoiler.classList.contains("unspoilt-hidden") && !withSpoiler.hasAttribute("data-unspoilt-clear"));
  check("comment with nothing in it yet stays unchecked", !empty.hasAttribute("data-unspoilt-clear"));
  withSpoiler.innerHTML = emoji; // the site reuses the spoiler's place for another comment
  emojiOnly.innerHTML = "Thor dies";
  await sleep(60);
  check("emoji-only comment in a hidden spoiler's place is shown", withSpoiler.hasAttribute("data-unspoilt-clear") && !withSpoiler.classList.contains("unspoilt-hidden"));
  check("spoiler in an emoji-only comment's place is hidden", emojiOnly.classList.contains("unspoilt-hidden") && !emojiOnly.hasAttribute("data-unspoilt-clear"));
  // Real browsers leave invisible words out of innerText: they must not pass as emoji-only
  const unread = addComment("");
  Object.defineProperty(unread, "innerText", { get: () => "" });
  unread.innerHTML = "Thor dies " + emoji;
  await sleep(60);
  check("words the browser reports as empty never pass as emoji-only", !unread.hasAttribute("data-unspoilt-clear"));
  unread.remove();
  // turning protection off shows everything
  await env.pageChrome.storage.local.set({ enabled: false });
  await sleep(50);
  check("guard: switched off shows all comments", w.document.documentElement.classList.contains("unspoilt-off"));
  await env.pageChrome.storage.local.set({ enabled: true });
  await sleep(150);
  check("guard: switched back on hides again until checked", !w.document.documentElement.classList.contains("unspoilt-off"));

  // No code yet: Unspoilt stays off
  env = makeChrome({ locked: true, mode: "keywords" }, fakeClaude());
  w = loadPage("https://www.youtube.com/watch?v=l", `<div>${ytComment("Thor dies")}</div>`, env.pageChrome);
  await sleep(150);
  check("a new install without a code hides nothing", !w.document.querySelector("#content-text").className.includes("unspoilt-hidden"));

  // AI mode: comments waiting for the AI stay hidden
  env = makeChrome({ apiKey: "sk", mode: "ai" }, fakeClaude());
  w = loadPage("https://www.youtube.com/watch?v=h", `<div>${ytComment("loved the ending")}</div>`, env.pageChrome);
  await sleep(100);
  const waitingEl = w.document.querySelector("#content-text");
  check("guard: comment waiting for AI stays hidden", !waitingEl.hasAttribute("data-unspoilt-clear"));
  await sleep(700);
  check("guard: shown once the AI clears it", waitingEl.hasAttribute("data-unspoilt-clear"));

  console.log(failures ? `\n${failures} FAILED` : "\nALL PASSED");
  process.exit(failures ? 1 : 0);
})();
