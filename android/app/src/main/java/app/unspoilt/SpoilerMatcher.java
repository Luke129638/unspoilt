package app.unspoilt;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Word matching shared by the app. Plain Java (no Android classes) so it can be unit tested.
 * Mirrors defaults.js in the browser extension.
 */
public final class SpoilerMatcher {

    public static final class Film {
        public final String title;
        /** Words the person typed (and built-in presets). */
        public final List<String> keywords;
        public final List<String> franchise;
        /** Unspoilt's catalog list for this film (getunspoilt.com/films), or empty. */
        public final String catalogId;
        public final List<String> autoKeywords;
        public final List<String> autoFranchise;
        public final long autoChecked;
        // Worked out once, so checking text is fast: [original, normalised, squashed]
        final String[][] normalTerms;
        final String[][] broadTerms;

        public Film(String title, List<String> keywords, List<String> franchise) {
            this(title, keywords, franchise, "", new ArrayList<>(), new ArrayList<>(), 0);
        }

        public Film(String title, List<String> keywords, List<String> franchise,
                    String catalogId, List<String> autoKeywords, List<String> autoFranchise, long autoChecked) {
            this.title = title;
            this.keywords = keywords;
            this.franchise = franchise;
            this.catalogId = catalogId == null ? "" : catalogId;
            this.autoKeywords = autoKeywords;
            this.autoFranchise = autoFranchise;
            this.autoChecked = autoChecked;
            List<String> normal = new ArrayList<>();
            normal.add(title);
            normal.addAll(keywords);
            normal.addAll(autoKeywords);
            List<String> all = new ArrayList<>(normal);
            all.addAll(franchise);
            all.addAll(autoFranchise);
            this.normalTerms = prepare(unique(normal));
            this.broadTerms = prepare(unique(all));
        }

        /** The same film with the person's own words replaced. */
        public Film withOwnWords(List<String> kw, List<String> fr) {
            return new Film(title, kw, fr, catalogId, autoKeywords, autoFranchise, autoChecked);
        }

        /** The same film with a fresh catalog list. */
        public Film withCatalog(FilmCatalog.Words w, long now) {
            return new Film(title, keywords, franchise, w.id, w.keywords, w.franchise, now);
        }

        public int normalCount() {
            List<String> l = new ArrayList<>(keywords);
            l.addAll(autoKeywords);
            return unique(l).size();
        }

        public int bunkerCount() {
            List<String> l = new ArrayList<>(franchise);
            l.addAll(autoFranchise);
            return unique(l).size();
        }

        private static String[][] prepare(List<String> terms) {
            List<String[]> out = new ArrayList<>();
            for (String t : terms) {
                String n = norm(t);
                if (n.trim().length() < 3) continue;
                out.add(new String[]{t, n, n.replace(" ", "")});
            }
            return out.toArray(new String[0][]);
        }
    }

    public static final class Verdict {
        public final String film;
        public final String term;

        Verdict(String film, String term) {
            this.film = film;
            this.term = term;
        }
    }

    private SpoilerMatcher() { }

    // ---------- Built-in word lists (officially announced names only) ----------

    private static final Pattern DOOMSDAY = Pattern.compile("avengers\\W*doomsday", Pattern.CASE_INSENSITIVE);
    private static final List<String> DOOMSDAY_KEYWORDS = Arrays.asList(
            "Doomsday", "Doctor Doom", "Dr Doom", "Victor von Doom", "Robert Downey Jr", "RDJ", "Downey",
            "Thor", "Chris Hemsworth", "Steve Rogers", "Chris Evans", "Captain America", "Sam Wilson",
            "Loki", "Tom Hiddleston", "Shuri", "Wakanda", "M'Baku", "Namor",
            "Fantastic Four", "Reed Richards", "Mister Fantastic", "Sue Storm", "Human Torch", "Ben Grimm",
            "X-Men", "Magneto", "Professor X", "Cyclops", "Gambit", "Mystique", "Nightcrawler",
            "Yelena", "Florence Pugh", "Bucky", "Thunderbolts", "Ant-Man", "Shang-Chi", "Sentry",
            "Russo brothers", "Russos");
    private static final List<String> DOOMSDAY_FRANCHISE = Arrays.asList(
            "Avengers", "Marvel", "MCU", "Marvel Studios", "Multiverse Saga", "Secret Wars",
            "Kevin Feige", "Phase 6", "Doom", "Endgame", "Infinity War");

