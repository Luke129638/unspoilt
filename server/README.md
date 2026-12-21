# Unspoilt payments server

`worker.js` is a Cloudflare Worker between the apps and Stripe. Stripe is its only database.
Tested in `tests/worker.test.mjs` against a pretend Stripe.

## Set up (test mode first)

1. **Stripe** (stripe.com, adult account holder). Stay in **Test mode** (toggle at the top).
   - Product catalogue › Add product "Unspoilt":
     - Price 1: £5.00, **One-off**. Under "Advanced", set **Lookup key** `unspoilt_pass`.
     - Price 2: £3.00, **Recurring, monthly**. Lookup key `unspoilt_monthly`.
   - Settings › Billing › Customer portal: click **Save** once (lets subscribers cancel).
   - Developers › API keys: you'll copy the **Secret key** (`sk_test_...`) in step 2. Never paste it anywhere else.
2. **Cloudflare** (cloudflare.com, free plan). Workers & Pages › Create › **Create Worker** › name it `unspoilt-pay` › Deploy.
   - Edit code: replace everything with the contents of `server/worker.js` › Deploy.
   - Settings › Variables and secrets › Add › type **Secret**, name `STRIPE_SECRET_KEY`, value = your `sk_test_...` key › Deploy.
   - Copy the worker's address, e.g. `https://unspoilt-pay.yourname.workers.dev`.
3. Put that address (one line, nothing else) in `docs/api.txt`. The website's plan buttons and every app's "I have a code" then work.
4. Test: on getunspoilt.com tap a plan, pay with card `4242 4242 4242 4242`, any future date, any CVC. You get an unlock code; enter it in the app.
5. Go live: switch Stripe to live mode, create the same two prices with the same lookup keys, save the customer portal again, and replace the worker's secret with the `sk_live_...` key.
