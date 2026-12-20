package app.unspoilt;

import android.accessibilityservice.AccessibilityService;
import android.content.SharedPreferences;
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
import java.util.LinkedHashMap;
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
 * Covers are always large panels, never small boxes:
 *  - Comments: the whole comments sheet, from its top edge to the bottom of the screen,
 *    whenever the video is about a film on the list or any comment mentions one.
 *    In Bunker mode every comments sheet is covered.
 *  - Captions: from the top of the caption down past the search bar, stopping above the
 *    app's bottom menu and leaving the like/comment/share buttons usable.
 *  - Feeds and search results: the whole video tile.
 *  - Bunker mode: the whole screen, muted. Swipes pass through it, so you can scroll on.
 */
public class SpoilerShieldService extends AccessibilityService {

    /** TikTok (two package names in different regions) and YouTube. */
    static final Set<String> TARGET_APPS = new HashSet<>(Arrays.asList(
            "com.zhiliaoapp.musically", "com.ss.android.ugc.trill", "com.google.android.youtube"));

    /** Headers above a comments list: "Comments", "1,234 comments", "12.5K comments". */
    private static final Pattern COMMENTS_HEADER = Pattern.compile(
            "^\\s*([\\d.,]+\\s*[kKmM]?\\s+)?comments?\\b.*", Pattern.CASE_INSENSITIVE);
    /** Text that only appears on comment rows: "Reply", "View 12 replies", "3 replies". */
    private static final Pattern REPLY_MARKER = Pattern.compile(
            "^\\s*(reply|replies|view( \\d+)? (more )?repl(y|ies)|[\\d.,]+[kKmM]? repl(y|ies))\\s*$", Pattern.CASE_INSENSITIVE);

    /** Scan at most this often. A throttle, not a debounce: TikTok changes the screen
     *  constantly while a video plays, and a debounce would keep postponing the scan. */
    private static final long SCAN_INTERVAL_MS = 60;
    private static final int MAX_NODES = 4000;
    /** Words on the app's bottom menu (TikTok and YouTube). */
    private static final Set<String> NAV_WORDS = new HashSet<>(Arrays.asList(
            "home", "friends", "inbox", "profile", "shop", "discover", "shorts", "subscriptions", "you", "create"));
    /** Buttons in the column on the right of a full-screen video. */
    private static final Pattern ACTION_BUTTON = Pattern.compile(
            "(?i).*\\b(like|likes|comment|comments|share|favou?rite|save|remix|dislike)\\b.*");
    private static final int MAX_COVERS = 12;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean scanQueued = false;
    private long lastScanAt = 0;
    private final Runnable scanTask = () -> {
        scanQueued = false;
        lastScanAt = System.currentTimeMillis();
        scan();
    };

    // Panels over comments, captions and tiles.
    private static final int KIND_LIST = 0;
    private static final int KIND_MOVING = 1;
    private static final int KIND_CHECKING = 2;
    private final Map<String, View> covers = new HashMap<>();
    private final Map<String, WindowManager.LayoutParams> coverParams = new HashMap<>();
    private final Map<String, Integer> coverKinds = new HashMap<>();
    private final Set<String> revealed = new HashSet<>();
    private final Map<String, String> flaggedLists = new HashMap<>(); // comments list key -> film
    private final Set<String> maybeLists = new HashSet<>();            // flagged by Bunker mode, not by a match
    private final Map<String, Long> checkingLists = new HashMap<>();   // just opened, comments not checked yet
    private static final long CHECKING_MAX_MS = 2000;
    private static final int LOADED_COMMENTS = 3;

    private WindowManager windowManager;
    private Prefs prefs;
    private List<SpoilerMatcher.Film> films = new ArrayList<>();
    private boolean enabled = true;
    private boolean bunker = false;

    // Bunker mode: a backdrop that hides the video but lets swipes through, and a card with the buttons.
    private View bunkerBackdrop;
    private View bunkerCard;
    private TextView bunkerMessage;
    private String bunkerRevealedKey;
    private String bunkerKey;
    private boolean weMuted = false;

