// Free trial / beta / paid rules. android/.../AccessTest.java checks the same cases.
const fs = require("fs"), vm = require("vm"), path = require("path");
let failures = 0;
const check = (name, cond) => { console.log((cond ? "PASS " : "FAIL ") + name); if (!cond) failures++; };
const ctx = { console, Map, Set, JSON, Date, Math, Promise, Array, String, Uint8Array, crypto: require("crypto").webcrypto };
ctx.self = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "extension", "defaults.js"), "utf8"), ctx);

check("beta date is 1 February 2027", ctx.UNSPOILT_BETA_UNTIL === Date.UTC(2027, 1, 1));
for (const c of JSON.parse(fs.readFileSync(path.join(__dirname, "access-cases.json"), "utf8"))) {
  const a = ctx.unspoiltAccess(c.state, c.now);
  check(c.name, a.kind === c.kind && a.daysLeft === c.daysLeft && a.unlocked === !["paused", "new"].includes(c.kind));
}
const now = Date.UTC(2026, 11, 22);
let p = ctx.unspoiltStartTrial({}, true, now);
check("an update from before payments makes a beta user", p.betaUser === true && p.trialStart === now && /^[0-9a-f]{24}$/.test(p.deviceId));
p = ctx.unspoiltStartTrial({}, false, now);
check("a new install gets neither beta nor a free week", !p.betaUser && !p.trialStart && !!p.deviceId);
p = ctx.unspoiltStartTrial({ deviceId: "x", license: { active: true } }, true, now);
check("a paying customer who updates isn't turned into a beta user", Object.keys(p).length === 0);
check("trial text gives the first charge date", ctx.unspoiltAccessText({ kind: "paid", plan: "trial", until: Date.UTC(2026, 11, 30, 12) }) === "Free trial · £3 a month from 30 December");
p = ctx.unspoiltStartTrial({ trialStart: now - 1, deviceId: "x" }, true, now);
check("an existing trial is never restarted", Object.keys(p).length === 0);
p = ctx.unspoiltStartTrial({}, true, Date.UTC(2027, 1, 2));
check("no beta for updates after 31 January", !p.betaUser);
const betaState = { trialStart: Date.UTC(2026, 10, 1), betaUser: true };
check("after the beta, beta testers are told the beta ended",
  ctx.unspoiltAccessText(ctx.unspoiltAccess(betaState, Date.UTC(2027, 1, 2))) === "Paused · the free beta has ended");
check("people whose free week ran out still see the free-week message",
  ctx.unspoiltAccessText(ctx.unspoiltAccess({ trialStart: Date.UTC(2026, 10, 1) }, Date.UTC(2027, 1, 2))) === "Paused · your free week is over");
check("status text for the trial", ctx.unspoiltAccessText({ kind: "trial", daysLeft: 1 }) === "Free trial · 1 day left");
(async () => {
  const calls = [];
  ctx.fetch = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("/api.txt")) return { ok: true, text: async () => "https://pay.example\n" };
    return { ok: true, json: async () => ({ spoilers: ["c2"] }) };
  };
  const s = { deviceId: "dev-aaaaaaaa", strictness: "balanced", watchlist: [{ title: "Avengers: Doomsday", keywords: ["Thor"], auto: { keywords: ["Doctor Doom"] } }] };
  const r = await ctx.unspoiltServerClassify(s, "Avengers Doomsday reaction", [{ id: "c1", text: "loved it" }, { id: "c2", text: "the hammer guy..." }]);
  const sent = JSON.parse(calls[1].init.body);
  check("server AI check goes to the payments server's /judge", calls[1].url === "https://pay.example/judge");
  check("it sends the film with its names and the device id", sent.films[0].title === "Avengers: Doomsday" && sent.films[0].names.includes("Doctor Doom") && sent.device === "dev-aaaaaaaa");
  check("the AI's verdicts come back per comment", r.results.c2.spoiler === true && r.results.c2.film === "Avengers: Doomsday" && r.results.c1.spoiler === false);
  process.exitCode = failures ? 1 : 0;
  console.log(failures ? failures + " FAILED" : "All access checks passed");
})();
