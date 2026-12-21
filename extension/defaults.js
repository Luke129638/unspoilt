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

// Lower-case, and turn punctuation into spaces, so "Avengers: Doomsday",
// "avengers doomsday" and "Spider-Man"/"spider man" all match each other.
const unspoiltNorm = (s) => " " + (s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";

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
  let hashtags = null;
  for (const term of terms) {
    const p = unspoiltPrepared(term);
    if (!p.ok) continue;
    if (normText.includes(p.n)) return term;
    // Hashtags run words together: #AvengersDoomsday, #marvelstudios
    if (p.squashed.length >= 4 && text && text.indexOf("#") >= 0) {
      if (!hashtags) hashtags = (text.toLowerCase().match(/#[\p{L}\p{N}_]+/gu) || []).map((t) => t.slice(1));
      if (hashtags.some((h) => h.includes(p.squashed))) return term;
    }
  }
  return null;
}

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

// Bunker mode check: also includes the broad franchise words.
self.unspoiltBroadVerdict = function (text, watchlist) {
  for (const film of watchlist || []) {
    const hit = unspoiltFindTerm(text, self.unspoiltFilmTerms(film, true));
    if (hit) return { spoiler: true, film: film.title, reason: "mentions “" + hit + "”" };
  }
  return { spoiler: false };
};
