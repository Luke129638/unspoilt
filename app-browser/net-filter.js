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
