package app.unspoilt;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** When another app's window appears, covers come down only if the person really left the video app. */
public class LeftAppTest {

    @Test
    public void keyboardOrVolumePanelOverTheVideoIsNotLeaving() {
        // Those never become the active window, so the active app is still the video app.
        assertFalse(SpoilerShieldService.hasLeft("com.google.android.youtube"));
        assertFalse(SpoilerShieldService.hasLeft("com.zhiliaoapp.musically"));
    }

    @Test
    public void anotherAppInFrontIsLeaving() {
        assertTrue(SpoilerShieldService.hasLeft("com.google.android.apps.nexuslauncher"));
        assertTrue("notification shade", SpoilerShieldService.hasLeft("com.android.systemui"));
        assertTrue("can't tell: don't leave a cover over another app", SpoilerShieldService.hasLeft(null));
    }
}
