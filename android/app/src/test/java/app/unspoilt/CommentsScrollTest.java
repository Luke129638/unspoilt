package app.unspoilt;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** Bunker mode: swiping to a film video puts the cover up early; scrolling the comments mustn't. */
public class CommentsScrollTest {

    private static final int SCREEN = 2400;

    @Test
    public void feedSwipesStillCoverEarly() {
        assertFalse(SpoilerShieldService.startsBelowTop(0, SCREEN));
        assertFalse("under the status bar", SpoilerShieldService.startsBelowTop(90, SCREEN));
        assertFalse("partly swiped away", SpoilerShieldService.startsBelowTop(-600, SCREEN));
    }

    @Test
    public void commentsScrollsDoNot() {
        assertTrue(SpoilerShieldService.startsBelowTop(900, SCREEN));
        assertTrue("sheet dragged nearly full height", SpoilerShieldService.startsBelowTop(260, SCREEN));
    }
}
