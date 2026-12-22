package app.unspoilt;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Set;

import org.junit.Test;

public class AiJudgeTest {

    @Test
    public void buildsARequestTheServerUnderstands() {
        FilmCatalog.Words w = new FilmCatalog.Words("avengers-doomsday", "Avengers: Doomsday", Arrays.asList("Doctor Doom"), new ArrayList<>());
        SpoilerMatcher.Film f = new SpoilerMatcher.Film("Avengers: Doomsday", Arrays.asList("Thor"), new ArrayList<>()).withCatalog(w, 1L);
        List<String> texts = AiJudge.list("the \"hammer guy\"\nreally...", "best film");
        String body = AiJudge.buildRequest(Arrays.asList(f), "Doomsday reaction", texts, "dev-aaaaaaaa", false);
        assertTrue(body.contains("\"title\":\"Avengers: Doomsday\""));
        assertTrue(body.contains("\"names\":[\"Thor\",\"Doctor Doom\"]"));
        assertTrue(body.contains("{\"id\":\"c0\",\"text\":\"the \\\"hammer guy\\\"\\nreally...\"}"));
        assertTrue(body.contains("\"device\":\"dev-aaaaaaaa\""));
        assertTrue(body.contains("\"strict\":false"));
    }

    @Test
    public void readsTheServersAnswer() {
        Set<Integer> s = AiJudge.parse("{\"spoilers\":[\"c0\",\"c3\"]}");
        assertEquals(2, s.size());
        assertTrue(s.contains(0) && s.contains(3));
        assertEquals(0, AiJudge.parse("{\"spoilers\":[]}").size());
        assertNull(AiJudge.parse("{\"error\":\"AI isn't set up yet.\"}"));
    }
}