    private static final Map<Pattern, List<String>> FRANCHISES = new LinkedHashMap<>();
    static {
        FRANCHISES.put(Pattern.compile("avengers|marvel|spider.?man|x.?men|fantastic four|thunderbolts|captain america|black panther|deadpool|wolverine|guardians of the galaxy|blade|shang.?chi|doctor strange", Pattern.CASE_INSENSITIVE),
                Arrays.asList("Marvel", "MCU", "Marvel Studios", "Avengers", "Kevin Feige", "Multiverse Saga", "Secret Wars"));
        FRANCHISES.put(Pattern.compile("star wars|mandalorian|grogu|jedi|skywalker|andor|ahsoka|starfighter|rogue squadron", Pattern.CASE_INSENSITIVE),
                Arrays.asList("Star Wars", "Lucasfilm", "Jedi", "Sith", "Skywalker", "Mandalorian", "Grogu", "Lightsaber"));
        FRANCHISES.put(Pattern.compile("batman|superman|supergirl|justice league|clayface|\\bdc\\b|man of tomorrow|lanterns", Pattern.CASE_INSENSITIVE),
                Arrays.asList("DC", "DCU", "DC Studios", "James Gunn", "Peter Safran", "Batman", "Superman"));
        FRANCHISES.put(Pattern.compile("harry potter|hogwarts|fantastic beasts", Pattern.CASE_INSENSITIVE),
                Arrays.asList("Harry Potter", "Hogwarts", "Wizarding World", "Voldemort"));
        FRANCHISES.put(Pattern.compile("lord of the rings|hobbit|middle.?earth|gollum", Pattern.CASE_INSENSITIVE),
                Arrays.asList("Lord of the Rings", "LOTR", "Middle-earth", "Tolkien", "Gollum"));
        FRANCHISES.put(Pattern.compile("dune", Pattern.CASE_INSENSITIVE),
                Arrays.asList("Dune", "Arrakis", "Atreides", "Denis Villeneuve", "Villeneuve"));
    }

    /** A new film with words filled in from the built-in lists. */
    public static Film withPresets(String title, List<String> extraKeywords) {
        List<String> keywords = new ArrayList<>(extraKeywords);
        List<String> franchise = new ArrayList<>();
        if (DOOMSDAY.matcher(title).find()) {
            keywords.addAll(DOOMSDAY_KEYWORDS);
            franchise.addAll(DOOMSDAY_FRANCHISE);
        }
        for (Map.Entry<Pattern, List<String>> e : FRANCHISES.entrySet()) {
            if (e.getKey().matcher(title).find()) franchise.addAll(e.getValue());
        }
        return new Film(title.trim(), unique(keywords), unique(franchise));
    }

    public static List<Film> defaultWatchlist() {
        List<Film> list = new ArrayList<>();
        list.add(withPresets("Avengers: Doomsday", new ArrayList<>()));
        return list;
    }

    // ---------- Matching ----------

    private static final Pattern NON_WORD = Pattern.compile("[^\\p{L}\\p{N}]+");
    private static final Pattern HASHTAG = Pattern.compile("#[\\p{L}\\p{N}_]+");

    /** Lower-case and turn punctuation into spaces: "Avengers: Doomsday" == "avengers doomsday". */
    static String norm(String s) {
        if (s == null) return " ";
        return " " + NON_WORD.matcher(s.toLowerCase(Locale.ROOT)).replaceAll(" ").trim() + " ";
    }

    /**
     * Short words like "Thor" only count where a word starts inside the hashtag:
     * #Thor, #TeamThor, #thor_love, but not #author or #AuthorTok. Mirrors defaults.js.
     */
    static boolean tagHit(String text, String squashed) {
        if (squashed.length() > 5) return true;
        Matcher m = HASHTAG.matcher(text);
        while (m.find()) {
            String t = m.group().substring(1);
            String low = t.toLowerCase(Locale.ROOT);
            if (low.length() != t.length()) return true;
            for (int i = low.indexOf(squashed); i >= 0; i = low.indexOf(squashed, i + 1)) {
                if (i == 0 || !Character.isLetter(t.charAt(i - 1))) return true;
                if (!Character.isLowerCase(t.charAt(i)) && Character.isLowerCase(t.charAt(i - 1))) return true;
            }
        }
        return false;
    }

