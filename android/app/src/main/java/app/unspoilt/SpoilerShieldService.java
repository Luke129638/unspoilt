package app.unspoilt;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Reads the text on screen in the TikTok and YouTube apps and draws covers over
 * anything that mentions a film on the watchlist. Everything happens on the phone:
 * no screen text is stored or sent anywhere.
 */
public class SpoilerShieldService extends AccessibilityService {

    /** TikTok (two package names in different regions) and YouTube. */
    static final Set<String> TARGET_APPS = new HashSet<>(Arrays.asList(
            "com.zhiliaoapp.musically", "com.ss.android.ugc.trill", "com.google.android.youtube"));

    private static final long SCAN_DELAY_MS = 120;
    private static final int MAX_NODES = 2500;
    private static final int MAX_COVERS = 30;
    private static final int ORANGE = Color.rgb(234, 88, 12);
    private static final int DARK = Color.rgb(28, 25, 23);

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable scanTask = this::scan;
    private final Map<String, View> covers = new HashMap<>();
    private final Map<String, WindowManager.LayoutParams> coverParams = new HashMap<>();
    private final Set<String> revealed = new HashSet<>();

    private WindowManager windowManager;
    private Prefs prefs;
    private List<SpoilerMatcher.Film> films = new ArrayList<>();
    private boolean enabled = true;
    private boolean bunker = false;

    private View bunkerCover;
    private WindowManager.LayoutParams bunkerParams;
    private String bunkerKey;
    private String bunkerRevealedKey;
    private boolean weMuted = false;

