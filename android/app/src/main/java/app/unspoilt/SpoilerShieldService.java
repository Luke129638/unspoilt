package app.unspoilt;

import android.accessibilityservice.AccessibilityService;
import android.content.SharedPreferences;
import android.graphics.PixelFormat;
import android.graphics.Rect;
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
 * mentions a film on the watchlist. Word checks happen on the phone; comments on film videos also go to AiJudge. No screen text
 * is stored.
 *
 *  - Comments: the comments sheet (found by its "Add comment" box) is covered in the first
 *    frame it appears. Normal mode then checks the loaded comments, including those just
 *    below the screen, and keeps the whole sheet covered only if one is a spoiler (catching
 *    trolls posting "thor dies" under unrelated videos); otherwise the cover fades away.
 *    Comments loaded later, while scrolling, are checked before they reach the screen.
 *    Bunker mode always keeps the sheet covered ("may contain spoilers").
 *  - Captions: one box from the top of the caption down past the search bar, stopping above
 *    the app's bottom menu and leaving the like/comment/share buttons usable.
 *  - Feeds and search results: the whole video tile.
 *  - Bunker mode: the whole screen, muted. Swipes pass through it, so you can scroll on.
 */
public class SpoilerShieldService extends AccessibilityService {

    /** TikTok (two package names in different regions) and YouTube. */
    static final Set<String> TARGET_APPS = new HashSet<>(Arrays.asList(
            "com.zhiliaoapp.musically", "com.ss.android.ugc.trill", "com.google.android.youtube"));

    /** The comment box at the edge of a comments sheet: "Add comment...", "Add a comment...". */
    private static final Pattern COMMENT_INPUT = Pattern.compile(
            "(?i)^\\s*((add|leave|write|post)( a)? (comment|reply)|comment\\s*(\\.\\.\\.|\u2026)).*");
    /** Headers above a comments list: "Comments", "1,234 comments", "12.5K comments". */
    private static final Pattern COMMENTS_HEADER = Pattern.compile(
            "^\\s*([\\d.,]+\\s*[kKmM]?\\s+)?comments?\\b.*", Pattern.CASE_INSENSITIVE);
    /** Text that only appears on comment rows: "Reply", "View 12 replies", "3 replies". */
    private static final Pattern REPLY_MARKER = Pattern.compile(
            "^\\s*(reply|replies|view( \\d+)? (more )?repl(y|ies)|[\\d.,]+[kKmM]? repl(y|ies))\\s*$", Pattern.CASE_INSENSITIVE);
    /** Words on the app's bottom menu (TikTok and YouTube). */
    private static final Set<String> NAV_WORDS = new HashSet<>(Arrays.asList(
            "home", "friends", "inbox", "profile", "shop", "discover", "shorts", "subscriptions", "you", "create"));
    /** Buttons in the column on the right of a full-screen video. */
    private static final Pattern ACTION_BUTTON = Pattern.compile(
            "(?i).*\\b(like|likes|comment|comments|share|favou?rite|save|remix|dislike)\\b.*");

    /** Scan at most this often. A throttle, not a debounce: TikTok changes the screen
     *  constantly while a video plays, and a debounce would keep postponing the scan. */
    private static final long SCAN_INTERVAL_MS = 50;
    private static final int MAX_NODES = 4000;
    private static final int MAX_COVERS = 12;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean scanQueued = false;
    private long lastScanAt = 0;
    private final Runnable scanTask = () -> {
        scanQueued = false;
        lastScanAt = System.currentTimeMillis();
        scan();
    };

    // Panels over captions and tiles.
    private final Map<String, View> covers = new HashMap<>();
    private final Map<String, WindowManager.LayoutParams> coverParams = new HashMap<>();
    private final Map<String, Integer> coverLayouts = new HashMap<>();
    private final Set<String> revealed = new HashSet<>();

    // The comments-sheet cover: one window, kept and moved, never rebuilt while the sheet is open.
    private static final int SHEET_NONE = 0;
    private static final int SHEET_CHECKING = 1;  // just opened, comments not checked yet
    private static final int SHEET_KNOWN = 2;     // a comment mentions a film
    private static final int SHEET_MAYBE = 3;     // Bunker mode: always covered
    private static final int SHEET_CLEAR = 4;     // checked, nothing found
    private static final int SHEET_REVEALED = 5;  // user tapped "Show anyway"
    private static final long CHECKING_MAX_MS = 1500;
    private static final long INSTANT_GRACE_MS = 1200; // how long a tap-cover waits for the sheet
    private long instantUntil = 0;
    private int lastLoaded = -1;
    private static final int LOADED_ITEMS = 6;
    private int sheetState = SHEET_NONE;
    private int shownState = SHEET_NONE;
    private long sheetSince = 0;
    private int sheetMissing = 0;
    private String sheetFilm = "";
    private int lastSheetTop = -1;
    private LinearLayout sheetCover;
    private WindowManager.LayoutParams sheetLp;
    private LinearLayout sheetContent;
    private TextView sheetTitle;
    private TextView sheetSub;
    private Button sheetShow;

    private WindowManager windowManager;
    private Prefs prefs;
    private List<SpoilerMatcher.Film> films = new ArrayList<>();
    private boolean enabled = true;
    private boolean bunker = false;

    // Bunker mode: a backdrop that hides the video but lets swipes through, and a "Show anyway" button.
    private View bunkerBackdrop;
    private View bunkerCard;
    private TextView bunkerMessage;
    // "Show anyway": the matching texts of the video the person chose to see, so only that video is let through.
    private final java.util.Set<String> revealedTexts = new java.util.HashSet<>();
    private String bunkerKey;
    // The cover fades out instead of vanishing, so a quick re-cover (next video also blocked) never flashes.
    private boolean bunkerFading = false;
    private final Runnable unmuteTask = () -> mute(false);
    private boolean weMuted = false;

