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

  const textOf = (el) => ((el.innerText ?? el.textContent) || "").trim();
  const first = (selectors) => {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) return el;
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

  function pageContext() {
    for (const sel of rule.context) {
      const el = document.querySelector(sel);
      const t = el && (el.textContent || "").trim();
      if (t) return t.slice(0, 300);
    }
    return "";
  }

  // If selectors match nested elements, keep only the outermost ones.
  function outermost(selectors) {
    const found = new Set();
    const tiles = selectors === rule.items && takeChangedTiles();
    if (tiles) return tiles;
    for (const sel of selectors) document.querySelectorAll(sel).forEach((el) => found.add(el));
    return [...found].filter((el) => {
      for (let p = el.parentElement; p; p = p.parentElement) if (found.has(p)) return false;
      return true;
    });
  }

  // ---------- Covering whole videos (Bunker mode) ----------

  // Reading every video tile takes longer the further you scroll, and pages change on nearly
  // every frame. So usually only tiles that changed in the last second are looked at. The regular
  // check looks at all of them every 2 seconds, and whenever the settings change.
  const TILES = rule.items.join(",");
  const changedTiles = new Map(); // tile -> when it last changed
  let allTilesAt = -Infinity, allTilesDue = false, allTilesUnder = null;
  new MutationObserver((records) => {
    if (!settings.bunker || root.classList.contains("unspoilt-off")) { // look at them all once it's on
      allTilesAt = -Infinity;
      changedTiles.clear();
      return;
    }
    const now = performance.now();
    let last = null;
    for (const r of records) {
      const el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      if (!el) continue;
      const tile = el === last ? null : el.closest(TILES);
      if (tile) { changedTiles.set(tile, now); continue; }
      last = el;
      for (const n of r.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.matches(TILES)) changedTiles.set(n, now);
        else n.querySelectorAll(TILES).forEach((t) => changedTiles.set(t, now));
      }
    }
  }).observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["aria-label", "title"] });
  // -> the outermost tiles that changed lately, or null if it's time to look at all of them.
  function takeChangedTiles() {
    const all = allTilesDue || verdicts !== allTilesUnder; // "verdicts" is replaced when settings change
    const now = performance.now(), tiles = new Set();
    for (const [tile, at] of changedTiles) {
      if (now - at > 1000 || !tile.isConnected) changedTiles.delete(tile);
      let outer = tile;
      for (let p = tile; p; p = p.parentElement && p.parentElement.closest(TILES)) outer = p;
      if (tile.isConnected) tiles.add(outer);
    }
    if (!all) return [...tiles];
    allTilesAt = now;
    allTilesDue = false;
    allTilesUnder = verdicts;
    return null;
  }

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
    if (box.querySelector(":scope > [data-unspoilt-cover]")) return;
    box.classList.add("unspoilt-covered");
    if (isPlayer) box.classList.add("unspoilt-covered-player");

    const c = document.createElement("div");
    c.className = "unspoilt-cover";
    c.setAttribute("data-unspoilt-cover", "");
    const msg = document.createElement("div");
    msg.className = "unspoilt-cover-msg";
    msg.textContent = message;
    const why = document.createElement("div");
    why.className = "unspoilt-cover-why";
    why.textContent = (verdict.film ? verdict.film + " · " : "") + (verdict.reason || "");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "unspoilt-badge";
    btn.textContent = "Show anyway";
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      box.dataset.unspoiltRevealed = box.dataset.unspoiltItem || "1";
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

  function scanItems() {
    for (const el of outermost(rule.items)) {
      if (el.closest("ytd-comments, #comments, [data-unspoilt-cover]")) continue;
      const t = itemText(el);
      if (!t) continue;
      const marker = markerOf(t);
      if (el.dataset.unspoiltItem === marker) continue; // unchanged since last check
      el.dataset.unspoiltItem = marker;
      uncover(el);
      if (el.dataset.unspoiltRevealed === marker) continue; // user chose to show it
      const v = broadVerdict(t, settings.watchlist);
      if (v.spoiler) {
        cover(el, v, "Hidden by Bunker mode", false);
        stats.videos++;
      }
    }
  }

  // The video that's open (YouTube watch page, TikTok video page).
  function scanPlayer() {
    const about = first(rule.player.about);
    const aboutText = about ? itemText(about) : "";
    const verdict = aboutText ? broadVerdict(aboutText, settings.watchlist) : { spoiler: false };
    const newKey = verdict.spoiler ? markerOf(aboutText) : "";

    pageBlock = verdict.spoiler ? verdict : null;
    if (newKey !== pageBlockKey) {
      pageBlockKey = newKey;
      // Comments already on the page need checking again under the new rule.
      document.querySelectorAll("[data-unspoilt-text]").forEach((el) => {
        clearMarks(el);
        delete el.dataset.unspoiltText;
      });
    }

    const box = first(rule.player.box);
    if (!box || !aboutText) return;
    const marker = markerOf(aboutText);
    if (box.dataset.unspoiltItem === marker) return;
    box.dataset.unspoiltItem = marker;
    uncover(box);
    if (verdict.spoiler && box.dataset.unspoiltRevealed !== marker) {
      cover(box, verdict, "This video looks related to a film you haven't seen yet", true);
      stats.videos++;
    }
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
    const kv = keywordVerdict(text, settings.watchlist);
    if (kv.spoiler || settings.mode !== "ai" || (!settings.apiKey && !pageAboutFilm())) {
      verdicts.set(text, kv);
      return apply(el, kv);
    }

    if (settings.hideWhileChecking) el.classList.add("unspoilt-pending");
    const id = "c" + ++nextId;
    waiting.set(id, el);
    queue.push({ id, text });
    scheduleFlush();
  }

  function scanComments() {
    for (const el of outermost(rule.text)) {
      const text = textOf(el);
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
    allTilesDue = performance.now() - allTilesAt >= 1900;
    lastScanAt = Date.now();
    const on = settings.enabled && settings.watchlist.length && isUnlocked();
    setOff(!on);
    if (!on) return;
    if (settings.bunker) {
      scanPlayer();
      scanItems();
    }
    scanComments();
  }

  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, 250);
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
      if (settings.enabled && settings.watchlist.length && self.unspoiltAccess(settings, Date.now()).unlocked) scanComments();
    });
  }
  function onMutations() {
    scanCommentsBeforePaint();
    scheduleScan(); // videos, tiles and the player (Bunker mode)
  }

  let aboutKey = null, aboutValue = false;
  function pageAboutFilm() {
    const ctx = pageContext() || "";
    if (ctx !== aboutKey) {
      aboutKey = ctx;
      aboutValue = !!ctx && broadVerdict(ctx, settings.watchlist).spoiler;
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
