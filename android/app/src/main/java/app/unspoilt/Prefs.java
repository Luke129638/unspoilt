package app.unspoilt;

import android.content.Context;
import android.content.SharedPreferences;

import java.util.List;

/** The app's saved settings. */
final class Prefs {
    static final String FILE = "unspoilt";
    private static final String KEY_FILMS = "films";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_BUNKER = "bunker";

    private final SharedPreferences sp;

    Prefs(Context context) {
        sp = context.getSharedPreferences(FILE, Context.MODE_PRIVATE);
    }

    SharedPreferences raw() {
        return sp;
    }

    List<SpoilerMatcher.Film> films() {
        if (!sp.contains(KEY_FILMS)) return SpoilerMatcher.defaultWatchlist();
        return SpoilerMatcher.decode(sp.getString(KEY_FILMS, ""));
    }

    void setFilms(List<SpoilerMatcher.Film> films) {
        sp.edit().putString(KEY_FILMS, SpoilerMatcher.encode(films)).apply();
    }

    boolean enabled() {
        return sp.getBoolean(KEY_ENABLED, true);
    }

    void setEnabled(boolean on) {
        sp.edit().putBoolean(KEY_ENABLED, on).apply();
    }

    boolean bunker() {
        return sp.getBoolean(KEY_BUNKER, false);
    }

    void setBunker(boolean on) {
        sp.edit().putBoolean(KEY_BUNKER, on).apply();
    }
}