    // Bunker mode looks ahead: TikTok and YouTube load the next video before you swipe to it.
    // If an off-screen video matches, the cover goes up the moment a swipe starts.
    private SpoilerMatcher.Verdict armed;
    private long holdCoverUntil = 0;
    private long lastBunkerMatchAt = 0;
    private static final long KEEP_AFTER_MATCH_MS = 350;
    private static final long HOLD_AFTER_SWIPE_MS = 300;
    // When the look-ahead saw that the NEXT video is blocked too, keep the cover up through the gap
    // while TikTok loads its caption, instead of dropping it and putting it back.
    private long armedHoldUntil = 0;
    private static final long ARMED_HOLD_MS = 1200;
    private static final long FADE_MS = 160;
    private static final long UNMUTE_DELAY_MS = 300;

    // Verdicts already worked out for a piece of text (cleared when settings change).
    private static final SpoilerMatcher.Verdict NONE = new SpoilerMatcher.Verdict("", "");
    private final Map<String, SpoilerMatcher.Verdict> normalCache = new HashMap<>();
    private final Map<String, SpoilerMatcher.Verdict> broadCache = new HashMap<>();

    // The film the current video is about (from its caption/title), remembered while
    // the comments sheet hides the caption.
    private String videoFilm;

    // AI check: comments under a video about one of the films also go to Unspoilt's server,
    // which understands spoilers that never name anything ("the hammer guy...").
    private String aboutFilm;
    private String aboutText = "";
    private final Map<String, Boolean> aiVerdicts = new LinkedHashMap<String, Boolean>(256, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Boolean> e) {
            return size() > 3000;
        }
    };
    private final java.util.Set<String> aiPending = new java.util.HashSet<>();
    private long aiBackoffUntil = 0;
    private final java.util.concurrent.ExecutorService aiExec = java.util.concurrent.Executors.newSingleThreadExecutor();
    private static final long AI_MAX_MS = 3000;

    private final SharedPreferences.OnSharedPreferenceChangeListener prefsListener = (sp, key) -> {
        loadPrefs();
        normalCache.clear();
        broadCache.clear();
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
        accessCheckedAt = 0;
        aiVerdicts.clear(); // the film list may have changed
    }

    // After the free week Unspoilt pauses until it's unlocked. Worked out at most once a minute.
    private boolean unlocked = true;
    private long accessCheckedAt = 0;
    private long pausedToastAt = 0;

    private boolean isUnlocked() {
        long now = System.currentTimeMillis();
        if (now - accessCheckedAt > 60_000) {
            accessCheckedAt = now;
            prefs.startTrial(this);
            unlocked = prefs.access().unlocked;
        }
        if (!unlocked && now - pausedToastAt > 6 * 3600_000L) {
            pausedToastAt = now;
            android.widget.Toast.makeText(this, "Unspoilt is off. Open it to enter your code or start a free trial.", android.widget.Toast.LENGTH_LONG).show();
        }
        return unlocked;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        CharSequence pkg = event.getPackageName();
        if (pkg == null || getPackageName().contentEquals(pkg)) return; // ignore our own covers

        if (!TARGET_APPS.contains(pkg.toString())) {
            if (event.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return;
            if (somethingUp() && !hasLeft(activeApp())) {
                // Only the keyboard, volume panel or similar on top of the video: the covers stay.
                // Pressing volume up undoes our mute, so mute again if the Bunker cover is up.
                if (weMuted && bunkerBackdrop != null && !bunkerFading) {
                    weMuted = false;
                    mute(true);
                }
                scheduleScan();
            } else {
                // The user left TikTok/YouTube: take everything down straight away.
                removeAllCovers();
            }
            return;
        }

        if (event.getEventType() == AccessibilityEvent.TYPE_VIEW_CLICKED && isCommentsButton(event)) {
            coverSheetNow(); // before the sheet has even appeared
        }

        if (event.getEventType() == AccessibilityEvent.TYPE_VIEW_SCROLLED) {
            if (bunker && armed != null && unlocked) {
                // The next video is about the film: cover now, before it slides into view,
                // and keep covering while its caption loads. (Not muted yet: that waits until
                // the spoiler is actually on screen.)
                if (bunkerBackdrop == null || bunkerFading) showBunker(armed, "upcoming|" + armed.film, false);
                armedHoldUntil = System.currentTimeMillis() + ARMED_HOLD_MS;
            }
            // While the feed is moving (and just after), a cover that's up stays up.
            if (bunkerBackdrop != null) holdCoverUntil = System.currentTimeMillis() + HOLD_AFTER_SWIPE_MS;
            // Move caption/tile covers with the content while scrolling, so nothing peeks out.
            int dy = Build.VERSION.SDK_INT >= 28 ? event.getScrollDeltaY() : 0;
            if (dy != 0) shiftMovingCovers(-dy);
            // A clean comments section is scrolling: new comments slide in from the bottom.
            // Shield that edge and check straight away, so each one is checked before it's readable.
            if (sheetState == SHEET_CLEAR && dy >= 0) {
                showScrollShield();
                scanNow();
                return;
            }
        }
        scheduleScan();
    }

    /** Check immediately, skipping the usual gap between checks (used while comments scroll). */
    private void scanNow() {
        handler.removeCallbacks(scanTask);
        scanQueued = false;
        lastScanAt = System.currentTimeMillis();
        scan();
    }

    // ---------- Scroll shield: the edge where new comments slide in ----------

    private View scrollShield;
    private WindowManager.LayoutParams shieldLp;
    private long shieldUntil = 0;
    private Rect commentList; // the comments list inside the open sheet
    private static final long SHIELD_LINGER_MS = 350;
    private final Runnable shieldCheck = () -> {
        if (System.currentTimeMillis() >= shieldUntil) hideScrollShield();
    };

    private void showScrollShield() {
        if (commentList == null || windowManager == null) return;
        shieldUntil = System.currentTimeMillis() + SHIELD_LINGER_MS;
        handler.removeCallbacks(shieldCheck);
        handler.postDelayed(shieldCheck, SHIELD_LINGER_MS + 20);
        int h = Math.max(dp(150), commentList.height() * 32 / 100);
        int top = commentList.bottom - h;
        if (scrollShield != null) {
            if (shieldLp.y != top || shieldLp.height != h) {
                shieldLp.y = top;
                shieldLp.height = h;
                safeUpdate(scrollShield, shieldLp);
            }
            return;
        }
        LinearLayout strip = new LinearLayout(this);
        strip.setOrientation(LinearLayout.VERTICAL);
        strip.setGravity(Gravity.CENTER);
        strip.setBackground(Style.glowPanel(this, Style.roundTop(this, 18), 0.9f));
        TextView t = Style.text(this, "Checking new comments\u2026", 14, Style.STONE, Style.medium(this));
        t.setGravity(Gravity.CENTER);
        strip.addView(t);
        // Not touchable: your swipe goes straight through to the list, so scrolling stays smooth.
        shieldLp = overlayParams(commentList.width(), h, false);
        shieldLp.x = commentList.left;
        shieldLp.y = top;
        if (addOverlay(strip, shieldLp)) scrollShield = strip;
    }

    private void hideScrollShield() {
        handler.removeCallbacks(shieldCheck);
        if (scrollShield == null) return;
        final View v = scrollShield;
        scrollShield = null;
        shieldLp = null;
        v.animate().alpha(0f).setDuration(140).withEndAction(() -> safeRemove(v)).start();
    }

    /** The comments button on a video: "Read or add comments. 525 comments", "Comments", "View 1.2K comments". */
    private static final Pattern COMMENTS_BUTTON = Pattern.compile("(?i).*\\bcomments?\\b.*");

    private boolean isCommentsButton(AccessibilityEvent event) {
        CharSequence d = event.getContentDescription();
        if (d != null && COMMENTS_BUTTON.matcher(d).matches() && !COMMENT_INPUT.matcher(d).matches()) return true;
        for (CharSequence t : event.getText()) {
            if (t != null && COMMENTS_BUTTON.matcher(t).matches() && !COMMENT_INPUT.matcher(t).matches()) return true;
        }
        return false;
    }

    /** Cover where the comments sheet is about to slide in, the moment the button is tapped. */
    private void coverSheetNow() {
        if (!enabled || films.isEmpty() || !unlocked || windowManager == null || bunkerBackdrop != null) return;
        if (sheetCover != null || sheetState != SHEET_NONE) return; // only when no sheet is open yet
        DisplayMetrics dm = getResources().getDisplayMetrics();
        sheetState = bunker ? SHEET_MAYBE : SHEET_CHECKING;
        sheetSince = System.currentTimeMillis();
        sheetFilm = videoFilm != null ? videoFilm : "";
        instantUntil = sheetSince + INSTANT_GRACE_MS;
        int top = dm.heightPixels * 34 / 100;
        buildSheetCover();
        sheetLp = overlayParams(dm.widthPixels, dm.heightPixels - top, true);
        sheetLp.x = 0;
        sheetLp.y = top;
        if (!addOverlay(sheetCover, sheetLp)) {
            sheetCover = null;
            sheetLp = null;
            return;
        }
        showSheetState();
        removeCaptionPanels(); // one box: the sheet cover takes over the caption's place
        handler.postDelayed(this::scheduleScan, INSTANT_GRACE_MS + 50); // tidy up if no sheet appeared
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
    private final List<Rect> wideBoxes = new ArrayList<>();
    // Text in rows a list has loaded but not yet shown (just below the screen), per list.
    private final Map<String, List<String>> upcomingText = new HashMap<>();
    private Rect commentInput;

    private void collect(AccessibilityNodeInfo root) {
        items.clear();
        offscreenTexts.clear();
        lists.clear();
        listsWithReplies.clear();
        wideBoxes.clear();
        upcomingText.clear();
        commentInput = null;
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int blockLimit = screenArea() * 35 / 100;
        int fullScreenish = screenArea() * 6 / 10;
        int wide = dm.widthPixels * 9 / 10;
        int tallEnough = dp(220);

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
            if (r.width() >= wide && r.height() >= tallEnough && wideBoxes.size() < 300) wideBoxes.add(r);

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
            CharSequence hint = Build.VERSION.SDK_INT >= 26 ? node.getHintText() : null;
            if (area > 0 && ((text != null && COMMENT_INPUT.matcher(text).matches())
                    || (hint != null && COMMENT_INPUT.matcher(hint).matches()))) {
                if (commentInput == null || r.top > commentInput.top) commentInput = r;
            }
            if (text != null && !node.isEditable() && area > 0) {
                String s = text.toString();
                if (f.list != null && REPLY_MARKER.matcher(s).matches()) listsWithReplies.add(f.list.key);
                if (s.length() >= 4) items.add(new Item(s, r, f.list, f.row, block));
            }

            // Bunker look-ahead: in a full-screen feed, read the caption of the NEXT video only
            // (already loaded but not yet on screen). Never the previous one.
            if (bunker && isList && area >= fullScreenish) lookAhead(node);
            // Comments look-ahead: read rows a smaller list has loaded but not yet shown.
            if (isList && area < fullScreenish) readUpcomingRows(node, childList.key);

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

    /** Reads the text of a list's rows that are loaded but not on screen (at most 200 nodes). */
    private void readUpcomingRows(AccessibilityNodeInfo list, String key) {
        List<String> texts = null;
        int visited = 0;
        for (int i = 0; i < list.getChildCount() && visited < 200; i++) {
            AccessibilityNodeInfo row = list.getChild(i);
            if (row == null || row.isVisibleToUser()) continue;
            ArrayDeque<AccessibilityNodeInfo> stack = new ArrayDeque<>();
            stack.push(row);
            while (!stack.isEmpty() && visited < 200) {
                AccessibilityNodeInfo n = stack.pop();
                visited++;
                CharSequence t = n.getText();
                if (t == null || t.length() < 4) t = n.getContentDescription();
                if (t != null && t.length() >= 4) {
                    if (texts == null) texts = new ArrayList<>();
                    texts.add(t.toString());
                }
                for (int c = n.getChildCount() - 1; c >= 0; c--) {
                    AccessibilityNodeInfo ch = n.getChild(c);
                    if (ch != null) stack.push(ch);
                }
            }
        }
        if (texts != null) upcomingText.put(key, texts);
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

    // ---------- Finding the comments sheet ----------

    /**
     * The comments sheet, from its top edge to the bottom of the screen, or null if none is open.
     * First choice: the tightest full-width box that holds both the "Add comment" box and a
     * scrolling list. Fallback: a list with a "Comments" header or "Reply" buttons.
     */
    private Rect findSheet(int screenW, int screenH) {
        if (commentInput != null) {
            Rect best = null;
            for (Rect box : wideBoxes) {
                if (!box.contains(commentInput) || box.top < screenH * 8 / 100) continue;
                if (!holdsList(box)) continue;
                if (best == null || box.top > best.top) best = box;
            }
            if (best != null) return new Rect(0, best.top, screenW, screenH);
            // Fallback 1: the tightest tall box (over a third of the screen) holding the comment box.
            for (Rect box : wideBoxes) {
                if (!box.contains(commentInput) || box.top < screenH * 8 / 100) continue;
                if (box.height() < screenH * 35 / 100) continue;
                if (best == null || box.top > best.top) best = box;
            }
            if (best != null) return new Rect(0, best.top, screenW, screenH);
            // Fallback 2: a big scrolling list sitting just above the comment box.
            for (ListInfo l : lists.values()) {
                Rect b = l.bounds;
                if (b.height() < screenH * 30 / 100 || b.top < screenH * 8 / 100) continue;
                if (Math.abs(commentInput.top - b.bottom) > dp(96)) continue;
                return new Rect(0, Math.max(b.top - dp(64), screenH * 8 / 100), screenW, screenH);
            }
        }
        int top = Integer.MAX_VALUE;
        for (ListInfo l : lists.values()) {
            if (isCommentsList(l)) top = Math.min(top, commentsSheetTop(l, screenH));
        }
        return top == Integer.MAX_VALUE ? null : new Rect(0, top, screenW, screenH);
    }

    private boolean holdsList(Rect box) {
        for (ListInfo l : lists.values()) {
            Rect b = l.bounds;
            if (b.top >= box.top && b.bottom <= box.bottom + dp(4) && b.height() >= dp(120)) return true;
        }
        return false;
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

    // ---------- The main pass ----------

    private void scan() {
        if (windowManager == null) return;
        if (!enabled || films.isEmpty() || !isUnlocked()) {
            removeAllCovers();
            return;
        }
        // Android 13+: fetch the screen in large batches instead of one item per round trip.
        AccessibilityNodeInfo root = Build.VERSION.SDK_INT >= 33
                ? getRootInActiveWindow(AccessibilityNodeInfo.FLAG_PREFETCH_DESCENDANTS_HYBRID)
                : getRootInActiveWindow();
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
                if (revealedTexts.contains(item.text)) continue; // "Show anyway" for this video
                String key = v.film + "|" + item.text;
                lastBunkerMatchAt = System.currentTimeMillis();
                armedHoldUntil = 0;
                showBunker(v, key, true);
                removePanels();
                closeSheet(false);
                return;
            }
            // Keep the cover through a swipe, and through brief flickers while a video plays,
            // so it (and the sound) doesn't switch on and off.
            long now = System.currentTimeMillis();
            long keepUntil = Math.max(Math.max(holdCoverUntil, lastBunkerMatchAt + KEEP_AFTER_MATCH_MS), armedHoldUntil);
            if (bunkerBackdrop != null && !bunkerFading && now < keepUntil) {
                handler.postDelayed(this::scheduleScan, keepUntil - now);
                return;
            }
        } else {
            armed = null;
        }
        fadeOutBunker();

        int screenW = getResources().getDisplayMetrics().widthPixels;
        int screenH = getResources().getDisplayMetrics().heightPixels;
        int halfScreen = screenArea() / 2;

        Rect sheet = findSheet(screenW, screenH);

        // What is the video itself about? (caption, title, hashtags: text above the comments)
        String filmNow = null;
        for (Item item : items) {
            if (sheet != null && item.bounds.top >= sheet.top) continue;
            SpoilerMatcher.Verdict v = bunker ? broad(item.text) : normal(item.text);
            if (v != null) {
                filmNow = v.film;
                break;
            }
        }
        if (sheet == null || filmNow != null) videoFilm = filmNow;
        // Is the video about one of the films at all (franchise words count)? Then its comments get the AI check.
        String aboutNow = null, aboutNowText = null;
        for (Item item : items) {
            if (sheet != null && item.bounds.top >= sheet.top) continue;
            SpoilerMatcher.Verdict v = broad(item.text);
            if (v != null) {
                aboutNow = v.film;
                aboutNowText = item.text;
                break;
            }
        }
        if (sheet == null || aboutNow != null) {
            aboutFilm = aboutNow;
            aboutText = aboutNowText == null ? "" : aboutNowText;
        }

        int navTop = navigationTop(screenH);
        int actionsLeft = actionColumnLeft(screenW);
        Map<String, Rect> wanted = new LinkedHashMap<>();
        Map<String, String> wantedFilm = new HashMap<>();
        int captionTop = Integer.MAX_VALUE;
        String captionFilm = null;
        String captionText = null;
        for (Item item : items) {
            if (sheet != null && item.bounds.bottom > sheet.top) continue; // the sheet has its own cover
            SpoilerMatcher.Verdict v = bunker ? broad(item.text) : normal(item.text);
            if (v == null) continue;

            if (item.row != null && item.row.width() * item.row.height() <= halfScreen) {
                // A video tile in a feed or search results: cover the whole tile.
                Rect area = new Rect(item.row);
                if (item.list != null) area.intersect(item.list.bounds);
                if (area.width() <= 0 || area.height() <= 0) continue;
                String key = "m:" + area.flattenToString();
                if (!revealed.contains(key) && !wanted.containsKey(key) && wanted.size() < MAX_COVERS) {
                    wanted.put(key, area);
                    wantedFilm.put(key, v.film);
                }
                continue;
            }
            // Caption, hashtags or the search bar on a full-screen video: collected into one box.
            Rect b = item.block != null ? item.block : item.bounds;
            if (b.top < captionTop) {
                captionTop = b.top;
                captionFilm = v.film;
                if (captionText == null) captionText = item.text;
            }
        }
        Rect captionArea = null;
        String captionKey = null;
        if (captionFilm != null) {
            // Reach up to the top of the whole caption area (film link, username, caption,
            // hashtags, music, search bar), so it is one box, not one per line.
            int bottom = sheet != null ? Math.min(navTop, sheet.top) : navTop;
            for (Item it : items) {
                if (it.row != null && it.row.width() * it.row.height() <= halfScreen) continue;
                Rect b = it.bounds;
                if (b.top >= screenH * 45 / 100 && b.top < captionTop && b.left < actionsLeft - dp(40)
                        && b.bottom <= bottom + dp(8)) {
                    captionTop = b.top;
                }
            }
            captionArea = new Rect(dp(8), captionTop - dp(14), actionsLeft - dp(4), bottom);
            captionKey = "cap:" + captionText; // one per video, kept while you watch it
            if (captionArea.width() <= 0 || captionArea.height() <= 0 || revealed.contains(captionKey)) {
                captionArea = null;
            }
        }

        // The comments sheet. If it is covered, its cover also takes in the caption: one box.
        updateSheet(sheet, screenH, captionArea);
        if (captionArea != null && sheetCover == null) {
            wanted.put(captionKey, captionArea);
            wantedFilm.put(captionKey, captionFilm);
        }
        updatePanels(wanted, wantedFilm);
    }

    // ---------- Comments sheet cover ----------

    private void updateSheet(Rect sheet, int screenH, Rect captionArea) {
        long now = System.currentTimeMillis();
        if (sheet == null && now < instantUntil) return; // tapped Comments; the sheet is on its way
        if (sheet == null) {
            // Allow one missed scan (the sheet can blink out of the tree while it animates).
            if (sheetState != SHEET_NONE && ++sheetMissing >= 2) closeSheet(true);
            return;
        }
        sheetMissing = 0;
        if (sheetState == SHEET_NONE) {
            sheetState = bunker ? SHEET_MAYBE : SHEET_CHECKING;
            sheetSince = now;
            sheetFilm = videoFilm != null ? videoFilm : "";
        }

        commentList = null;
        for (ListInfo l : lists.values()) {
            if (l.bounds.top >= sheet.top - dp(4) && (commentList == null || l.bounds.height() > commentList.height())) {
                commentList = l.bounds;
            }
        }
        if (sheetState != SHEET_REVEALED && sheetState != SHEET_KNOWN) {
            int loaded = 0;
            String known = null;
            for (Item item : items) {
                if (item.bounds.top < sheet.top) continue;
                loaded++;
                SpoilerMatcher.Verdict v = bunker ? broad(item.text) : normal(item.text);
                if (v != null) {
                    known = v.film;
                    break;
                }
            }
            // Also the comments just below the screen, so a spoiler is caught before it scrolls into view.
            if (known == null) {
                for (ListInfo l : lists.values()) {
                    if (l.bounds.top < sheet.top - dp(4)) continue;
                    List<String> upcoming = upcomingText.get(l.key);
                    if (upcoming == null) continue;
                    for (String t : upcoming) {
                        SpoilerMatcher.Verdict v = bunker ? broad(t) : normal(t);
                        if (v != null) {
                            known = v.film;
                            break;
                        }
                    }
                    if (known != null) break;
                }
            }
            // The AI check, for videos about a film: catches spoilers the word list can't.
            boolean aiWaiting = false;
            if (known == null && !bunker && aboutFilm != null) {
                List<String> texts = new ArrayList<>();
                for (Item item : items) if (item.bounds.top >= sheet.top) texts.add(item.text);
                for (ListInfo l : lists.values()) {
                    if (l.bounds.top < sheet.top - dp(4)) continue;
                    List<String> upcoming = upcomingText.get(l.key);
                    if (upcoming != null) texts.addAll(upcoming);
                }
                List<String> toSend = new ArrayList<>();
                for (String t : texts) {
                    if (t == null || t.trim().length() < 3) continue;
                    Boolean v = aiVerdicts.get(t);
                    if (Boolean.TRUE.equals(v)) {
                        known = aboutFilm;
                        break;
                    }
                    if (v == null) {
                        if (aiPending.contains(t)) aiWaiting = true;
                        else if (!toSend.contains(t)) toSend.add(t);
                    }
                }
                if (known == null && !toSend.isEmpty() && now >= aiBackoffUntil) {
                    sendAi(toSend);
                    aiWaiting = true;
                }
            }
            if (known != null) {
                sheetState = SHEET_KNOWN;
                sheetFilm = known;
            } else if (sheetState == SHEET_CHECKING) {
                // Clean only once enough comments have loaded, they've stopped changing,
                // and the AI check (if any) has answered.
                boolean settled = loaded >= LOADED_ITEMS && loaded == lastLoaded && !aiWaiting;
                lastLoaded = loaded;
                long max = (!bunker && aboutFilm != null && now >= aiBackoffUntil) ? AI_MAX_MS : CHECKING_MAX_MS;
                if (settled || now - sheetSince > max) sheetState = SHEET_CLEAR;
                else handler.postDelayed(this::scheduleScan, 90); // look again as comments arrive
            }
        }

        boolean covered = sheetState == SHEET_CHECKING || sheetState == SHEET_KNOWN || sheetState == SHEET_MAYBE;
        if (covered || sheetState == SHEET_REVEALED) hideScrollShield();
        if (!covered) {
            fadeOutSheet();
            return;
        }

        // The sheet's real top edge: include its header (the comment count, the close button).
        int sheetTop = visualSheetTop(sheet);
        // While the sheet is still sliding into place, reach a little higher so nothing peeks out.
        boolean moving = lastSheetTop >= 0 && Math.abs(sheetTop - lastSheetTop) > dp(2);
        lastSheetTop = sheetTop;
        int top = Math.max(0, sheetTop - (moving ? dp(72) : 0));
        // One box: if the caption above is covered too, the sheet cover reaches up over it.
        if (captionArea != null) top = Math.min(top, captionArea.top);
        removeCaptionPanels();
        if (moving) handler.postDelayed(this::scheduleScan, 40);

        if (sheetCover == null) {
            buildSheetCover();
            sheetLp = overlayParams(sheet.width(), screenH - top, true);
            sheetLp.x = 0;
            sheetLp.y = top;
            if (!addOverlay(sheetCover, sheetLp)) {
                sheetCover = null;
                return;
            }
        } else if (sheetLp.y != top || sheetLp.height != screenH - top) {
            sheetLp.y = top;
            sheetLp.height = screenH - top;
            safeUpdate(sheetCover, sheetLp);
        }
        if (shownState != sheetState) showSheetState();
    }

    /** Sends comments to the AI check in the background; the answer triggers a new scan. */
    private void sendAi(List<String> texts) {
        final List<String> batch = new ArrayList<>(texts.subList(0, Math.min(texts.size(), AiJudge.MAX_ITEMS)));
        aiPending.addAll(batch);
        final List<SpoilerMatcher.Film> filmsNow = films;
        final String context = aboutText;
        final String device = prefs.deviceId();
        aiExec.execute(() -> {
            try {
                final java.util.Set<Integer> spoilers = AiJudge.judge(filmsNow, context, batch, device, false);
                handler.post(() -> {
                    for (int i = 0; i < batch.size(); i++) aiVerdicts.put(batch.get(i), spoilers.contains(i));
                    aiPending.removeAll(batch);
                    scheduleScan();
                });
            } catch (Exception e) {
                // Offline or the AI check is down: the word list carries on alone for a minute.
                handler.post(() -> {
                    aiPending.removeAll(batch);
                    aiBackoffUntil = System.currentTimeMillis() + 60_000;
                    scheduleScan();
                });
            }
        });
    }

    /** Top of the sheet including its header row (comment count, close button). */
    private int visualSheetTop(Rect sheet) {
        int top = sheet.top - dp(16);
        int screenW = getResources().getDisplayMetrics().widthPixels;
        for (Item it : items) {
            if (it.bounds.bottom > sheet.top + dp(8) || it.bounds.top < sheet.top - dp(190)) continue;
            String t = it.text.trim();
            boolean header = (t.length() <= 40 && COMMENTS_HEADER.matcher(t).matches())
                    || t.equalsIgnoreCase("close") || it.bounds.width() >= screenW * 8 / 10;
            if (header) top = Math.min(top, it.bounds.top - dp(20));
        }
        return Math.max(top, 0);
    }

    /** Remove caption covers (the sheet cover has taken their place). */
    private void removeCaptionPanels() {
        Iterator<Map.Entry<String, View>> it = covers.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, View> e = it.next();
            if (!e.getKey().startsWith("cap:")) continue;
            safeRemove(e.getValue());
            coverParams.remove(e.getKey());
            coverLayouts.remove(e.getKey());
            it.remove();
        }
    }

    private void buildSheetCover() {
        sheetCover = new LinearLayout(this);
        sheetCover.setOrientation(LinearLayout.VERTICAL);
        sheetCover.setGravity(Gravity.CENTER);
        sheetCover.setBackground(Style.glowPanel(this, Style.roundTop(this, 28), 1f));
        sheetCover.setClickable(true); // nothing underneath can be tapped by accident
        sheetCover.setPadding(dp(28), dp(28), dp(28), dp(28));

        sheetContent = new LinearLayout(this);
        sheetContent.setOrientation(LinearLayout.VERTICAL);
        sheetContent.setGravity(Gravity.CENTER_HORIZONTAL);
        sheetCover.addView(sheetContent);

        sheetTitle = Style.title(this, "", 26);
        sheetTitle.setGravity(Gravity.CENTER);
        sheetContent.addView(sheetTitle);
        sheetSub = Style.text(this, "", 16, Style.STONE, Style.regular(this));
        sheetSub.setGravity(Gravity.CENTER);
        sheetSub.setPadding(0, dp(10), 0, dp(24));
        sheetContent.addView(sheetSub);
        sheetShow = Style.secondary(this, "Show anyway", v -> {
            sheetState = SHEET_REVEALED;
            fadeOutSheet();
        });
        sheetContent.addView(sheetShow, new LinearLayout.LayoutParams(dp(190), dp(50)));
        shownState = SHEET_NONE;
    }

    /** Swap the words in place with a short fade and rise; the opaque panel itself never blinks. */
    private void showSheetState() {
        shownState = sheetState;
        if (sheetState == SHEET_CHECKING) {
            sheetTitle.setText("Checking comments");
            sheetTitle.setTextSize(20);
            sheetSub.setText("Looking for spoilers\u2026");
            sheetShow.setVisibility(View.GONE);
        } else {
            sheetTitle.setTextSize(26);
            sheetTitle.setText(sheetState == SHEET_MAYBE
                    ? "This comment section\nmay contain spoilers"
                    : "This comment section\ncontains spoilers");
            sheetSub.setText(sheetFilm.isEmpty() ? "Bunker mode is on" : "About " + sheetFilm);
            sheetShow.setVisibility(View.VISIBLE);
        }
        sheetContent.setAlpha(0f);
        sheetContent.setTranslationY(dp(10));
        sheetContent.animate().alpha(1f).translationY(0).setDuration(220).start();
    }

    private void fadeOutSheet() {
        if (sheetCover == null) return;
        final View v = sheetCover;
        sheetCover = null;
        sheetLp = null;
        shownState = SHEET_NONE;
        v.animate().alpha(0f).setDuration(160).withEndAction(() -> safeRemove(v)).start();
    }

    /** The sheet has closed: forget it, so the next one starts fresh. */
    private void closeSheet(boolean animate) {
        if (sheetCover != null) {
            if (animate) {
                fadeOutSheet();
            } else {
                safeRemove(sheetCover);
                sheetCover = null;
                sheetLp = null;
            }
        }
        sheetState = SHEET_NONE;
        shownState = SHEET_NONE;
        sheetMissing = 0;
        lastSheetTop = -1;
        instantUntil = 0;
        lastLoaded = -1;
        commentList = null;
        hideScrollShield();
    }

    // ---------- Caption and tile panels ----------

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

    private void updatePanels(Map<String, Rect> wanted, Map<String, String> films) {
        Iterator<Map.Entry<String, View>> it = covers.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, View> e = it.next();
            if (!wanted.containsKey(e.getKey())) {
                safeRemove(e.getValue());
                coverParams.remove(e.getKey());
                coverLayouts.remove(e.getKey());
                it.remove();
            }
        }
        for (Map.Entry<String, Rect> e : wanted.entrySet()) {
            String key = e.getKey();
            Rect r = e.getValue();
            int layout = layoutFor(key, r);
            View existing = covers.get(key);
            WindowManager.LayoutParams lp = coverParams.get(key);
            if (existing != null && lp != null) {
                Integer had = coverLayouts.get(key);
                if (had != null && had == layout) {
                    // Same cover, new place or size (the list scrolled): move it, don't rebuild it.
                    if (lp.x != r.left || lp.y != r.top || lp.width != r.width() || lp.height != r.height()) {
                        lp.x = r.left;
                        lp.y = r.top;
                        lp.width = r.width();
                        lp.height = r.height();
                        safeUpdate(existing, lp);
                    }
                    continue;
                }
                safeRemove(existing); // needs a different layout (e.g. now too short for two lines)
            }
            lp = overlayParams(r.width(), r.height(), true);
            lp.x = r.left;
            lp.y = r.top;
            View panel = makePanel(key, layout, films.get(key));
            if (addOverlay(panel, lp)) {
                covers.put(key, panel);
                coverParams.put(key, lp);
                coverLayouts.put(key, layout);
            } else {
                covers.remove(key);
                coverParams.remove(key);
                coverLayouts.remove(key);
            }
        }
    }

    private static final int LAYOUT_LARGE = 0;     // caption: title, film, "Show anyway"
    private static final int LAYOUT_TWO_LINES = 1; // comment or tile: "Spoiler hidden" + "Tap to show"
    private static final int LAYOUT_ONE_LINE = 2;  // short comment: one line

    private int layoutFor(String key, Rect r) {
        if (!key.startsWith("c:") && r.height() >= dp(150)) return LAYOUT_LARGE;
        return r.height() >= dp(56) ? LAYOUT_TWO_LINES : LAYOUT_ONE_LINE;
    }

    private View makePanel(final String key, int layout, String film) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackground(Style.glowPanel(this, Style.round(this, layout == LAYOUT_LARGE ? 24 : 14),
                layout == LAYOUT_LARGE ? 0.8f : 0.6f));
        box.setClickable(true); // nothing underneath can be tapped by accident
        View.OnClickListener reveal = v -> {
            revealed.add(key);
            View cover = covers.remove(key);
            coverParams.remove(key);
            coverLayouts.remove(key);
            if (cover != null) cover.animate().alpha(0f).setDuration(160).withEndAction(() -> safeRemove(cover)).start();
        };

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER_HORIZONTAL);
        if (layout == LAYOUT_LARGE) {
            box.setPadding(dp(24), dp(20), dp(24), dp(20));
            TextView title = Style.title(this, "Spoilers ahead", 24);
            title.setGravity(Gravity.CENTER);
            content.addView(title);
            TextView sub = Style.text(this, "About " + film, 16, Style.STONE, Style.regular(this));
            sub.setGravity(Gravity.CENTER);
            sub.setPadding(0, dp(8), 0, dp(20));
            content.addView(sub);
            content.addView(Style.secondary(this, "Show anyway", reveal), new LinearLayout.LayoutParams(dp(180), dp(48)));
        } else if (layout == LAYOUT_TWO_LINES) {
            box.setPadding(dp(18), dp(6), dp(18), dp(6));
            TextView line = Style.text(this, "Spoiler hidden \u00B7 " + film, 15, Style.PAPER, Style.semibold(this));
            line.setGravity(Gravity.CENTER);
            line.setSingleLine(true);
            content.addView(line);
            TextView hint = Style.text(this, "Tap to show", 13, Style.STONE, Style.regular(this));
            hint.setGravity(Gravity.CENTER);
            content.addView(hint);
            box.setOnClickListener(reveal);
        } else {
            box.setPadding(dp(14), 0, dp(14), 0);
            TextView line = Style.text(this, "Spoiler hidden \u00B7 tap to show", 14, Style.PAPER, Style.semibold(this));
            line.setGravity(Gravity.CENTER);
            line.setSingleLine(true);
            content.addView(line);
            box.setOnClickListener(reveal);
        }
        box.addView(content);
        content.setAlpha(0f);
        content.animate().alpha(1f).setDuration(180).start();
        return box;
    }

    private void shiftMovingCovers(int dy) {
        for (Map.Entry<String, View> e : covers.entrySet()) {
            WindowManager.LayoutParams lp = coverParams.get(e.getKey());
            if (lp == null) continue;
            lp.y += dy;
            safeUpdate(e.getValue(), lp);
        }
    }

    private void removePanels() {
        for (View v : covers.values()) safeRemove(v);
        covers.clear();
        coverParams.clear();
        coverLayouts.clear();
    }

    // ---------- Bunker mode ----------

    private void showBunker(SpoilerMatcher.Verdict v, String key, boolean confirmed) {
        bunkerKey = key;
        handler.removeCallbacks(unmuteTask);
        if (bunkerBackdrop != null) {
            // Already up (or fading out): keep the same cover, so moving between two blocked
            // videos is seamless. Just bring it back to full strength and update the film.
            if (bunkerFading) {
                bunkerFading = false;
                bunkerBackdrop.animate().cancel();
                bunkerBackdrop.animate().alpha(1f).setDuration(90).start();
                if (bunkerCard != null) { bunkerCard.animate().cancel(); bunkerCard.animate().alpha(1f).setDuration(90).start(); }
            }
            bunkerMessage.setText("This video looks like it\u2019s about " + v.film + ".");
            if (confirmed) mute(true);
            return;
        }

        // The whole cover lets every touch through, so swiping up or down scrolls TikTok/YouTube
        // exactly as normal: the app's own scrolling, at full smoothness. Only "Show anyway" takes taps.
        LinearLayout cover = new LinearLayout(this);
        cover.setOrientation(LinearLayout.VERTICAL);
        cover.setGravity(Gravity.CENTER);
        cover.setBackground(Style.glowPanel(this, null, 1.3f)); // square edges, glow from the bottom
        cover.setPadding(dp(32), dp(32), dp(32), dp(32));

        TextView title = Style.title(this, "Bunker mode", 38);
        title.setGravity(Gravity.CENTER);
        cover.addView(title);

        bunkerMessage = Style.text(this, "This video looks like it\u2019s about " + v.film + ".", 17, Style.STONE, Style.regular(this));
        bunkerMessage.setGravity(Gravity.CENTER);
        bunkerMessage.setPadding(0, dp(12), 0, dp(40));
        cover.addView(bunkerMessage);

        SwipePrompt prompt = new SwipePrompt(this);
        cover.addView(prompt, new LinearLayout.LayoutParams(dp(72), dp(150)));

        TextView hint = Style.text(this, "Swipe up or down to skip", 17, Style.PAPER, Style.semibold(this));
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
            // Let through only what's on screen now (this video), not the next blocked one.
            revealedTexts.clear();
            for (Item item : items) if (broad(item.text) != null) revealedTexts.add(item.text);
            holdCoverUntil = 0;
            lastBunkerMatchAt = 0;
            armedHoldUntil = 0;
            hideBunker();
        });
        WindowManager.LayoutParams showLp = overlayParams(dp(190), dp(50), true);
        showLp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        showLp.y = dp(120);
        if (addOverlay(show, showLp)) bunkerCard = show;
        if (confirmed) mute(true);
    }

    /** Fade the cover out. If the next video turns out to be blocked too, showBunker brings it back. */
    private void fadeOutBunker() {
        if (bunkerBackdrop == null || bunkerFading) return;
        bunkerFading = true;
        final View backdrop = bunkerBackdrop;
        if (bunkerCard != null) bunkerCard.animate().alpha(0f).setDuration(FADE_MS).start();
        backdrop.animate().alpha(0f).setDuration(FADE_MS).withEndAction(() -> {
            if (bunkerFading && bunkerBackdrop == backdrop) hideBunker();
        }).start();
    }

    private void hideBunker() {
        bunkerFading = false;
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
        // Wait a moment before turning the sound back on, in case the next video is blocked too.
        handler.removeCallbacks(unmuteTask);
        if (weMuted) handler.postDelayed(unmuteTask, UNMUTE_DELAY_MS);
    }

    /** Mute the video's sound while the Bunker cover is up, and only undo our own mute. */
    private void mute(boolean on) {
        AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
        if (am == null) return;
        try {
            if (on) handler.removeCallbacks(unmuteTask);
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

    /** Is there a cover, or an open comments section we're keeping track of? */
    private boolean somethingUp() {
        return bunkerBackdrop != null || sheetState != SHEET_NONE || !covers.isEmpty();
    }

    /** The app the person is using. A keyboard or volume panel on top of it doesn't count. */
    private CharSequence activeApp() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        return root == null ? null : root.getPackageName();
    }

    /** Has the person left TikTok/YouTube? If the phone can't say, assume so. */
    static boolean hasLeft(CharSequence activeApp) {
        return activeApp == null || !TARGET_APPS.contains(activeApp.toString());
    }

    private void removeAllCovers() {
        removePanels();
        closeSheet(false);
        hideBunker();
        handler.removeCallbacks(unmuteTask);
        mute(false); // left TikTok/YouTube: sound back straight away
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
