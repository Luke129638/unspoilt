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
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Reads the text on screen in the TikTok and YouTube apps and covers anything that
 * mentions a film on the watchlist. Everything happens on the phone: no screen text
 * is stored or sent anywhere.
 *
 *  - Comments: if any visible comment mentions a film, the whole comments section is
 *    covered with one panel ("These comments contain spoilers"). It stays put while
 *    scrolling and until the comments are closed or the user taps "Show anyway".
 *  - Other lists (feeds, search results): the matching row is covered.
 *  - Bunker mode: the whole screen is covered and muted.
 */
public class SpoilerShieldService extends AccessibilityService {

    /** TikTok (two package names in different regions) and YouTube. */
    static final Set<String> TARGET_APPS = new HashSet<>(Arrays.asList(
            "com.zhiliaoapp.musically", "com.ss.android.ugc.trill", "com.google.android.youtube"));

    /** Headers that sit above a comments list: "Comments", "1,234 comments", "12.5K comments". */
    private static final Pattern COMMENTS_HEADER = Pattern.compile(
            "^\\s*([\\d.,]+\\s*[kKmM]?\\s+)?comments?\\b.*", Pattern.CASE_INSENSITIVE);

    private static final long SCAN_DELAY_MS = 120;
    private static final int MAX_NODES = 2500;
    private static final int MAX_ROW_COVERS = 20;
    private static final int ORANGE = Color.rgb(234, 88, 12);
    private static final int DARK = Color.rgb(28, 25, 23);
    private static final int FROSTED = Color.argb(246, 28, 25, 23);

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable scanTask = this::scan;

    // Row covers (feeds, captions): move with scrolling.
    private final Map<String, View> rowCovers = new HashMap<>();
    private final Map<String, WindowManager.LayoutParams> rowParams = new HashMap<>();
    private final Set<String> revealedTexts = new HashSet<>();

    // Comments-section covers: fixed to the comments list.
    private final Map<String, View> listCovers = new HashMap<>();
    private final Map<String, String> flaggedLists = new HashMap<>(); // list key -> film
    private final Set<String> revealedLists = new HashSet<>();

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
        revealedTexts.clear();
        revealedLists.clear();
        flaggedLists.clear();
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

