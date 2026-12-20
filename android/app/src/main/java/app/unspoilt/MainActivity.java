package app.unspoilt;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ComponentName;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

/**
 * The settings screen, styled as a dark cinema: one glowing marquee title,
 * everything else quiet.
 */
public class MainActivity extends Activity {

    private static final int CARD = Color.rgb(36, 32, 30);
    private static final int HAIRLINE = Color.argb(28, 243, 233, 216);
    private static final int GREEN = Color.rgb(74, 222, 128);

    private Prefs prefs;
    private ScrollView scroll;
    private LinearLayout root;
    private int insetTop = 0;
    private int insetBottom = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = new Prefs(this);
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(Style.INK);
            getWindow().setNavigationBarColor(Style.INK);
        }

        scroll = new ScrollView(this);
        scroll.setBackground(cinemaBackground());
        scroll.setFillViewport(true);
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(root);
        setContentView(scroll);

        // Keep the content clear of the status bar and the gesture bar.
        scroll.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                insetTop = insets.getInsets(WindowInsets.Type.systemBars()).top;
                insetBottom = insets.getInsets(WindowInsets.Type.systemBars()).bottom;
            } else {
                insetTop = insets.getSystemWindowInsetTop();
                insetBottom = insets.getSystemWindowInsetBottom();
            }
            applyPadding();
            return insets;
        });
        applyPadding();
    }

    private void applyPadding() {
        root.setPadding(dp(24), insetTop + dp(56), dp(24), insetBottom + dp(40));
    }

    @Override
    protected void onResume() {
        super.onResume();
        render(); // the user may be back from Settings with the service switched on
    }

    /** Dark auditorium with a warm marquee glow spilling down from the top. */
    private Drawable cinemaBackground() {
        GradientDrawable base = new GradientDrawable();
        base.setColor(Style.INK);
        GradientDrawable glow = new GradientDrawable();
        glow.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        glow.setColors(new int[]{Color.argb(110, 234, 88, 12), Color.argb(30, 234, 88, 12), Color.argb(0, 234, 88, 12)});
        glow.setGradientCenter(0.5f, 0f);
        glow.setGradientRadius(getResources().getDisplayMetrics().widthPixels * 1.05f);
        return new LayerDrawable(new Drawable[]{base, glow});
    }

    private void render() {
        root.removeAllViews();

        // ----- Marquee -----
        ImageView icon = new ImageView(this);
        icon.setImageResource(R.mipmap.ic_launcher);
        GradientDrawable iconShape = new GradientDrawable();
        iconShape.setColor(Style.INK);
        iconShape.setCornerRadius(dp(18));
        icon.setBackground(iconShape);
        icon.setClipToOutline(true); // rounded corners, not a hard square
        LinearLayout.LayoutParams iconLp = new LinearLayout.LayoutParams(dp(64), dp(64));
        iconLp.bottomMargin = dp(18);
        root.addView(icon, iconLp);

        TextView title = text("Unspoilt", 52, Style.PAPER);
        title.setTypeface(Style.display(this));
        title.setShadowLayer(dp(18), 0, 0, Color.argb(200, 234, 88, 12)); // marquee glow
        title.setIncludeFontPadding(false);
        root.addView(title);

        TextView tagline = text("Keeps spoilers out of TikTok and YouTube until you\u2019ve seen the film.", 18, Style.STONE);
        tagline.setPadding(0, dp(10), 0, dp(8));
        root.addView(tagline);

        // ----- Protection status -----
        LinearLayout status = card();
        boolean on = isServiceOn();
        LinearLayout stateRow = new LinearLayout(this);
        stateRow.setOrientation(LinearLayout.HORIZONTAL);
        stateRow.setGravity(Gravity.CENTER_VERTICAL);
        View dot = new View(this);
        GradientDrawable dotBg = new GradientDrawable();
        dotBg.setShape(GradientDrawable.OVAL);
        dotBg.setColor(on ? GREEN : Style.EMBER);
        dot.setBackground(dotBg);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(10), dp(10));
        dotLp.rightMargin = dp(12);
        stateRow.addView(dot, dotLp);
        TextView state = text(on ? "Protection is on" : "Protection is off", 20, Style.PAPER);
        state.setTypeface(Style.semibold(this));
        stateRow.addView(state);
        status.addView(stateRow);

        if (on) {
            status.addView(body("Open TikTok or YouTube. Anything about your films is covered. Tap a cover to see what\u2019s underneath."));
            status.addView(Style.secondary(this, "Accessibility settings", v -> openAccessibilitySettings()), buttonLp());
        } else {
            status.addView(body("Unspoilt needs Android\u2019s accessibility permission to see and cover text in other apps."));
            status.addView(Style.primary(this, "Turn on protection", v -> showDisclosure()), buttonLp());
            TextView help = text("If Android says \u201Crestricted setting\u201D, open app info, tap \u22EE in the top corner, choose Allow restricted settings, then try again.", 14, Style.MUTED);
            help.setPadding(0, dp(16), 0, 0);
            status.addView(help);
            status.addView(Style.secondary(this, "Open app info", v -> openAppInfo()), buttonLp());
        }
        root.addView(status);

        // ----- Modes -----
        LinearLayout modes = card();
        modes.addView(toggle("Filtering", "Cover comments, captions and videos that mention your films.",
                prefs.enabled(), checked -> prefs.setEnabled(checked)));
        View divider = new View(this);
        divider.setBackgroundColor(HAIRLINE);
        LinearLayout.LayoutParams divLp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1));
        divLp.topMargin = dp(16);
        divLp.bottomMargin = dp(16);
        modes.addView(divider, divLp);
        modes.addView(toggle("Bunker mode", "Black out every video about these films or their franchise, mute it, and cover every comments section.",
                prefs.bunker(), checked -> prefs.setBunker(checked)));
        root.addView(modes);

        // ----- Films -----
        TextView filmsTitle = text("Films you haven\u2019t seen", 24, Style.PAPER);
        filmsTitle.setTypeface(Style.semibold(this));
        filmsTitle.setPadding(0, dp(36), 0, dp(4));
        root.addView(filmsTitle);

        final List<SpoilerMatcher.Film> films = prefs.films();
        if (films.isEmpty()) {
            root.addView(body("Add a film below to start hiding spoilers."));
        }
        for (int i = 0; i < films.size(); i++) {
            final int index = i;
            SpoilerMatcher.Film f = films.get(i);
            LinearLayout row = card();
            TextView name = text(f.title, 19, Style.PAPER);
            name.setTypeface(Style.semibold(this));
            row.addView(name);
            TextView count = text(f.keywords.size() + " words blocked" + (f.franchise.isEmpty() ? "" : ", plus " + f.franchise.size() + " in Bunker mode"), 15, Style.STONE);
            row.addView(count);
            LinearLayout actions = new LinearLayout(this);
            actions.setOrientation(LinearLayout.HORIZONTAL);
            actions.setPadding(0, dp(8), 0, 0);
            actions.addView(link("Edit words", v -> editFilm(films, index)));
            actions.addView(link("Remove", v -> {
                List<SpoilerMatcher.Film> copy = new ArrayList<>(films);
                copy.remove(index);
                prefs.setFilms(copy);
                render();
            }));
            row.addView(actions);
            root.addView(row);
        }

        final EditText newTitle = field("Add a film, e.g. Avengers: Secret Wars");
        LinearLayout.LayoutParams fieldLp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(54));
        fieldLp.topMargin = dp(16);
        root.addView(newTitle, fieldLp);
        root.addView(Style.primary(this, "Add film", v -> {
            String t = newTitle.getText().toString().trim();
            if (t.isEmpty()) return;
            List<SpoilerMatcher.Film> copy = new ArrayList<>(films);
            SpoilerMatcher.Film added = SpoilerMatcher.withPresets(t, new ArrayList<>());
            copy.add(added);
            prefs.setFilms(copy);
            render();
            if (added.keywords.isEmpty()) {
                dialog().setTitle("Add character names?")
                        .setMessage("Unspoilt will block \u201C" + t + "\u201D. For better protection, add character and actor names with Edit words.")
                        .setPositiveButton("OK", null)
                        .show();
            }
        }), buttonLp());

        TextView privacy = text("Unspoilt reads text only inside TikTok and YouTube, on your phone. Nothing on your screen is stored or sent anywhere.", 14, Style.MUTED);
        privacy.setPadding(0, dp(36), 0, 0);
        root.addView(privacy);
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
        dialog().setTitle("How Unspoilt uses accessibility")
                .setMessage("Unspoilt uses Android\u2019s AccessibilityService permission to read the text shown in the TikTok and YouTube apps, such as comments, captions and video titles, so it can cover the ones that mention films you haven\u2019t seen.\n\n"
                        + "This happens only on your phone. Unspoilt doesn\u2019t store, share or send anything on your screen, and it ignores every other app.\n\n"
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
        startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null)));
    }

    private void editFilm(final List<SpoilerMatcher.Film> films, final int index) {
        final SpoilerMatcher.Film f = films.get(index);
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(dp(22), dp(8), dp(22), 0);
        form.addView(text("Words to block, separated by commas", 14, Style.STONE));
        final EditText kw = field(null);
        kw.setText(SpoilerMatcher.joinForEditing(f.keywords));
        kw.setMinLines(3);
        kw.setSingleLine(false);
        form.addView(kw);
        TextView frLabel = text("Extra words for Bunker mode", 14, Style.STONE);
        frLabel.setPadding(0, dp(16), 0, 0);
        form.addView(frLabel);
        final EditText fr = field(null);
        fr.setText(SpoilerMatcher.joinForEditing(f.franchise));
        fr.setMinLines(2);
        fr.setSingleLine(false);
        form.addView(fr);
        ScrollView sv = new ScrollView(this);
        sv.addView(form);

        dialog().setTitle(f.title)
                .setView(sv)
                .setPositiveButton("Save words", (d, w) -> {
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

    // ---------- Building blocks ----------

    private AlertDialog.Builder dialog() {
        return new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert);
    }

    private interface OnToggle {
        void changed(boolean checked);
    }

    private View toggle(String label, String detail, boolean checked, OnToggle onToggle) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        Switch sw = new Switch(this);
        sw.setText(label);
        sw.setTextSize(19);
        sw.setTextColor(Style.PAPER);
        sw.setTypeface(Style.semibold(this));
        sw.setChecked(checked);
        int[][] states = {new int[]{android.R.attr.state_checked}, new int[]{}};
        sw.setThumbTintList(new ColorStateList(states, new int[]{Style.PAPER, Style.STONE}));
        sw.setTrackTintList(new ColorStateList(states, new int[]{Style.EMBER, Color.rgb(68, 64, 60)}));
        sw.setOnCheckedChangeListener((b, isChecked) -> onToggle.changed(isChecked));
        box.addView(sw);
        TextView d = text(detail, 15, Style.STONE);
        d.setPadding(0, dp(4), dp(56), 0);
        box.addView(d);
        return box;
    }

    private TextView text(String s, float sp, int color) {
        return Style.text(this, s, sp, color, Style.regular(this));
    }

    private TextView body(String s) {
        TextView t = text(s, 16, Style.STONE);
        t.setPadding(0, dp(8), 0, 0);
        return t;
    }

    private LinearLayout card() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(dp(20), dp(20), dp(20), dp(20));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(CARD);
        bg.setCornerRadius(dp(20));
        bg.setStroke(dp(1), HAIRLINE);
        c.setBackground(bg);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(16);
        c.setLayoutParams(lp);
        return c;
    }

    private EditText field(String hint) {
        EditText e = new EditText(this);
        if (hint != null) e.setHint(hint);
        e.setHintTextColor(Style.MUTED);
        e.setTextColor(Style.PAPER);
        e.setTextSize(17);
        e.setTypeface(Style.regular(this));
        e.setSingleLine(true);
        e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_WORDS);
        e.setPadding(dp(18), 0, dp(18), 0);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(CARD);
        bg.setCornerRadius(dp(16));
        bg.setStroke(dp(1), Color.argb(60, 243, 233, 216));
        e.setBackground(bg);
        return e;
    }

    private Button link(String label, View.OnClickListener onClick) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(16);
        b.setTypeface(Style.medium(this));
        b.setTextColor(Style.EMBER);
        b.setBackgroundColor(Color.TRANSPARENT);
        b.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        b.setPadding(0, 0, dp(24), 0);
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        b.setOnClickListener(onClick);
        return b;
    }

    private LinearLayout.LayoutParams buttonLp() {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(54));
        lp.topMargin = dp(18);
        return lp;
    }

    private int dp(float value) {
        return Style.dp(this, value);
    }
}