    // Bunker mode looks ahead: TikTok and YouTube load the next video before you swipe to it.
    // If an off-screen video matches, the cover goes up the moment a swipe starts.
    private SpoilerMatcher.Verdict armed;
    private long holdCoverUntil = 0;
    private long lastBunkerMatchAt = 0;
    private static final long KEEP_AFTER_MATCH_MS = 350;

    // Verdicts already worked out for a piece of text (cleared when settings change).
    private static final SpoilerMatcher.Verdict NONE = new SpoilerMatcher.Verdict("", "");
    private final Map<String, SpoilerMatcher.Verdict> normalCache = new HashMap<>();
    private final Map<String, SpoilerMatcher.Verdict> broadCache = new HashMap<>();
    private static final long HOLD_AFTER_SWIPE_MS = 300;

    // The film the current video is about (from its caption/title), remembered while
    // the comments sheet hides the caption.
    private String videoFilm;

    private final SharedPreferences.OnSharedPreferenceChangeListener prefsListener = (sp, key) -> {
        loadPrefs();
        normalCache.clear();
        broadCache.clear();
        revealed.clear();
        flaggedLists.clear();
        maybeLists.clear();
        checkingLists.clear();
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

        if (event.getEventType() == AccessibilityEvent.TYPE_VIEW_SCROLLED) {
            if (bunker && armed != null && bunkerBackdrop == null) {
                // The next video is about the film: cover now, before it slides into view.
                // (Not muted yet: that waits until the spoiler is actually on screen.)
                showBunker(armed, "upcoming|" + armed.film, false);
            }
            // While the feed is moving (and just after), a cover that's up stays up.
            if (bunkerBackdrop != null) holdCoverUntil = System.currentTimeMillis() + HOLD_AFTER_SWIPE_MS;
            // Move caption/tile covers with the content while scrolling, so nothing peeks out.
            if (Build.VERSION.SDK_INT >= 28) {
                int dy = event.getScrollDeltaY();
                if (dy != 0) shiftMovingCovers(-dy);
            }
        }
        scheduleScan();
    }

    /** Scan straight away if the last scan was long enough ago; otherwise as soon as it's allowed. */
    private void scheduleScan() {
        if (scanQueued) return;
        scanQueued = true;
        long wait = SCAN_INTERVAL_MS - (System.currentTimeMillis() - lastScanAt);
        if (wait <= 0) handler.post(scanTask);
        else handler.postDelayed(scanTask, wait);
    }

    // ---------- Reading the screen ----------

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

    /** A piece of visible text, with the list, row and caption block it sits in. */
    private static final class Item {
        final String text;
        final Rect bounds;
        final ListInfo list;
        final Rect row;
        final Rect block;

        Item(String text, Rect bounds, ListInfo list, Rect row, Rect block) {
            this.text = text;
            this.bounds = bounds;
            this.list = list;
            this.row = row;
            this.block = block;
        }
    }

    private static final class Frame {
        final AccessibilityNodeInfo node;
        final ListInfo list;
        final Rect row;
        final Rect block;

        Frame(AccessibilityNodeInfo node, ListInfo list, Rect row, Rect block) {
            this.node = node;
            this.list = list;
            this.row = row;
            this.block = block;
        }
    }

    private final List<Item> items = new ArrayList<>();
    private final List<String> offscreenTexts = new ArrayList<>();
    private final Map<String, ListInfo> lists = new HashMap<>();
    private final Set<String> listsWithReplies = new HashSet<>();

