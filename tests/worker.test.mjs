// Tests the payments worker against a pretend Stripe (no network, no keys).
import worker, { newCode, normaliseCode, MAX_DEVICES } from "../server/worker.js";
let failures = 0;
const check = (name, cond) => { console.log((cond ? "PASS " : "FAIL ") + name); if (!cond) failures++; };

const NOW = Math.floor(Date.now() / 1000);
const db = { customers: {}, sessions: {}, subs: [] };
function fakeStripe(url, init) {
  const u = new URL(url), p = u.pathname.replace("/v1/", ""), method = init.method;
  const body = init.body ? Object.fromEntries(new URLSearchParams(init.body)) : {};
  const ok = (d) => new Response(JSON.stringify(d), { status: 200 });
  if (p === "prices") return ok({ data: [{ id: u.searchParams.get("lookup_keys[]") === "unspoilt_monthly" ? "price_m" : "price_p" }] });
  if (p === "checkout/sessions" && method === "POST") return ok({ url: "https://checkout.stripe.com/c/pay/test#" + body["line_items[0][price]"] + "|" + body.mode });
  if (p.startsWith("checkout/sessions/")) return ok(db.sessions[p.split("/")[2]]);
  if (p === "customers/search") {
    if (db.searchLag) return ok({ data: [] }); // Stripe's search hasn't caught up yet
    const code = /'([A-Z0-9-]+)'$/.exec(u.searchParams.get("query"))[1];
    return ok({ data: Object.values(db.customers).filter((c) => c.metadata.unspoilt_code === code) });
  }
  if (p === "customers" && method === "GET") return ok({ data: Object.values(db.customers).reverse() });
  if (p.startsWith("customers/")) {
    const c = db.customers[p.split("/")[1]];
    if (method === "POST") for (const [k, v] of Object.entries(body)) c.metadata[/metadata\[(.+)\]/.exec(k)[1]] = v;
    return ok(c);
  }
  if (p === "billing_portal/sessions") return ok({ url: "https://billing.stripe.com/p/session/test_" + body.customer });
  if (p === "subscriptions") return ok({ data: db.subs.filter((s) => s.customer === u.searchParams.get("customer")) });
  return new Response(JSON.stringify({ error: { message: "unknown " + p } }), { status: 404 });
}
globalThis.fetch = async (url, init) => fakeStripe(url, init);
const env = { STRIPE_SECRET_KEY: "sk_test_x" };
const call = async (path) => worker.fetch(new Request("https://pay.example" + path), env);
const body = async (path) => (await call(path)).json();

// Codes
const c = newCode();
check("codes look like ABCD-EFGH-JKLM", /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(c));
check("codes typed sloppily still work", normaliseCode(" abcd efgh-jk lm ") === "ABCD-EFGH-JKLM");

// Checkout
let r = await call("/checkout?plan=monthly"), k;
check("monthly checkout redirects to Stripe as a subscription", r.status === 303 && r.headers.get("location").includes("price_m|subscription"));
r = await call("/checkout?plan=pass");
check("one-month checkout is a one-off payment", r.headers.get("location").includes("price_p|payment"));

// One-month pass
db.customers.cus_1 = { id: "cus_1", email: "a@example.com", metadata: {} };
db.sessions.cs_1 = { id: "cs_1", status: "complete", payment_status: "paid", mode: "payment", customer: "cus_1" };
let b = await body("/claim?session_id=cs_1");
check("paying gives a code", /^[A-Z2-9]{4}-/.test(b.code) && b.active && b.plan === "pass");
check("the pass lasts about a month", Math.abs(b.until - (NOW + 31 * 86400)) < 60);
const b2 = await body("/claim?session_id=cs_1");
check("reopening the thank-you page doesn't add more time or a new code", b2.code === b.code && b2.until === b.until);
db.sessions.cs_1b = { id: "cs_1b", status: "complete", payment_status: "paid", mode: "payment", customer: "cus_1" };
const b3 = await body("/claim?session_id=cs_1b");
check("buying again adds another month on top", Math.abs(b3.until - (b.until + 31 * 86400)) < 60);
db.sessions.cs_unpaid = { id: "cs_unpaid", status: "open", payment_status: "unpaid", mode: "payment", customer: null };
check("an unpaid session gives no code", (await call("/claim?session_id=cs_unpaid")).status === 409);
check("a made-up session id is refused", (await call("/claim?session_id=nope")).status === 400);

// Checking a code from devices
const code = b.code;
db.searchLag = true;
k = await body(`/check?code=${code}&device=fresh-aaaaaaaa`);
check("a code works straight after paying, before Stripe's search catches up", k.active === true);
r = await call(`/portal?code=${code}`);
check("the billing page opens straight after paying too", r.status === 303 && r.headers.get("location").includes("billing.stripe.com"));
db.searchLag = false;
k = await body(`/check?code=${code}&device=phone-aaaaaaaa`);
check("the code unlocks a device", k.active === true);
for (let i = 2; i <= MAX_DEVICES; i++) await body(`/check?code=${code}&device=device-${i}aaaaaaa`);
k = await body(`/check?code=${code}&device=phone-aaaaaaaa`);
check("a known device keeps working", k.active === true);
k = await body(`/check?code=${code}&device=device-extra000`);
check(`a ${MAX_DEVICES + 1}th device is refused`, k.active === false && k.reason === "devices");
k = await body(`/check?code=ZZZZ-ZZZZ-ZZZZ&device=phone-aaaaaaaa`);
check("a wrong code is refused", k.active === false && k.reason === "code");

// Monthly subscription
db.customers.cus_2 = { id: "cus_2", email: "b@example.com", metadata: {} };
db.sessions.cs_2 = { id: "cs_2", status: "complete", payment_status: "paid", mode: "subscription", customer: "cus_2" };
db.subs.push({ customer: "cus_2", status: "active", current_period_end: NOW + 30 * 86400, cancel_at_period_end: false });
b = await body("/claim?session_id=cs_2");
check("a subscription gives a code and stays active", b.active && b.plan === "monthly" && b.until === NOW + 30 * 86400);
db.subs[0].status = "canceled";
k = await body(`/check?code=${b.code}&device=phone-bbbbbbbb`);
check("a cancelled subscription stops working", k.active === false && k.reason === "expired");
db.subs[0].status = "past_due";
k = await body(`/check?code=${b.code}&device=phone-bbbbbbbb`);
check("a failed renewal gets 3 days' grace", k.active === true && k.until === NOW + 33 * 86400);

r = await call(`/portal?code=${b.code}`);
check("the billing page opens for a real code", r.status === 303 && r.headers.get("location").endsWith("test_cus_2"));
r = await call("/portal?code=nope");
check("a wrong code goes back to the manage page", r.headers.get("location").includes("manage.html?error=code"));
check("without a Stripe key it says payments aren't set up", (await worker.fetch(new Request("https://pay.example/check"), {})).status === 503);

process.exitCode = failures ? 1 : 0;
console.log(failures ? failures + " FAILED" : "All payment checks passed");
