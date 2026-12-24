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

// Short words in hashtags only count where a word starts, so #author isn't "Thor".
const avengers = [{ title: "Avengers: Doomsday", keywords: ["Thor", "Loki"], franchise: ["Doom", "Marvel"] }];
check("#author isn't Thor", ctx.unspoiltKeywordVerdict("new book out #author #AuthorTok #booktok", avengers).spoiler === false);
check("#AUTHOR isn't Thor", ctx.unspoiltKeywordVerdict("#AUTHOR life", avengers).spoiler === false);
check("#Thor still matches", ctx.unspoiltKeywordVerdict("#Thor", avengers).spoiler === true);
check("#TeamThor still matches", ctx.unspoiltKeywordVerdict("#TeamThor forever", avengers).spoiler === true);
check("#thorlove still matches", ctx.unspoiltKeywordVerdict("#thorlove", avengers).spoiler === true);
check("#team_loki still matches", ctx.unspoiltKeywordVerdict("#team_loki", avengers).spoiler === true);
check("Thor as a word still matches next to #author", ctx.unspoiltKeywordVerdict("Thor fans #author", avengers).spoiler === true);
check("long words still match mid-hashtag", ctx.unspoiltBroadVerdict("#lovemarvel", avengers).spoiler === true);

// A film with a catalog list hides comments that use those words, and the count includes them.
const film = { title: "Dune: Part Three", keywords: [], franchise: [], auto: { id: "x", keywords: ["Stilgar", "Fremen"], franchise: ["spice"] } };
check("catalog words block a comment", ctx.unspoiltKeywordVerdict("Stilgar was robbed", [film]).spoiler === true);
check("Bunker-only words don't block in normal mode", ctx.unspoiltKeywordVerdict("pass the spice rack", [film]).spoiler === false);
check("Bunker-only words do block in Bunker mode", ctx.unspoiltBroadVerdict("the spice must flow", [film]).spoiler === true);
check("word count includes the catalog", ctx.unspoiltWordCount(film).normal === 2);

process.exitCode = failures ? 1 : 0;
console.log(failures ? failures + " FAILED" : "All catalog checks passed");
