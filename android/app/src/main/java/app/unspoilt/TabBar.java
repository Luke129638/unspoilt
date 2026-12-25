package app.unspoilt;

import android.content.Context;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;

/** My films, TikTok, YouTube: the same three tabs on every screen. */
final class TabBar {
    interface OnTab { void open(int n); }

    static final String[] NAMES = {"My films", "TikTok", "YouTube"};

    private TabBar() { }

    static LinearLayout make(Context c, int selected, OnTab onTab) {
        LinearLayout bar = new LinearLayout(c);
        bar.setBackgroundColor(Style.CARD);
        for (int i = 0; i < NAMES.length; i++) {
            final int n = i;
            TextView t = Style.text(c, NAMES[i], 15, Style.MUTED, Style.semibold(c));
            t.setGravity(Gravity.CENTER);
            t.setOnClickListener(v -> onTab.open(n));
            bar.addView(t, new LinearLayout.LayoutParams(0, Style.dp(c, 54), 1));
        }
        select(bar, selected);
        return bar;
    }

    static void select(LinearLayout bar, int n) {
        for (int i = 0; i < NAMES.length; i++) {
            ((TextView) bar.getChildAt(i)).setTextColor(i == n ? Style.PAPER : Style.MUTED);
            bar.getChildAt(i).setSelected(i == n);
        }
    }
}
