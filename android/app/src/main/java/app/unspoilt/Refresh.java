package app.unspoilt;

import android.app.Activity;

import java.util.ArrayList;
import java.util.List;

/** Daily background checks, whichever screen is open: is the plan still active, and are there newer word lists? */
final class Refresh {
    private Refresh() { }

    static void run(Activity a, Prefs prefs, Runnable changed) {
        license(a, prefs, changed);
        catalog(a, prefs, changed);
    }

    private static void license(Activity a, Prefs prefs, Runnable changed) {
        final Access.State st = prefs.accessState();
        if (st.license == null || System.currentTimeMillis() - st.license.checkedAt < 12 * 3600_000L) return;
        final String device = prefs.deviceId();
        new Thread(() -> {
            try {
                final Access.License lic = Access.checkCode(st.license.code, device);
                a.runOnUiThread(() -> { prefs.setLicense(lic); if (!a.isFinishing()) changed.run(); });
            } catch (Exception ignored) {
                // Offline: the saved code keeps working for up to 14 days.
            }
        }).start();
    }

    private static void catalog(Activity a, Prefs prefs, Runnable changed) {
        final List<SpoilerMatcher.Film> films = prefs.films();
        final long now = System.currentTimeMillis();
        boolean due = false;
        for (SpoilerMatcher.Film f : films) if (!f.catalogId.isEmpty() && now - f.autoChecked > 86_400_000L) due = true;
        if (!due) return;
        new Thread(() -> {
            List<SpoilerMatcher.Film> out = new ArrayList<>();
            boolean any = false;
            for (SpoilerMatcher.Film f : films) {
                if (!f.catalogId.isEmpty() && now - f.autoChecked > 86_400_000L) {
                    try {
                        FilmCatalog.Words w = FilmCatalog.downloadFilm(f.catalogId);
                        if (w != null) { out.add(f.withCatalog(w, now)); any = true; continue; }
                    } catch (Exception ignored) { }
                }
                out.add(f);
            }
            if (!any) return;
            a.runOnUiThread(() -> {
                // Only save if the list wasn't changed meanwhile.
                if (SpoilerMatcher.encode(prefs.films()).equals(SpoilerMatcher.encode(films))) {
                    prefs.setFilms(out);
                    if (!a.isFinishing()) changed.run();
                }
            });
        }).start();
    }
}
