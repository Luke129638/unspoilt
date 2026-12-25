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
