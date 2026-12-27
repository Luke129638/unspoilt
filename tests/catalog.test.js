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

// Adding a film that's already on the list updates it instead of adding a copy.
{
  const list = [{ title: "Avengers: Doomsday", keywords: ["Thor"], franchise: ["Marvel"] }];
  const again = ctx.unspoiltAddToWatchlist(list, { title: "avengers doomsday", keywords: ["Loki"], franchise: [], auto: { id: "avengers-doomsday", keywords: ["Stark"], franchise: [] } });
  check("same title isn't added twice", again.already && again.watchlist.length === 1);
  check("the existing title is kept", again.title === "Avengers: Doomsday" && again.watchlist[0].title === "Avengers: Doomsday");
  check("typed words are added to the existing film", again.watchlist[0].keywords.includes("Thor") && again.watchlist[0].keywords.includes("Loki"));
  check("catalog list is attached if it was missing", again.watchlist[0].auto && again.watchlist[0].auto.id === "avengers-doomsday");
  check("original list isn't changed", list[0].keywords.length === 1 && !list[0].auto);
  const byId = ctx.unspoiltAddToWatchlist([{ title: "Dune 3", keywords: [], franchise: [], auto: { id: "dune-part-three", keywords: [], franchise: [] } }],
    { title: "Dune: Part Three", keywords: [], franchise: [], auto: { id: "dune-part-three", keywords: [], franchise: [] } });
  check("same catalog film isn't added twice", byId.already && byId.watchlist.length === 1);
  const other = ctx.unspoiltAddToWatchlist(list, { title: "Avengers: Secret Wars", keywords: [], franchise: [] });
  check("a different film is still added", !other.already && other.watchlist.length === 2);
  check("adding to an empty list works", ctx.unspoiltAddToWatchlist(undefined, { title: "Dune", keywords: [], franchise: [] }).watchlist.length === 1);
}

process.exitCode = failures ? 1 : 0;
console.log(failures ? failures + " FAILED" : "All catalog checks passed");
