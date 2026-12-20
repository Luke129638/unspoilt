package app.unspoilt;

import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;

/**
 * Unspoilt's look: a cinema title card. Limelight (an Art Deco marquee face) for titles,
 * Jost (a 1920s poster sans) for everything else, on dark ink with an ember accent.
 */
final class Style {
    static final int INK = Color.rgb(28, 25, 23);
    static final int INK_GLASS = Color.argb(247, 28, 25, 23);
    static final int EMBER = Color.rgb(234, 88, 12);
    static final int ORANGE = Color.rgb(194, 65, 12);
    static final int PAPER = Color.rgb(243, 233, 216);   // warm screen-light on dark
    static final int STONE = Color.rgb(168, 162, 158);   // secondary text on dark
    static final int MUTED = Color.rgb(120, 113, 108);   // secondary text on light
    static final int PAGE = Color.rgb(250, 250, 249);
    static final int LINE = Color.rgb(231, 229, 228);

    private static Typeface display;
    private static Typeface regular;
    private static Typeface medium;
    private static Typeface semibold;

    private Style() { }

    static Typeface display(Context c) {
        if (display == null) display = load(c, R.font.limelight, Typeface.SERIF);
        return display;
    }

    static Typeface regular(Context c) {
        if (regular == null) regular = load(c, R.font.jost_regular, Typeface.DEFAULT);
        return regular;
    }

    static Typeface medium(Context c) {
        if (medium == null) medium = load(c, R.font.jost_medium, Typeface.DEFAULT);
        return medium;
    }

    static Typeface semibold(Context c) {
        if (semibold == null) semibold = load(c, R.font.jost_semibold, Typeface.DEFAULT_BOLD);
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
        t.setLineSpacing(0, 1.15f);
        return t;
    }

    /** The one main action on a dark cover: filled ember. */
    static Button primary(Context c, String label, View.OnClickListener onClick) {
        return button(c, label, onClick, EMBER, EMBER, Color.WHITE);
    }

    /** A secondary action on a dark cover: outlined in screen-light. */
    static Button secondary(Context c, String label, View.OnClickListener onClick) {
        return button(c, label, onClick, Color.TRANSPARENT, Color.argb(140, 243, 233, 216), PAPER);
    }

    private static Button button(Context c, String label, View.OnClickListener onClick, int fill, int stroke, int textColor) {
        Button b = new Button(c);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(16);
        b.setTypeface(medium(c));
        b.setTextColor(textColor);
        b.setGravity(Gravity.CENTER);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(fill);
        bg.setCornerRadius(dp(c, 24));
        bg.setStroke(dp(c, 1.5f), stroke);
        b.setBackground(bg);
        b.setOnClickListener(onClick);
        return b;
    }
}