    private void collect(AccessibilityNodeInfo root) {
        items.clear();
        offscreenTexts.clear();
        lists.clear();
        listsWithReplies.clear();
        int blockLimit = screenArea() * 35 / 100;
        int fullScreenish = screenArea() * 6 / 10;

        ArrayDeque<Frame> stack = new ArrayDeque<>();
        stack.push(new Frame(root, null, null, null));
        int visited = 0;
        while (!stack.isEmpty() && visited < MAX_NODES) {
            Frame f = stack.pop();
            AccessibilityNodeInfo node = f.node;
            visited++;
            if (!node.isVisibleToUser()) continue;

            Rect r = new Rect();
            node.getBoundsInScreen(r);
            int area = r.width() * r.height();

            // The first (largest) container under 35% of the screen is the "block" a caption lives in.
            Rect block = f.block;
            if (block == null && area > 0 && area <= blockLimit) block = r;

            ListInfo childList = f.list;
            boolean isList = node.isScrollable() && area > 0;
            if (isList) {
                childList = new ListInfo(r, node.getViewIdResourceName());
                lists.put(childList.key, childList);
            }

            CharSequence text = node.getText();
            if (text == null || text.length() < 4) text = node.getContentDescription();
            if (text != null && !node.isEditable() && area > 0) {
                String s = text.toString();
                if (f.list != null && REPLY_MARKER.matcher(s).matches()) listsWithReplies.add(f.list.key);
                if (s.length() >= 4) items.add(new Item(s, r, f.list, f.row, block));
            }

            // Bunker look-ahead: in a full-screen feed, read the caption of the NEXT video only
            // (already loaded but not yet on screen). Never the previous one.
            if (bunker && isList && area >= fullScreenish) lookAhead(node);

            for (int i = node.getChildCount() - 1; i >= 0; i--) {
                AccessibilityNodeInfo child = node.getChild(i);
                if (child == null) continue;
                Rect childRow = f.row;
                Rect childBlock = block;
                if (isList) {
                    // A direct child of a list is one row (one comment, one video tile).
                    childRow = new Rect();
                    child.getBoundsInScreen(childRow);
                    childBlock = null; // blocks are worked out inside each row
                }
                stack.push(new Frame(child, childList, childRow, childBlock));
            }
        }
    }

    private SpoilerMatcher.Verdict normal(String text) {
        return cached(normalCache, text, false);
    }

    private SpoilerMatcher.Verdict broad(String text) {
        return cached(broadCache, text, true);
    }

    private SpoilerMatcher.Verdict cached(Map<String, SpoilerMatcher.Verdict> cache, String text, boolean isBroad) {
        SpoilerMatcher.Verdict v = cache.get(text);
        if (v == null) {
            v = isBroad ? SpoilerMatcher.checkBroad(text, films) : SpoilerMatcher.check(text, films);
            if (v == null) v = NONE;
            if (cache.size() > 3000) cache.clear();
            cache.put(text, v);
        }
        return v == NONE ? null : v;
    }

