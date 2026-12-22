// Unspoilt payments: a Cloudflare Worker between the apps and Stripe.
//
//   GET  /checkout?plan=pass|monthly   -> Stripe Checkout (GBP 5 for one month, or GBP 3 a month)
//   GET  /claim?session_id=cs_...      -> after paying: the person's unlock code
//   GET  /check?code=XXXX-XXXX-XXXX&device=<random id>
//                                      -> {active, plan, until} for an app to unlock
//   GET  /portal?code=XXXX-XXXX-XXXX   -> Stripe's billing page: cancel, change card, receipts
//
// Stripe is the only database: each paying customer gets an unlock code in their
// customer metadata (unspoilt_code), the one-month pass's end date (unspoilt_pass_until)
// and up to 3 device ids (unspoilt_devices). Subscriptions are read live from Stripe.
//
// Settings (Cloudflare > Workers > this worker > Settings > Variables and secrets):
//   STRIPE_SECRET_KEY  secret: sk_test_... while testing, sk_live_... when selling for real
// Prices are found in Stripe by lookup key, so no ids are copied anywhere:
//   unspoilt_pass     GBP 5.00, one-off
//   unspoilt_monthly  GBP 3.00, every month

export const SITE = "https://getunspoilt.com";
export const MAX_DEVICES = 3;
const PASS_DAYS = 31;
const DAY = 86400;
const CODE_RE = /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/;
const DEVICE_RE = /^[A-Za-z0-9_-]{8,64}$/;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store"
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...CORS } });
}

// ---------- Stripe ----------

function form(params, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

export async function stripe(env, method, path, params) {
  const url = new URL("https://api.stripe.com/v1/" + path);
  const init = { method, headers: { Authorization: "Bearer " + env.STRIPE_SECRET_KEY } };
  if (params && method === "GET") url.search = form(params).toString();
  else if (params) {
    init.body = form(params).toString();
    init.headers["Content-Type"] = "application/x-www-form-urlencoded";
  }
  const res = await fetch(url.toString(), init);
  const data = await res.json();
  if (!res.ok) throw new Error((data.error && data.error.message) || "Stripe error " + res.status);
  return data;
}

async function priceFor(env, plan) {
  const key = plan === "monthly" ? "unspoilt_monthly" : "unspoilt_pass";
  const list = await stripe(env, "GET", "prices", { "lookup_keys[]": key, active: "true", limit: 1 });
  if (!list.data || !list.data.length) throw new Error("No active Stripe price with lookup key " + key);
  return list.data[0].id;
}

// ---------- Unlock codes ----------

export function newCode(random = crypto.getRandomValues.bind(crypto)) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I
  const bytes = random(new Uint8Array(12));
  let s = "";
  for (let i = 0; i < 12; i++) {
    s += alphabet[bytes[i] % alphabet.length];
    if (i === 3 || i === 7) s += "-";
  }
  return s;
}

export function normaliseCode(raw) {
  const s = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return s.length === 12 ? `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}` : "";
}

async function customerByCode(env, code) {
  const r = await stripe(env, "GET", "customers/search", { query: `metadata['unspoilt_code']:'${code}'`, limit: 1 });
  if (r.data && r.data[0]) return r.data[0];
  // Stripe's search takes up to about a minute to see new customers, and people often
  // unlock straight after paying. So also look through the newest customers directly.
  const recent = await stripe(env, "GET", "customers", { limit: 100 });
  return (recent.data || []).find((c) => c.metadata && c.metadata.unspoilt_code === code);
}

/** What a customer has paid for right now: {active, plan, until} (until in seconds). */
export async function entitlement(env, customer, now) {
  let best = { active: false, plan: null, until: 0 };
  const passUntil = Number(customer.metadata && customer.metadata.unspoilt_pass_until) || 0;
  if (passUntil > now) best = { active: true, plan: "pass", until: passUntil };
  const subs = await stripe(env, "GET", "subscriptions", { customer: customer.id, status: "all", limit: 10 });
  for (const s of subs.data || []) {
    if (!["active", "trialing", "past_due"].includes(s.status)) continue;
    const end = s.current_period_end || (s.items && s.items.data && s.items.data[0] && s.items.data[0].current_period_end) || 0;
    // past_due: Stripe is retrying the card; keep it working for 3 more days.
    const until = s.status === "past_due" ? end + 3 * DAY : end;
    if (until > best.until) best = { active: true, plan: "monthly", until, cancelling: !!s.cancel_at_period_end };
  }
  return best;
}

// ---------- Routes ----------

