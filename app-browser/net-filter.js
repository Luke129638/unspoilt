// The strongest layer: YouTube and TikTok download comments and videos as data, then draw them.
// This checks that data first and swaps spoilers out, so the page never receives them.
// If a site changes its data format, nothing breaks: the on-page check (content.js) still runs.
(() => {
  const s = self.unspoiltAppSettings;
  const on = s && s.enabled && s.watchlist.length && self.unspoiltAccess(Object.assign({}, self.UNSPOILT_DEFAULTS, s), Date.now()).unlocked;
  const stats = self.__unspoiltNet = { on: !!on, responses: 0, comments: 0, videos: 0, hiddenComments: 0, hiddenVideos: 0, hiddenCaptions: 0, errors: 0 };
  if (!on) return;

  const HIDDEN = "Spoiler hidden by Unspoilt";
  const WANTED = /\/youtubei\/v1\/(next|browse|search|reel)|tiktok\.com\/(api|node|aweme)\/|^\/(api|node|aweme)\//;
  const wanted = (url) => WANTED.test(String(url || ""));
  const hit = (text) => !!text && (s.bunker ? self.unspoiltBroadVerdict : self.unspoiltKeywordVerdict)(text, s.watchlist).spoiler;

  function tiktokItemText(o) {
    const parts = [o.desc];
    (Array.isArray(o.contents) ? o.contents : []).forEach((c) => parts.push(c && c.desc));
    (Array.isArray(o.challenges) ? o.challenges : []).forEach((c) => c && c.title && parts.push("#" + c.title));
    (Array.isArray(o.textExtra) ? o.textExtra : []).forEach((c) => c && c.hashtagName && parts.push("#" + c.hashtagName));
    return parts.filter((x) => typeof x === "string").join(" ");
  }
  const isTiktokItem = (o) => typeof o.desc === "string" && o.id && (o.video || o.author || o.imagePost);

  // Checks one object. Returns true if its parent list should drop it (Bunker mode videos).
  function check(o) {
    if (typeof o.text === "string" && o.cid) { // TikTok comment or reply
      stats.comments++;
      if (hit(o.text)) {
        o.text = HIDDEN;
        if (o.text_extra) o.text_extra = [];
        if (o.share_info) o.share_info = {};
        if (o.image_list) o.image_list = null;
        stats.hiddenComments++;
      }
    } else if (isTiktokItem(o)) {
      stats.videos++;
      if (hit(tiktokItemText(o))) {
        if (s.bunker) { stats.hiddenVideos++; return true; }
        o.desc = HIDDEN;
        if (o.contents) o.contents = [];
        if (o.textExtra) o.textExtra = [];
        if (o.challenges) o.challenges = [];
        stats.hiddenCaptions++;
      }
    }
    const p = o.commentEntityPayload && o.commentEntityPayload.properties; // YouTube comment
    if (p && p.content && typeof p.content.content === "string") {
      stats.comments++;
      if (hit(p.content.content)) { p.content = { content: HIDDEN }; stats.hiddenComments++; }
    }
    const r = o.commentRenderer; // YouTube comment, older format
    if (r && r.contentText && Array.isArray(r.contentText.runs)) {
      stats.comments++;
      if (hit(r.contentText.runs.map((x) => x.text || "").join(""))) { r.contentText = { runs: [{ text: HIDDEN }] }; stats.hiddenComments++; }
    }
    return false;
  }

  function filter(root) {
    const stack = [root];
    while (stack.length) {
      const o = stack.pop();
      if (Array.isArray(o)) {
        for (let i = o.length - 1; i >= 0; i--) {
          const v = o[i];
          if (!v || typeof v !== "object") continue;
          // Search results wrap the video as {item: {...}}.
          const inner = !Array.isArray(v) && v.item && typeof v.item === "object" && isTiktokItem(v.item) ? v.item : v;
          if (!Array.isArray(inner) && check(inner)) { o.splice(i, 1); continue; }
          stack.push(inner);
        }
      } else {
        for (const k in o) {
          const v = o[k];
          if (!v || typeof v !== "object") continue;
          if (!Array.isArray(v)) check(v);
          stack.push(v);
        }
      }
    }
    return root;
  }
  const hiddenSoFar = () => stats.hiddenComments + stats.hiddenVideos + stats.hiddenCaptions;

  function filterText(text) {
    if (!text || (text[0] !== "{" && text[0] !== "[")) return text;
    try {
      const before = hiddenSoFar();
      const data = JSON.parse(text);
      if (!Array.isArray(data)) check(data);
      filter(data);
      stats.responses++;
      return hiddenSoFar() === before ? text : JSON.stringify(data);
    } catch (_) { stats.errors++; return text; }
  }
  self.__unspoiltFilterText = filterText; // for the tests

  const realFetch = window.fetch;
  if (realFetch) window.fetch = function (input) {
    const p = realFetch.apply(this, arguments);
    if (!wanted(input && input.url ? input.url : input)) return p;
    return p.then(async (r) => {
      try {
        if (!r.ok || r.type === "opaque") return r;
        const text = await r.clone().text();
        const out = filterText(text);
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
          if (this.readyState !== 4 || !raw || !wanted(urls.get(this))) return raw;
          if (cache.has(this)) return cache.get(this);
          let out = raw;
          if (typeof raw === "string") out = filterText(raw);
          else if (this.responseType === "json") { try { if (!Array.isArray(raw)) check(raw); out = filter(raw); stats.responses++; } catch (_) { stats.errors++; } }
          cache.set(this, out);
          return out;
        }
      }));
    }
  }
})();
