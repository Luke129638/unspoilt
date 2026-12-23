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
    private static final String KEY_TRIAL_START = "trialStart";
    private static final String KEY_BETA = "betaUser";
    private static final String KEY_DEVICE = "deviceId";
    private static final String KEY_LIC_CODE = "licCode";
    private static final String KEY_LIC_ACTIVE = "licActive";
    private static final String KEY_LIC_PLAN = "licPlan";
    private static final String KEY_LIC_UNTIL = "licUntil";
    private static final String KEY_LIC_CHECKED = "licChecked";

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

    // ---------- Free trial, beta and paid plans ----------

    /** Installed before payments existed = beta user. New installs unlock with a code from the website. */
    void startTrial(Context context) {
        SharedPreferences.Editor e = sp.edit();
        boolean changed = false;
        if (sp.getLong(KEY_TRIAL_START, 0) == 0) {
            long now = System.currentTimeMillis();
            long installed = now;
            try {
                installed = context.getPackageManager().getPackageInfo(context.getPackageName(), 0).firstInstallTime;
            } catch (Exception ignored) { }
            if (installed < Access.PAYMENTS_START && now < Access.BETA_UNTIL) {
                e.putLong(KEY_TRIAL_START, now);
                e.putBoolean(KEY_BETA, true);
                changed = true;
            }
        }
        if (sp.getString(KEY_DEVICE, null) == null) {
            e.putString(KEY_DEVICE, Access.randomId());
            changed = true;
        }
        if (changed) e.apply();
    }

    String deviceId() {
        String id = sp.getString(KEY_DEVICE, null);
        if (id == null) {
            id = Access.randomId();
            sp.edit().putString(KEY_DEVICE, id).apply();
        }
        return id;
    }

    Access.State accessState() {
        Access.State s = new Access.State();
        s.trialStart = sp.getLong(KEY_TRIAL_START, 0);
        s.betaUser = sp.getBoolean(KEY_BETA, false);
        String code = sp.getString(KEY_LIC_CODE, null);
        if (code != null) {
            s.license = new Access.License(code, sp.getBoolean(KEY_LIC_ACTIVE, false), sp.getString(KEY_LIC_PLAN, null),
                    sp.getLong(KEY_LIC_UNTIL, 0), sp.getLong(KEY_LIC_CHECKED, 0));
        }
        return s;
    }

    Access.Result access() {
        return Access.access(accessState(), System.currentTimeMillis());
    }

    void setLicense(Access.License l) {
        sp.edit().putString(KEY_LIC_CODE, l.code).putBoolean(KEY_LIC_ACTIVE, l.active).putString(KEY_LIC_PLAN, l.plan)
                .putLong(KEY_LIC_UNTIL, l.until).putLong(KEY_LIC_CHECKED, l.checkedAt).apply();
    }
}
