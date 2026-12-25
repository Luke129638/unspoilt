package app.unspoilt;

import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;

/** The bar along the top, matching the Windows app: Back, My films, TikTok, YouTube and a menu. */
final class TabBar extends LinearLayout {
    interface OnTab { void open(int n); }

    private static final String[] NAMES = {"My films", "TikTok", "YouTube"};
    private final TextView[] tabs = new TextView[NAMES.length];
    private final TextView back;

    TabBar(Context c, OnTab onTab, Runnable onBack, OnClickListener onMenu) {
        super(c);
        setGravity(Gravity.CENTER_VERTICAL);
        setPadding(Style.dp(c, 8), 0, Style.dp(c, 4), 0);
        setMinimumHeight(Style.dp(c, 56));
        setBackgroundColor(Style.INK);
        back = item(c, "\u2190", 20, 12);
        back.setContentDescription("Back");
        back.setOnClickListener(v -> onBack.run());
        for (int i = 0; i < NAMES.length; i++) {
            final int n = i;
            tabs[i] = item(c, NAMES[i], 15, 14);
            tabs[i].setOnClickListener(v -> onTab.open(n));
        }
        addView(new View(c), new LayoutParams(0, 1, 1));
        TextView menu = item(c, "\u22EE", 22, 16);
        menu.setContentDescription("More");
        menu.setOnClickListener(onMenu);
    }

    private TextView item(Context c, String label, int size, int side) {
        TextView t = Style.text(c, label, size, Style.STONE, Style.semibold(c));
        t.setGravity(Gravity.CENTER);
        t.setSingleLine(true);
        t.setPadding(Style.dp(c, side), 0, Style.dp(c, side), 0);
        addView(t, new LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, Style.dp(c, 44)));
        return t;
    }

    /** n = -1: none of them. */
    void select(int n) {
        back.setVisibility(n == 0 ? GONE : VISIBLE);
        for (int i = 0; i < tabs.length; i++) {
            GradientDrawable pill = new GradientDrawable();
            pill.setCornerRadius(Style.dp(getContext(), 22));
            pill.setColor(i == n ? Style.ACCENT : Color.TRANSPARENT);
            tabs[i].setBackground(pill);
            tabs[i].setTextColor(i == n ? Style.INK : Style.STONE);
            tabs[i].setSelected(i == n);
        }
    }
}
