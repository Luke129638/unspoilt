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

function unspoiltFindTerm(text, terms) {
  const normText = unspoiltNorm(text);
  const hashtags = ((text || "").toLowerCase().match(/#[\p{L}\p{N}_]+/gu) || []).map((t) => t.slice(1));
  for (const term of terms) {
    const normTerm = unspoiltNorm(term);
    if (normTerm.trim().length < 3) continue;
    if (normText.includes(normTerm)) return term;
    // Hashtags run words together: #AvengersDoomsday, #marvelstudios
    const squashed = normTerm.replace(/ /g, "");
    if (squashed.length >= 4 && hashtags.some((h) => h.includes(squashed))) return term;
  }
  return null;
}

// Normal keyword check: film title plus its specific words.
self.unspoiltKeywordVerdict = function (text, watchlist) {
  for (const film of watchlist || []) {
    const hit = unspoiltFindTerm(text, [film.title, ...(film.keywords || [])]);
    if (hit) return { spoiler: true, film: film.title, reason: "mentions “" + hit + "”" };
  }
  return { spoiler: false };
};

// Bunker mode check: also includes the broad franchise words.
self.unspoiltBroadVerdict = function (text, watchlist) {
  for (const film of watchlist || []) {
    const hit = unspoiltFindTerm(text, [film.title, ...(film.keywords || []), ...(film.franchise || [])]);
    if (hit) return { spoiler: true, film: film.title, reason: "mentions “" + hit + "”" };
  }
  return { spoiler: false };
};
