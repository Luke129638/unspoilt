// Checks the film catalog (docs/films) and the "dune 3" -> "Dune: Part Three" matching.
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const ROOT = path.join(__dirname, "..");
let failures = 0;
const check = (name, cond) => { console.log((cond ? "PASS " : "FAIL ") + name); if (!cond) failures++; };

const ctx = { console, Map, Set, JSON, Date, Promise, Array, String };
ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, "extension", "defaults.js"), "utf8"), ctx);

const index = JSON.parse(fs.readFileSync(path.join(ROOT, "docs", "films", "index.json"), "utf8"));
const films = index.films;
const resolve = (q) => { const f = ctx.unspoiltResolveFilm(q, films); return f ? f.id : null; };

// Checking a comment must stay quick with full film lists, or fast scrolling stutters.
{
  const list = films.map((entry) => {
    const f = JSON.parse(fs.readFileSync(path.join(ROOT, "docs", "films", entry.id + ".json"), "utf8"));
    return { title: f.title, keywords: [], franchise: [], auto: { id: f.id, keywords: f.keywords, franchise: f.franchise } };
  });
  ctx.unspoiltBroadVerdict("warm up", list);
  const ordinary = vm.runInContext(`(list) => {
    const proto = "".constructor.prototype, real = proto.includes;
    let n = 0;
    proto.includes = function (...a) { n++; return real.apply(this, a); };
    try { self.unspoiltBroadVerdict("lovely garden, what paint did you use on the shed? #gardening", list); } finally { proto.includes = real; }
    return n;
  }`, ctx)(list);
  check("an ordinary comment isn't compared with every word on the lists", ordinary < 60);

  // Same answers, same reasons, as trying every word one by one.
  const slow = (text, broad) => {
    for (const film of list) {
      const hit = ctx.unspoiltFindTerm(text, ctx.unspoiltFilmTerms(film, broad));
      if (hit) return film.title + "|mentions “" + hit + "”";
    }
    return "";
  };
  const quick = (v) => (v.spoiler ? v.film + "|" + v.reason : "");
  let different = 0, hits = 0, total = 0;
  for (const film of list) for (const term of ctx.unspoiltFilmTerms(film, true).filter((_, i) => i % 3 === 0)) {
    const run = term.replace(/[^\p{L}\p{N}]+/gu, "");
    for (const text of [term, "so " + term.toUpperCase() + "!!", "x" + term, term + "x", term.split(" ")[0], term.replace(/ /g, "-"),
      run, "#" + run, "wow #my" + run + "fan #ok", "# " + term, "#" + run.slice(0, -1), "#x_" + term.replace(/ /g, "_"), "a\n" + term + "\u{1F600}b"]) {
      for (const broad of [false, true]) {
        const want = slow(text, broad);
        total++;
        if (want) hits++;
        if (quick(broad ? ctx.unspoiltBroadVerdict(text, list) : ctx.unspoiltKeywordVerdict(text, list)) !== want) different++;
      }
    }
  }
  check("the quick check gives the same answers as trying every word (" + total + " texts, " + hits + " hits)", different === 0 && hits > 1000 && hits < total);
}

// Shared cases: android/app/src/test/.../FilmCatalogTest.java checks the same list.
const cases = JSON.parse(fs.readFileSync(path.join(__dirname, "catalog-cases.json"), "utf8"));
for (const [q, want] of cases) check(`"${q}" finds ${want}`, resolve(q) === want);

check("catalog has films", films.length >= 5);
for (const entry of films) {
  const f = JSON.parse(fs.readFileSync(path.join(ROOT, "docs", "films", entry.id + ".json"), "utf8"));
  check(entry.id + " has words", f.keywords.length >= 50 && Array.isArray(f.franchise));
  const everyday = ["the", "and", "you", "paul", "vision", "rocket", "storm", "spice"];
  check(entry.id + " keeps everyday words out of normal mode", !f.keywords.some((w) => everyday.includes(w.toLowerCase())));
}

// A film with a catalog list hides comments that use those words, and the count includes them.
const film = { title: "Dune: Part Three", keywords: [], franchise: [], auto: { id: "x", keywords: ["Stilgar", "Fremen"], franchise: ["spice"] } };
check("catalog words block a comment", ctx.unspoiltKeywordVerdict("Stilgar was robbed", [film]).spoiler === true);
check("Bunker-only words don't block in normal mode", ctx.unspoiltKeywordVerdict("pass the spice rack", [film]).spoiler === false);
check("Bunker-only words do block in Bunker mode", ctx.unspoiltBroadVerdict("the spice must flow", [film]).spoiler === true);
check("word count includes the catalog", ctx.unspoiltWordCount(film).normal === 2);

process.exitCode = failures ? 1 : 0;
console.log(failures ? failures + " FAILED" : "All catalog checks passed");
