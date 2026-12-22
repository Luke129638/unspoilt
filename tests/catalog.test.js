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

// Adding a film counts it: one blank-image request named after the catalog film, or "other".
(async () => {
  const calls = [];
  ctx.fetch = async (url, init) => {
    calls.push({ url: String(url), init: init || {} });
    if (String(url).endsWith("index.json")) return { ok: true, json: async () => ({ films: [{ id: "dune-part-three", title: "Dune: Part Three", aliases: ["Dune 3"] }] }) };
    if (String(url).includes("/films/dune-part-three.json")) return { ok: true, json: async () => ({ id: "dune-part-three", title: "Dune: Part Three", keywords: ["Stilgar"], franchise: [] }) };
    if (String(url).includes("/films/")) return { ok: false };
    return { ok: true };
  };
  const counts = () => calls.filter((c) => c.url.includes("/releases/latest/download/film-added-"));
  await ctx.unspoiltNewFilm("dune 3", []);
  let c = counts();
  check("adding a catalog film counts it once", c.length === 1 && /\/film-added-dune-part-three\.gif\?t=\d+$/.test(c[0].url));
  check("the count sends no cookies and reads nothing back", c[0] && c[0].init.mode === "no-cors" && c[0].init.credentials === "omit");
  check("the count doesn't carry what was typed", c[0] && !c[0].url.toLowerCase().includes("dune 3") && !c[0].url.includes("dune%203"));
  await ctx.unspoiltNewFilm("My Secret Home Video", []);
  c = counts();
  check("a film not in the catalog counts as other", c.length === 2 && /\/film-added-other\.gif\?t=\d+$/.test(c[1].url) && !/secret/i.test(c[1].url));
  calls.length = 0;
  await ctx.unspoiltRefreshCatalog([{ title: "Dune: Part Three", keywords: [], franchise: [], auto: { id: "dune-part-three", checked: 0 } }]);
  check("daily list refreshes aren't counted", counts().length === 0);
  ctx.fetch = () => { throw new Error("offline"); };
  let ok = true;
  try { const f = await ctx.unspoiltNewFilm("Dune 3", []); ok = f && f.title === "Dune 3"; } catch (_) { ok = false; }
  check("adding a film still works when counting fails", ok);
  delete ctx.fetch;
  process.exitCode = failures ? 1 : 0;
  console.log(failures ? failures + " FAILED" : "All catalog checks passed");
})();
