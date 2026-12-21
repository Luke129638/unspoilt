package app.unspoilt;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.view.View;
import android.view.animation.AccelerateDecelerateInterpolator;

/**
 * The Bunker mode swipe prompt: an up arrow and a down arrow on a faint track,
 * drifting apart and back together. Stays still if the phone has animations turned off.
 */
final class SwipePrompt extends View {

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();
    private float phase = 0f;
    private ValueAnimator animator;

    SwipePrompt(Context context) {
        super(context);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeJoin(Paint.Join.ROUND);
    }

    void start() {
        if (!ValueAnimator.areAnimatorsEnabled()) return; // respect "remove animations"
        animator = ValueAnimator.ofFloat(0f, 1f);
        animator.setDuration(1100);
        animator.setRepeatMode(ValueAnimator.REVERSE);
        animator.setRepeatCount(ValueAnimator.INFINITE);
        animator.setInterpolator(new AccelerateDecelerateInterpolator());
        animator.addUpdateListener(a -> {
            phase = (float) a.getAnimatedValue();
            invalidate();
        });
        animator.start();
    }

    void stop() {
        if (animator != null) animator.cancel();
        animator = null;
    }

    @Override
    protected void onDraw(Canvas canvas) {
        float w = getWidth();
        float h = getHeight();
        float cx = w / 2f;
        float arm = w * 0.30f;
        float rise = arm * 0.62f;
        float travel = Style.dp(getContext(), 10);

        // Faint track between the arrows.
        paint.setColor(Color.argb(56, 244, 246, 251));
        paint.setStrokeWidth(Style.dp(getContext(), 2));
        canvas.drawLine(cx, h * 0.34f, cx, h * 0.66f, paint);

        // Arrows, brightening as they move outwards.
        paint.setColor(Style.ACCENT);
        paint.setAlpha(Math.round(150 + 105 * phase));
        paint.setStrokeWidth(Style.dp(getContext(), 3.5f));
        chevron(canvas, cx, h * 0.16f - travel * phase, arm, rise, true);
        chevron(canvas, cx, h * 0.84f + travel * phase, arm, rise, false);
    }

    private void chevron(Canvas canvas, float cx, float y, float arm, float rise, boolean up) {
        float d = up ? rise / 2f : -rise / 2f;
        path.reset();
        path.moveTo(cx - arm, y + d);
        path.lineTo(cx, y - d);
        path.lineTo(cx + arm, y + d);
        canvas.drawPath(path, paint);
    }
}
