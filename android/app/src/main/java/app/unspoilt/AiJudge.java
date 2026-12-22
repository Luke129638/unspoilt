package app.unspoilt;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Unspoilt's AI check (POST /judge on the payments server): understands spoilers that never
 * name anything, like "the hammer guy...". Only used for comments under videos about the
 * person's films. Mirrors unspoiltServerClassify in the extension's defaults.js.
 */
public final class AiJudge {

    public static final int MAX_ITEMS = 40;
    private static String apiBase;

    private AiJudge() { }

    /** The request body: the films (with up to 60 names each), the video's caption and the comments. */
    public static String buildRequest(List<SpoilerMatcher.Film> films, String context, List<String> texts, String device, boolean strict) {
        StringBuilder sb = new StringBuilder("{\"films\":[");
        int n = 0;
        for (SpoilerMatcher.Film f : films) {
            if (n == 10) break;
            if (n++ > 0) sb.append(',');
            sb.append("{\"title\":").append(q(f.title)).append(",\"names\":[");
            Set<String> names = new LinkedHashSet<>(f.keywords);
            names.addAll(f.autoKeywords);
            int k = 0;
            for (String name : names) {
                if (k == 60) break;
                if (k++ > 0) sb.append(',');
                sb.append(q(name));
            }
            sb.append("]}");
        }
        sb.append("],\"strict\":").append(strict).append(",\"context\":").append(q(context == null ? "" : cut(context, 300)));
        sb.append(",\"device\":").append(q(device)).append(",\"items\":[");
        for (int i = 0; i < texts.size() && i < MAX_ITEMS; i++) {
            if (i > 0) sb.append(',');
            sb.append("{\"id\":\"c").append(i).append("\",\"text\":").append(q(cut(texts.get(i), 400))).append('}');
        }
        return sb.append("]}").toString();
    }

    /** The comment numbers the AI called spoilers, from {"spoilers":["c0","c3"]}. Null if the reply isn't usable. */
    public static Set<Integer> parse(String json) {
        if (json == null) return null;
        Matcher list = Pattern.compile("\"spoilers\"\\s*:\\s*\\[([^\\]]*)\\]").matcher(json);
        if (!list.find()) return null;
        Set<Integer> out = new LinkedHashSet<>();
        Matcher id = Pattern.compile("\"c(\\d{1,3})\"").matcher(list.group(1));
        while (id.find()) out.add(Integer.parseInt(id.group(1)));
        return out;
    }

    static String q(String s) {
        StringBuilder sb = new StringBuilder("\"");
        for (char c : s.toCharArray()) {
            switch (c) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default:
                    if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
                    else sb.append(c);
            }
        }
        return sb.append('"').toString();
    }

    private static String cut(String s, int n) {
        return s.length() <= n ? s : s.substring(0, n);
    }

    /** Asks the server. Returns which of `texts` are spoilers (by index). Call off the main thread. */
    public static Set<Integer> judge(List<SpoilerMatcher.Film> films, String context, List<String> texts, String device, boolean strict) throws IOException {
        if (apiBase == null) {
            String base = get("https://getunspoilt.com/api.txt").trim().replaceAll("/$", "");
            if (!base.matches("https://[A-Za-z0-9.-]+")) throw new IOException("not set up");
            apiBase = base;
        }
        HttpURLConnection c = (HttpURLConnection) new URL(apiBase + "/judge").openConnection();
        c.setConnectTimeout(5000);
        c.setReadTimeout(8000);
        c.setDoOutput(true);
        c.setRequestMethod("POST");
        c.setRequestProperty("Content-Type", "application/json");
        try {
            byte[] body = buildRequest(films, context, texts, device, strict).getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = c.getOutputStream()) {
                out.write(body);
            }
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            Set<Integer> r = parse(read(c.getInputStream()));
            if (r == null) throw new IOException("unclear reply");
            return r;
        } finally {
            c.disconnect();
        }
    }

    private static String get(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(5000);
        c.setReadTimeout(5000);
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            return read(c.getInputStream());
        } finally {
            c.disconnect();
        }
    }

    private static String read(InputStream in) throws IOException {
        try (InputStream i = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n, total = 0;
            while ((n = i.read(buf)) > 0) {
                total += n;
                if (total > 100_000) throw new IOException("too large");
                out.write(buf, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    /** Convenience for tests and callers. */
    static List<String> list(String... s) {
        List<String> l = new ArrayList<>();
        for (String x : s) l.add(x);
        return l;
    }
}
