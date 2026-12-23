package app.unspoilt;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.Test;

public class AccessTest {

    private static Path root() {
        Path p = Paths.get("").toAbsolutePath();
        while (p != null && !Files.exists(p.resolve("tests/access-cases.json"))) p = p.getParent();
        return p;
    }

    /** The same cases the browser code is tested with (tests/access-cases.json). */
    @Test
    @SuppressWarnings("unchecked")
    public void matchesTheBrowserRules() throws Exception {
        String text = new String(Files.readAllBytes(root().resolve("tests/access-cases.json")), StandardCharsets.UTF_8);
        List<Object> cases = (List<Object>) new MiniJson(text).value();
        assertTrue(cases.size() >= 10);
        for (Object o : cases) {
            Map<String, Object> c = (Map<String, Object>) o;
            Map<String, Object> st = (Map<String, Object>) c.get("state");
            Access.State s = new Access.State();
            if (st.get("trialStart") != null) s.trialStart = ((Number) st.get("trialStart")).longValue();
            s.betaUser = Boolean.TRUE.equals(st.get("betaUser"));
            Map<String, Object> l = (Map<String, Object>) st.get("license");
            if (l != null) {
                s.license = new Access.License((String) l.get("code"), Boolean.TRUE.equals(l.get("active")), (String) l.get("plan"),
                        ((Number) l.get("until")).longValue(), ((Number) l.get("checkedAt")).longValue());
            }
            Access.Result r = Access.access(s, ((Number) c.get("now")).longValue());
            String name = (String) c.get("name");
            assertEquals(name, c.get("kind"), r.kind);
            assertEquals(name, ((Number) c.get("daysLeft")).intValue(), (Object) r.daysLeft);
            assertEquals(name, !"paused".equals(c.get("kind")), (Object) r.unlocked);
        }
    }

    @Test
    public void readsTheServersReply() {
        String body = "{\"active\":true,\"plan\":\"monthly\",\"until\":1800000000,\"cancelling\":false,\"reason\":null}";
        assertEquals("monthly", Access.field(body, "plan"));
        assertEquals("1800000000", Access.field(body, "until"));
        assertEquals(null, (Object) Access.field(body, "reason"));
        assertEquals("devices", Access.field("{\"active\":false,\"reason\":\"devices\"}", "reason"));
        assertTrue(Access.randomId().matches("[0-9a-f]{24}"));
    }

    @Test
    public void unclearRepliesGetAPlainMessage() throws Exception {
        Access.License lic = Access.readReply("ABCD-EFGH-JKLM", "{\"active\":true,\"plan\":\"monthly\",\"until\":1800000000}", 5L);
        assertTrue(lic.active);
        assertEquals(1800000000000L, lic.until);
        assertEquals(5L, lic.checkedAt);
        assertEquals(Access.CODE_BUSY, messageFor("<html>502 Bad Gateway</html>"));
        assertEquals(Access.CODE_BUSY, messageFor(""));
        assertEquals("Something went wrong talking to Stripe.", messageFor("{\"error\":\"Something went wrong talking to Stripe.\"}"));
        assertEquals("That code wasn't recognised. Check it and try again.", messageFor("{\"active\":false,\"reason\":\"code\"}"));
    }

    private static String messageFor(String body) {
        try {
            Access.readReply("ABCD-EFGH-JKLM", body, 0);
            return null;
        } catch (java.io.IOException e) {
            return e.getMessage();
        }
    }

    /** Just enough JSON for the test cases file. */
    static final class MiniJson {
        private final String s;
        private int i = 0;
        MiniJson(String s) { this.s = s; }
        private void ws() { while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++; }
        Object value() {
            ws();
            char c = s.charAt(i);
            if (c == '{') {
                Map<String, Object> m = new LinkedHashMap<>();
                i++; ws();
                if (s.charAt(i) == '}') { i++; return m; }
                while (true) {
                    ws(); String k = (String) value(); ws(); i++; // ':'
                    m.put(k, value()); ws();
                    if (s.charAt(i++) == '}') return m;
                }
            }
            if (c == '[') {
                List<Object> l = new ArrayList<>();
                i++; ws();
                if (s.charAt(i) == ']') { i++; return l; }
                while (true) {
                    l.add(value()); ws();
                    if (s.charAt(i++) == ']') return l;
                }
            }
            if (c == '"') {
                StringBuilder b = new StringBuilder();
                i++;
                while (s.charAt(i) != '"') {
                    if (s.charAt(i) == '\\') i++;
                    b.append(s.charAt(i++));
                }
                i++;
                return b.toString();
            }
            if (s.startsWith("true", i)) { i += 4; return Boolean.TRUE; }
            if (s.startsWith("false", i)) { i += 5; return Boolean.FALSE; }
            if (s.startsWith("null", i)) { i += 4; return null; }
            int j = i;
            while (i < s.length() && "-0123456789.eE".indexOf(s.charAt(i)) >= 0) i++;
            return Double.parseDouble(s.substring(j, i));
        }
    }
}
