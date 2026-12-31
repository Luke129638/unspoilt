package app.unspoilt;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.List;
import org.junit.Test;

public class SpoilerMatcherTest {
    private final List<SpoilerMatcher.Film> films = SpoilerMatcher.defaultWatchlist();

    @Test public void catchesCharacterNames() { assertNotNull(SpoilerMatcher.check("Thor was incredible", films)); }
    @Test public void catchesTitleWithoutColon() { assertNotNull(SpoilerMatcher.check("avengers doomsday was great", films)); }
    @Test public void catchesRunTogetherHashtag() { assertNotNull(SpoilerMatcher.check("hype!! #AvengersDoomsday", films)); }
    @Test public void catchesApostrophes() { assertNotNull(SpoilerMatcher.check("RDJ's best role", films)); }
    @Test public void ignoresEverydayText() { assertNull(SpoilerMatcher.check("nice video, the thing is I was late", films)); }
    @Test public void franchiseOnlyInBunker() {
        assertNull(SpoilerMatcher.check("Marvel is so back", films));
        assertNotNull(SpoilerMatcher.checkBroad("Marvel is so back", films));
        assertNotNull(SpoilerMatcher.checkBroad("trailer reaction #marvelstudios", films));
    }
    @Test public void wholeWordsOnly() {
        List<SpoilerMatcher.Film> dune = new ArrayList<>();
        dune.add(SpoilerMatcher.withPresets("Dune: Part Three", SpoilerMatcher.split("Paul", ",")));
        assertNull(SpoilerMatcher.check("sand dunes and Pauline", dune));
        assertNotNull(SpoilerMatcher.check("paul's eyes!", dune));
    }
    @Test public void ampersandMeansAnd() {
        List<SpoilerMatcher.Film> ff = new ArrayList<>();
        ff.add(SpoilerMatcher.withPresets("Fast & Furious", new ArrayList<>()));
        assertNotNull(SpoilerMatcher.check("fast and furious was wild", ff));
        assertNotNull(SpoilerMatcher.check("Fast&Furious!!", ff));
        List<SpoilerMatcher.Film> dd = new ArrayList<>();
        dd.add(SpoilerMatcher.withPresets("Dungeons and Dragons", new ArrayList<>()));
        assertNotNull(SpoilerMatcher.check("Dungeons & Dragons trailer", dd));
        assertNull(SpoilerMatcher.check("fast cars and furious drivers", ff));
    }
    @Test public void presetsForFranchises() {
        SpoilerMatcher.Film f = SpoilerMatcher.withPresets("The Mandalorian and Grogu", new ArrayList<>());
        assertTrue(f.franchise.contains("Star Wars"));
        assertTrue(f.franchise.contains("Lucasfilm"));
    }
    @Test public void saveAndLoadRoundTrip() {
        List<SpoilerMatcher.Film> back = SpoilerMatcher.decode(SpoilerMatcher.encode(films));
        assertEquals(1, back.size());
        assertEquals("Avengers: Doomsday", back.get(0).title);
        assertEquals(films.get(0).keywords, back.get(0).keywords);
        assertEquals(films.get(0).franchise, back.get(0).franchise);
    }
}
