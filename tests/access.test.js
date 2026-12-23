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
  check(c.name, a.kind === c.kind && a.daysLeft === c.daysLeft && a.unlocked === (c.kind !== "paused"));
}
const now = Date.UTC(2026, 11, 22);
let p = ctx.unspoiltStartTrial({}, true, now);
check("an update from before payments makes a beta user", p.betaUser === true && p.trialStart === now && /^[0-9a-f]{24}$/.test(p.deviceId));
p = ctx.unspoiltStartTrial({}, false, now);
check("a new install starts the trial, not beta", !p.betaUser && p.trialStart === now);
p = ctx.unspoiltStartTrial({ trialStart: now - 1, deviceId: "x" }, true, now);
check("an existing trial is never restarted", Object.keys(p).length === 0);
p = ctx.unspoiltStartTrial({}, true, Date.UTC(2027, 1, 2));
check("no beta for updates after 31 January", !p.betaUser);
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

  // Unlock codes: plain messages when the network or server fails.
  const tryCode = async (fetchImpl) => {
    ctx.fetch = fetchImpl;
    try { return await ctx.unspoiltCheckCode("ABCD-EFGH-JKLM", "dev-aaaaaaaa"); } catch (e) { return e.message; }
  };
  const api = (reply) => async (url) => url.endsWith("/api.txt") ? { ok: true, text: async () => "https://pay.example" } : reply();
  check("offline: a plain message, not 'Failed to fetch'", await tryCode(api(() => { throw new TypeError("Failed to fetch"); })) === ctx.UNSPOILT_CODE_OFFLINE);
  check("an error page instead of a reply: try again later", await tryCode(api(() => ({ ok: false, json: async () => { throw new SyntaxError("Unexpected token '<'"); } }))) === ctx.UNSPOILT_CODE_BUSY);
  check("a reply without 'active' is not read as an ended plan", await tryCode(api(() => ({ ok: false, json: async () => ({}) }))) === ctx.UNSPOILT_CODE_BUSY);
  check("the server's own error message still reaches the person", await tryCode(api(() => ({ ok: false, json: async () => ({ error: "Something went wrong talking to Stripe." }) }))) === "Something went wrong talking to Stripe.");
  check("an unknown code is still explained", await tryCode(api(() => ({ ok: true, json: async () => ({ active: false, reason: "code" }) }))) === "That code wasn't recognised. Check it and try again.");
  const good = await tryCode(api(() => ({ ok: true, json: async () => ({ active: true, plan: "monthly", until: 1800000000 }) })));
  check("a working code still unlocks", good.active === true && good.plan === "monthly" && good.until === 1800000000000);

  process.exitCode = failures ? 1 : 0;
  console.log(failures ? failures + " FAILED" : "All access checks passed");
})();
