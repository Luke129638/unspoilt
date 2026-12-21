package app.unspoilt;

import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;

/**
 * Unspoilt's look: deep blue-black, a periwinkle accent, Inter type set tight,
 * pill-shaped buttons and a soft blue glow rising from the bottom of every panel.
 */
final class Style {
    static final int INK = Color.rgb(10, 12, 18);           // background
    static final int CARD = Color.rgb(17, 20, 29);          // raised surfaces
    static final int INK_GLASS = INK;                       // covers are fully opaque
    static final int ACCENT = Color.rgb(90, 107, 255);      // periwinkle blue
    static final int ACCENT_DEEP = Color.rgb(70, 85, 240);
    static final int ON_ACCENT = Color.rgb(8, 10, 20);      // text on the blue button
    static final int PAPER = Color.rgb(244, 246, 251);      // primary text
    static final int STONE = Color.rgb(156, 163, 181);      // secondary text
    static final int MUTED = Color.rgb(107, 114, 134);      // tertiary text
    static final int HAIRLINE = Color.argb(26, 244, 246, 251);
    static final int GLOW_EDGE = Color.argb(80, 90, 107, 255);

    private static Typeface display;
    private static Typeface regular;
    private static Typeface medium;
    private static Typeface semibold;

    private Style() { }

    static Typeface display(Context c) {
        if (display == null) display = load(c, R.font.inter_extrabold, Typeface.DEFAULT_BOLD);
        return display;
    }

    static Typeface regular(Context c) {
        if (regular == null) regular = load(c, R.font.inter_regular, Typeface.DEFAULT);
        return regular;
    }

    static Typeface medium(Context c) {
        if (medium == null) medium = load(c, R.font.inter_medium, Typeface.DEFAULT);
        return medium;
    }

    static Typeface semibold(Context c) {
        if (semibold == null) semibold = load(c, R.font.inter_semibold, Typeface.DEFAULT_BOLD);
        return semibold;
    }

    private static Typeface load(Context c, int id, Typeface fallback) {
        try {
            return c.getResources().getFont(id);
        } catch (RuntimeException e) {
            return fallback;
        }
    }

    static int dp(Context c, float value) {
        return Math.round(value * c.getResources().getDisplayMetrics().density);
    }

    static TextView text(Context c, String s, float sp, int color, Typeface face) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setTypeface(face);
        t.setLineSpacing(0, 1.18f);
        return t;
    }

    /** Big headings: Inter ExtraBold, set tight like a product headline. */
    static TextView title(Context c, String s, float sp) {
        TextView t = text(c, s, sp, PAPER, display(c));
        t.setLetterSpacing(-0.03f);
        t.setLineSpacing(0, 1.05f);
        return t;
    }

    /**
     * A dark panel with a blue glow rising from its bottom edge and a faint blue rim.
     * radii: 8 corner values as for GradientDrawable.setCornerRadii, or null for square.
     */
    static Drawable glowPanel(Context c, float[] radii, float glowStrength) {
        GradientDrawable base = new GradientDrawable();
        base.setColor(INK);
        GradientDrawable glow = new GradientDrawable();
        glow.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        int a = Math.round(120 * glowStrength);
        glow.setColors(new int[]{Color.argb(a, 70, 85, 240), Color.argb(a / 4, 70, 85, 240), Color.argb(0, 70, 85, 240)});
        glow.setGradientCenter(0.5f, 1.0f);
        glow.setGradientRadius(dp(c, 440));
        GradientDrawable rim = new GradientDrawable();
        rim.setColor(Color.TRANSPARENT);
        if (radii != null) rim.setStroke(dp(c, 1), GLOW_EDGE);
        if (radii != null) {
            base.setCornerRadii(radii);
            glow.setCornerRadii(radii);
            rim.setCornerRadii(radii);
        }
        return new LayerDrawable(new Drawable[]{base, glow, rim});
    }

    /** Same corner radius on all four corners. */
    static float[] round(Context c, float radiusDp) {
        float r = dp(c, radiusDp);
        return new float[]{r, r, r, r, r, r, r, r};
    }

    /** Rounded top corners only (a sheet that runs to the bottom of the screen). */
    static float[] roundTop(Context c, float radiusDp) {
        float r = dp(c, radiusDp);
        return new float[]{r, r, r, r, 0, 0, 0, 0};
    }

    /** The main action: solid periwinkle pill with dark text. */
    static Button primary(Context c, String label, View.OnClickListener onClick) {
        return button(c, label, onClick, ACCENT, ACCENT, ON_ACCENT, semibold(c));
    }

    /** A secondary action: dark pill with a hairline rim. */
    static Button secondary(Context c, String label, View.OnClickListener onClick) {
        return button(c, label, onClick, CARD, Color.argb(70, 244, 246, 251), PAPER, medium(c));
    }

    private static Button button(Context c, String label, View.OnClickListener onClick,
                                 int fill, int stroke, int textColor, Typeface face) {
        Button b = new Button(c);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(16);
        b.setTypeface(face);
        b.setTextColor(textColor);
        b.setLetterSpacing(-0.01f);
        b.setGravity(Gravity.CENTER);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(fill);
        bg.setCornerRadius(dp(c, 999));
        bg.setStroke(dp(c, 1), stroke);
        b.setBackground(bg);
        b.setOnClickListener(onClick);
        return b;
    }
}
