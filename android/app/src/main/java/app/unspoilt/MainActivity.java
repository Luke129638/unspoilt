package app.unspoilt;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ComponentName;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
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
 * The settings screen: deep blue-black, a blue glow rising from the bottom, Inter set tight,
 * pill buttons and glowing rounded panels.
 */
public class MainActivity extends Activity {

    private static final int GREEN = Color.rgb(74, 222, 128);

    private Prefs prefs;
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

        ScrollView scroll = new ScrollView(this);
        scroll.setBackground(screenBackground());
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
        root.setPadding(dp(22), insetTop + dp(28), dp(22), insetBottom + dp(48));
    }

    @Override
    protected void onResume() {
        super.onResume();
        render(); // the user may be back from Settings with the service switched on
        refreshCatalog();
        refreshLicense();
    }

    /** Blue-black, with a wide blue glow rising from the bottom of the screen. */
    private Drawable screenBackground() {
        GradientDrawable base = new GradientDrawable();
        base.setColor(Style.INK);
        GradientDrawable glow = new GradientDrawable();
        glow.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        glow.setColors(new int[]{Color.argb(120, 70, 85, 240), Color.argb(36, 70, 85, 240), Color.argb(0, 70, 85, 240)});
        glow.setGradientCenter(0.5f, 1.0f);
        glow.setGradientRadius(getResources().getDisplayMetrics().widthPixels * 1.15f);
        return new LayerDrawable(new Drawable[]{base, glow});
    }

    private void render() {
        root.removeAllViews();

        // ----- Header: logo mark and name -----
        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        ImageView mark = new ImageView(this);
        mark.setImageResource(R.mipmap.ic_launcher);
        GradientDrawable markShape = new GradientDrawable();
        markShape.setColor(Style.INK);
        markShape.setCornerRadius(dp(12));
        mark.setBackground(markShape);
        mark.setClipToOutline(true);
        header.addView(mark, new LinearLayout.LayoutParams(dp(40), dp(40)));
        TextView name = Style.text(this, "Unspoilt", 22, Style.PAPER, Style.display(this));
        name.setLetterSpacing(-0.02f);
        name.setPadding(dp(12), 0, 0, 0);
        header.addView(name);
        root.addView(header);

        // ----- Hero -----
        boolean on = isServiceOn();
        LinearLayout pillRow = new LinearLayout(this);
        pillRow.setGravity(Gravity.CENTER_HORIZONTAL);
        pillRow.setPadding(0, dp(56), 0, dp(22));
        pillRow.addView(statusPill(on));
        root.addView(pillRow);

        TextView hero = Style.title(this, "See the clips.\nSkip the spoilers.", 40);
        hero.setGravity(Gravity.CENTER);
        root.addView(hero);

        TextView lede = Style.text(this, "Unspoilt covers spoilers inside TikTok and YouTube for the films you haven\u2019t seen yet.", 17, Style.STONE, Style.regular(this));
        lede.setGravity(Gravity.CENTER);
        lede.setPadding(dp(8), dp(16), dp(8), dp(28));
        root.addView(lede);

        if (on) {
            root.addView(Style.secondary(this, "Accessibility settings", v -> openAccessibilitySettings()), pillLp(0));
        } else {
            root.addView(Style.primary(this, "Turn on protection", v -> showDisclosure()), pillLp(0));
            TextView help = Style.text(this, "If Android says \u201Crestricted setting\u201D, open app info, tap \u22EE in the top corner, choose Allow restricted settings, then try again.", 14, Style.MUTED, Style.regular(this));
            help.setGravity(Gravity.CENTER);
            help.setPadding(dp(8), dp(18), dp(8), 0);
            root.addView(help);
            root.addView(Style.secondary(this, "Open app info", v -> openAppInfo()), pillLp(14));
        }

        // ----- Plan: free week, beta, paid or paused -----
        prefs.startTrial(this);
        final Access.Result acc = prefs.access();
        LinearLayout plan = panel(36);
        TextView planTitle = Style.text(this, Access.text(acc), 18, "paused".equals(acc.kind) ? Style.PAPER : Style.PAPER, Style.semibold(this));
        plan.addView(planTitle);
        String planSub = "paused".equals(acc.kind)
                ? "Unspoilt has stopped covering spoilers. Unlock it for \u00A35 for one month, or \u00A33 a month."
                : "new".equals(acc.kind) ? "Add a card on our website and you\u2019ll get an unlock code to enter here. Free for 7 days, then \u00A33 a month unless you cancel."
                : "paid".equals(acc.kind) ? "Thanks for supporting Unspoilt. Your code: " + prefs.accessState().license.code
                : "beta".equals(acc.kind) ? "Thanks for testing Unspoilt early. Plans start at \u00A33 a month."
                : "Everything is unlocked during your free week.";
        TextView planText = Style.text(this, planSub, 15, Style.STONE, Style.regular(this));
        planText.setPadding(0, dp(6), 0, 0);
        plan.addView(planText);
        if (!"paid".equals(acc.kind)) {
            plan.addView(Style.primary(this, "new".equals(acc.kind) ? "Try free for 7 days" : "Get Unspoilt \u00B7 from \u00A33", v -> openUrl(Access.PLANS_URL)), pillLp(16));
        }
        plan.addView(Style.secondary(this, "paid".equals(acc.kind) ? "Use a different code" : "I have a code", v -> enterCode()), pillLp(10));
        root.addView(plan);

        // ----- Modes -----
        LinearLayout modes = panel(36);
        modes.addView(toggle("Filtering", "Covers a comment section if any comment spoils your films, plus captions and videos that mention them. Clean sections stay open.",
                prefs.enabled(), checked -> prefs.setEnabled(checked)));
        View divider = new View(this);
        divider.setBackgroundColor(Style.HAIRLINE);
        LinearLayout.LayoutParams divLp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1));
        divLp.topMargin = dp(18);
        divLp.bottomMargin = dp(18);
        modes.addView(divider, divLp);
        modes.addView(toggle("Bunker mode", "Black out every video about these films or their franchise and mute it. Swipe to skip. Every comments section is covered too.",
                prefs.bunker(), checked -> prefs.setBunker(checked)));
        root.addView(modes);

        // ----- Films -----
        TextView filmsTitle = Style.title(this, "Films you haven\u2019t seen", 24);
        filmsTitle.setPadding(dp(4), dp(40), 0, dp(2));
        root.addView(filmsTitle);

        final List<SpoilerMatcher.Film> films = prefs.films();
        if (films.isEmpty()) {
            TextView empty = Style.text(this, "Add a film below to start hiding spoilers.", 16, Style.STONE, Style.regular(this));
            empty.setPadding(dp(4), dp(8), 0, 0);
            root.addView(empty);
        }
        for (int i = 0; i < films.size(); i++) {
            final int index = i;
            SpoilerMatcher.Film f = films.get(i);
            LinearLayout row = panel(14);
            TextView title = Style.text(this, f.title, 19, Style.PAPER, Style.semibold(this));
            title.setLetterSpacing(-0.01f);
            row.addView(title);
            TextView count = Style.text(this, f.normalCount() + " words blocked" + (f.bunkerCount() == 0 ? "" : ", plus " + f.bunkerCount() + " in Bunker mode"), 15, Style.STONE, Style.regular(this));
            count.setPadding(0, dp(4), 0, 0);
            row.addView(count);
            LinearLayout actions = new LinearLayout(this);
            actions.setOrientation(LinearLayout.HORIZONTAL);
            actions.setPadding(0, dp(10), 0, 0);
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
        LinearLayout.LayoutParams fieldLp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(56));
        fieldLp.topMargin = dp(18);
        root.addView(newTitle, fieldLp);
        final TextView addStatus = Style.text(this, "", 14, Style.STONE, Style.regular(this));
        addStatus.setPadding(dp(4), dp(10), dp(4), 0);
        addStatus.setVisibility(View.GONE);
        final Button addBtn = Style.primary(this, "Add film", null);
        addBtn.setOnClickListener(v -> {
            final String t = newTitle.getText().toString().trim();
            if (t.isEmpty()) return;
            addBtn.setEnabled(false);
            addStatus.setText("Finding words for \u201C" + t + "\u201D\u2026");
            addStatus.setVisibility(View.VISIBLE);
            new Thread(() -> {
                FilmCatalog.Words found = null;
                try {
                    FilmCatalog.Entry e = FilmCatalog.resolve(t, FilmCatalog.downloadIndex());
                    if (e != null) found = FilmCatalog.downloadFilm(e.id);
                } catch (Exception ignored) {
                    // Offline or the site is down: fall back to the built-in words.
                }
                final FilmCatalog.Words w = found;
                runOnUiThread(() -> addFilm(t, w));
            }).start();
        });
        root.addView(addBtn, pillLp(12));
        root.addView(addStatus);

        TextView privacy = Style.text(this, "Unspoilt reads text only inside TikTok and YouTube. On videos about your films, the comments and caption are sent to Unspoilt\u2019s server for an AI spoiler check, without your name or account. It also goes online for film word lists and to check your unlock code.", 14, Style.MUTED, Style.regular(this));
        privacy.setGravity(Gravity.CENTER);
        privacy.setPadding(dp(8), dp(40), dp(8), 0);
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
                        + "Most of this happens on your phone. When a video is about one of your films, its comments and caption, your film list and a random device ID are sent to Unspoilt\u2019s server, where Anthropic\u2019s Claude AI checks them for spoilers. Your name and account aren\u2019t sent, and Unspoilt doesn\u2019t store the comments. It ignores every other app.\n\n"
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

    private void openUrl(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception ignored) { }
    }

    private void enterCode() {
        final EditText input = new EditText(this);
        input.setHint("ABCD-EFGH-JKLM");
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS);
        input.setTextColor(Style.PAPER);
        input.setHintTextColor(Style.MUTED);
        LinearLayout box = new LinearLayout(this);
        box.setPadding(dp(24), dp(8), dp(24), 0);
        box.addView(input, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        dialog().setTitle("Enter your unlock code")
                .setMessage("It's on the page you saw after paying. One code works on up to 3 devices.")
                .setView(box)
                .setPositiveButton("Unlock", (d, w) -> {
                    final String code = input.getText().toString().trim();
                    if (code.isEmpty()) return;
                    final String device = prefs.deviceId();
                    new Thread(() -> {
                        String msg;
                        try {
                            Access.License lic = Access.checkCode(code, device);
                            if (lic.active) {
                                prefs.setLicense(lic);
                                msg = null;
                            } else {
                                msg = "That code's plan has ended. Buy a new month to unlock again.";
                            }
                        } catch (Exception e) {
                            msg = e.getMessage() != null ? e.getMessage() : "Couldn't check the code. Are you online?";
                        }
                        final String m = msg;
                        runOnUiThread(() -> {
                            if (isFinishing()) return;
                            render();
                            dialog().setTitle(m == null ? "Unlocked" : "Couldn\u2019t unlock")
                                    .setMessage(m == null ? "Thank you for supporting Unspoilt!" : m)
                                    .setPositiveButton("OK", null).show();
                        });
                    }).start();
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    /** Re-check a saved code about twice a day, for renewals and cancellations. */
    private void refreshLicense() {
        final Access.State st = prefs.accessState();
        if (st.license == null || System.currentTimeMillis() - st.license.checkedAt < 12 * 3600_000L) return;
        final String device = prefs.deviceId();
        new Thread(() -> {
            try {
                final Access.License lic = Access.checkCode(st.license.code, device);
                runOnUiThread(() -> { prefs.setLicense(lic); if (!isFinishing()) render(); });
            } catch (Exception ignored) {
                // Offline: the saved code keeps working for up to 14 days.
            }
        }).start();
    }

    private void addFilm(String typed, FilmCatalog.Words found) {
        if (isFinishing()) return;
        List<SpoilerMatcher.Film> copy = new ArrayList<>(prefs.films());
        String title = found != null && !found.title.isEmpty() ? found.title : typed;
        String key = String.join(" ", FilmCatalog.titleKey(title));
        for (int i = 0; i < copy.size(); i++) {
            SpoilerMatcher.Film f = copy.get(i);
            boolean sameId = found != null && !f.catalogId.isEmpty() && f.catalogId.equals(found.id);
            if (sameId || (!key.isEmpty() && key.equals(String.join(" ", FilmCatalog.titleKey(f.title))))) {
                if (found != null && f.catalogId.isEmpty()) {
                    copy.set(i, f.withCatalog(found, System.currentTimeMillis()));
                    prefs.setFilms(copy);
                    render();
                }
                dialog().setTitle("Already on your list")
                        .setMessage("\u201C" + f.title + "\u201D is already being blocked, so it wasn't added twice.")
                        .setPositiveButton("OK", null)
                        .show();
                return;
            }
        }
        SpoilerMatcher.Film added = SpoilerMatcher.withPresets(title, new ArrayList<>());
        if (found != null) added = added.withCatalog(found, System.currentTimeMillis());
        copy.add(added);
        prefs.setFilms(copy);
        render();
        if (found != null) {
            dialog().setTitle("Found " + title)
                    .setMessage(added.normalCount() + " words will be blocked, from character and cast names to places and hashtags."
                            + (added.bunkerCount() > 0 ? " Bunker mode adds " + added.bunkerCount() + " broader words." : "")
                            + "\n\nThe list stays hidden so it can't spoil anything, and it updates by itself.")
                    .setPositiveButton("OK", null)
                    .show();
        } else if (added.keywords.isEmpty()) {
            dialog().setTitle("Not in our list yet")
                    .setMessage("Unspoilt will block \u201C" + typed + "\u201D. It isn't in Unspoilt's film list yet (or you're offline), so for better protection add character and actor names with Edit words.")
                    .setPositiveButton("OK", null)
                    .show();
        }
    }

    /** Fetch newer catalog lists for films added earlier, at most once a day each. */
    private void refreshCatalog() {
        final List<SpoilerMatcher.Film> films = prefs.films();
        final long now = System.currentTimeMillis();
        boolean due = false;
        for (SpoilerMatcher.Film f : films) if (!f.catalogId.isEmpty() && now - f.autoChecked > 86_400_000L) due = true;
        if (!due) return;
        new Thread(() -> {
            List<SpoilerMatcher.Film> out = new ArrayList<>();
            boolean changed = false;
            for (SpoilerMatcher.Film f : films) {
                if (!f.catalogId.isEmpty() && now - f.autoChecked > 86_400_000L) {
                    try {
                        FilmCatalog.Words w = FilmCatalog.downloadFilm(f.catalogId);
                        if (w != null) { out.add(f.withCatalog(w, now)); changed = true; continue; }
                    } catch (Exception ignored) { }
                }
                out.add(f);
            }
            if (!changed) return;
            runOnUiThread(() -> {
                // Only save if the list wasn't changed meanwhile.
                if (SpoilerMatcher.encode(prefs.films()).equals(SpoilerMatcher.encode(films))) {
                    prefs.setFilms(out);
                    if (!isFinishing()) render();
                }
            });
        }).start();
    }

    private void editFilm(final List<SpoilerMatcher.Film> films, final int index) {
        final SpoilerMatcher.Film f = films.get(index);
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(dp(22), dp(8), dp(22), 0);
        form.addView(Style.text(this, "Words to block, separated by commas", 14, Style.STONE, Style.regular(this)));
        final EditText kw = field(null);
        kw.setText(SpoilerMatcher.joinForEditing(f.keywords));
        kw.setMinLines(3);
        kw.setSingleLine(false);
        kw.setPadding(dp(16), dp(12), dp(16), dp(12));
        roundField(kw, 18);
        form.addView(kw);
        TextView frLabel = Style.text(this, "Extra words for Bunker mode", 14, Style.STONE, Style.regular(this));
        frLabel.setPadding(0, dp(16), 0, 0);
        form.addView(frLabel);
        final EditText fr = field(null);
        fr.setText(SpoilerMatcher.joinForEditing(f.franchise));
        fr.setMinLines(2);
        fr.setSingleLine(false);
        fr.setPadding(dp(16), dp(12), dp(16), dp(12));
        roundField(fr, 18);
        form.addView(fr);
        if (!f.autoKeywords.isEmpty() || !f.autoFranchise.isEmpty()) {
            TextView note = Style.text(this, "Plus " + (f.autoKeywords.size() + f.autoFranchise.size())
                    + " words from Unspoilt's list for this film. They're hidden here so the list can't spoil anything, and they update by themselves.", 13, Style.MUTED, Style.regular(this));
            note.setPadding(0, dp(14), 0, 0);
            form.addView(note);
        }
        ScrollView sv = new ScrollView(this);
        sv.addView(form);

        dialog().setTitle(f.title)
                .setView(sv)
                .setPositiveButton("Save words", (d, w) -> {
                    List<SpoilerMatcher.Film> copy = new ArrayList<>(films);
                    copy.set(index, f.withOwnWords(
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

    /** "● Protection is on": an outlined pill, like a status badge. */
    private View statusPill(boolean on) {
        LinearLayout pill = new LinearLayout(this);
        pill.setOrientation(LinearLayout.HORIZONTAL);
        pill.setGravity(Gravity.CENTER_VERTICAL);
        pill.setPadding(dp(16), dp(9), dp(18), dp(9));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Style.CARD);
        bg.setCornerRadius(dp(999));
        bg.setStroke(dp(1), Color.argb(60, 244, 246, 251));
        pill.setBackground(bg);
        View dot = new View(this);
        GradientDrawable dotBg = new GradientDrawable();
        dotBg.setShape(GradientDrawable.OVAL);
        dotBg.setColor(on ? GREEN : Style.ACCENT);
        dot.setBackground(dotBg);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(8), dp(8));
        dotLp.rightMargin = dp(10);
        pill.addView(dot, dotLp);
        pill.addView(Style.text(this, on ? "Protection is on" : "Protection is off", 15, Style.PAPER, Style.medium(this)));
        return pill;
    }

    private interface OnToggle {
        void changed(boolean checked);
    }

    private View toggle(String label, String detail, boolean checked, OnToggle onToggle) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        if ("Bunker mode".equals(label)) {
            TextView rec = Style.text(this, "We recommend", 12, Style.PAPER, Style.semibold(this));
            rec.setPadding(dp(10), dp(4), dp(10), dp(4));
            android.graphics.drawable.GradientDrawable pill = new android.graphics.drawable.GradientDrawable();
            pill.setColor(Style.ACCENT);
            pill.setCornerRadius(dp(99));
            rec.setBackground(pill);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.bottomMargin = dp(8);
            box.addView(rec, lp);
        }
        Switch sw = new Switch(this);
        sw.setText(label);
        sw.setTextSize(19);
        sw.setTextColor(Style.PAPER);
        sw.setTypeface(Style.semibold(this));
        sw.setChecked(checked);
        int[][] states = {new int[]{android.R.attr.state_checked}, new int[]{}};
        sw.setThumbTintList(new ColorStateList(states, new int[]{Color.WHITE, Style.STONE}));
        sw.setTrackTintList(new ColorStateList(states, new int[]{Style.ACCENT, Color.rgb(44, 49, 64)}));
        sw.setOnCheckedChangeListener((b, isChecked) -> onToggle.changed(isChecked));
        box.addView(sw);
        TextView d = Style.text(this, detail, 15, Style.STONE, Style.regular(this));
        d.setPadding(0, dp(6), dp(56), 0);
        box.addView(d);
        return box;
    }

    /** A rounded, glowing panel. */
    private LinearLayout panel(int topMarginDp) {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(dp(20), dp(20), dp(20), dp(20));
        c.setBackground(Style.glowPanel(this, Style.round(this, 24), 0.55f));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(topMarginDp);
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
        e.setPadding(dp(20), 0, dp(20), 0);
        roundField(e, 999);
        return e;
    }

    private void roundField(EditText e, int radiusDp) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Style.CARD);
        bg.setCornerRadius(dp(radiusDp));
        bg.setStroke(dp(1), Style.GLOW_EDGE);
        e.setBackground(bg);
    }

    private Button link(String label, View.OnClickListener onClick) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(15);
        b.setTypeface(Style.semibold(this));
        b.setTextColor(Style.ACCENT);
        b.setBackgroundColor(Color.TRANSPARENT);
        b.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        b.setPadding(0, 0, dp(24), 0);
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        b.setOnClickListener(onClick);
        return b;
    }

    private LinearLayout.LayoutParams pillLp(int topMarginDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(56));
        lp.topMargin = dp(topMarginDp);
        return lp;
    }

    private int dp(float value) {
        return Style.dp(this, value);
    }
}
