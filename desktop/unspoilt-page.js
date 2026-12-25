// Built by tools/build_app_page.js. Don't edit: change extension/ or app-browser/ instead.
(function(){
if (!/(^|\.)(youtube|tiktok)\.com$/.test(location.hostname)) return;
if (window.__unspoiltLoaded) return;
window.__unspoiltLoaded = true;
var unspoiltStart = function () {
  var style = document.createElement("style");
  style.textContent = "/* Unspoilt on the page: blue-black panels, periwinkle accent, pill buttons, soft blue glow. */\n\n.unspoilt-pending {\n  filter: blur(6px);\n  opacity: 0.5;\n}\n\n.unspoilt-hidden {\n  filter: blur(8px);\n  user-select: none;\n  cursor: pointer;\n}\n\n.unspoilt-badge {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  margin: 4px 0 6px;\n  padding: 6px 14px;\n  border: 1px solid rgba(90, 107, 255, 0.55);\n  border-radius: 999px;\n  background: #11141d;\n  color: #f4f6fb;\n  font: 600 12.5px/1.3 Inter, system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif;\n  letter-spacing: -0.005em;\n  box-shadow: 0 0 0 1px rgba(90, 107, 255, 0.12), 0 6px 18px -6px rgba(70, 85, 240, 0.7);\n  cursor: pointer;\n  transition: box-shadow 0.15s, border-color 0.15s;\n}\n\n.unspoilt-badge:hover {\n  border-color: rgba(90, 107, 255, 0.9);\n  box-shadow: 0 0 0 1px rgba(90, 107, 255, 0.25), 0 8px 24px -6px rgba(70, 85, 240, 0.9);\n}\n\n.unspoilt-badge:focus-visible {\n  outline: 2px solid #5a6bff;\n  outline-offset: 2px;\n}\n\n/* ---------- Bunker mode: whole videos ---------- */\n.unspoilt-covered {\n  position: relative !important;\n}\n\n.unspoilt-covered > :not([data-unspoilt-cover]) {\n  /* The cover is opaque, so just don't draw what's behind it. Blurring it made scrolling heavy. */\n  opacity: 0 !important;\n  pointer-events: none !important;\n}\n\n.unspoilt-cover {\n  position: absolute;\n  inset: 0;\n  z-index: 2000;\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  justify-content: center;\n  gap: 8px;\n  padding: 12px;\n  border-radius: 16px;\n  border: 1px solid rgba(90, 107, 255, 0.32);\n  background:\n    radial-gradient(120% 90% at 50% 120%, rgba(70, 85, 240, 0.55), rgba(70, 85, 240, 0.1) 55%, transparent 75%),\n    #0a0c12;\n  color: #f4f6fb;\n  text-align: center;\n  font: 700 14px/1.3 Inter, system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif;\n  letter-spacing: -0.01em;\n  cursor: default;\n}\n\n.unspoilt-cover-why {\n  font-weight: 400;\n  font-size: 12px;\n  color: #9ca3b5;\n}\n\n.unspoilt-cover .unspoilt-badge {\n  margin-top: 4px;\n}\n\n/* The video player: square edges, full black-out with the glow rising from the bottom. */\n.unspoilt-covered-player > .unspoilt-cover {\n  border-radius: 0;\n  border: 0;\n  font-size: 22px;\n  font-weight: 800;\n  letter-spacing: -0.03em;\n  background:\n    radial-gradient(90% 70% at 50% 115%, rgba(70, 85, 240, 0.6), rgba(70, 85, 240, 0.12) 55%, transparent 75%),\n    #0a0c12;\n}\n";
  (document.head || document.documentElement).appendChild(style);
// Runs on YouTube and TikTok pages.
// - Comments: leak-proof. A style rule added before the page draws anything keeps every
//   comment invisible until it has been checked; clean ones are switched on, spoilers
//   stay blurred behind a "Spoiler hidden" button. Checks run before the next frame is
//   drawn, so an unchecked comment is never on screen, not even for one frame.
// - Bunker mode: also covers whole videos, Shorts and TikToks about those films
//   or their franchise, covers the player on related videos, and hides every
//   comment under them.
(() => {
  const api = self.unspoiltApi;
  const RULES = self.UNSPOILT_RULES;
  const DEFAULTS = self.UNSPOILT_DEFAULTS;
  const SETTING_KEYS = self.UNSPOILT_SETTING_KEYS;
  const keywordVerdict = self.unspoiltKeywordVerdict;
  const broadVerdict = self.unspoiltBroadVerdict;

  const entry = Object.entries(RULES).find(([, r]) => r.match.test(location.hostname));
  if (!entry) return;
  const [siteName, rule] = entry;

  // ---------- The guard: hide every comment until it's checked ----------
  // Added at document_start, before the site draws a single comment.
  const root = document.documentElement;
  const guard = document.createElement("style");
  guard.setAttribute("data-unspoilt-guard", "");
  guard.textContent = rule.text.map((sel) =>
    `html:not(.unspoilt-off) ${sel}:not([data-unspoilt-clear]) { visibility: hidden !important; }\n` +
    `html:not(.unspoilt-off) ${sel}.unspoilt-hidden { visibility: visible !important; filter: blur(8px) !important; user-select: none !important; }`
  ).join("\n");
  (document.head || root).appendChild(guard);
  const setOff = (off) => root.classList.toggle("unspoilt-off", off);

  const BATCH_SIZE = 25;
  let settings = { ...DEFAULTS };
  let verdicts = new Map();     // comment text -> verdict
  let queue = [];               // [{ id, text }]
  const waiting = new Map();    // id -> element
  let nextId = 0;
  let flushTimer = null;
  let scanTimer = null;
  let inFlight = 0;
  let pageBlock = null;         // Bunker mode: verdict for the video currently open
  let pageBlockKey = "";
  const stats = { checked: 0, hidden: 0, videos: 0, aiErrors: 0 };

  // Not innerText: browsers leave invisible text out of it, and comments are invisible
  // until they're checked. Line breaks count as spaces, so words don't run together.
  const rawText = (el) => {
    let t = "";
    for (const n of el.childNodes) {
      if (n.nodeType === 3) t += n.data;
      else if (n.nodeName === "BR") t += "\n";
      else if (n.nodeType === 1) t += /^(P|DIV|LI)$/.test(n.nodeName) ? "\n" + rawText(n) + "\n" : rawText(n);
    }
    return t;
  };
  const textOf = (el) => (el.firstElementChild ? rawText(el) : el.textContent || "").trim();
  const first = (selectors) => {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) return el;
    }
    return null;
  };

  // Like first(), but for the video being looked at. Sites keep the page you just left in the
  // document, hidden, and a feed holds many videos at once: skip hidden ones, then take the one
  // nearest the middle of the screen.
  const itemSelector = rule.items.join(",");
  const laidOut = (el) => el.getClientRects().length > 0 || [...el.children].some((c) => c.getClientRects().length > 0);
  const onScreen = (selectors) => {
    if (!root.getClientRects().length) return first(selectors); // the page itself isn't laid out
    const middle = self.innerHeight / 2;
    const distance = (el) => {
      const r = (el.closest(itemSelector) || el).getBoundingClientRect();
      return Math.max(r.top - middle, middle - r.bottom, 0);
    };
    for (const sel of selectors) {
      const found = [...document.querySelectorAll(sel)].filter(laidOut);
      if (found.length) return found.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    }
    return null;
  };

  // Everything readable about a video tile: visible text plus link labels.
  function itemText(el) {
    let text = el.textContent || "";
    const ownCover = el.querySelector(":scope > [data-unspoilt-cover]");
    if (ownCover) text = text.replace(ownCover.textContent, "");
    const labels = [...el.querySelectorAll("[aria-label],[title]")]
      .map((a) => a.getAttribute("aria-label") || a.getAttribute("title"))
      .join(" ");
    return (text + " " + labels).replace(/\s+/g, " ").trim().slice(0, 3000);
  }
  const markerOf = (t) => t.length + ":" + t.slice(0, 200);
  // Which video this is, from its address. Its text changes while you look at it (view counts,
  // an expanded description), so "Show anyway" is remembered by address where there is one.
  const videoIn = (url) => {
    const m = /[?&]v=([\w-]+)|\/(?:shorts|video|photo)\/([\w-]+)/.exec(url || "");
    return m ? "video:" + (m[1] || m[2]) : "";
  };
  const tileKey = (el, marker) => {
    const a = el.querySelector('a[href*="/watch"],a[href*="/shorts/"],a[href*="/video/"],a[href*="/photo/"]');
    return (a && videoIn(a.getAttribute("href"))) || marker;
  };
  // Unchanged since the last check, and the site hasn't removed half of our cover.
  const upToDate = (el, marker) => el.dataset.unspoiltItem === marker &&
    el.classList.contains("unspoilt-covered") === !!el.querySelector(":scope > [data-unspoilt-cover]");

  function pageContext() {
    for (const sel of rule.context) {
      const el = sel === "title" ? document.querySelector(sel) : onScreen([sel]);
      const t = el && (el.textContent || "").trim();
      if (t) return t.slice(0, 300);
    }
    return "";
  }

  // If selectors match nested elements, keep only the outermost ones.
  function outermost(selectors) {
    const found = new Set();
    for (const sel of selectors) document.querySelectorAll(sel).forEach((el) => found.add(el));
    return [...found].filter((el) => {
      for (let p = el.parentElement; p; p = p.parentElement) if (found.has(p)) return false;
      return true;
    });
  }

  // ---------- Covering whole videos (Bunker mode) ----------

  function pauseVideos(box) {
    box.querySelectorAll("video").forEach((v) => {
      try { v.pause(); } catch (_) { /* ignore */ }
    });
  }

  // Videos inside a cover are paused again if the site tries to autoplay them.
  document.addEventListener("play", (e) => {
    const v = e.target;
    if (v && v.closest && v.closest(".unspoilt-covered")) {
      try { v.pause(); } catch (_) { /* ignore */ }
    }
  }, true);

  function uncover(box) {
    box.classList.remove("unspoilt-covered", "unspoilt-covered-player");
    box.querySelectorAll(":scope > [data-unspoilt-cover]").forEach((c) => c.remove());
  }

  function cover(box, verdict, message, isPlayer) {
    box.classList.add("unspoilt-covered");
    if (isPlayer) box.classList.add("unspoilt-covered-player");
    const reason = (verdict.film ? verdict.film + " · " : "") + (verdict.reason || "");
    const existing = box.querySelector(":scope > [data-unspoilt-cover]");
    if (existing) { // keep the same cover up, so it never blinks
      const w = existing.querySelector(".unspoilt-cover-why");
      if (w.textContent !== reason) w.textContent = reason;
      return;
    }
    stats.videos++;

    const c = document.createElement("div");
    c.className = "unspoilt-cover";
    c.setAttribute("data-unspoilt-cover", "");
    const msg = document.createElement("div");
    msg.className = "unspoilt-cover-msg";
    msg.textContent = message;
    const why = document.createElement("div");
    why.className = "unspoilt-cover-why";
    why.textContent = reason;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "unspoilt-badge";
    btn.textContent = "Show anyway";
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      box.dataset.unspoiltRevealed = box.dataset.unspoiltKey || "1";
      uncover(box);
    });
    // Clicking the cover itself must not open the video underneath.
    c.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    c.append(msg, why, btn);
    box.append(c);
    pauseVideos(box);
  }

  // onlyNew: just tiles not checked yet, quick enough to run before the browser draws them.
  function scanItems(onlyNew) {
    for (const el of outermost(rule.items)) {
      if (onlyNew && el.dataset.unspoiltItem) continue;
      if (el.closest("ytd-comments, #comments, [data-unspoilt-cover]")) continue;
      const t = itemText(el);
      if (!t) continue;
      const marker = markerOf(t);
      if (upToDate(el, marker)) continue;
      const key = tileKey(el, marker);
      el.dataset.unspoiltItem = marker;
      el.dataset.unspoiltKey = key;
      let v = broadVerdict(t, settings.watchlist);
      // Outside Bunker mode, only cover videos whose title sounds like it gives something away.
      if (v.spoiler && !settings.bunker && !self.unspoiltSpoilerTalk(t)) v = { spoiler: false };
      if (v.spoiler && el.dataset.unspoiltRevealed !== key) cover(el, v, settings.bunker ? "Hidden by Bunker mode" : "This title may give something away", false);
      else uncover(el); // clean, or the user chose to show it
    }
  }

  // The video that's open (YouTube watch page, TikTok video page).
  let lastAbout = null, lastAboutText = "", lastAboutUrl = "";
  function scanPlayer() {
    let about = onScreen(rule.player.about);
    // Title tucked away but still the same page: it's still about the same video.
    if (!about && lastAbout && lastAbout.isConnected && lastAboutUrl === location.href) about = lastAbout;
    const aboutText = about ? itemText(about) : "";
    if (about !== lastAbout || aboutText !== lastAboutText) {
      // Remember the address this title first appeared at: the address changes before the old page is hidden.
      lastAbout = about;
      lastAboutText = aboutText;
      lastAboutUrl = location.href;
    }
    const verdict = aboutText ? broadVerdict(aboutText, settings.watchlist) : { spoiler: false };
    const videoKey = videoIn(location.href) || markerOf(aboutText);
    const newKey = verdict.spoiler ? videoKey : "";

    pageBlock = verdict.spoiler ? verdict : null;
    if (newKey !== pageBlockKey) {
      pageBlockKey = newKey;
      // Comments already on the page need checking again under the new rule.
      document.querySelectorAll("[data-unspoilt-text]").forEach((el) => {
        clearMarks(el);
        delete el.dataset.unspoiltText;
      });
    }

    // In a feed, scanItems already covers the whole video: a second cover would need a second tap.
    const item = about && about.closest(itemSelector);
    if (item && item.querySelector(rule.player.box.join(","))) return;

    const box = first(rule.player.box);
    if (!box || !aboutText) return;
    const marker = markerOf(aboutText);
    if (upToDate(box, marker) && box.dataset.unspoiltKey === videoKey) return;
    box.dataset.unspoiltItem = marker;
    box.dataset.unspoiltKey = videoKey;
    if (verdict.spoiler && box.dataset.unspoiltRevealed !== videoKey) {
      cover(box, verdict, "This video looks related to a film you haven't seen yet", true);
    } else uncover(box);
  }

  // ---------- Comments ----------

  function clearMarks(el) {
    el.removeAttribute("data-unspoilt-clear"); // invisible again until checked
    el.classList.remove("unspoilt-pending", "unspoilt-hidden", "unspoilt-revealed");
    const badge = el.previousElementSibling;
    if (badge && badge.hasAttribute("data-unspoilt-badge")) badge.remove();
  }

  function reveal(el) {
    el.setAttribute("data-unspoilt-clear", "");
    el.classList.remove("unspoilt-hidden", "unspoilt-pending");
    el.classList.add("unspoilt-revealed");
    const badge = el.previousElementSibling;
    if (badge && badge.hasAttribute("data-unspoilt-badge")) badge.remove();
  }

  function apply(el, verdict) {
    el.classList.remove("unspoilt-pending");
    if (!verdict.spoiler || el.classList.contains("unspoilt-revealed")) {
      el.setAttribute("data-unspoilt-clear", ""); // checked and clean: show it
      return;
    }
    el.classList.add("unspoilt-hidden");
    stats.hidden++;

    const badge = document.createElement("button");
    badge.type = "button";
    badge.setAttribute("data-unspoilt-badge", "");
    badge.className = "unspoilt-badge";
    badge.textContent = "Spoiler hidden" + (verdict.film ? " · " + verdict.film : "") + " — show";
    badge.title = verdict.reason ? "Why: " + verdict.reason : "Click to show this comment";
    badge.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      reveal(el);
    });
    el.parentNode && el.parentNode.insertBefore(badge, el);

    if (!el.dataset.unspoiltClick) {
      el.dataset.unspoiltClick = "1";
      el.addEventListener("click", (e) => {
        if (!el.classList.contains("unspoilt-hidden")) return;
        e.preventDefault();
        e.stopPropagation();
        reveal(el);
      }, true);
    }
  }

  function handle(el, text) {
    clearMarks(el);
    el.dataset.unspoiltText = text;
    stats.checked++;

    if (settings.bunker) {
      if (pageBlock) {
        return apply(el, { spoiler: true, film: pageBlock.film, reason: "comment under a video about this film" });
      }
      const b = broadVerdict(text, settings.watchlist);
      if (b.spoiler) return apply(el, b);
    }

    if (verdicts.has(text)) return apply(el, verdicts.get(text));

    // Names, cast and hashtags are caught straight away. Comments that might spoil without
    // naming anything ("the hammer guy...") go to the AI check, but only under videos about
    // the person's films, where those comments actually turn up.
    // Without the AI, spoiler talk ("he dies at the end") is hidden there too.
    const film = pageAboutFilm();
    const useAi = settings.mode === "ai" && (settings.apiKey || film);
    const kv = film && !useAi ? self.unspoiltFilmPageVerdict(text, settings.watchlist, film) : keywordVerdict(text, settings.watchlist);
    if (kv.spoiler || !useAi) {
      if (!film) verdicts.set(text, kv); // the same words may be harmless under another video
      return apply(el, kv);
    }

    if (settings.hideWhileChecking) el.classList.add("unspoilt-pending");
    const id = "c" + ++nextId;
    waiting.set(id, el);
    queue.push({ id, text });
    scheduleFlush();
  }

  // YouTube draws emoji as pictures, so an emoji-only comment has no text. Go by the pictures'
  // descriptions, or it would never be checked and stay invisible. Only when there are no words
  // at all (textContent, as innerText leaves out invisible ones).
  function pictureText(el) {
    if ((el.textContent || "").trim()) return "";
    const pictures = [...el.querySelectorAll("img")];
    return pictures.length ? pictures.map((i) => i.alt).join(" ").trim() || "picture" : "";
  }

  function scanComments() {
    aboutFresh = false;
    const before = aboutValue;
    if (pageAboutFilm() !== before) {
      // The title arrived after the comments, or a new video opened: check them again.
      document.querySelectorAll("[data-unspoilt-text]").forEach((el) => {
        if (el.classList.contains("unspoilt-revealed")) return;
        clearMarks(el);
        delete el.dataset.unspoiltText;
      });
    }
    for (const el of outermost(rule.text)) {
      const text = textOf(el) || pictureText(el);
      const previous = el.dataset.unspoiltText;
      if (!text || previous === text) continue; // already handled
      // The user revealed this comment, then expanded it with "Read more": keep it shown.
      if (previous && el.classList.contains("unspoilt-revealed") &&
          text.startsWith(previous.replace(/\s*(…|\.\.\.)?\s*$/, "").slice(0, 40))) {
        el.dataset.unspoiltText = text;
        continue;
      }
      handle(el, text);
    }
  }

  let lastScanAt = 0;
  // After the free week, Unspoilt pauses until it's unlocked, and says so once per page.
  let pausedNoteShown = false;
  function showPausedNote() {
    if (pausedNoteShown || !document.body) return;
    pausedNoteShown = true;
    const a = document.createElement("a");
    a.href = self.UNSPOILT_PLANS_URL;
    a.target = "_blank";
    a.rel = "noopener";
    a.className = "unspoilt-paused";
    a.textContent = "Unspoilt is off: enter your unlock code or start a free trial. Tap here";
    a.setAttribute("style", "position:fixed;left:16px;bottom:16px;z-index:2147483647;padding:10px 16px;border-radius:999px;background:#11141D;color:#F4F6FB;border:1px solid rgba(110,125,255,.55);box-shadow:0 0 24px -6px rgba(90,107,255,.9);font:600 13px Inter,system-ui,sans-serif;text-decoration:none");
    document.body.appendChild(a);
    setTimeout(() => a.remove(), 12000);
  }
  function isUnlocked() {
    const ok = self.unspoiltAccess(settings, Date.now()).unlocked;
    if (!ok && settings.enabled && settings.watchlist.length) showPausedNote();
    return ok;
  }

  function scan() {
    lastScanAt = Date.now();
    const on = settings.enabled && settings.watchlist.length && isUnlocked();
    setOff(!on);
    if (!on) return;
    if (settings.bunker) scanPlayer();
    scanItems();
    scanComments();
  }

  // At most every 250 ms. Not restarted by each change: pages change constantly while a
  // video plays, which would keep putting the check off.
  function scheduleScan() {
    if (scanTimer) return;
    scanTimer = setTimeout(() => { scanTimer = null; scan(); }, 250);
  }

  // Comments are checked in the next animation frame: after the site adds them,
  // before the browser draws them.
  let frameQueued = false;
  const nextFrame = self.requestAnimationFrame ? (cb) => self.requestAnimationFrame(cb) : (cb) => setTimeout(cb, 16);
  function scanCommentsBeforePaint() {
    if (frameQueued) return;
    frameQueued = true;
    nextFrame(() => {
      frameQueued = false;
      if (settings.enabled && settings.watchlist.length && self.unspoiltAccess(settings, Date.now()).unlocked) {
        scanItems(true);
        scanComments();
      }
    });
  }
  function onMutations() {
    scanCommentsBeforePaint();
    scheduleScan(); // videos, tiles and the player (Bunker mode)
  }

  // Worked out once per pass over the comments, not once per comment (it measures the page).
  let aboutKey = null, aboutValue = "", aboutFresh = false;
  function pageAboutFilm() {
    if (aboutFresh) return aboutValue;
    aboutFresh = true;
    const about = onScreen(rule.player.about);
    const ctx = ((pageContext() || "") + " " + (about ? itemText(about) : "")).trim();
    if (ctx !== aboutKey) {
      aboutKey = ctx;
      aboutValue = ctx ? broadVerdict(ctx, settings.watchlist).film || "" : "";
    }
    return aboutValue;
  }

  function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(flush, queue.length >= BATCH_SIZE ? 0 : 400);
  }

  async function flush() {
    flushTimer = null;
    if (!queue.length) return;
    const batch = queue.splice(0, BATCH_SIZE);
    if (queue.length) scheduleFlush();

    let response;
    inFlight++;
    try {
      response = await api.runtime.sendMessage({
        type: "classify",
        site: siteName,
        context: pageContext(),
        items: batch
      });
    } catch (err) {
      response = { error: String((err && err.message) || err) };
    } finally {
      inFlight--;
    }
    if (!response || response.error) stats.aiErrors++;

    for (const { id, text } of batch) {
      const el = waiting.get(id);
      waiting.delete(id);
      const v = response && response.results
        ? response.results[id] || { spoiler: false }
        : pageAboutFilm() ? self.unspoiltFilmPageVerdict(text, settings.watchlist, pageAboutFilm())
        : keywordVerdict(text, settings.watchlist); // AI failed: fall back to keywords
      if (response && response.results) verdicts.set(text, v);
      if (el && el.isConnected && el.dataset.unspoiltText === text) apply(el, v);
    }
  }

  function resetAll() {
    document.querySelectorAll("[data-unspoilt-badge]").forEach((b) => b.remove());
    document.querySelectorAll("[data-unspoilt-text]").forEach((el) => {
      el.classList.remove("unspoilt-pending", "unspoilt-hidden", "unspoilt-revealed");
      el.removeAttribute("data-unspoilt-clear");
      delete el.dataset.unspoiltText;
    });
    document.querySelectorAll("[data-unspoilt-item]").forEach((el) => {
      uncover(el);
      delete el.dataset.unspoiltItem;
      delete el.dataset.unspoiltKey;
      delete el.dataset.unspoiltRevealed;
    });
    verdicts = new Map();
    queue = [];
    waiting.clear();
    pageBlock = null;
    pageBlockKey = "";
    stats.checked = stats.hidden = stats.videos = stats.aiErrors = 0;
    scan();
  }

  api.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !Object.keys(changes).some((k) => SETTING_KEYS.includes(k))) return;
    api.storage.local.get(DEFAULTS).then((s) => {
      settings = s;
      resetAll();
    });
  });

  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === "stats") {
      sendResponse({ site: siteName, ...stats, bunker: settings.bunker, checking: waiting.size, inFlight, lastScanAt });
    }
  });

  api.storage.local.get(DEFAULTS).then((s) => {
    settings = s;
    scan();
    new MutationObserver(onMutations).observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true
    });
    setInterval(scan, 2000); // safety net for changes the observer misses
  });

  // Exposed for the test harness only.
  self.__unspoilt = { scan, flush, stats, verdicts: () => verdicts };
})();

};
// Settings and word matching shared by the popup, the background worker and the page script.

