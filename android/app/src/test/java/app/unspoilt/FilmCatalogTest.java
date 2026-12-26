package app.unspoilt;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.Test;

public class FilmCatalogTest {

    /** The repo root, whether tests run from android/app or android/. */
    private static Path root() {
        Path p = Paths.get("").toAbsolutePath();
        while (p != null && !Files.exists(p.resolve("docs/films/index.txt"))) p = p.getParent();
        return p;
    }

    private static String read(String rel) throws Exception {
        return new String(Files.readAllBytes(root().resolve(rel)), StandardCharsets.UTF_8);
    }

    @Test
    public void matchesTheSameTitlesAsTheBrowserVersion() throws Exception {
        List<FilmCatalog.Entry> films = FilmCatalog.parseIndex(read("docs/films/index.txt"));
        assertTrue(films.size() >= 5);
        // Same cases as tests/catalog-cases.json for the browser code.
        Matcher m = Pattern.compile("\\[\\s*\"((?:[^\"\\\\]|\\\\.)*)\"\\s*,\\s*(null|\"([^\"]*)\")\\s*\\]").matcher(read("tests/catalog-cases.json"));
        int n = 0;
        while (m.find()) {
            String query = m.group(1).replace("\\\"", "\"");
            String want = m.group(3);
            FilmCatalog.Entry got = FilmCatalog.resolve(query, films);
            assertEquals("\"" + query + "\"", want, got == null ? null : got.id);
            n++;
        }
        assertTrue(n >= 15);
    }

    @Test
    public void readsAFilmsWords() throws Exception {
        FilmCatalog.Words w = FilmCatalog.parseFilm(read("docs/films/dune-part-three.txt"));
        assertNotNull(w);
        assertEquals("Dune: Part Three", w.title);
        assertTrue(w.keywords.size() > 100);
        assertTrue(w.keywords.contains("Stilgar"));
    }

    @Test
    public void catalogWordsBlockAndSurviveSaving() {
        FilmCatalog.Words w = new FilmCatalog.Words("dune-part-three", "Dune: Part Three",
                Arrays.asList("Stilgar", "Fremen"), Arrays.asList("spice"));
        SpoilerMatcher.Film f = new SpoilerMatcher.Film("Dune: Part Three", new ArrayList<>(), new ArrayList<>()).withCatalog(w, 123L);
        assertNotNull(SpoilerMatcher.check("Stilgar was robbed", Arrays.asList(f)));
        assertNull(SpoilerMatcher.check("pass the spice rack", Arrays.asList(f)));
        assertNotNull(SpoilerMatcher.checkBroad("the spice must flow", Arrays.asList(f)));
        SpoilerMatcher.Film back = SpoilerMatcher.decode(SpoilerMatcher.encode(Arrays.asList(f))).get(0);
        assertEquals("dune-part-three", back.catalogId);
        assertEquals(2, back.autoKeywords.size());
        assertEquals(123L, back.autoChecked);
        assertEquals(2, back.normalCount());
        // Old saved lists without catalog columns still load.
        assertEquals("Thor", SpoilerMatcher.decode("Avengers: Doomsday\tThor\tMarvel\n").get(0).keywords.get(0));
        // Editing your own words keeps the catalog list.
        assertEquals(2, back.withOwnWords(Arrays.asList("Paul"), new ArrayList<>()).autoKeywords.size());
    }

    @Test
    public void picksTheNearestFilmWhenTwoFitEqually() throws Exception {
        List<FilmCatalog.Entry> films = FilmCatalog.parseIndex(read("docs/films/index.txt"));
        assertEquals("avengers-doomsday", FilmCatalog.resolve("avengers", films, 2026).id);
        assertEquals("avengers-secret-wars", FilmCatalog.resolve("avengers", films, 2027).id);
        assertEquals("avengers-secret-wars", FilmCatalog.resolve("avengers 2027", films, 2026).id);
        assertEquals("avengers-doomsday", FilmCatalog.resolve("Avengers (2026)", films, 2027).id);
    }

    @Test
    public void ignoresNumbersAloneAndUnknownFilms() throws Exception {
        List<FilmCatalog.Entry> films = FilmCatalog.parseIndex(read("docs/films/index.txt"));
        assertNull(FilmCatalog.resolve("3", films));
        assertNull(FilmCatalog.resolve("", films));
        assertEquals(Arrays.asList("dune", "3"), FilmCatalog.titleKey("Dune: Part Three (2026)"));
    }
}