    static String findTerm(String text, List<String> terms) {
        String normText = norm(text);
        List<String> hashtags = new ArrayList<>();
        Matcher m = HASHTAG.matcher(text.toLowerCase(Locale.ROOT));
        while (m.find()) hashtags.add(m.group().substring(1));
        for (String term : terms) {
            String normTerm = norm(term);
            if (normTerm.trim().length() < 3) continue;
            if (normText.contains(normTerm)) return term;
            String squashed = normTerm.replace(" ", "");
            if (squashed.length() >= 4) {
                for (String h : hashtags) if (h.contains(squashed) && tagHit(text, squashed)) return term;
            }
        }
        return null;
    }

    /** Normal check: film title plus its specific words. */
    public static Verdict check(String text, List<Film> films) {
        return match(text, films, false);
    }

    /** Bunker mode check: also the broad franchise words. */
    public static Verdict checkBroad(String text, List<Film> films) {
        return match(text, films, true);
    }

    private static Verdict match(String text, List<Film> films, boolean broad) {
        if (text == null) return null;
        String normText = norm(text);
        List<String> hashtags = null;
        for (Film f : films) {
            for (String[] t : broad ? f.broadTerms : f.normalTerms) {
                if (normText.contains(t[1])) return new Verdict(f.title, t[0]);
                if (t[2].length() >= 4 && text.indexOf('#') >= 0) {
                    if (hashtags == null) {
                        hashtags = new ArrayList<>();
                        Matcher m = HASHTAG.matcher(text.toLowerCase(Locale.ROOT));
                        while (m.find()) hashtags.add(m.group().substring(1));
                    }
                    for (String h : hashtags) if (h.contains(t[2]) && tagHit(text, t[2])) return new Verdict(f.title, t[0]);
                }
            }
        }
        return null;
    }

    // ---------- Saving the watchlist as text ----------
    // One film per line: title <TAB> keyword|keyword <TAB> franchise|franchise
    //   [<TAB> catalogId <TAB> auto|keywords <TAB> auto|franchise <TAB> checkedMillis]

    private static String clean(String s) {
        return s.replace("\t", " ").replace("\n", " ").replace("|", " ").trim();
    }

    public static String encode(List<Film> films) {
        StringBuilder sb = new StringBuilder();
        for (Film f : films) {
            sb.append(clean(f.title)).append('\t');
            sb.append(join(f.keywords)).append('\t');
            sb.append(join(f.franchise));
            if (!f.catalogId.isEmpty()) {
                sb.append('\t').append(clean(f.catalogId)).append('\t').append(join(f.autoKeywords))
                        .append('\t').append(join(f.autoFranchise)).append('\t').append(f.autoChecked);
            }
            sb.append('\n');
        }
        return sb.toString();
    }

    public static List<Film> decode(String s) {
        List<Film> films = new ArrayList<>();
        if (s == null) return films;
        for (String line : s.split("\n")) {
            if (line.trim().isEmpty()) continue;
            String[] parts = line.split("\t", -1);
            String title = parts[0].trim();
            if (title.isEmpty()) continue;
            List<String> kw = parts.length > 1 ? split(parts[1], "\\|") : new ArrayList<>();
            List<String> fr = parts.length > 2 ? split(parts[2], "\\|") : new ArrayList<>();
            if (parts.length > 6 && !parts[3].trim().isEmpty()) {
                long checked = 0;
                try { checked = Long.parseLong(parts[6].trim()); } catch (NumberFormatException ignored) { }
                films.add(new Film(title, kw, fr, parts[3].trim(), split(parts[4], "\\|"), split(parts[5], "\\|"), checked));
            } else {
                films.add(new Film(title, kw, fr));
            }
        }
        return films;
    }

    private static String join(List<String> words) {
        StringBuilder sb = new StringBuilder();
        for (String w : words) {
            String c = clean(w);
            if (c.isEmpty()) continue;
            if (sb.length() > 0) sb.append('|');
            sb.append(c);
        }
        return sb.toString();
    }

    /** Split a list typed by the user ("Thor, Loki") or a saved list ("Thor|Loki"). */
    public static List<String> split(String s, String separatorRegex) {
        List<String> out = new ArrayList<>();
        for (String w : s.split(separatorRegex)) {
            if (!w.trim().isEmpty()) out.add(w.trim());
        }
        return unique(out);
    }

    public static String joinForEditing(List<String> words) {
        return String.join(", ", words);
    }

    static List<String> unique(List<String> words) {
        List<String> out = new ArrayList<>();
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (String w : words) {
            String k = w.trim().toLowerCase(Locale.ROOT);
            if (k.isEmpty() || seen.contains(k)) continue;
            seen.add(k);
            out.add(w.trim());
        }
        return out;
    }
}
