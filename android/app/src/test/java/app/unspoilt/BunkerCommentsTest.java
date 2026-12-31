package app.unspoilt;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** Bunker mode: a comment naming a film must not black out the whole video; the comments have their own cover. */
public class BunkerCommentsTest {
    @Test
    public void commentsAreToldApartFromTheVideo() {
        assertTrue(SpoilerShieldService.isComment(1200, 900, "", true)); // a list with "Reply" buttons
        assertTrue(SpoilerShieldService.isComment(1200, 900, "app:id/Comment_list", false));
    }

    @Test
    public void everythingElseStillCoversTheScreen() {
        assertFalse(SpoilerShieldService.isComment(300, 900, "", true)); // the caption above the comments
        assertFalse(SpoilerShieldService.isComment(1200, 900, "app:id/results", false)); // video tiles on YouTube's page
    }
}