// Safari provides "browser"; Chrome and Edge provide "chrome". Use whichever exists.
self.unspoiltApi = (typeof browser !== "undefined" && browser.runtime) ? browser
  : (typeof chrome !== "undefined" ? chrome : undefined);

// Word lists for films we know about. "keywords" are specific to the film
// (characters, cast, places). "franchise" words are broader and are only used
// in Bunker mode. Only officially announced names are listed, so the lists
// themselves never spoil anything.
self.UNSPOILT_FILM_PRESETS = [
  {
    match: /avengers\W*doomsday/i,
    keywords: [
      "Doomsday", "Doctor Doom", "Dr Doom", "Victor von Doom", "Robert Downey Jr", "RDJ", "Downey",
      "Thor", "Chris Hemsworth", "Steve Rogers", "Chris Evans", "Captain America", "Sam Wilson",
      "Loki", "Tom Hiddleston", "Shuri", "Wakanda", "M'Baku", "Namor",
      "Fantastic Four", "Reed Richards", "Mister Fantastic", "Sue Storm", "Human Torch", "Ben Grimm",
      "X-Men", "Magneto", "Professor X", "Cyclops", "Gambit", "Mystique", "Nightcrawler",
      "Yelena", "Florence Pugh", "Bucky", "Thunderbolts", "Ant-Man", "Shang-Chi", "Sentry",
      "Russo brothers", "Russos"
    ],
    franchise: [
      "Avengers", "Marvel", "MCU", "Marvel Studios", "Multiverse Saga", "Secret Wars",
      "Kevin Feige", "Phase 6", "Doom", "Endgame", "Infinity War"
    ]
  }
];

