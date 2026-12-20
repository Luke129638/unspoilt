package app.unspoilt;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ComponentName;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

/** The settings screen: turn protection on, manage films, Bunker mode. */
public class MainActivity extends Activity {

    private static final int ORANGE = Color.rgb(194, 65, 12);
    private static final int INK = Color.rgb(28, 25, 23);
    private static final int MUTED = Color.rgb(120, 113, 108);

    private Prefs prefs;
    private LinearLayout root;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = new Prefs(this);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.rgb(250, 250, 249));
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(20), dp(24), dp(20), dp(40));
        scroll.addView(root);
        setContentView(scroll);
    }

    @Override
    protected void onResume() {
        super.onResume();
        render(); // the user may be back from Settings with the service turned on
    }

    private void render() {
        root.removeAllViews();

        TextView title = text("Unspoilt", 28, INK);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        root.addView(title);
        root.addView(text("Hides spoilers inside the TikTok and YouTube apps.", 15, MUTED));

        // ----- Status -----
        LinearLayout status = card();
        boolean on = isServiceOn();
        TextView state = text(on ? "Protection is ON" : "Protection is OFF", 18, on ? Color.rgb(21, 128, 61) : ORANGE);
        state.setTypeface(Typeface.DEFAULT_BOLD);
        status.addView(state);
        if (on) {
            status.addView(text("Open TikTok or YouTube. Anything mentioning your films gets covered. Tap a cover to see what's underneath.", 14, MUTED));
            status.addView(button("Accessibility settings", v -> openAccessibilitySettings()));
        } else {
            status.addView(text("Unspoilt needs Android's accessibility permission to see and cover text in other apps.", 14, MUTED));
            status.addView(button("Turn on", v -> showDisclosure()));
            status.addView(text("If Android says this is a \u201Crestricted setting\u201D: tap below, then \u22EE (top right) \u25B8 Allow restricted settings, then try again.", 13, MUTED));
            status.addView(button("Open app info", v -> openAppInfo()));
        }
        root.addView(status);

        // ----- Switches -----
        LinearLayout switches = card();
        Switch enabled = new Switch(this);
        enabled.setText("Filtering on");
        enabled.setTextSize(16);
        enabled.setChecked(prefs.enabled());
        enabled.setOnCheckedChangeListener((b, checked) -> prefs.setEnabled(checked));
        switches.addView(enabled);

        Switch bunker = new Switch(this);
        bunker.setText("Bunker mode");
        bunker.setTextSize(16);
        bunker.setTypeface(Typeface.DEFAULT_BOLD);
        bunker.setChecked(prefs.bunker());
        bunker.setOnCheckedChangeListener((b, checked) -> prefs.setBunker(checked));
        LinearLayout.LayoutParams gap = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        gap.topMargin = dp(14);
        bunker.setLayoutParams(gap);
        switches.addView(bunker);
        switches.addView(text("Covers the whole screen for any video about these films or their franchise, mutes it, and lets you skip to the next one.", 13, MUTED));
        root.addView(switches);

        // ----- Films -----
        root.addView(heading("Films I haven't seen"));
        final List<SpoilerMatcher.Film> films = prefs.films();
        for (int i = 0; i < films.size(); i++) {
            final int index = i;
            SpoilerMatcher.Film f = films.get(i);
            LinearLayout row = card();
            TextView name = text(f.title, 16, INK);
            name.setTypeface(Typeface.DEFAULT_BOLD);
            row.addView(name);
            row.addView(text(f.keywords.size() + " words blocked" + (f.franchise.isEmpty() ? "" : " \u00B7 " + f.franchise.size() + " more in Bunker mode"), 13, MUTED));
            LinearLayout actions = new LinearLayout(this);
            actions.setOrientation(LinearLayout.HORIZONTAL);
            actions.addView(smallButton("Edit words", v -> editFilm(films, index)));
            actions.addView(smallButton("Remove", v -> {
                List<SpoilerMatcher.Film> copy = new ArrayList<>(films);
                copy.remove(index);
                prefs.setFilms(copy);
                render();
            }));
            row.addView(actions);
            root.addView(row);
        }

        final EditText newTitle = new EditText(this);
        newTitle.setHint("Add a film, e.g. Avengers: Secret Wars");
        newTitle.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_WORDS);
        root.addView(newTitle);
        root.addView(button("Add film", v -> {
            String t = newTitle.getText().toString().trim();
            if (t.isEmpty()) return;
            List<SpoilerMatcher.Film> copy = new ArrayList<>(films);
            SpoilerMatcher.Film added = SpoilerMatcher.withPresets(t, new ArrayList<>());
            copy.add(added);
            prefs.setFilms(copy);
            render();
            if (added.keywords.isEmpty()) {
                new AlertDialog.Builder(this)
                        .setTitle("Add character names?")
                        .setMessage("Unspoilt will block \u201C" + t + "\u201D. For better protection, add character and actor names with Edit words.")
                        .setPositiveButton("OK", null)
                        .show();
            }
        }));

        root.addView(text("Unspoilt reads the text on screen only inside TikTok and YouTube, on your phone. Nothing on your screen is stored or sent anywhere.", 12, MUTED));
    }

    // ---------- Actions ----------

    private boolean isServiceOn() {
        String list = Settings.Secure.getString(getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        if (TextUtils.isEmpty(list)) return false;
        ComponentName me = new ComponentName(this, SpoilerShieldService.class);
        for (String s : list.split(":")) {
            ComponentName c = ComponentName.unflattenFromString(s);
            if (me.equals(c)) return true;
        }
        return false;
    }

    /** Google Play requires this explanation before sending people to the permission. */
    private void showDisclosure() {
        new AlertDialog.Builder(this)
                .setTitle("How Unspoilt uses accessibility")
                .setMessage("Unspoilt uses Android's AccessibilityService permission to read the text shown in the TikTok and YouTube apps, such as comments, captions and video titles, so it can cover the ones that mention films you haven't seen.\n\n"
                        + "This happens only on your phone. Unspoilt doesn't store, share or send anything on your screen, and it ignores every other app.\n\n"
                        + "In Bunker mode it can also swipe to the next video or go back when you tap those buttons.\n\n"
                        + "On the next screen, tap Unspoilt and switch it on.")
                .setPositiveButton("Agree and continue", (d, w) -> openAccessibilitySettings())
                .setNegativeButton("Not now", null)
                .show();
    }

    private void openAccessibilitySettings() {
        startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS));
    }

    private void openAppInfo() {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null));
        startActivity(i);
    }

    private void editFilm(final List<SpoilerMatcher.Film> films, final int index) {
        final SpoilerMatcher.Film f = films.get(index);
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(dp(20), dp(8), dp(20), 0);
        form.addView(text("Words to block (comma-separated)", 13, MUTED));
        final EditText kw = new EditText(this);
        kw.setText(SpoilerMatcher.joinForEditing(f.keywords));
        kw.setMinLines(3);
        form.addView(kw);
        form.addView(text("Extra words for Bunker mode", 13, MUTED));
        final EditText fr = new EditText(this);
        fr.setText(SpoilerMatcher.joinForEditing(f.franchise));
        fr.setMinLines(2);
        form.addView(fr);
        ScrollView sv = new ScrollView(this);
        sv.addView(form);

        new AlertDialog.Builder(this)
                .setTitle(f.title)
                .setView(sv)
                .setPositiveButton("Save", (d, w) -> {
                    List<SpoilerMatcher.Film> copy = new ArrayList<>(films);
                    copy.set(index, new SpoilerMatcher.Film(f.title,
                            SpoilerMatcher.split(kw.getText().toString(), ","),
                            SpoilerMatcher.split(fr.getText().toString(), ",")));
                    prefs.setFilms(copy);
                    render();
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    // ---------- Small UI helpers ----------

    private TextView text(String s, int sp, int color) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setPadding(0, dp(4), 0, dp(4));
        return t;
    }

    private TextView heading(String s) {
        TextView t = text(s.toUpperCase(), 13, MUTED);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setPadding(0, dp(22), 0, dp(6));
        return t;
    }

    private LinearLayout card() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(dp(16), dp(14), dp(16), dp(14));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.WHITE);
        bg.setCornerRadius(dp(14));
        bg.setStroke(dp(1), Color.rgb(231, 229, 228));
        c.setBackground(bg);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(12);
        c.setLayoutParams(lp);
        return c;
    }

    private Button button(String label, View.OnClickListener onClick) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(ORANGE);
        bg.setCornerRadius(dp(10));
        b.setBackground(bg);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(48));
        lp.topMargin = dp(10);
        b.setLayoutParams(lp);
        b.setOnClickListener(onClick);
        return b;
    }

    private Button smallButton(String label, View.OnClickListener onClick) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(ORANGE);
        b.setBackgroundColor(Color.TRANSPARENT);
        b.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        b.setOnClickListener(onClick);
        return b;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