    /** Reads the text of the feed page just after the one on screen (at most 250 nodes). */
    private void lookAhead(AccessibilityNodeInfo feed) {
        int count = feed.getChildCount();
        int lastVisible = -1;
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo c = feed.getChild(i);
            if (c != null && c.isVisibleToUser()) lastVisible = i;
        }
        if (lastVisible < 0 || lastVisible + 1 >= count) return;
        AccessibilityNodeInfo next = feed.getChild(lastVisible + 1);
        if (next == null) return;
        ArrayDeque<AccessibilityNodeInfo> stack = new ArrayDeque<>();
        stack.push(next);
        int visited = 0;
        while (!stack.isEmpty() && visited < 250) {
            AccessibilityNodeInfo n = stack.pop();
            visited++;
            CharSequence t = n.getText();
            if (t == null || t.length() < 4) t = n.getContentDescription();
            if (t != null && t.length() >= 4) offscreenTexts.add(t.toString());
            for (int i = n.getChildCount() - 1; i >= 0; i--) {
                AccessibilityNodeInfo c = n.getChild(i);
                if (c != null) stack.push(c);
            }
        }
    }

    /** Is this list a comments section? Its ID, "Reply" buttons in its rows, or a "Comments" header above it. */
    private boolean isCommentsList(ListInfo list) {
        if (list.viewId.toLowerCase(Locale.ROOT).contains("comment")) return true;
        if (listsWithReplies.contains(list.key)) return true;
        int above = dp(170);
        for (Item it : items) {
            if (it.text.length() > 40 || !COMMENTS_HEADER.matcher(it.text).matches()) continue;
            boolean nearTop = it.bounds.bottom >= list.bounds.top - above && it.bounds.top <= list.bounds.top + dp(60);
            boolean overlaps = it.bounds.right > list.bounds.left && it.bounds.left < list.bounds.right;
            if (nearTop && overlaps) return true;
        }
        return false;
    }

    private static final class Wanted {
        final Rect rect;
        final int kind;
        final String film;
        final boolean maybe;

        Wanted(Rect rect, int kind, String film) {
            this(rect, kind, film, false);
        }

        Wanted(Rect rect, int kind, String film, boolean maybe) {
            this.rect = rect;
            this.kind = kind;
            this.film = film;
            this.maybe = maybe;
        }
    }

    private void scan() {
        if (windowManager == null) return;
        if (!enabled || films.isEmpty()) {
            removeAllCovers();
            return;
        }
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return; // screen is changing; the next event scans again
        CharSequence pkg = root.getPackageName();
        if (pkg == null || !TARGET_APPS.contains(pkg.toString())) {
            removeAllCovers();
            return;
        }

        collect(root);

        // Bunker mode: anything on screen about the film or franchise covers the whole screen.
        if (bunker) {
            armed = null;
            for (String t : offscreenTexts) {
                armed = broad(t);
                if (armed != null) break;
            }
            for (Item item : items) {
                SpoilerMatcher.Verdict v = broad(item.text);
                if (v == null) continue;
                String key = v.film + "|" + item.text;
                if (key.equals(bunkerRevealedKey)) break; // "Show anyway" for this video
                lastBunkerMatchAt = System.currentTimeMillis();
                showBunker(v, key, true);
                removePanels();
                return;
            }
            // Keep the cover through a swipe, and through brief flickers while a video plays,
            // so it (and the sound) doesn't switch on and off.
            long now = System.currentTimeMillis();
            long keepUntil = Math.max(holdCoverUntil, lastBunkerMatchAt + KEEP_AFTER_MATCH_MS);
            if (bunkerBackdrop != null && now < keepUntil) {
                handler.postDelayed(this::scheduleScan, keepUntil - now);
                return;
            }
        } else {
            armed = null;
        }
        hideBunker();

        flaggedLists.keySet().retainAll(lists.keySet()); // forget comment sections that closed
        int screenW = getResources().getDisplayMetrics().widthPixels;
        int screenH = getResources().getDisplayMetrics().heightPixels;
        int halfScreen = screenArea() / 2;

        // Which lists on screen are comments sections?
        List<ListInfo> commentLists = new ArrayList<>();
        for (ListInfo l : lists.values()) if (isCommentsList(l)) commentLists.add(l);

        // What is the video itself about? (caption, title, hashtags: text outside the comments)
        String filmNow = null;
        for (Item item : items) {
            if (item.list != null && commentLists.contains(item.list)) continue;
            SpoilerMatcher.Verdict v = bunker ? broad(item.text) : normal(item.text);
            if (v != null) {
                filmNow = v.film;
                break;
            }
        }
        // While the comments sheet is open the caption may be hidden, so keep the last answer.
        if (commentLists.isEmpty() || filmNow != null) videoFilm = filmNow;

        // Comments.
        //  - Normal mode: cover only when a comment on screen actually mentions a film (we KNOW).
        //  - Bunker mode: cover every comments section (it MAY contain spoilers).
        //  - Instantly: a sheet that has just opened is covered straight away ("Checking comments")
        //    until its comments have loaded and been checked.
        maybeLists.retainAll(lists.keySet());
        checkingLists.keySet().retainAll(lists.keySet());
        long now = System.currentTimeMillis();
        for (ListInfo l : commentLists) {
            if (flaggedLists.containsKey(l.key) && !maybeLists.contains(l.key)) continue; // already known
            String known = null;
            int loaded = 0;
            for (Item item : items) {
                if (item.list != l) continue;
                loaded++;
                SpoilerMatcher.Verdict v = bunker ? broad(item.text) : normal(item.text);
                if (v != null) {
                    known = v.film;
                    break;
                }
            }
            if (known != null) {
                flaggedLists.put(l.key, known);
                maybeLists.remove(l.key);
                checkingLists.remove(l.key);
            } else if (bunker && !flaggedLists.containsKey(l.key)) {
                flaggedLists.put(l.key, videoFilm != null ? videoFilm : "");
                maybeLists.add(l.key);
                checkingLists.remove(l.key);
            } else if (!bunker) {
                // Keep "checking" until the comments have loaded (or 2 seconds pass), then decide.
                Long since = checkingLists.get(l.key);
                if (since == null) {
                    since = now;
                    checkingLists.put(l.key, since);
                }
                if (loaded >= LOADED_COMMENTS || now - since > CHECKING_MAX_MS) {
                    checkingLists.put(l.key, 0L); // checked: no spoilers, no cover
                } else {
                    handler.postDelayed(this::scheduleScan, 150); // look again as comments arrive
                }
            }
        }

        int navTop = navigationTop(screenH);
        int actionsLeft = actionColumnLeft(screenW);

        Map<String, Wanted> wanted = new LinkedHashMap<>();
        for (Item item : items) {
            if (item.list != null && commentLists.contains(item.list)) continue; // covered as a whole sheet
            SpoilerMatcher.Verdict v = bunker ? broad(item.text) : normal(item.text);
            if (v == null) continue;

            Rect area;
            if (item.row != null && item.row.width() * item.row.height() <= halfScreen) {
                // A video tile in a feed or search results: cover the whole tile.
                area = new Rect(item.row);
                if (item.list != null) area.intersect(item.list.bounds);
            } else {
                // A caption on a full-screen video: from the caption's top, down past the
                // search bar to the bottom menu, clear of the like/comment/share buttons.
                Rect b = item.block != null ? item.block : item.bounds;
                area = new Rect(0, b.top - dp(14), actionsLeft, navTop);
            }
            if (area.width() <= 0 || area.height() <= 0) continue;
            String key = "m:" + area.flattenToString();
            if (!revealed.contains(key) && !wanted.containsKey(key) && wanted.size() < MAX_COVERS) {
                wanted.put(key, new Wanted(area, KIND_MOVING, v.film));
            }
        }
        for (Map.Entry<String, String> e : flaggedLists.entrySet()) {
            boolean maybe = maybeLists.contains(e.getKey());
            String key = "l:" + (maybe ? "maybe:" : "known:") + e.getKey();
            ListInfo list = lists.get(e.getKey());
            if (list == null || revealed.contains(key)) continue;
            // The whole sheet: from just above its "Comments" header to the bottom of the screen.
            Rect sheet = new Rect(0, commentsSheetTop(list, screenH), screenW, screenH);
            wanted.put(key, new Wanted(sheet, KIND_LIST, e.getValue(), maybe));
        }
        for (Map.Entry<String, Long> e : checkingLists.entrySet()) {
            if (e.getValue() == 0L || flaggedLists.containsKey(e.getKey())) continue;
            ListInfo list = lists.get(e.getKey());
            if (list == null) continue;
            Rect sheet = new Rect(0, commentsSheetTop(list, screenH), screenW, screenH);
            wanted.put("l:checking:" + e.getKey(), new Wanted(sheet, KIND_CHECKING, ""));
        }

        // Covers inside a covered comments section are redundant.
        Iterator<Map.Entry<String, Wanted>> it = wanted.entrySet().iterator();
        while (it.hasNext()) {
            Wanted w = it.next().getValue();
            if (w.kind != KIND_MOVING) continue;
            for (Wanted other : wanted.values()) {
                if (other.kind != KIND_MOVING && other.rect.contains(w.rect)) {
                    it.remove();
                    break;
                }
            }
        }
        updatePanels(wanted);
    }

    /** Top of the comments sheet: just above its header, or above the list if no header is found. */
    private int commentsSheetTop(ListInfo list, int screenH) {
        int top = list.bounds.top - dp(64);
        for (Item it : items) {
            if (it.text.length() > 40 || !COMMENTS_HEADER.matcher(it.text).matches()) continue;
            if (it.bounds.bottom >= list.bounds.top - dp(170) && it.bounds.top <= list.bounds.top + dp(60)) {
                top = Math.min(top, it.bounds.top - dp(16));
            }
        }
        return Math.max(top, screenH * 12 / 100);
    }

    /** Top of the app's bottom menu (Home, Friends, Inbox...), or a safe guess. */
    private int navigationTop(int screenH) {
        int top = screenH;
        for (Item it : items) {
            if (it.bounds.top < screenH * 80 / 100) continue;
            if (NAV_WORDS.contains(it.text.trim().toLowerCase(Locale.ROOT))) top = Math.min(top, it.bounds.top - dp(10));
        }
        return top < screenH ? top : screenH - dp(64);
    }

    /** Left edge of the like/comment/share column on a full-screen video, so covers stop short of it. */
    private int actionColumnLeft(int screenW) {
        int left = screenW;
        for (Item it : items) {
            if (it.bounds.left < screenW * 70 / 100) continue;
            if (ACTION_BUTTON.matcher(it.text).matches()) left = Math.min(left, it.bounds.left - dp(6));
        }
        return left;
    }

    // ---------- Panels ----------

    private WindowManager.LayoutParams overlayParams(int width, int height, boolean touchable) {
        int flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
        if (!touchable) flags |= WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
        WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                width, height, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, flags, PixelFormat.TRANSLUCENT);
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

    private void updatePanels(Map<String, Wanted> wanted) {
        Iterator<Map.Entry<String, View>> it = covers.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, View> e = it.next();
            if (!wanted.containsKey(e.getKey())) {
                safeRemove(e.getValue());
                coverParams.remove(e.getKey());
                coverKinds.remove(e.getKey());
                it.remove();
            }
        }
        for (Map.Entry<String, Wanted> e : wanted.entrySet()) {
            String key = e.getKey();
            Wanted w = e.getValue();
            if (covers.containsKey(key)) continue;
            WindowManager.LayoutParams lp = overlayParams(w.rect.width(), w.rect.height(), true);
            lp.x = w.rect.left;
            lp.y = w.rect.top;
            View panel = makePanel(key, w);
            if (addOverlay(panel, lp)) {
                covers.put(key, panel);
                coverParams.put(key, lp);
                coverKinds.put(key, w.kind);
            }
        }
    }

    private View makePanel(final String key, Wanted w) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Style.INK); // fully opaque: nothing underneath shows through
        bg.setCornerRadius(w.kind == KIND_MOVING ? dp(4) : dp(18));
        box.setBackground(bg);
        box.setClickable(true); // nothing underneath can be tapped by accident
        View.OnClickListener reveal = v -> {
            revealed.add(key);
            View cover = covers.remove(key);
            coverParams.remove(key);
            coverKinds.remove(key);
            if (cover != null) safeRemove(cover);
        };

        if (w.kind == KIND_CHECKING) {
            // Opaque from the first frame; becomes the real cover, or disappears, once checked.
            TextView t = Style.text(this, "Checking comments for spoilers\u2026", 16, Style.STONE, Style.regular(this));
            t.setGravity(Gravity.CENTER);
            box.addView(t);
            box.setOnClickListener(null);
            return box;
        }
        boolean roomy = w.rect.height() >= dp(150);
        if (w.kind == KIND_LIST || roomy) {
            box.setPadding(dp(28), dp(24), dp(28), dp(24));
            String heading = w.kind != KIND_LIST ? "Spoilers ahead"
                    : w.maybe ? "This comment section\nmay contain spoilers"
                    : "This comment section\ncontains spoilers";
            TextView title = Style.text(this, heading, w.kind == KIND_LIST ? 24 : 20, Style.PAPER, Style.display(this));
            title.setGravity(Gravity.CENTER);
            box.addView(title);
            String detail = w.film.isEmpty() ? "Bunker mode is on" : "about " + w.film;
            TextView sub = Style.text(this, detail, 16, Style.STONE, Style.regular(this));
            sub.setGravity(Gravity.CENTER);
            sub.setPadding(0, dp(8), 0, dp(20));
            box.addView(sub);
            Button show = Style.secondary(this, "Show anyway", reveal);
            box.addView(show, new LinearLayout.LayoutParams(dp(180), dp(46)));
        } else {
            // Short spaces (a caption, a feed tile): one line, tap anywhere to show.
            box.setPadding(dp(20), dp(6), dp(20), dp(6));
            TextView line = Style.text(this, "Spoiler hidden \u2014 " + w.film, 15, Style.PAPER, Style.medium(this));
            line.setGravity(Gravity.CENTER);
            box.addView(line);
            TextView hint = Style.text(this, "Tap to show", 13, Style.STONE, Style.regular(this));
            hint.setGravity(Gravity.CENTER);
            box.addView(hint);
            box.setOnClickListener(reveal);
        }
        return box;
    }

    private void shiftMovingCovers(int dy) {
        for (Map.Entry<String, View> e : covers.entrySet()) {
            Integer kind = coverKinds.get(e.getKey());
            WindowManager.LayoutParams lp = coverParams.get(e.getKey());
            if (kind == null || kind != KIND_MOVING || lp == null) continue;
            lp.y += dy;
            safeUpdate(e.getValue(), lp);
        }
    }

    private void removePanels() {
        for (View v : covers.values()) safeRemove(v);
        covers.clear();
        coverParams.clear();
        coverKinds.clear();
    }

    // ---------- Bunker mode ----------

    private void showBunker(SpoilerMatcher.Verdict v, String key, boolean confirmed) {
        bunkerKey = key;
        if (bunkerBackdrop != null) {
            bunkerMessage.setText("This video looks like it\u2019s about " + v.film + ".");
            if (confirmed) mute(true);
            return;
        }

        // The whole cover lets every touch through, so swiping up or down scrolls TikTok/YouTube
        // exactly as normal: the app's own scrolling, at full smoothness. Only "Show anyway" takes taps.
        LinearLayout cover = new LinearLayout(this);
        cover.setOrientation(LinearLayout.VERTICAL);
        cover.setGravity(Gravity.CENTER);
        cover.setBackgroundColor(Style.INK);
        cover.setPadding(dp(32), dp(32), dp(32), dp(32));

        TextView title = Style.text(this, "Bunker mode", 36, Style.PAPER, Style.display(this));
        title.setGravity(Gravity.CENTER);
        cover.addView(title);

        bunkerMessage = Style.text(this, "This video looks like it\u2019s about " + v.film + ".", 17, Style.STONE, Style.regular(this));
        bunkerMessage.setGravity(Gravity.CENTER);
        bunkerMessage.setPadding(0, dp(10), 0, dp(40));
        cover.addView(bunkerMessage);

        SwipePrompt prompt = new SwipePrompt(this);
        cover.addView(prompt, new LinearLayout.LayoutParams(dp(72), dp(150)));

        TextView hint = Style.text(this, "Swipe up or down to skip", 17, Style.PAPER, Style.medium(this));
        hint.setGravity(Gravity.CENTER);
        hint.setPadding(0, dp(18), 0, 0);
        cover.addView(hint);

        WindowManager.LayoutParams coverLp = overlayParams(
                WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT, false);
        if (!addOverlay(cover, coverLp)) return;
        bunkerBackdrop = cover;
        prompt.start();

        // "Show anyway": a small button near the bottom, the only part that takes taps.
        Button show = Style.secondary(this, "Show anyway", view -> {
            bunkerRevealedKey = bunkerKey;
            holdCoverUntil = 0;
            lastBunkerMatchAt = 0;
            hideBunker();
        });
        WindowManager.LayoutParams showLp = overlayParams(dp(180), dp(48), true);
        showLp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        showLp.y = dp(120);
        if (addOverlay(show, showLp)) bunkerCard = show;
        if (confirmed) mute(true);
    }

    private void hideBunker() {
        if (bunkerCard != null) safeRemove(bunkerCard);
        if (bunkerBackdrop != null) {
            if (bunkerBackdrop instanceof LinearLayout) {
                LinearLayout c = (LinearLayout) bunkerBackdrop;
                for (int i = 0; i < c.getChildCount(); i++) {
                    if (c.getChildAt(i) instanceof SwipePrompt) ((SwipePrompt) c.getChildAt(i)).stop();
                }
            }
            safeRemove(bunkerBackdrop);
        }
        bunkerCard = null;
        bunkerBackdrop = null;
        bunkerMessage = null;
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
        removePanels();
        hideBunker();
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

    private int dp(float value) {
        return Style.dp(this, value);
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