// Broader words for whole franchises, matched against any film title the user adds.
self.UNSPOILT_FRANCHISE_PRESETS = [
  {
    match: /avengers|marvel|spider.?man|x.?men|fantastic four|thunderbolts|captain america|black panther|deadpool|wolverine|guardians of the galaxy|blade|shang.?chi|doctor strange/i,
    franchise: ["Marvel", "MCU", "Marvel Studios", "Avengers", "Kevin Feige", "Multiverse Saga", "Secret Wars"]
  },
  {
    match: /star wars|mandalorian|grogu|jedi|skywalker|andor|ahsoka|starfighter|rogue squadron/i,
    franchise: ["Star Wars", "Lucasfilm", "Jedi", "Sith", "Skywalker", "Mandalorian", "Grogu", "Lightsaber"]
  },
  {
    match: /batman|superman|supergirl|justice league|clayface|\bdc\b|man of tomorrow|lanterns/i,
    franchise: ["DC", "DCU", "DC Studios", "James Gunn", "Peter Safran", "Batman", "Superman"]
  },
  {
    match: /harry potter|hogwarts|fantastic beasts/i,
    franchise: ["Harry Potter", "Hogwarts", "Wizarding World", "Voldemort"]
  },
  {
    match: /lord of the rings|hobbit|middle.?earth|gollum/i,
    franchise: ["Lord of the Rings", "LOTR", "Middle-earth", "Tolkien", "Gollum"]
  },
  {
    match: /dune/i,
    franchise: ["Dune", "Arrakis", "Atreides", "Denis Villeneuve", "Villeneuve"]
  }
];