        // Move row covers with the content while scrolling, so spoilers don't peek out.
        if (event.getEventType() == AccessibilityEvent.TYPE_VIEW_SCROLLED && Build.VERSION.SDK_INT >= 28) {
            int dy = event.getScrollDeltaY();
            if (dy != 0) shiftRowCovers(-dy);
        }
        scheduleScan();
    }

    private void scheduleScan() {
        handler.removeCallbacks(scanTask);
        handler.postDelayed(scanTask, SCAN_DELAY_MS);
    }

    // ---------- Reading the screen ----------

    /** A scrolling list on screen (comments, feed, search results...). */
    private static final class ListInfo {
        final Rect bounds;
        final String viewId;
        final String key;

        ListInfo(Rect bounds, String viewId) {
            this.bounds = bounds;
            this.viewId = viewId == null ? "" : viewId;
            this.key = this.viewId + "@" + bounds.flattenToString();
        }
    }

    /** A piece of visible text, with the list and row it sits in (if any). */
    private static final class Item {
        final String text;
        final Rect bounds;
        final ListInfo list;
        final Rect row;

        Item(String text, Rect bounds, ListInfo list, Rect row) {
            this.text = text;
            this.bounds = bounds;
            this.list = list;
            this.row = row;
        }
    }

    private static final class Frame {
        final AccessibilityNodeInfo node;
        final ListInfo list;
        final Rect row;

        Frame(AccessibilityNodeInfo node, ListInfo list, Rect row) {
            this.node = node;
            this.list = list;
            this.row = row;
        }
    }

    private final List<Item> items = new ArrayList<>();
    private final Map<String, ListInfo> lists = new HashMap<>();
    private AccessibilityNodeInfo biggestScroller;
    private int biggestScrollerArea;

    private void collect(AccessibilityNodeInfo root) {
        items.clear();
        lists.clear();
        biggestScroller = null;
        biggestScrollerArea = 0;

        ArrayDeque<Frame> stack = new ArrayDeque<>();
        stack.push(new Frame(root, null, null));
        int visited = 0;
        while (!stack.isEmpty() && visited < MAX_NODES) {
            Frame f = stack.pop();
            AccessibilityNodeInfo node = f.node;
            visited++;
            if (!node.isVisibleToUser()) continue;

            Rect r = new Rect();
            node.getBoundsInScreen(r);

            ListInfo childList = f.list;
            boolean isList = node.isScrollable() && r.width() > 0 && r.height() > 0;
            if (isList) {
                childList = new ListInfo(r, node.getViewIdResourceName());
                lists.put(childList.key, childList);
                int area = r.width() * r.height();
                if (area > biggestScrollerArea) {
                    biggestScrollerArea = area;
                    biggestScroller = node;
                }
            }

            CharSequence text = node.getText();
            if (text == null || text.length() < 4) text = node.getContentDescription();
            if (text != null && text.length() >= 4 && !node.isEditable() && r.width() > 0 && r.height() > 0) {
                items.add(new Item(text.toString(), r, f.list, f.row));
            }

            for (int i = node.getChildCount() - 1; i >= 0; i--) {
                AccessibilityNodeInfo child = node.getChild(i);
                if (child == null) continue;
                Rect childRow = f.row;
                if (isList) {
                    // A direct child of a list is one row (one comment, one video tile).
                    childRow = new Rect();
                    child.getBoundsInScreen(childRow);
                }
                stack.push(new Frame(child, childList, childRow));
            }
        }
    }

    /** Is this list a comments section? Checks its ID, then for a "Comments" header just above it. */
    private boolean isCommentsList(ListInfo list) {
        if (list.viewId.toLowerCase(Locale.ROOT).contains("comment")) return true;
        int above = dp(170);
        for (Item it : items) {
            if (it.text.length() > 40 || !COMMENTS_HEADER.matcher(it.text).matches()) continue;
            boolean nearTop = it.bounds.bottom >= list.bounds.top - above && it.bounds.top <= list.bounds.top + dp(60);
            boolean overlaps = it.bounds.right > list.bounds.left && it.bounds.left < list.bounds.right;
            if (nearTop && overlaps) return true;
        }
        return false;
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

        collect(root);

        // Bunker mode: anything on screen about the film or franchise covers the whole screen.
        if (bunker) {
            for (Item item : items) {
                SpoilerMatcher.Verdict v = SpoilerMatcher.checkBroad(item.text, films);
                if (v == null) continue;
                String key = v.film + "|" + item.text;
                if (key.equals(bunkerRevealedKey)) break; // user chose "Show anyway" for this video
                showBunkerCover(v, key);
                removeRowCovers();
                removeListCovers();
                return;
            }
        }
        hideBunkerCover();

        // Forget comment sections that have closed.
        flaggedLists.keySet().retainAll(lists.keySet());
        revealedLists.retainAll(lists.keySet());

        Map<String, Rect> wantedRows = new HashMap<>();
        for (Item item : items) {
            SpoilerMatcher.Verdict v = bunker
                    ? SpoilerMatcher.checkBroad(item.text, films)
                    : SpoilerMatcher.check(item.text, films);
            if (v == null) continue;

            if (item.list != null && isCommentsList(item.list)) {
                if (!flaggedLists.containsKey(item.list.key)) flaggedLists.put(item.list.key, v.film);
                continue;
            }
            if (revealedTexts.contains(item.text) || wantedRows.size() >= MAX_ROW_COVERS) continue;
            Rect area = new Rect(item.row != null ? item.row : item.bounds);
            if (item.list != null) area.intersect(item.list.bounds); // don't spill outside the list
            // A "row" that fills most of the screen is a whole video page (e.g. the TikTok feed):
            // outside Bunker mode, cover just the text, not the entire video.
            if (area.width() * area.height() > screenArea() / 2) area = new Rect(item.bounds);
            if (area.width() > 0 && area.height() > 0) wantedRows.put(item.text + "@" + area.flattenToString(), area);
        }

        updateListCovers();
        // Rows inside a covered comments section don't need their own covers.
        if (!listCovers.isEmpty()) {
            Iterator<Map.Entry<String, Rect>> it = wantedRows.entrySet().iterator();
            while (it.hasNext()) {
                Rect r = it.next().getValue();
                for (String key : listCovers.keySet()) {
                    ListInfo l = lists.get(key);
                    if (l != null && l.bounds.contains(r)) {
                        it.remove();
                        break;
                    }
                }
            }
        }
        updateRowCovers(wantedRows);
    }

    // ---------- Window helpers ----------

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

    private boolean addOverlay(View v, WindowManager.LayoutParams lp) {
        try {
            windowManager.addView(v, lp);
            return true;
        } catch (RuntimeException e) {
            return false; // the window manager can refuse while the screen is changing
        }
    }

    // ---------- Comments-section covers ----------

    private void updateListCovers() {
        Iterator<Map.Entry<String, View>> it = listCovers.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, View> e = it.next();
            if (!flaggedLists.containsKey(e.getKey()) || revealedLists.contains(e.getKey())) {
                safeRemove(e.getValue());
                it.remove();
            }
        }
        for (Map.Entry<String, String> e : flaggedLists.entrySet()) {
            String key = e.getKey();
            if (listCovers.containsKey(key) || revealedLists.contains(key)) continue;
            ListInfo list = lists.get(key);
            if (list == null) continue;
            WindowManager.LayoutParams lp = overlayParams(list.bounds.width(), list.bounds.height());
            lp.x = list.bounds.left;
            lp.y = list.bounds.top;
            View cover = makeListCover(key, e.getValue());
            if (addOverlay(cover, lp)) listCovers.put(key, cover);
        }
    }

    private View makeListCover(final String key, String film) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(dp(24), dp(24), dp(24), dp(24));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(FROSTED);
        bg.setCornerRadius(dp(14));
        box.setBackground(bg);
        box.setClickable(true); // stops taps reaching the comments underneath

        TextView title = new TextView(this);
        title.setText("These comments contain spoilers");
        title.setTextColor(Color.WHITE);
        title.setTextSize(18);
        title.setGravity(Gravity.CENTER);
        box.addView(title);

        TextView sub = new TextView(this);
        sub.setText("for " + film);
        sub.setTextColor(Color.rgb(254, 215, 170));
        sub.setTextSize(14);
        sub.setGravity(Gravity.CENTER);
        sub.setPadding(0, dp(6), 0, dp(18));
        box.addView(sub);

        box.addView(orangeButton("Show anyway", v -> {
            revealedLists.add(key);
            updateListCovers();
        }));
        return box;
    }

    private void removeListCovers() {
        for (View v : listCovers.values()) safeRemove(v);
        listCovers.clear();
    }

    // ---------- Row covers (feeds, captions) ----------

    private void updateRowCovers(Map<String, Rect> wanted) {
        Iterator<Map.Entry<String, View>> it = rowCovers.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, View> e = it.next();
            if (!wanted.containsKey(e.getKey())) {
                safeRemove(e.getValue());
                rowParams.remove(e.getKey());
                it.remove();
            }
        }
        for (Map.Entry<String, Rect> e : wanted.entrySet()) {
            String key = e.getKey();
            Rect r = e.getValue();
            View existing = rowCovers.get(key);
            WindowManager.LayoutParams lp = rowParams.get(key);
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
            String text = key.substring(0, key.lastIndexOf('@'));
            View cover = makeRowCover(text);
            if (addOverlay(cover, lp)) {
                rowCovers.put(key, cover);
                rowParams.put(key, lp);
            }
        }
    }

    private View makeRowCover(final String text) {
        TextView v = new TextView(this);
        v.setText("Spoiler hidden · tap to show");
        v.setTextColor(Color.rgb(254, 215, 170));
        v.setTextSize(13);
        v.setGravity(Gravity.CENTER);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(FROSTED);
        bg.setCornerRadius(dp(10));
        v.setBackground(bg);
        v.setOnClickListener(view -> {
            revealedTexts.add(text);
            scheduleScan();
        });
        return v;
    }

    private void shiftRowCovers(int dy) {
        for (Map.Entry<String, View> e : rowCovers.entrySet()) {
            WindowManager.LayoutParams lp = rowParams.get(e.getKey());
            if (lp == null) continue;
            lp.y += dy;
            safeUpdate(e.getValue(), lp);
        }
    }

    private void removeRowCovers() {
        for (View v : rowCovers.values()) safeRemove(v);
        rowCovers.clear();
        rowParams.clear();
    }

    // ---------- Bunker mode: full-screen cover ----------

    private void showBunkerCover(SpoilerMatcher.Verdict v, String key) {
        if (bunkerCover != null && key.equals(bunkerKey)) return;
        if (bunkerCover != null) {
            // Already covered (e.g. after "Next video"): just update the message.
            bunkerKey = key;
            return;
        }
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
        body.setText("This looks like it's about " + v.film + ".");
        body.setTextColor(Color.WHITE);
        body.setTextSize(16);
        body.setGravity(Gravity.CENTER);
        body.setPadding(0, dp(12), 0, dp(24));
        box.addView(body);

        box.addView(orangeButton("Next video", view -> nextVideo()));
        box.addView(orangeButton("Go back", view -> performGlobalAction(GLOBAL_ACTION_BACK)));
        box.addView(orangeButton("Show anyway", view -> {
            bunkerRevealedKey = bunkerKey;
            hideBunkerCover();
        }));

        bunkerParams = overlayParams(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT);
        if (addOverlay(box, bunkerParams)) {
            bunkerCover = box;
            mute(true);
        } else {
            bunkerKey = null;
        }
    }

    /**
     * Move to the next video while the cover stays up. First asks the feed itself to scroll
     * (works in TikTok and YouTube Shorts without touching the screen). If the app refuses,
     * briefly lets touches through the cover and swipes up.
     */
    private void nextVideo() {
        boolean scrolled = false;
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root != null) {
            collect(root);
            if (biggestScroller != null) {
                scrolled = biggestScroller.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD);
            }
        }
        if (!scrolled && bunkerCover != null && bunkerParams != null) {
            bunkerParams.flags |= WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
            safeUpdate(bunkerCover, bunkerParams);
            // Wait for the cover to stop catching touches before swiping.
            handler.postDelayed(this::swipeUp, 150);
        }
        handler.postDelayed(() -> {
            if (bunkerCover != null && bunkerParams != null) {
                bunkerParams.flags &= ~WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
                safeUpdate(bunkerCover, bunkerParams);
            }
            bunkerKey = null; // decide afresh for the new video
            scan();
        }, 900);
    }

    private void swipeUp() {
        DisplayMetrics dm = getResources().getDisplayMetrics();
        Path path = new Path();
        path.moveTo(dm.widthPixels / 2f, dm.heightPixels * 0.78f);
        path.lineTo(dm.widthPixels / 2f, dm.heightPixels * 0.22f);
        GestureDescription gesture = new GestureDescription.Builder()
                .addStroke(new GestureDescription.StrokeDescription(path, 0, 200))
                .build();
        dispatchGesture(gesture, null, null);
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

    private Button orangeButton(String label, View.OnClickListener onClick) {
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

    private void removeAllCovers() {
        removeRowCovers();
        removeListCovers();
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

    private int screenArea() {
        DisplayMetrics dm = getResources().getDisplayMetrics();
        return dm.widthPixels * dm.heightPixels;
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