    private final SharedPreferences.OnSharedPreferenceChangeListener prefsListener = (sp, key) -> {
        loadPrefs();
        revealed.clear();
        removeAllCovers();
        scheduleScan();
    };

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        prefs = new Prefs(this);
        loadPrefs();
        prefs.raw().registerOnSharedPreferenceChangeListener(prefsListener);
    }

    private void loadPrefs() {
        films = prefs.films();
        enabled = prefs.enabled();
        bunker = prefs.bunker();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        CharSequence pkg = event.getPackageName();
        if (pkg == null || getPackageName().contentEquals(pkg)) return; // ignore our own covers

        if (!TARGET_APPS.contains(pkg.toString())) {
            // The user left TikTok/YouTube: take everything down straight away.
            if (event.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) removeAllCovers();
            return;
        }

        // Move covers with the content while scrolling, so spoilers don't peek out.
        if (event.getEventType() == AccessibilityEvent.TYPE_VIEW_SCROLLED && Build.VERSION.SDK_INT >= 28) {
            int dy = event.getScrollDeltaY();
            if (dy != 0) shiftCovers(-dy);
        }
        scheduleScan();
    }

    private void scheduleScan() {
        handler.removeCallbacks(scanTask);
        handler.postDelayed(scanTask, SCAN_DELAY_MS);
    }

    // ---------- Reading the screen ----------

    private static final class Item {
        final String text;
        final Rect bounds;

        Item(String text, Rect bounds) {
            this.text = text;
            this.bounds = bounds;
        }
    }

    private void scan() {
        if (windowManager == null) return;
        if (!enabled || films.isEmpty()) {
            removeAllCovers();
            return;
        }
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return; // screen is changing; try again on the next event
        CharSequence pkg = root.getPackageName();
        if (pkg == null || !TARGET_APPS.contains(pkg.toString())) {
            removeAllCovers();
            return;
        }

        List<Item> items = collectText(root);

        // Bunker mode: anything on screen about the film or franchise covers the whole screen.
        if (bunker) {
            for (Item item : items) {
                SpoilerMatcher.Verdict v = SpoilerMatcher.checkBroad(item.text, films);
                if (v == null) continue;
                String key = v.film + "|" + item.text;
                if (key.equals(bunkerRevealedKey)) break; // user chose "Show anyway" for this video
                showBunkerCover(v, key);
                removeCommentCovers();
                return;
            }
        }
        hideBunkerCover();

        // Normal mode: cover each piece of text that mentions a film.
        Map<String, Item> wanted = new HashMap<>();
        for (Item item : items) {
            if (wanted.size() >= MAX_COVERS) break;
            if (revealed.contains(item.text)) continue;
            SpoilerMatcher.Verdict v = bunker
                    ? SpoilerMatcher.checkBroad(item.text, films)
                    : SpoilerMatcher.check(item.text, films);
            if (v != null) wanted.put(item.text + "@" + item.bounds.flattenToString(), item);
        }
        updateCommentCovers(wanted);
    }

    private List<Item> collectText(AccessibilityNodeInfo root) {
        List<Item> items = new ArrayList<>();
        ArrayDeque<AccessibilityNodeInfo> stack = new ArrayDeque<>();
        stack.push(root);
        int visited = 0;
        while (!stack.isEmpty() && visited < MAX_NODES) {
            AccessibilityNodeInfo node = stack.pop();
            visited++;
            if (!node.isVisibleToUser()) continue;
            CharSequence text = node.getText();
            if (text == null || text.length() < 4) text = node.getContentDescription();
            if (text != null && text.length() >= 4 && !node.isEditable()) {
                Rect r = new Rect();
                node.getBoundsInScreen(r);
                if (r.width() > 0 && r.height() > 0) items.add(new Item(text.toString(), r));
            }
            for (int i = node.getChildCount() - 1; i >= 0; i--) {
                AccessibilityNodeInfo child = node.getChild(i);
                if (child != null) stack.push(child);
            }
        }
        return items;
    }

    // ---------- Covers over single comments ----------

    private WindowManager.LayoutParams overlayParams(int width, int height) {
        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                width, height,
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.START;
        if (Build.VERSION.SDK_INT >= 28) {
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        if (Build.VERSION.SDK_INT >= 30) lp.setFitInsetsTypes(0);
        return lp;
    }

    private void updateCommentCovers(Map<String, Item> wanted) {
        Iterator<Map.Entry<String, View>> it = covers.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, View> e = it.next();
            if (!wanted.containsKey(e.getKey())) {
                safeRemove(e.getValue());
                coverParams.remove(e.getKey());
                it.remove();
            }
        }
        for (Map.Entry<String, Item> e : wanted.entrySet()) {
            String key = e.getKey();
            Rect r = e.getValue().bounds;
            View existing = covers.get(key);
            WindowManager.LayoutParams lp = coverParams.get(key);
            if (existing != null && lp != null) {
                if (lp.x != r.left || lp.y != r.top) {
                    lp.x = r.left;
                    lp.y = r.top;
                    safeUpdate(existing, lp);
                }
                continue;
            }
            lp = overlayParams(r.width(), r.height());
            lp.x = r.left;
            lp.y = r.top;
            View cover = makeCommentCover(e.getValue().text);
            try {
                windowManager.addView(cover, lp);
                covers.put(key, cover);
                coverParams.put(key, lp);
            } catch (RuntimeException ignored) {
                // The window manager can refuse while the screen is changing; next scan retries.
            }
        }
    }

    private View makeCommentCover(final String text) {
        TextView v = new TextView(this);
        v.setText("Spoiler hidden · tap to show");
        v.setTextColor(Color.rgb(254, 215, 170));
        v.setTextSize(12);
        v.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        v.setPadding(dp(10), 0, dp(10), 0);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(DARK);
        bg.setCornerRadius(dp(6));
        bg.setStroke(dp(1), ORANGE);
        v.setBackground(bg);
        v.setOnClickListener(view -> {
            revealed.add(text);
            scheduleScan();
        });
        return v;
    }

    private void shiftCovers(int dy) {
        for (Map.Entry<String, View> e : covers.entrySet()) {
            WindowManager.LayoutParams lp = coverParams.get(e.getKey());
            if (lp == null) continue;
            lp.y += dy;
            safeUpdate(e.getValue(), lp);
        }
    }

    private void removeCommentCovers() {
        for (View v : covers.values()) safeRemove(v);
        covers.clear();
        coverParams.clear();
    }

    // ---------- Bunker mode: full-screen cover ----------

    private void showBunkerCover(SpoilerMatcher.Verdict v, String key) {
        if (bunkerCover != null && key.equals(bunkerKey)) return;
        hideBunkerCover();
        bunkerKey = key;

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(DARK);
        box.setPadding(dp(28), dp(28), dp(28), dp(28));
        box.setClickable(true); // swallow taps so the video underneath can't be used

        TextView title = new TextView(this);
        title.setText("Bunker mode");
        title.setTextColor(ORANGE);
        title.setTextSize(22);
        title.setGravity(Gravity.CENTER);
        box.addView(title);

        TextView body = new TextView(this);
        body.setText("This looks like it's about " + v.film + ".\n(It mentions \u201C" + v.term + "\u201D.)");
        body.setTextColor(Color.WHITE);
        body.setTextSize(16);
        body.setGravity(Gravity.CENTER);
        body.setPadding(0, dp(12), 0, dp(24));
        box.addView(body);

        box.addView(bunkerButton("Next video", view -> swipeToNext()));
        box.addView(bunkerButton("Go back", view -> performGlobalAction(GLOBAL_ACTION_BACK)));
        box.addView(bunkerButton("Show anyway", view -> {
            bunkerRevealedKey = bunkerKey;
            hideBunkerCover();
        }));

        bunkerParams = overlayParams(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT);
        try {
            windowManager.addView(box, bunkerParams);
            bunkerCover = box;
            mute(true);
        } catch (RuntimeException ignored) {
            bunkerKey = null;
        }
    }

    private Button bunkerButton(String label, View.OnClickListener onClick) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(ORANGE);
        bg.setCornerRadius(dp(10));
        b.setBackground(bg);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(220), dp(48));
        lp.topMargin = dp(10);
        b.setLayoutParams(lp);
        b.setOnClickListener(onClick);
        return b;
    }

    /** Swipe up to the next video. The cover stays visible but lets the swipe through. */
    private void swipeToNext() {
        if (bunkerCover == null || bunkerParams == null) return;
        bunkerParams.flags |= WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
        safeUpdate(bunkerCover, bunkerParams);

        DisplayMetrics dm = getResources().getDisplayMetrics();
        Path path = new Path();
        path.moveTo(dm.widthPixels / 2f, dm.heightPixels * 0.75f);
        path.lineTo(dm.widthPixels / 2f, dm.heightPixels * 0.25f);
        GestureDescription gesture = new GestureDescription.Builder()
                .addStroke(new GestureDescription.StrokeDescription(path, 0, 250))
                .build();
        dispatchGesture(gesture, null, null);

        handler.postDelayed(() -> {
            if (bunkerCover != null && bunkerParams != null) {
                bunkerParams.flags &= ~WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
                safeUpdate(bunkerCover, bunkerParams);
            }
            bunkerKey = null; // force a fresh decision for the new video
            scan();
        }, 700);
    }

    private void hideBunkerCover() {
        if (bunkerCover != null) safeRemove(bunkerCover);
        bunkerCover = null;
        bunkerParams = null;
        bunkerKey = null;
        mute(false);
    }

    /** Mute the video's sound while the Bunker cover is up, and only undo our own mute. */
    private void mute(boolean on) {
        AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
        if (am == null) return;
        try {
            if (on && !weMuted) {
                am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_MUTE, 0);
                weMuted = true;
            } else if (!on && weMuted) {
                am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, 0);
                weMuted = false;
            }
        } catch (SecurityException ignored) {
            // Some phones block this in Do Not Disturb; the cover still works.
        }
    }

    // ---------- Housekeeping ----------

    private void removeAllCovers() {
        removeCommentCovers();
        hideBunkerCover();
    }

    private void safeRemove(View v) {
        try {
            windowManager.removeView(v);
        } catch (RuntimeException ignored) {
            // already gone
        }
    }

    private void safeUpdate(View v, WindowManager.LayoutParams lp) {
        try {
            windowManager.updateViewLayout(v, lp);
        } catch (RuntimeException ignored) {
            // already gone
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    public void onInterrupt() {
        removeAllCovers();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(scanTask);
        if (prefs != null) prefs.raw().unregisterOnSharedPreferenceChangeListener(prefsListener);
        if (windowManager != null) removeAllCovers();
        super.onDestroy();
    }
}
