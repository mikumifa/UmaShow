package io.github.mikumifa.umashow;

import android.app.Activity;
import android.graphics.Rect;
import android.os.Build;
import android.util.Log;
import android.view.Gravity;
import android.view.WindowManager.LayoutParams;
import java.lang.reflect.Field;

// Some OEMs put a scaled virtual display in the middle of a split task.
// Request the size of that task in the virtual display's coordinate system.
// Never change the task, use an overlay, or move a window across the divider.
final class SplitFrame {
    private int width, height, gravity, addedLayoutFlags, addedInputFlags;
    private Field layoutFlags;
    private boolean adjusted;
    private int requestedWidth, requestedHeight;

    boolean applied(int w, int h) {
        return adjusted && Math.abs(w - requestedWidth) <= 2 && Math.abs(h - requestedHeight) <= 2;
    }

    void restore(Activity activity) {
        if (!adjusted)
            return;
        adjusted = false;
        requestedWidth = requestedHeight = 0;
        if (activity == null || activity.isDestroyed())
            return;
        try {
            var attrs = activity.getWindow().getAttributes();
            attrs.width = width;
            attrs.height = height;
            attrs.gravity = gravity;
            attrs.flags &= ~addedInputFlags;
            if (addedLayoutFlags != 0)
                layoutFlags.setInt(attrs, layoutFlags.getInt(attrs) & ~addedLayoutFlags);
            activity.getWindow().setAttributes(attrs);
        } catch (ReflectiveOperationException | RuntimeException ignored) {
        }
    }

    boolean align(Activity activity, Rect task) {
        int oldWidth = requestedWidth, oldHeight = requestedHeight;
        apply(activity, task);
        return requestedWidth != oldWidth || requestedHeight != oldHeight;
    }

    private void apply(Activity activity, Rect task) {
        if (task == null || Build.VERSION.SDK_INT < 30) {
            restore(activity);
            return;
        }
        try {
            Rect base = activity.getWindowManager().getCurrentWindowMetrics().getBounds();
            var desired =
                new SplitSize(base.width(), base.height())
                    .expandedFor(base.left - task.left, base.top - task.top, task.width(), task.height());
            if (desired == null) {
                restore(activity);
                return;
            }
            var attrs = activity.getWindow().getAttributes();
            if (adjusted && desired.width == requestedWidth && desired.height == requestedHeight
                && (attrs.flags & LayoutParams.FLAG_NOT_TOUCH_MODAL) != 0)
                return;
            if (!adjusted) {
                width = attrs.width;
                height = attrs.height;
                gravity = attrs.gravity;
                addedLayoutFlags = 0;
                addedInputFlags = LayoutParams.FLAG_NOT_TOUCH_MODAL & ~attrs.flags;
                // Optional layout hint for versions that clamp measured dimensions
                // to the legacy parent frame before applying the task scale.
                try {
                    layoutFlags = LayoutParams.class.getField("privateFlags");
                    int parent =
                        LayoutParams.class.getField("PRIVATE_FLAG_LAYOUT_CHILD_WINDOW_IN_PARENT_FRAME")
                            .getInt(null);
                    int old = layoutFlags.getInt(attrs);
                    layoutFlags.setInt(attrs, old | parent);
                    addedLayoutFlags = parent & ~old;
                } catch (ReflectiveOperationException | RuntimeException unavailable) {
                    Log.i("UmaShow", "Using standard window layout");
                }
                adjusted = true;
            }
            // A modal window can keep the old letterbox input bounds after resizing.
            // Use this window's own frame for hit testing, including the newly visible edges.
            attrs.flags |= LayoutParams.FLAG_NOT_TOUCH_MODAL;
            attrs.gravity = Gravity.CENTER;
            attrs.width = requestedWidth = desired.width;
            attrs.height = requestedHeight = desired.height;
            activity.getWindow().setAttributes(attrs);
            Log.i("UmaShow", "Split frame " + base + " -> " + attrs.width + "x" + attrs.height);
        } catch (RuntimeException e) {
            restore(activity);
            Log.w("UmaShow", "Split frame not supported", e);
        }
    }
}