self.UNSPOILT_DEFAULTS = {
  enabled: true,
  mode: "ai",                 // "ai" or "keywords"
  apiKey: "",
  model: "claude-haiku-5-5",
  strictness: "balanced",     // "balanced" or "strict"
  hideWhileChecking: true,    // blur comments until the AI has cleared them
  bunker: false,              // Bunker mode: hide whole videos about the film or franchise
  trialStart: null,           // when the 7-day free trial began (ms)
  betaUser: false,            // installed before payments: free until 31 January 2027
  license: null,              // {code, active, plan, until, checkedAt} after paying
  deviceId: null,             // random id, so one unlock code works on up to 3 devices
  watchlist: [
    {
      title: "Avengers: Doomsday",
      keywords: self.UNSPOILT_FILM_PRESETS[0].keywords.slice(),
      franchise: self.UNSPOILT_FILM_PRESETS[0].franchise.slice()
    }
  ]
};

// Keys that change what gets hidden. Other stored keys (stats, errors) don't.
self.UNSPOILT_SETTING_KEYS = Object.keys(self.UNSPOILT_DEFAULTS);

const unspoiltUnique = (list) => {
  const seen = new Set();
  return list.map((w) => (w || "").trim()).filter((w) => {
    const k = w.toLowerCase();
    if (!w || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

// Fill in words for a film from the built-in presets.
self.unspoiltPresetWords = function (title) {
  const film = self.UNSPOILT_FILM_PRESETS.find((p) => p.match.test(title));
  const franchise = [];
  for (const p of self.UNSPOILT_FRANCHISE_PRESETS) if (p.match.test(title)) franchise.push(...p.franchise);
  return {
    keywords: film ? film.keywords.slice() : [],
    franchise: unspoiltUnique([...(film ? film.franchise : []), ...franchise])
  };
};

self.unspoiltMergeWords = function (film, extra) {
  return {
    ...film,
    keywords: unspoiltUnique([...(film.keywords || []), ...(extra.keywords || [])]),
    franchise: unspoiltUnique([...(film.franchise || []), ...(extra.franchise || [])])
  };
};

// Letters from other alphabets that look like ours, used to dodge filters.
const UNSPOILT_LOOKALIKES = { а: "a", в: "b", е: "e", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c", т: "t", у: "y", х: "x", і: "i", ѕ: "s", ј: "j", ԁ: "d", ո: "n", ꓓ: "d", ꓳ: "o", ꓢ: "s", ꓟ: "m",
  α: "a", β: "b", ε: "e", ι: "i", κ: "k", ν: "v", ο: "o", ρ: "p", τ: "t", υ: "u", χ: "x", ı: "i", ł: "l", ø: "o", đ: "d", ß: "ss", æ: "ae", œ: "oe" };
// Plain letters: no accents, fancy fonts or invisible characters. Lookalikes are swapped only in
// words that also have ordinary letters, so real Russian and Greek words are left alone.
const unspoiltPlain = (s) => (s || "").normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").toLowerCase()
  .replace(/[\p{L}\p{N}]+/gu, (w) => (/[^a-z0-9]/.test(w) && /[a-z]/.test(w) ? [...w].map((c) => UNSPOILT_LOOKALIKES[c] || c).join("") : w));
// Lower-case, and turn punctuation into spaces, so "Avengers: Doomsday",
// "avengers doomsday" and "Spider-Man"/"spider man" all match each other.
const unspoiltNorm = (s) => " " + unspoiltPlain(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";

// Other ways of reading the same comment, to see through disguises:
// d00msday, D O O M S D A Y, d.o.o.m, dooooomsday, do*msday can't be guessed but doom$day can.
const UNSPOILT_LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", "@": "a", $: "s", "!": "i", "|": "l", "+": "t" };
function unspoiltDisguises(text) {
  const plain = unspoiltPlain(text), out = [];
  const leet = plain.replace(/[\p{L}\p{N}@$!|+]+/gu, (w) => {
    const core = w.replace(/[!|+]+$/, ""); // "wow!!" is just excitement
    return /\p{L}/u.test(core) && /[0134578@$!|+]/.test(core) ? core.replace(/[0134578@$!|+]/g, (c) => UNSPOILT_LEET[c]) : w;
  });
  if (leet !== plain) out.push(unspoiltNorm(leet));
  const base = unspoiltNorm(plain);
  const joined = base.replace(/(?<= )\p{L}(?: \p{L}){2,}(?= )/gu, (run) => run.replace(/ /g, ""));
  if (joined !== base) out.push(joined);
  for (const v of [base, ...out.slice()]) {
    if (/(\p{L})\1\1/u.test(v)) out.push(v.replace(/(\p{L})\1{2,}/gu, "$1"), v.replace(/(\p{L})\1{2,}/gu, "$1$1"));
  }
  return out;
}

// One slip in a long word: a missing, extra, wrong or swapped letter.
function unspoiltOneSlip(a, b) {
  if (a[0] !== b[0] || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) ||
    (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

// Film lists can hold 500 words, so each word is prepared once, not on every check.
const unspoiltTermCache = new Map();
function unspoiltPrepared(term) {
  let p = unspoiltTermCache.get(term);
  if (!p) {
    const n = unspoiltNorm(term);
    p = { n, squashed: n.replace(/ /g, ""), ok: n.trim().length >= 3 };
    if (unspoiltTermCache.size > 20000) unspoiltTermCache.clear();
    unspoiltTermCache.set(term, p);
  }
  return p;
}

function unspoiltFindTerm(text, terms) {
  const normText = unspoiltNorm(text);
  const disguises = unspoiltDisguises(text);
  const plain = unspoiltPlain(text);
  const hashtags = plain.indexOf("#") >= 0 ? (plain.match(/#[\p{L}\p{N}_]+/gu) || []).map((t) => t.slice(1).replace(/_/g, "")) : [];
  const words = normText.trim().split(" ");
  const longWords = words.filter((w) => w.length >= 7);
  for (const term of terms) {
    const p = unspoiltPrepared(term);
    if (!p.ok) continue;
    if (normText.includes(p.n) || disguises.some((d) => d.includes(p.n))) return term;
    if (p.squashed.length >= 4) {
      if (p.squashed.length >= 5 && normText.includes(p.n.slice(0, -1) + "s ")) return term; // sandworms, but not dunes
      // Hashtags run words together: #AvengersDoomsday, #marvelstudios
      if (hashtags.some((h) => h.includes(p.squashed))) return term;
    }
    if (p.squashed.length >= 8 && longWords.length) {
      const oneWord = p.n.trim().indexOf(" ") < 0;
      // Names run together without a hashtag, and small typos in long names.
      if (longWords.some((w) => (oneWord ? unspoiltOneSlip(w, p.squashed) : w.includes(p.squashed)))) return term;
    }
  }
  return null;
}

// Comments that give something away without naming anyone. Too common to hide everywhere, so
// this is only used under videos about one of the person's films, and on titles naming one.
const UNSPOILT_TALK = new RegExp("(^|[^\\p{L}])(" + [
  "spoil(er|ers|ed|s|ing|t)?", "die[sd]?", "dying", "dead", "deaths?", "kill(s|ed|ing|er)?", "murder(s|ed|er)?", "sacrific(e|es|ed|ing)", "surviv(e|es|ed|ing|or)",
  "endings?", "the end", "ends? (with|up|when|on)", "ended", "twists?", "plot", "cameos?", "(post|end|mid|after)[ -]?credits?( scene)?", "credits? scene", "finale",
  "reveal(s|ed|ing)?", "turns? out", "turned out", "betray(s|ed|al)?", "traitor", "villain", "bad guy", "secretly", "the whole time", "all along",
  "(comes?|came|coming|is|are|was) back", "returns?", "returned", "resurrect(s|ed|ion)?", "alive", "pregnant", "gets? married", "real identity", "unmask(s|ed)?",
  "(his|her|their) (father|mother|dad|mum|mom|son|daughter|brother|sister|child|kid|clone|death|sacrifice)", "clone", "impost[eo]r", "in disguise",
  "(last|final|closing|opening) (scene|shot|fight|battle|act|\\d+ minutes)", "third act", "shows? up", "showed up", "appears?", "appeared", "leaks?", "leaked",
  "i (cried|screamed|gasped)", "(can.?t|cannot) believe (he|she|they|it)", "(when|after|because|how) (he|she|they) \\p{L}+", "(he|she|they) (was|is|were|are) (actually|really|the)",
  "didn.?t (expect|see that)", "that scene (when|where)", "the (scene|part|bit|moment) (when|where)", "r\\.?i\\.?p"
].join("|") + ")(?=$|[^\\p{L}])", "iu");
self.unspoiltSpoilerTalk = (text) => UNSPOILT_TALK.test(unspoiltPlain(text)) || /[\u{1FAA6}\u26B0\u2620]/u.test(text || "");

// A film's words: the title, words the person typed, and Unspoilt's automatic list.
self.unspoiltFilmTerms = function (film, broad) {
  const auto = film.auto || {};
  const terms = [film.title, ...(film.keywords || []), ...(auto.keywords || [])];
  if (broad) terms.push(...(film.franchise || []), ...(auto.franchise || []));
  return terms;
};

self.unspoiltWordCount = function (film) {
  const auto = film.auto || {};
  return {
    normal: unspoiltUnique([...(film.keywords || []), ...(auto.keywords || [])]).length,
    bunker: unspoiltUnique([...(film.franchise || []), ...(auto.franchise || [])]).length
  };
};

// ---------- Unspoilt's film catalog (https://getunspoilt.com/films/) ----------
// Typing "dune 3" finds "Dune: Part Three" and its list of about 500 words.

self.UNSPOILT_CATALOG_URL = "https://getunspoilt.com/films/";
const UNSPOILT_NUMBER_WORDS = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9" };
const UNSPOILT_TITLE_FILLER = new Set(["the", "a", "an", "part", "chapter", "movie", "film", "series", "show", "tv", "season"]);

// "Dune: Part Three (2026)" -> ["dune", "3"]
self.unspoiltTitleKey = function (s) {
  return (s || "").normalize("NFKC").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ")
    .filter(Boolean).map((t) => UNSPOILT_NUMBER_WORDS[t] || t)
    .filter((t) => !UNSPOILT_TITLE_FILLER.has(t) && !/^(19|20)\d\d$/.test(t));
};

// Best catalog entry for what the person typed, or null.
self.unspoiltResolveFilm = function (query, films) {
  const q = self.unspoiltTitleKey(query);
  if (!q.length || q.every((t) => /^\d+$/.test(t))) return null;
  const qs = q.join(" "), qSquash = q.join("");
  let best = null, bestScore = 0;
  for (const f of films || []) {
    for (const alias of [f.title, ...(f.aliases || [])]) {
      const a = self.unspoiltTitleKey(alias);
      if (!a.length) continue;
      let score = 0;
      if (a.join(" ") === qs || a.join("") === qSquash) score = 1000;
      else if (q.every((t) => a.includes(t))) score = 500 - (a.length - q.length) * 10;
      else if (a.length >= 2 && a.every((t) => q.includes(t))) score = 300;
      else {
        const last = q[q.length - 1];
        if (last.length >= 3 && q.slice(0, -1).every((t) => a.includes(t)) && a.some((t) => t.startsWith(last))) score = 200;
      }
      if (score > bestScore || (score === bestScore && score && (f.year || 0) > (best.year || 0))) { best = f; bestScore = score; }
    }
  }
  return best;
};

let unspoiltCatalogIndex = null;
// Finds the film online and returns {id, title, keywords, franchise, updated}, or null if it isn't listed yet.
self.unspoiltCatalogLookup = async function (query) {
  try {
    if (!unspoiltCatalogIndex) {
      const r = await fetch(self.UNSPOILT_CATALOG_URL + "index.json", { cache: "no-cache" });
      if (!r.ok) return null;
      unspoiltCatalogIndex = await r.json();
    }
    const hit = self.unspoiltResolveFilm(query, unspoiltCatalogIndex.films);
    if (!hit) return null;
    return await self.unspoiltCatalogFilm(hit.id);
  } catch (_) {
    return null;
  }
};

self.unspoiltCatalogFilm = async function (id) {
  try {
    if (!/^[a-z0-9-]+$/.test(id)) return null;
    const r = await fetch(self.UNSPOILT_CATALOG_URL + id + ".json", { cache: "no-cache" });
    if (!r.ok) return null;
    const f = await r.json();
    const words = (x) => (Array.isArray(x) ? x.filter((w) => typeof w === "string").slice(0, 2000) : []);
    return { id: f.id, title: String(f.title || ""), keywords: words(f.keywords), franchise: words(f.franchise), updated: f.updated || null };
  } catch (_) {
    return null;
  }
};

// A new film: preset words, plus the catalog list when the film is found.
self.unspoiltNewFilm = async function (typedTitle, typedWords) {
  const found = await self.unspoiltCatalogLookup(typedTitle);
  const title = found && found.title ? found.title : typedTitle;
  const film = self.unspoiltMergeWords({ title, keywords: typedWords || [], franchise: [] }, self.unspoiltPresetWords(title));
  if (found) film.auto = { id: found.id, keywords: found.keywords, franchise: found.franchise, updated: found.updated, checked: Date.now() };
  return film;
};

// Fetch newer catalog lists for films added earlier (at most once a day each).
self.unspoiltRefreshCatalog = async function (watchlist) {
  let changed = false;
  const out = [];
  for (const film of watchlist || []) {
    if (film.auto && film.auto.id && Date.now() - (film.auto.checked || 0) > 864e5) {
      const f = await self.unspoiltCatalogFilm(film.auto.id);
      if (f) { out.push({ ...film, auto: { id: f.id, keywords: f.keywords, franchise: f.franchise, updated: f.updated, checked: Date.now() } }); changed = true; continue; }
    }
    out.push(film);
  }
  return changed ? out : null;
};

// Normal keyword check: film title plus its specific words.
self.unspoiltKeywordVerdict = function (text, watchlist) {
  for (const film of watchlist || []) {
    const hit = unspoiltFindTerm(text, self.unspoiltFilmTerms(film, false));
    if (hit) return { spoiler: true, film: film.title, reason: "mentions “" + hit + "”" };
  }
  return { spoiler: false };
};

// A comment under a video about one of the films: names, plus spoiler talk without names.
self.unspoiltFilmPageVerdict = function (text, watchlist, film) {
  const v = self.unspoiltBroadVerdict(text, watchlist);
  if (v.spoiler) return v;
  return self.unspoiltSpoilerTalk(text) ? { spoiler: true, film, reason: "could give away the story" } : v;
};

// Bunker mode check: also includes the broad franchise words.
self.unspoiltBroadVerdict = function (text, watchlist) {
  for (const film of watchlist || []) {
    const hit = unspoiltFindTerm(text, self.unspoiltFilmTerms(film, true));
    if (hit) return { spoiler: true, film: film.title, reason: "mentions “" + hit + "”" };
  }
  return { spoiler: false };
};


// ---------- Free trial, beta and paid plans ----------
// Mirrors android/.../Access.java. Tested in tests/access.test.js.

self.UNSPOILT_TRIAL_DAYS = 7;
self.UNSPOILT_BETA_UNTIL = Date.UTC(2027, 1, 1); // free for beta users until the end of 31 January 2027
const UNSPOILT_DAY = 864e5;
self.UNSPOILT_PLANS_URL = "https://getunspoilt.com/#plans";

// What this person can use right now.
// -> {unlocked, kind: "paid" | "beta" | "trial" | "paused", daysLeft, until}
self.unspoiltAccess = function (s, now) {
  const lic = s.license;
  if (lic && lic.active && now < lic.until + 3 * UNSPOILT_DAY && now - (lic.checkedAt || 0) < 14 * UNSPOILT_DAY) {
    return { unlocked: true, kind: "paid", plan: lic.plan, until: lic.until, daysLeft: Math.max(0, Math.ceil((lic.until - now) / UNSPOILT_DAY)) };
  }
  if (s.betaUser && now < self.UNSPOILT_BETA_UNTIL) {
    return { unlocked: true, kind: "beta", until: self.UNSPOILT_BETA_UNTIL, daysLeft: Math.ceil((self.UNSPOILT_BETA_UNTIL - now) / UNSPOILT_DAY) };
  }
  // The free trial now starts on the website with a card, so new installs need a code.
  // Only people who installed before that (they have trialStart) still get their free week.
  if (!s.trialStart) return { unlocked: false, kind: "new", until: 0, daysLeft: 0 };
  const start = s.trialStart;
  const end = start + self.UNSPOILT_TRIAL_DAYS * UNSPOILT_DAY;
  if (now < end) return { unlocked: true, kind: "trial", until: end, daysLeft: Math.ceil((end - now) / UNSPOILT_DAY) };
  return { unlocked: false, kind: "paused", until: end, daysLeft: 0, expiredPlan: lic && lic.plan };
};

// A short line for the popup, panel and app.
self.unspoiltAccessText = function (a) {
  const date = (ms) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  if (a.kind === "paid" && a.plan === "trial") return "Free trial · £3 a month from " + date(a.until);
  if (a.kind === "paid" && a.plan === "ending") return "Cancelled · works until " + date(a.until);
  if (a.kind === "new") return "Start your 7-day free trial";
  if (a.kind === "paid") return a.plan === "monthly" ? "Unspoilt monthly · renews " + date(a.until) : "Unspoilt one-month pass · until " + date(a.until);
  if (a.kind === "beta") return "Beta tester · free until 31 January";
  if (a.kind === "trial") return "Free trial · " + a.daysLeft + (a.daysLeft === 1 ? " day" : " days") + " left";
  return "Paused · your free week is over";
};

// Marks people who had Unspoilt before payments as beta users. Every version since payments
// saves a deviceId, so data without one can only come from the beta.
self.unspoiltStartTrial = function (s, hadDataBefore, now) {
  const patch = {};
  if (!s.trialStart && !s.deviceId && hadDataBefore && now < self.UNSPOILT_BETA_UNTIL) {
    patch.trialStart = now;
    patch.betaUser = true;
  }
  if (!s.deviceId) patch.deviceId = self.unspoiltRandomId();
  return patch;
};

self.unspoiltRandomId = function () {
  const b = new Uint8Array(12);
  (self.crypto || crypto).getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
};

// The payments server's address is kept on the website, so it can move without an app update.
let unspoiltApiBase = null;
self.unspoiltApiBase = async function () {
  if (unspoiltApiBase) return unspoiltApiBase;
  const r = await fetch("https://getunspoilt.com/api.txt", { cache: "no-cache" });
  const url = (await r.text()).trim();
  if (!/^https:\/\/[a-z0-9.-]+(\/[a-z0-9._-]*)?$/i.test(url)) throw new Error("Payments aren't set up yet.");
  return (unspoiltApiBase = url.replace(/\/$/, ""));
};

// Asks the payments server about an unlock code. -> license object, or throws with a message for the person.
self.unspoiltCheckCode = async function (code, deviceId) {
  const base = await self.unspoiltApiBase();
  const r = await fetch(base + "/check?code=" + encodeURIComponent(code) + "&device=" + encodeURIComponent(deviceId), { cache: "no-store" });
  const d = await r.json();
  if (d.reason === "code") throw new Error("That code wasn't recognised. Check it and try again.");
  if (d.reason === "devices") throw new Error("That code is already used on 3 devices.");
  if (d.error) throw new Error(d.error);
  return { code: String(code).toUpperCase().trim(), active: !!d.active, plan: d.cancelling ? "ending" : d.trial ? "trial" : d.plan || null, until: (d.until || 0) * 1000, checkedAt: Date.now() };
};

// Re-checks a saved code about twice a day (renewals, cancellations). Returns a new license or null.
self.unspoiltRefreshLicense = async function (s) {
  if (!s.license || !s.license.code || !s.deviceId) return null;
  if (Date.now() - (s.license.checkedAt || 0) < 12 * 36e5) return null;
  try { return await self.unspoiltCheckCode(s.license.code, s.deviceId); } catch (_) { return null; }
};


// ---------- AI check on Unspoilt's server ----------
// Understands spoilers that never name anything ("the hammer guy..."). Only used for
// comments under videos about the person's films; everything else uses the word lists.

self.unspoiltJudgeFilms = function (watchlist) {
  return (watchlist || []).slice(0, 10).map((f) => {
    const auto = f.auto || {};
    return { title: f.title, names: unspoiltUnique([...(f.keywords || []), ...(auto.keywords || [])]).slice(0, 60) };
  });
};

// -> {results: {id: {spoiler, film, reason}}} or throws.
self.unspoiltServerClassify = async function (s, context, items) {
  const base = await self.unspoiltApiBase();
  const films = self.unspoiltJudgeFilms(s.watchlist);
  const about = self.unspoiltBroadVerdict(context || "", s.watchlist);
  const film = about.spoiler ? about.film : (films[0] && films[0].title) || "";
  const r = await fetch(base + "/judge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ films, strict: s.strictness === "strict", context, items: items.slice(0, 40), device: s.deviceId || "unknown-device" })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !Array.isArray(d.spoilers)) throw new Error(d.error || "AI check unavailable");
  const results = {};
  for (const it of items) results[it.id] = d.spoilers.includes(it.id) ? { spoiler: true, film, reason: "spoiler spotted by the AI check" } : { spoiler: false };
  return { results };
};

;
// Where things live on each site.
// YouTube and TikTok change their page layout from time to time. When the
// filter stops catching something, this is the only file that should need
// updating: add the new selector to the front of the relevant list.
//
//   text     – the element holding a comment's words (this is what gets blurred)
//   context  – where to read the current video's title, which helps the AI judge comments
//   items    – video tiles, Shorts and feed videos (Bunker mode hides these)
//   player   – the main video player, plus where to read its title and description
self.UNSPOILT_RULES = {
  youtube: {
    match: /(^|\.)youtube\.com$/,
    text: [
      "ytd-comment-view-model #content-text",
      "ytd-comment-renderer #content-text",
      "ytd-comment-thread-renderer #content-text",
      // m.youtube.com (Safari on iPhone)
      "ytm-comment-view-model .yt-core-attributed-string",
      "ytm-comment-renderer .comment-text",
      "ytm-comment-renderer .user-text"
    ],
    context: [
      "ytd-watch-metadata h1",
      "#title h1",
      "ytd-reel-video-renderer[is-active] h2",
      ".slim-video-information-title",
      "title"
    ],
    items: [
      "ytd-rich-item-renderer",
      "ytd-video-renderer",
      "ytd-compact-video-renderer",
      "ytd-grid-video-renderer",
      "ytd-playlist-renderer",
      "ytd-reel-item-renderer",
      "ytm-shorts-lockup-view-model",
      "yt-lockup-view-model",
      "ytd-reel-video-renderer",
      // m.youtube.com (Safari on iPhone)
      "ytm-rich-item-renderer",
      "ytm-video-with-context-renderer",
      "ytm-compact-video-renderer",
      "ytm-reel-item-renderer",
      "ytm-media-item"
    ],
    player: {
      box: ["ytd-watch-flexy #movie_player", "#movie_player", "#player-container-id", "#player"],
      about: ["ytd-watch-metadata", "#above-the-fold", "ytm-slim-video-metadata-section-renderer", "ytm-slim-video-information-renderer"]
    }
  },
  tiktok: {
    match: /(^|\.)tiktok\.com$/,
    text: [
      '[data-e2e="comment-level-1"]',
      '[data-e2e="comment-level-2"]',
      '[class*="CommentText"]',
      '[class*="PCommentText"]'
    ],
    context: [
      '[data-e2e="browse-video-desc"]',
      '[data-e2e="video-desc"]',
      "title"
    ],
    items: [
      '[data-e2e="recommend-list-item-container"]',
      '[data-e2e="user-post-item"]',
      '[data-e2e="search_top-item"]',
      '[data-e2e="search-card-item"]',
      '[data-e2e="explore-item"]',
      "article"
    ],
    player: {
      box: ['[data-e2e="browse-video"]', '[class*="DivVideoContainer"]'],
      about: ['[data-e2e="browse-video-desc"]', '[data-e2e="video-desc"]']
    }
  }
};

;
// Inside the Unspoilt browser (Android and Windows), the app passes the settings in and
// changes them by reloading the page, so storage here is read-only.
(() => {
  const given = window.__UNSPOILT_APP__ || {};
  try { delete window.__UNSPOILT_APP__; } catch (_) { /* ignore */ }
  const now = Date.now();
  const saved = {
    enabled: given.enabled !== false,
    bunker: !!given.bunker,
    mode: "keywords", // the test version sends nothing to the AI check
    watchlist: given.watchlist || [],
    // The app has already checked the plan or code.
    license: given.unlocked ? { code: "app", active: true, plan: "monthly", until: now + 30 * 864e5, checkedAt: now } : null
  };
  self.unspoiltNetSettings = Promise.resolve(saved);
  self.unspoiltNetSettings.now = saved;
  self.unspoiltApi = {
    storage: {
      local: { async get(defaults) { return Object.assign({}, defaults, saved); }, async set() {} },
      onChanged: { addListener() {} }
    },
    runtime: { async sendMessage() { return { error: "Not available here" }; }, onMessage: { addListener() {} } }
  };
})();

;
// The strongest layer: YouTube and TikTok download comments and videos as data, then draw them.
// This checks that data first and swaps spoilers out, so the page never receives them.
// If a site changes its data format, nothing breaks: the on-page check (content.js) still runs.
//
// self.unspoiltNetSettings is a promise of the settings. In the apps they're ready at once;
// in the extension they take a moment, so downloads wait for them.
(() => {
  const HIDDEN = "Spoiler hidden by Unspoilt";
  const WANTED = /\/youtubei\/v1\/(next|browse|search|reel|player|live_chat)|tiktok\.com\/(api|node|aweme)\/|^\/(api|node|aweme)\//;
  const wanted = (url) => WANTED.test(String(url || ""));
  const stats = self.__unspoiltNet = { on: null, responses: 0, comments: 0, videos: 0, hiddenComments: 0, hiddenVideos: 0, hiddenCaptions: 0, hiddenSuggestions: 0, errors: 0 };
  let s = null, on = false;
  const use = (given) => {
    s = given || { watchlist: [] };
    on = !!(s.enabled && s.watchlist.length && self.unspoiltAccess(Object.assign({}, self.UNSPOILT_DEFAULTS, s), Date.now()).unlocked);
    stats.on = on;
  };
  const ready = self.unspoiltNetSettings.then(use, () => use(null));
  if (self.unspoiltNetSettings.now) use(self.unspoiltNetSettings.now);

  const about = new Map();   // video id -> the film it's about ("" if none)
  const remember = (id, text) => { if (id) { if (about.size > 5000) about.clear(); about.set(String(id), self.unspoiltBroadVerdict(text, s.watchlist).film || ""); } };
  const S = (x) => (typeof x === "string" ? x : "");
  const L = (x) => (Array.isArray(x) ? x : []);

  // A comment: names anywhere; under a video about one of the films, spoiler talk too, or in
  // Bunker mode everything.
  function commentHit(text, film) {
    if (film) return s.bunker || self.unspoiltFilmPageVerdict(text, s.watchlist, film).spoiler;
    return !!text && (s.bunker ? self.unspoiltBroadVerdict : self.unspoiltKeywordVerdict)(text, s.watchlist).spoiler;
  }

  // Everything TikTok says about a video, including words stuck on top of the picture.
  function tiktokItemText(o) {
    const parts = [o.desc, o.title, o.AIGCDescription, o.imagePost && o.imagePost.title, o.music && o.music.title];
    L(o.contents).forEach((c) => parts.push(c && c.desc));
    L(o.challenges).forEach((c) => parts.push(c && c.title && "#" + c.title));
    L(o.textExtra).forEach((c) => parts.push(c && c.hashtagName && "#" + c.hashtagName));
    L(o.stickersOnItem).forEach((c) => L(c && c.stickerText).forEach((t) => parts.push(t)));
    L(o.suggestedWords).forEach((c) => parts.push(c));
    L(o.diversificationLabels).forEach((c) => parts.push(c));
    L(o.anchors).forEach((c) => parts.push(c && c.description));
    return parts.map(S).filter(Boolean).join(" . ");
  }
  const isTiktokItem = (o) => typeof o.desc === "string" && o.id && (o.video || o.author || o.imagePost);

  // Checks one object. Returns true if its parent list should drop it.
  function check(o, film) {
    if (typeof o.text === "string" && o.cid) { // TikTok comment or reply
      stats.comments++;
      const f = film || about.get(String(o.aweme_id || ""));
      const picture = L(o.image_list).length > 0; // can't read pictures, so not under these videos
      if (commentHit(o.text, f) || (f && picture)) {
        o.text = HIDDEN;
        if (o.text_extra) o.text_extra = [];
        if (o.share_info) o.share_info = {};
        if (o.image_list) o.image_list = null;
        stats.hiddenComments++;
      }
    } else if (isTiktokItem(o)) {
      stats.videos++;
      const text = tiktokItemText(o);
      remember(o.id, text);
      if (about.get(String(o.id))) {
        // Bunker mode drops every video about the films; otherwise only ones that sound like a spoiler.
        if (s.bunker || self.unspoiltSpoilerTalk(text)) { stats.hiddenVideos++; hideCaption(o); return true; }
        if (self.unspoiltKeywordVerdict(text, s.watchlist).spoiler) { hideCaption(o); stats.hiddenCaptions++; }
      }
    }
    const p = o.commentEntityPayload && o.commentEntityPayload.properties; // YouTube comment
    if (p && p.content && typeof p.content.content === "string") {
      stats.comments++;
      if (commentHit(p.content.content, film)) { p.content = { content: HIDDEN }; stats.hiddenComments++; }
    }
    for (const k of ["commentRenderer", "liveChatTextMessageRenderer", "liveChatPaidMessageRenderer"]) { // older comments, live chat
      const r = o[k], where = k === "commentRenderer" ? "contentText" : "message";
      if (!r || !r[where] || !Array.isArray(r[where].runs)) continue;
      stats.comments++;
      if (commentHit(r[where].runs.map((x) => S(x.text)).join(""), film)) { r[where] = { runs: [{ text: HIDDEN }] }; stats.hiddenComments++; }
    }
    return false;
  }
  function hideCaption(o) {
    o.desc = HIDDEN;
    for (const k of ["contents", "textExtra", "challenges", "stickersOnItem", "suggestedWords", "anchors"]) if (o[k]) o[k] = [];
  }

  // "People also searched for..." can give things away on its own.
  const SUGGESTIONS = /^(sug_list|suggest_words|suggested_words|words|trending_words|word_records)$/;
  const suggestionHit = (v) => {
    const t = typeof v === "string" ? v : v && (S(v.content) || S(v.word) || S(v.keyword) || S(v.query));
    if (!t) return false;
    const b = self.unspoiltBroadVerdict(t, s.watchlist).spoiler;
    return b && (s.bunker || self.unspoiltSpoilerTalk(t) || self.unspoiltKeywordVerdict(t, s.watchlist).spoiler);
  };

  function filter(root, film) {
    const stack = [root];
    while (stack.length) {
      const o = stack.pop();
      if (Array.isArray(o)) {
        for (let i = o.length - 1; i >= 0; i--) {
          const v = o[i];
          if (!v || typeof v !== "object") continue;
          // Search results wrap the video as {item: {...}}.
          const inner = !Array.isArray(v) && v.item && typeof v.item === "object" && isTiktokItem(v.item) ? v.item : v;
          if (!Array.isArray(inner) && check(inner, film)) { o.splice(i, 1); continue; }
          stack.push(inner);
        }
      } else {
        for (const k in o) {
          const v = o[k];
          if (!v || typeof v !== "object") continue;
          if (Array.isArray(v)) {
            if (SUGGESTIONS.test(k)) for (let i = v.length - 1; i >= 0; i--) if (suggestionHit(v[i])) { v.splice(i, 1); stats.hiddenSuggestions++; }
          } else check(v, film);
          stack.push(v);
        }
      }
    }
    return root;
  }

  // ---------- Which film the open video is about ----------
  const videoId = () => { const m = /[?&]v=([\w-]+)|\/(?:shorts|live|video|photo)\/([\w-]+)/.exec(location.href); return m ? m[1] || m[2] : ""; };
  function learn(data, url) {
    const d = data && data.videoDetails; // YouTube says what each video is before its comments load
    if (d && d.videoId) remember(d.videoId, [d.title, d.shortDescription, L(d.keywords).join(" . "), d.author].map(S).join(" . "));
    const p = window.ytInitialPlayerResponse && window.ytInitialPlayerResponse.videoDetails;
    if (p && p.videoId && !about.has(p.videoId)) learn({ videoDetails: p }, url);
  }
  function filmFor(url) {
    const m = /[?&](?:aweme_id|item_id|itemId)=(\d+)/.exec(String(url || ""));
    if (m) return about.get(m[1]) || "";
    if (!/youtubei/.test(String(url || ""))) return "";
    const id = videoId();
    return (id && about.get(id)) || "";
  }

  const hiddenSoFar = () => stats.hiddenComments + stats.hiddenVideos + stats.hiddenCaptions + stats.hiddenSuggestions;
  function filterData(data, url) {
    learn(data, url);
    const film = filmFor(url);
    if (!Array.isArray(data)) check(data, film);
    return filter(data, film);
  }
  function filterText(text, url) {
    if (!on || !text || (text[0] !== "{" && text[0] !== "[")) return text;
    try {
      const before = hiddenSoFar();
      const data = filterData(realParse(text), url);
      stats.responses++;
      return hiddenSoFar() === before ? text : JSON.stringify(data);
    } catch (_) { stats.errors++; return text; }
  }

  // TikTok puts the first videos inside the page itself and reads them with JSON.parse.
  const realParse = JSON.parse;
  if (/tiktok/.test(location.hostname)) JSON.parse = function parse(text) {
    const data = realParse.apply(this, arguments);
    if (on && typeof text === "string" && text.length > 500 && data && typeof data === "object" && /"(itemStruct|itemList|ItemModule|cid)"/.test(text)) {
      try { filterData(data, ""); } catch (_) { stats.errors++; }
    }
    return data;
  };
  self.__unspoiltFilterText = filterText; // for the tests

  const realFetch = window.fetch;
  if (realFetch) window.fetch = function (input) {
    const url = input && input.url ? input.url : input;
    const p = realFetch.apply(this, arguments);
    if (!wanted(url)) return p;
    return p.then(async (r) => {
      try {
        if (!s) await ready;
        if (!on || !r.ok || r.type === "opaque") return r;
        const text = await r.clone().text();
        const out = filterText(text, url);
        if (out === text) return r;
        const n = new Response(out, { status: r.status, statusText: r.statusText, headers: r.headers });
        Object.defineProperty(n, "url", { value: r.url });
        return n;
      } catch (_) { stats.errors++; return r; }
    });
  };

  const X = window.XMLHttpRequest && XMLHttpRequest.prototype;
  if (X) {
    const urls = new WeakMap(), cache = new WeakMap();
    const open = X.open;
    X.open = function (method, url) { urls.set(this, url); cache.delete(this); return open.apply(this, arguments); };
    for (const name of ["responseText", "response"]) {
      const d = Object.getOwnPropertyDescriptor(X, name);
      if (!d || !d.get) continue;
      Object.defineProperty(X, name, Object.assign({}, d, {
        get() {
          const raw = d.get.call(this);
          if (!on || this.readyState !== 4 || !raw || !wanted(urls.get(this))) return raw;
          if (cache.has(this)) return cache.get(this);
          let out = raw;
          if (typeof raw === "string") out = filterText(raw, urls.get(this));
          else if (this.responseType === "json") { try { out = filterData(raw, urls.get(this)); stats.responses++; } catch (_) { stats.errors++; } }
          cache.set(this, out);
          return out;
        }
      }));
    }
  }

  // Settings can change while the page is open (extension only).
  self.unspoiltNetUpdate = use;
})();

;
// "Copy report" in the test version: counts only. No comments, names or video titles.
self.__unspoiltReport = () => {
  const entry = Object.entries(self.UNSPOILT_RULES).find(([, r]) => r.match.test(location.hostname));
  const count = (list) => Object.fromEntries((list || []).map((q) => { try { return [q, document.querySelectorAll(q).length]; } catch (_) { return [q, -1]; } }).filter(([, n]) => n));
  const names = {};
  document.querySelectorAll('[class*="omment"],[data-e2e*="omment"],[class*="Desc"],[data-e2e*="desc"]').forEach((e) => {
    const n = e.tagName.toLowerCase() + "." + String(e.getAttribute("class") || "").slice(0, 90) + "|" + (e.getAttribute("data-e2e") || "");
    names[n] = (names[n] || 0) + 1;
  });
  return JSON.stringify({
    site: entry && entry[0], page: location.pathname.split("/")[1] ? location.pathname.replace(/[^/]{6,}/g, "*").replace(/@[^/]+/g, "@*").slice(0, 60) : "/",
    browser: navigator.userAgent, data: self.__unspoiltNet, page_check: self.__unspoilt && self.__unspoilt.stats,
    comments: entry && count(entry[1].text), videos: entry && count(entry[1].items),
    elements: Object.fromEntries(Object.entries(names).slice(0, 40))
  }, null, 1);
};

;
// The page may not have its first element yet this early; start the moment it does.
if (document.documentElement) unspoiltStart();
else new MutationObserver(function (m, o) { if (document.documentElement) { o.disconnect(); unspoiltStart(); } }).observe(document, { childList: true });
})();