async function checkout(env, url) {
  const plan = url.searchParams.get("plan") === "monthly" ? "monthly" : "pass";
  const price = await priceFor(env, plan);
  const params = {
    mode: plan === "monthly" ? "subscription" : "payment",
    "line_items[0][price]": price,
    "line_items[0][quantity]": 1,
    success_url: SITE + "/thanks.html?session_id={CHECKOUT_SESSION_ID}",
    cancel_url: SITE + "/#plans",
    allow_promotion_codes: "true",
    billing_address_collection: "auto",
    "custom_text[submit][message]": "Unspoilt starts working as soon as you pay, so you agree that the 14-day cancellation period ends once you've got your unlock code. Monthly plans can be cancelled any time.",
    "metadata[plan]": plan
  };
  if (plan === "pass") params.customer_creation = "always";
  const session = await stripe(env, "POST", "checkout/sessions", params);
  return Response.redirect(session.url, 303);
}

async function claim(env, url, now) {
  const id = url.searchParams.get("session_id") || "";
  if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return json({ error: "That link isn't from a Stripe payment." }, 400);
  const session = await stripe(env, "GET", "checkout/sessions/" + id, null);
  const paid = session.payment_status === "paid" || session.payment_status === "no_payment_required";
  if (session.status !== "complete" || !paid || !session.customer) {
    return json({ error: "This payment isn't complete yet. If you've just paid, refresh in a few seconds." }, 409);
  }
  const customer = await stripe(env, "GET", "customers/" + session.customer, null);
  const meta = customer.metadata || {};
  const update = {};
  let code = meta.unspoilt_code;
  if (!code) update["metadata[unspoilt_code]"] = code = newCode();
  // One-month pass: add 31 days, once per payment (claiming the same page twice doesn't add more).
  if (session.mode === "payment" && meta.unspoilt_last_session !== session.id) {
    const from = Math.max(now, Number(meta.unspoilt_pass_until) || 0);
    update["metadata[unspoilt_pass_until]"] = from + PASS_DAYS * DAY;
    update["metadata[unspoilt_last_session]"] = session.id;
  }
  let fresh = customer;
  if (Object.keys(update).length) fresh = await stripe(env, "POST", "customers/" + customer.id, update);
  const ent = await entitlement(env, fresh, now);
  return json({ code, ...ent, email: customer.email || null });
}

async function check(env, url, now) {
  const code = normaliseCode(url.searchParams.get("code"));
  const device = url.searchParams.get("device") || "";
  if (!CODE_RE.test(code)) return json({ active: false, reason: "code" });
  if (!DEVICE_RE.test(device)) return json({ active: false, reason: "device" }, 400);
  const customer = await customerByCode(env, code);
  if (!customer) return json({ active: false, reason: "code" });
  const devices = String((customer.metadata || {}).unspoilt_devices || "").split(",").filter(Boolean);
  if (!devices.includes(device)) {
    if (devices.length >= MAX_DEVICES) return json({ active: false, reason: "devices" });
    devices.push(device);
    await stripe(env, "POST", "customers/" + customer.id, { "metadata[unspoilt_devices]": devices.join(",") });
  }
  const ent = await entitlement(env, customer, now);
  return json({ ...ent, reason: ent.active ? null : "expired" });
}

async function portal(env, url) {
  const code = normaliseCode(url.searchParams.get("code"));
  const customer = CODE_RE.test(code) ? await customerByCode(env, code) : null;
  if (!customer) return Response.redirect(SITE + "/manage.html?error=code", 303);
  const session = await stripe(env, "POST", "billing_portal/sessions", { customer: customer.id, return_url: SITE + "/manage.html" });
  return Response.redirect(session.url, 303);
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (request.method !== "GET") return json({ error: "Not found" }, 404);
    const url = new URL(request.url);
    const now = Math.floor(Date.now() / 1000);
    try {
      if (!env.STRIPE_SECRET_KEY) return json({ error: "Payments aren't set up yet." }, 503);
      if (url.pathname === "/checkout") return await checkout(env, url);
      if (url.pathname === "/claim") return await claim(env, url, now);
      if (url.pathname === "/check") return await check(env, url, now);
      if (url.pathname === "/portal") return await portal(env, url);
      if (url.pathname === "/") return json({ ok: true, service: "Unspoilt payments" });
      return json({ error: "Not found" }, 404);
    } catch (e) {
      return json({ error: "Something went wrong talking to Stripe. Please try again.", detail: String(e.message || e).slice(0, 200) }, 502);
    }
  }
};
