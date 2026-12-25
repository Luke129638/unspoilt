package app.unspoilt;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * The Unspoilt browser: the real TikTok and YouTube websites, with the spoiler check running
 * inside the page, so comments and videos are checked before they're ever drawn.
 */
public class BrowserActivity extends Activity {

    private static final String[] NAMES = {"TikTok", "YouTube"};
    private static final String[] HOMES = {"https://www.tiktok.com/", "https://m.youtube.com/"};
    private static final Set<String> ORIGINS = new HashSet<>(Arrays.asList(
            "https://tiktok.com", "https://*.tiktok.com", "https://youtube.com", "https://*.youtube.com"));

    private Prefs prefs;
    private final WebView[] webs = new WebView[2];
    private LinearLayout screen;
    private FrameLayout holder;
    private LinearLayout bar;
    private LinearLayout loginStrip;
    private TextView loginBack;
    private TextView loginWhy;
    private View fullscreen;
    private WebChromeClient.CustomViewCallback fullscreenDone;
    private int current = 0;
    private String pageCode;
    private String settingsNow = "";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = new Prefs(this);
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(Style.INK);
            getWindow().setNavigationBarColor(Style.INK);
        }
        screen = new LinearLayout(this);
        screen.setOrientation(LinearLayout.VERTICAL);
        screen.setBackgroundColor(Style.INK);
        // Shown on login pages: a clear way back, as you can watch without an account.
        loginStrip = new LinearLayout(this);
        loginStrip.setGravity(Gravity.CENTER_VERTICAL);
        loginStrip.setPadding(Style.dp(this, 14), Style.dp(this, 8), Style.dp(this, 14), Style.dp(this, 8));
        loginStrip.setBackgroundColor(Style.CARD);
        loginBack = Style.text(this, "", 15, Style.ACCENT, Style.semibold(this));
        loginBack.setMinHeight(Style.dp(this, 44));
        loginBack.setGravity(Gravity.CENTER_VERTICAL);
        loginBack.setPadding(0, 0, Style.dp(this, 16), 0);
        loginBack.setOnClickListener(v -> { if (webs[current] != null) webs[current].loadUrl(HOMES[current]); });
        loginStrip.addView(loginBack);
        loginWhy = Style.text(this, "", 13, Style.STONE, Style.regular(this));
        loginStrip.addView(loginWhy, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        loginStrip.setVisibility(View.GONE);
        screen.addView(loginStrip);
        holder = new FrameLayout(this);
        screen.addView(holder, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        bar = TabBar.make(this, 1, n -> { if (n == 0) openFilms(); else show(n - 1, true); });
        TextView report = Style.text(this, "Report", 13, Style.MUTED, Style.regular(this)); // test version only
        report.setGravity(Gravity.CENTER);
        report.setOnClickListener(v -> copyReport());
        bar.addView(report, new LinearLayout.LayoutParams(Style.dp(this, 72), Style.dp(this, 54)));
        screen.addView(bar);
        setContentView(screen);
        screen.setOnApplyWindowInsetsListener((v, in) -> {
            if (fullscreen != null) {
                screen.setPadding(0, 0, 0, 0);
            } else if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets b = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                screen.setPadding(b.left, b.top, b.right, b.bottom);
            } else {
                screen.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
            }
            return in;
        });

        // No early start means no protection, so don't open the sites at all.
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            TextView t = Style.text(this, "Update \u201CAndroid System WebView\u201D and Chrome in the Play Store, then try again. This phone\u2019s version is too old to check pages before they show.", 17, Style.PAPER, Style.regular(this));
            t.setGravity(Gravity.CENTER);
            t.setPadding(Style.dp(this, 32), 0, Style.dp(this, 32), 0);
            holder.addView(t, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            return;
        }
        pageCode = readAsset("unspoilt-page.js");
        settingsNow = settings();
        show(state == null ? getIntent().getIntExtra("tab", 0) : state.getInt("tab", 0), false);
    }

    private void openFilms() {
        startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT));
        overridePendingTransition(0, 0);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        applySettings();
        show(intent.getIntExtra("tab", current), false);
    }

    /** Films, modes or the plan changed: load the open sites again with the new settings. */
    private void applySettings() {
        if (pageCode == null) return;
        String now = settings();
        if (now.equals(settingsNow)) return;
        settingsNow = now;
        for (int i = 0; i < 2; i++) {
            if (webs[i] == null) continue;
            String url = webs[i].getUrl();
            closeFullscreen();
            holder.removeView(webs[i]);
            webs[i].destroy();
            webs[i] = null;
            if (i == current) open(i, url == null ? HOMES[i] : url);
        }
        show(current, false);
    }

    private void open(int n, String url) {
        webs[n] = makeWeb();
        holder.addView(webs[n], new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        webs[n].loadUrl(url);
    }

    private void show(int n, boolean tapped) {
        if (pageCode == null) return;
        if (webs[n] == null) {
            open(n, HOMES[n]);
        } else if (tapped && n == current && webs[n].getVisibility() == View.VISIBLE) {
            webs[n].loadUrl(HOMES[n]); // tapping the open tab goes back to its home page
        }
        current = n;
        TabBar.select(bar, n + 1);
        for (int i = 0; i < 2; i++) {
            if (webs[i] == null) continue;
            webs[i].setVisibility(i == n ? View.VISIBLE : View.GONE);
            if (i == n) webs[i].onResume(); else webs[i].onPause(); // the hidden tab stops playing
        }
        updateLoginStrip(webs[n].getUrl());
    }

    private void updateLoginStrip(String url) {
        Uri u = url == null ? Uri.EMPTY : Uri.parse(url);
        boolean google = "accounts.google.com".equals(u.getHost());
        String path = u.getPath() == null ? "" : u.getPath();
        boolean login = google || path.matches("/(login|signup|signin|ServiceLogin)(/.*)?");
        loginStrip.setVisibility(login ? View.VISIBLE : View.GONE);
        if (!login) return;
        loginBack.setText("\u2190 Back to " + NAMES[current]);
        loginWhy.setText(google ? "Google doesn\u2019t let some accounts sign in here, including Family Link ones." : "You can keep watching without logging in.");
    }

    private WebView makeWeb() {
        WebView w = new WebView(this);
        w.setBackgroundColor(Color.BLACK);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        WebViewCompat.addDocumentStartJavaScript(w, "window.__UNSPOILT_APP__=" + settingsNow + ";\n" + pageCode, ORIGINS);
        w.setWebViewClient(new WebViewClient() {
            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                if (view == webs[current]) updateLoginStrip(url);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest r) {
                Uri u = r.getUrl();
                String scheme = u.getScheme() == null ? "" : u.getScheme();
                if (!scheme.equals("https") && !scheme.equals("http")) return true; // "open in app" links: stay here
                if (!r.isForMainFrame() || staysInside(u.getHost())) return false;
                if (r.hasGesture()) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, u));
                    } catch (Exception ignored) { }
                }
                return true;
            }

            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail d) {
                // The page crashed or ran out of memory: start the tab again instead of closing the app.
                for (int i = 0; i < 2; i++) {
                    if (webs[i] != view) continue;
                    holder.removeView(view);
                    view.destroy();
                    webs[i] = null;
                    if (i == current) show(i, false);
                }
                return true;
            }
        });
        w.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback done) {
                if (fullscreen != null) { done.onCustomViewHidden(); return; }
                fullscreen = view;
                fullscreenDone = done;
                bar.setVisibility(View.GONE);
                holder.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                screen.requestApplyInsets();
            }

            @Override
            public void onHideCustomView() {
                closeFullscreen();
            }
        });
        return w;
    }

    /** The two sites, and the pages they use for signing in. Everything else opens in the normal browser. */
    private static boolean staysInside(String host) {
        if (host == null) return false;
        for (String h : new String[]{"tiktok.com", "youtube.com", "youtu.be", "accounts.google.com", "consent.google.com"}) {
            if (host.equals(h) || host.endsWith("." + h)) return true;
        }
        return false;
    }

    private void closeFullscreen() {
        if (fullscreen == null) return;
        holder.removeView(fullscreen);
        fullscreen = null;
        if (fullscreenDone != null) fullscreenDone.onCustomViewHidden();
        fullscreenDone = null;
        bar.setVisibility(View.VISIBLE);
        screen.requestApplyInsets();
    }

    /** What the page script needs: the films, the modes and whether Unspoilt is unlocked. */
    private String settings() {
        try {
            JSONArray films = new JSONArray();
            for (SpoilerMatcher.Film f : prefs.films()) {
                films.put(new JSONObject().put("title", f.title)
                        .put("keywords", join(f.keywords, f.autoKeywords))
                        .put("franchise", join(f.franchise, f.autoFranchise)));
            }
            return new JSONObject().put("enabled", prefs.enabled()).put("bunker", prefs.bunker())
                    .put("unlocked", prefs.access().unlocked).put("watchlist", films).toString();
        } catch (JSONException e) {
            throw new IllegalStateException(e); // never happens: only strings and booleans
        }
    }

    private static JSONArray join(List<String> a, List<String> b) {
        Set<String> all = new LinkedHashSet<>(a);
        all.addAll(b);
        return new JSONArray(new ArrayList<>(all));
    }

    private void copyReport() {
        if (webs[current] == null) return;
        webs[current].evaluateJavascript("window.__unspoiltReport ? window.__unspoiltReport() : 'Unspoilt is not running on this page'", value -> {
            String text = value;
            try {
                text = new JSONArray("[" + value + "]").getString(0);
            } catch (JSONException ignored) { }
            ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Unspoilt report", text));
            Toast.makeText(this, "Report copied. It has counts only, no comments or names.", Toast.LENGTH_LONG).show();
        });
    }

    private String readAsset(String name) {
        try (InputStream in = getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e); // the file ships inside the app
        }
    }

    @Override
    public void onBackPressed() {
        if (fullscreen != null) closeFullscreen();
        else if (webs[current] != null && webs[current].canGoBack()) webs[current].goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putInt("tab", current);
    }

    @Override
    protected void onPause() {
        super.onPause();
        for (WebView w : webs) if (w != null) w.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        applySettings();
        Refresh.run(this, prefs, this::applySettings);
        if (webs[current] != null) webs[current].onResume();
    }

    @Override
    protected void onDestroy() {
        for (WebView w : webs) if (w != null) { holder.removeView(w); w.destroy(); }
        super.onDestroy();
    }
}
