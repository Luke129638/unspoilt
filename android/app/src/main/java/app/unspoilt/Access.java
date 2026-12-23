package app.unspoilt;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Free trial, beta and paid plans. Mirrors unspoiltAccess in the extension's defaults.js;
 * both are tested against tests/access-cases.json.
 */
public final class Access {

    public static final long DAY = 86_400_000L;
    public static final int TRIAL_DAYS = 7;
    /** Beta users (installed before payments) are free until the end of 31 January 2027. */
    public static final long BETA_UNTIL = 1_801_440_000_000L; // 2027-02-01T00:00:00Z
    /** Installs before this moment count as the beta. */
    public static final long PAYMENTS_START = 1_797_897_600_000L; // 2026-12-22T00:00:00Z
    public static final String PLANS_URL = "https://getunspoilt.com/#plans";

    public static final class License {
        public final String code;
        public final boolean active;
        public final String plan;
        public final long until;
        public final long checkedAt;

        public License(String code, boolean active, String plan, long until, long checkedAt) {
            this.code = code;
            this.active = active;
            this.plan = plan;
            this.until = until;
            this.checkedAt = checkedAt;
        }
    }

    public static final class State {
        public long trialStart; // 0 = not recorded yet
        public boolean betaUser;
        public License license;
    }

    public static final class Result {
        public final boolean unlocked;
        public final String kind; // paid, beta, trial, paused
        public final String plan;
        public final long until;
        public final int daysLeft;

        Result(boolean unlocked, String kind, String plan, long until, int daysLeft) {
            this.unlocked = unlocked;
            this.kind = kind;
            this.plan = plan;
            this.until = until;
            this.daysLeft = daysLeft;
        }
    }

    private Access() { }

    private static int days(long ms) {
        return (int) Math.max(0, (long) Math.ceil(ms / (double) DAY));
    }

    public static Result access(State s, long now) {
        License lic = s.license;
        if (lic != null && lic.active && now < lic.until + 3 * DAY && now - lic.checkedAt < 14 * DAY) {
            return new Result(true, "paid", lic.plan, lic.until, days(lic.until - now));
        }
        if (s.betaUser && now < BETA_UNTIL) return new Result(true, "beta", null, BETA_UNTIL, days(BETA_UNTIL - now));
        long start = s.trialStart > 0 ? s.trialStart : now;
        long end = start + TRIAL_DAYS * DAY;
        if (now < end) return new Result(true, "trial", null, end, days(end - now));
        return new Result(false, "paused", null, end, 0);
    }

    public static String text(Result a) {
        SimpleDateFormat f = new SimpleDateFormat("d MMMM", Locale.UK);
        f.setTimeZone(TimeZone.getTimeZone("Europe/London"));
        switch (a.kind) {
            case "paid":
                return "monthly".equals(a.plan) ? "Unspoilt monthly \u00B7 renews " + f.format(new Date(a.until))
                        : "Unspoilt one-month pass \u00B7 until " + f.format(new Date(a.until));
            case "beta":
                return "Beta tester \u00B7 free until 31 January";
            case "trial":
                return "Free trial \u00B7 " + a.daysLeft + (a.daysLeft == 1 ? " day" : " days") + " left";
            default:
                return "Paused \u00B7 your free week is over";
        }
    }

    public static String randomId() {
        byte[] b = new byte[12];
        new SecureRandom().nextBytes(b);
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format(Locale.ROOT, "%02x", x));
        return sb.toString();
    }

    // ---------- Talking to the payments server (call off the main thread) ----------

    /** Checks an unlock code. Throws with a message for the person if it can't unlock. */
    public static License checkCode(String rawCode, String deviceId) throws IOException {
        String base;
        try {
            base = get("https://getunspoilt.com/api.txt").trim().replaceAll("/$", "");
        } catch (IOException e) {
            throw new IOException(CODE_OFFLINE);
        }
        if (!base.matches("https://[A-Za-z0-9.-]+(/[A-Za-z0-9._-]*)?")) throw new IOException("Payments aren't set up yet.");
        String code = rawCode.trim().toUpperCase(Locale.ROOT);
        String body;
        try {
            body = get(base + "/check?code=" + URLEncoder.encode(code, "UTF-8") + "&device=" + URLEncoder.encode(deviceId, "UTF-8"));
        } catch (IOException e) {
            throw new IOException(CODE_OFFLINE);
        }
        return readReply(code, body, System.currentTimeMillis());
    }

    // Plain messages instead of "Unable to resolve host..." or "HTTP 502". Same wording as defaults.js.
    static final String CODE_OFFLINE = "Couldn't reach Unspoilt to check the code. Check you're online and try again.";
    static final String CODE_BUSY = "Unspoilt couldn't check the code just now. Try again in a minute.";

    /** Turns the server's reply into a licence, or throws with a message for the person. */
    static License readReply(String code, String body, long now) throws IOException {
        String reason = field(body, "reason");
        if ("code".equals(reason)) throw new IOException("That code wasn't recognised. Check it and try again.");
        if ("devices".equals(reason)) throw new IOException("That code is already used on 3 devices.");
        String error = field(body, "error");
        if (error != null) throw new IOException(error);
        if (!body.contains("\"active\"")) throw new IOException(CODE_BUSY); // an error page, not a reply
        boolean active = body.contains("\"active\":true");
        String until = field(body, "until");
        long untilMs = 0;
        try { untilMs = until == null ? 0 : Long.parseLong(until) * 1000L; } catch (NumberFormatException ignored) { }
        return new License(code, active, field(body, "plan"), untilMs, now);
    }

    /** A string or number field from a small flat JSON reply (null if missing or null). */
    static String field(String json, String name) {
        Matcher m = Pattern.compile("\"" + Pattern.quote(name) + "\"\\s*:\\s*(\"((?:[^\"\\\\]|\\\\.)*)\"|-?\\d+)").matcher(json);
        if (!m.find()) return null;
        return m.group(2) != null ? m.group(2) : m.group(1);
    }

    private static String get(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(8000);
        c.setReadTimeout(8000);
        c.setUseCaches(false);
        try {
            InputStream in = c.getResponseCode() < 400 ? c.getInputStream() : c.getErrorStream();
            if (in == null) throw new IOException("HTTP " + c.getResponseCode());
            try (InputStream i = in) {
                byte[] buf = new byte[65536];
                int n, total = 0;
                StringBuilder sb = new StringBuilder();
                java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                while ((n = i.read(buf)) > 0) {
                    total += n;
                    if (total > 200_000) throw new IOException("too large");
                    out.write(buf, 0, n);
                }
                return new String(out.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            c.disconnect();
        }
    }
}
