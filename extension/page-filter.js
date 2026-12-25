// Built by tools/build_app_page.js. Don't edit: change extension/defaults.js or app-browser/ instead.
(function(){
if (window.top !== window && !/^\/live_chat/.test(location.pathname)) return; // only the page, and YouTube's live chat
var self = { fetch: function () { return window.fetch.apply(window, arguments); } };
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
self.unspoiltNetSettings = new Promise(function (resolve) {
  setTimeout(function () { resolve(null); }, 3000); // never hold a page up for long
  document.addEventListener("unspoilt-settings", function (e) {
    var now = Date.now(), g;
    try { g = JSON.parse(e.detail); } catch (_) { return; }
    g.license = g.unlocked ? { code: "ext", active: true, plan: "monthly", until: now + 30 * 864e5, checkedAt: now } : null;
    if (self.unspoiltNetUpdate) self.unspoiltNetUpdate(g);
    resolve(g);
  });
});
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
document.dispatchEvent(new CustomEvent("unspoilt-ready"));
})();
