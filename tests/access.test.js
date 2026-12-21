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
process.exitCode = failures ? 1 : 0;
console.log(failures ? failures + " FAILED" : "All access checks passed");
