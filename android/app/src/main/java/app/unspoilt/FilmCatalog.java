package app.unspoilt;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Unspoilt's film catalog at https://getunspoilt.com/films/: typing "dune 3" finds
 * "Dune: Part Three" and its list of words. Plain Java so it can be unit tested.
 * The matching mirrors unspoiltResolveFilm in the extension's defaults.js.
 */
public final class FilmCatalog {

    public static final String BASE_URL = "https://getunspoilt.com/films/";

    public static final class Entry {
        public final String id;
        public final String title;
        public final int year;
        public final List<String> aliases;

        Entry(String id, String title, int year, List<String> aliases) {
            this.id = id;
            this.title = title;
            this.year = year;
            this.aliases = aliases;
        }
    }

    public static final class Words {
        public final String id;
        public final String title;
        public final List<String> keywords;
        public final List<String> franchise;

        Words(String id, String title, List<String> keywords, List<String> franchise) {
            this.id = id;
            this.title = title;
            this.keywords = keywords;
            this.franchise = franchise;
        }
    }

    private FilmCatalog() { }

    // ---------- Reading the files ----------

    /** index.txt: one film per line, id TAB title TAB year TAB alias|alias */
    public static List<Entry> parseIndex(String text) {
        List<Entry> out = new ArrayList<>();
        if (text == null) return out;
        for (String line : text.split("\n")) {
            String[] p = line.split("\t", -1);
            if (p.length < 2 || !p[0].matches("[a-z0-9-]+") || p[1].trim().isEmpty()) continue;
            int year = 0;
            try { year = p.length > 2 && !p[2].isEmpty() ? Integer.parseInt(p[2].trim()) : 0; } catch (NumberFormatException ignored) { }
            List<String> aliases = p.length > 3 ? splitBars(p[3]) : new ArrayList<>();
            out.add(new Entry(p[0], p[1].trim(), year, aliases));
        }
        return out;
    }

    /** <id>.txt: line 1 id TAB title TAB updated, line 2 keywords, line 3 Bunker-only words. */
    public static Words parseFilm(String text) {
        if (text == null) return null;
        String[] lines = text.split("\n", -1);
        if (lines.length < 2) return null;
        String[] head = lines[0].split("\t", -1);
        if (head.length < 2 || !head[0].matches("[a-z0-9-]+")) return null;
        List<String> kw = cap(splitBars(lines[1]));
        List<String> fr = lines.length > 2 ? cap(splitBars(lines[2])) : new ArrayList<>();
        return new Words(head[0], head[1].trim(), kw, fr);
    }

    private static List<String> splitBars(String s) {
        List<String> out = new ArrayList<>();
        for (String w : s.split("\\|")) if (!w.trim().isEmpty()) out.add(w.trim());
        return out;
    }

    private static List<String> cap(List<String> l) {
        return l.size() > 2000 ? new ArrayList<>(l.subList(0, 2000)) : l;
    }

    // ---------- Matching what the person typed ----------

    private static final Map<String, String> NUMBERS = new HashMap<>();
    static {
        String[][] pairs = {{"one", "1"}, {"two", "2"}, {"three", "3"}, {"four", "4"}, {"five", "5"}, {"six", "6"},
                {"seven", "7"}, {"eight", "8"}, {"nine", "9"}, {"ten", "10"}, {"ii", "2"}, {"iii", "3"}, {"iv", "4"},
                {"v", "5"}, {"vi", "6"}, {"vii", "7"}, {"viii", "8"}, {"ix", "9"}};
        for (String[] p : pairs) NUMBERS.put(p[0], p[1]);
    }
    private static final Set<String> FILLER = new HashSet<>(Arrays.asList(
            "the", "a", "an", "part", "chapter", "movie", "film", "series", "show", "tv", "season"));
    private static final Pattern NON_WORD = Pattern.compile("[^\\p{L}\\p{N}]+");
    private static final Pattern YEAR = Pattern.compile("(19|20)\\d\\d");

    /** "Dune: Part Three (2026)" -> [dune, 3] */
    public static List<String> titleKey(String s) {
        List<String> out = new ArrayList<>();
        if (s == null) return out;
        String n = Normalizer.normalize(s, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT).replace("&", " and ");
        for (String t : NON_WORD.matcher(n).replaceAll(" ").trim().split(" ")) {
            if (t.isEmpty()) continue;
            String m = NUMBERS.containsKey(t) ? NUMBERS.get(t) : t;
            if (FILLER.contains(m) || YEAR.matcher(m).matches()) continue;
            out.add(m);
        }
        return out;
    }

    /** The best catalog film for what was typed, or null. */
    public static Entry resolve(String query, List<Entry> films) {
        List<String> q = titleKey(query);
        if (q.isEmpty()) return null;
        boolean allDigits = true;
        for (String t : q) if (!t.matches("\\d+")) allDigits = false;
        if (allDigits) return null;
        String qs = String.join(" ", q), qSquash = String.join("", q);
        Entry best = null;
        int bestScore = 0;
        for (Entry f : films) {
            List<String> names = new ArrayList<>();
            names.add(f.title);
            names.addAll(f.aliases);
            for (String alias : names) {
                List<String> a = titleKey(alias);
                if (a.isEmpty()) continue;
                int score = 0;
                if (String.join(" ", a).equals(qs) || String.join("", a).equals(qSquash)) score = 1000;
                else if (a.containsAll(q)) score = 500 - (a.size() - q.size()) * 10;
                else if (a.size() >= 2 && q.containsAll(a)) score = 300;
                else {
                    String last = q.get(q.size() - 1);
                    if (last.length() >= 3 && a.containsAll(q.subList(0, q.size() - 1))) {
                        for (String t : a) if (t.startsWith(last)) { score = 200; break; }
                    }
                }
                if (score > bestScore || (score == bestScore && score > 0 && f.year > best.year)) {
                    best = f;
                    bestScore = score;
                }
            }
        }
        return best;
    }

    // ---------- Counting which films people add (call off the main thread) ----------
    // Same as the website's visit counter: asks the latest GitHub release for a blank
    // image named after the catalog film, or "other". Sends nothing about the person.

    public static final String COUNT_URL = "https://github.com/Luke129638/unspoilt/releases/latest/download/";

    public static String countUrl(String catalogId) {
        String name = catalogId != null && catalogId.matches("[a-z0-9-]{1,80}") ? catalogId : "other";
        return COUNT_URL + "film-added-" + name + ".gif?t=" + System.currentTimeMillis();
    }

    public static void countAdded(String catalogId) {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(countUrl(catalogId)).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setUseCaches(false);
            try { c.getResponseCode(); } finally { c.disconnect(); }
        } catch (Exception ignored) {
            // Counting must never stop a film being added.
        }
    }

    // ---------- Downloading (call off the main thread) ----------

    public static List<Entry> downloadIndex() throws IOException {
        return parseIndex(get(BASE_URL + "index.txt"));
    }

    public static Words downloadFilm(String id) throws IOException {
        if (id == null || !id.matches("[a-z0-9-]+")) return null;
        return parseFilm(get(BASE_URL + id + ".txt"));
    }

    private static String get(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(8000);
        c.setReadTimeout(8000);
        c.setUseCaches(false);
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n, total = 0;
                while ((n = in.read(buf)) > 0) {
                    total += n;
                    if (total > 2_000_000) throw new IOException("too large");
                    out.write(buf, 0, n);
                }
                return new String(out.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            c.disconnect();
        }
    }
}
