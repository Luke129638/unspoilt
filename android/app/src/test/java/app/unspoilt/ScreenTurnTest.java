package app.unspoilt;

import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.File;
import java.util.Arrays;
import java.util.List;

import javax.xml.parsers.DocumentBuilderFactory;

import org.w3c.dom.Element;

/**
 * Turning the phone must not replace the settings screen: a lookup still running ("Finding words",
 * checking an unlock code) would finish on the old one, and showing its message there crashes the app.
 */
public class ScreenTurnTest {

    @Test
    public void turningThePhoneKeepsTheSettingsScreen() throws Exception {
        Element activity = (Element) DocumentBuilderFactory.newInstance().newDocumentBuilder()
                .parse(new File("src/main/AndroidManifest.xml")).getElementsByTagName("activity").item(0);
        List<String> kept = Arrays.asList(activity.getAttribute("android:configChanges").split("\\|"));
        // Android starts a new screen unless every one of these is listed.
        for (String change : new String[]{"orientation", "screenSize", "smallestScreenSize", "screenLayout"}) {
            assertTrue(change + " should keep the same screen", kept.contains(change));
        }
    }
}
