package io.github.mikumifa.umashow;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.Application;
import android.content.ComponentCallbacks;
import android.content.res.Configuration;
import android.database.ContentObserver;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.View;
import android.view.ViewTreeObserver;
import java.lang.ref.WeakReference;

// Use the game content view, not Display.getRealMetrics (which spans both apps).
final class GameWindow implements Application.ActivityLifecycleCallbacks,
                                  ViewTreeObserver.OnGlobalLayoutListener, ComponentCallbacks {
    private final Handler main = new Handler(Looper.getMainLooper());
    private WeakReference<Activity> current = new WeakReference<>(null);
    private final boolean adaptive;
    private final SplitFrame frame = new SplitFrame();
    private int width, height;
    private int nextWidth, nextHeight;
    private boolean nextSplit;
    private boolean split;
    private boolean expanded;
    private Integer originalOrientation;
    private final Runnable measure = this::update;
    private void scheduleMeasure() {
        main.removeCallbacks(measure);
        main.postDelayed(measure, 180);
    }
    private final ContentObserver divider = new ContentObserver(main) {
        @Override
        public void onChange(boolean changed) {
            scheduleMeasure();
        }
    };
    // A rotated compatibility display can change its scale and parent bounds
    // without changing the explicitly sized content view.
    @Override
    public void onConfigurationChanged(Configuration config) {
        scheduleMeasure();
    }
    @Override
    public void onLowMemory() {}

    GameWindow(boolean adaptive) {
        this.adaptive = adaptive;
    }
    void start(Application app) {
        main.post(() -> {
            app.registerActivityLifecycleCallbacks(this);
            if (adaptive) {
                try {
                    app.getContentResolver().registerContentObserver(
                        Uri.parse(ProfileProvider.ADDRESS + "/window"), false, divider);
                } catch (RuntimeException ignored) { /* Layout callbacks remain available. */
                }
            }
            try {
                var unity = Class.forName("com.unity3d.player.UnityPlayer", false, app.getClassLoader());
                Object activity = unity.getField("currentActivity").get(null);
                if (activity instanceof Activity)
                    observe((Activity) activity);
            } catch (ReflectiveOperationException | LinkageError | RuntimeException ignored) {
                // The lifecycle callback still handles the next resume.
            }
        });
    }
    private View content(Activity activity) {
        return activity.findViewById(android.R.id.content);
    }
    private void observe(Activity activity) {
        if (activity == null || activity.isDestroyed() || content(activity) == null)
            return;
        if (current.get() != activity) {
            detach(current.get());
            current = new WeakReference<>(activity);
            content(activity).getViewTreeObserver().addOnGlobalLayoutListener(this);
            if (adaptive)
                activity.registerComponentCallbacks(this);
        }
        scheduleMeasure();
    }
    private void detach(Activity activity) {
        main.removeCallbacks(measure);
        if (activity != null && adaptive)
            activity.unregisterComponentCallbacks(this);
        frame.restore(activity);
        if (activity != null && content(activity) != null) {
            var observer = content(activity).getViewTreeObserver();
            if (observer.isAlive())
                observer.removeOnGlobalLayoutListener(this);
        }
        current.clear();
        originalOrientation = null;
        width = height = 0;
        nextWidth = nextHeight = 0;
    }
    @Override
    public void onGlobalLayout() {
        Activity activity = current.get();
        if (activity == null || activity.isDestroyed())
            return;
        View view = content(activity);
        if (view == null || !view.isShown())
            return;
        if (nextWidth == view.getWidth() && nextHeight == view.getHeight()
            && nextSplit == activity.isInMultiWindowMode())
            return;
        nextWidth = view.getWidth();
        nextHeight = view.getHeight();
        nextSplit = activity.isInMultiWindowMode();
        scheduleMeasure();
    }
    // Some tablets resize the task while keeping the activity's original virtual display.
    // Query only our own task. Older Android versions may expose only the content view.
    private Rect taskBounds(Activity activity) {
        if (Build.VERSION.SDK_INT < 29)
            return null;
        try {
            for (var task : activity.getSystemService(ActivityManager.class).getAppTasks()) {
                var info = task.getTaskInfo();
                if (info.taskId != activity.getTaskId())
                    continue;
                var config = info.getClass().getField("configuration").get(info);
                var window = config.getClass().getField("windowConfiguration").get(config);
                return (Rect) window.getClass().getMethod("getBounds").invoke(window);
            }
        } catch (ReflectiveOperationException | RuntimeException ignored) {
        }
        return null;
    }
    private void update() {
        Activity activity = current.get();
        if (activity == null || activity.isDestroyed())
            return;
        View view = content(activity);
        if (view == null || !view.isShown() || view.getWidth() < 200 || view.getHeight() < 200)
            return;
        boolean multi = activity.isInMultiWindowMode();
        int w = view.getWidth(), h = view.getHeight();
        Rect task = multi && adaptive ? taskBounds(activity) : null;
        if (task != null && (task.width() < 200 || task.height() < 200))
            task = null;
        if (frame.align(activity, task)) {
            // LayoutParams apply asynchronously. Never send Unity the previous frame
            // fitted into the new pane while Android is still resizing the SurfaceView.
            scheduleMeasure();
            return;
        }
        boolean applied = frame.applied(w, h);
        if (task != null && applied) {
            w = task.width();
            h = task.height();
        } else if (task != null && (w > task.width() + 8 || h > task.height() + 8)) {
            // A device can refuse custom window bounds. Render at the actual
            // visible aspect ratio even when the OS keeps its compatibility bars.
            var render = new SplitSize(w, h).fit(task.width(), task.height());
            w = render.width;
            h = render.height;
        }
        if (multi == split && width == w && height == h && expanded == applied)
            return;
        expanded = applied;
        split = multi;
        width = w;
        height = h;
        Log.i("UmaShow",
            "Game content " + view.getWidth() + "x" + view.getHeight() + " target=" + width + "x" + height
                + " split=" + multi);
        if (multi && adaptive && originalOrientation == null)
            originalOrientation = activity.getRequestedOrientation();
        if (adaptive && !multi && originalOrientation != null) {
            try {
                activity.setRequestedOrientation(originalOrientation);
            } catch (RuntimeException ignored) {
            }
            originalOrientation = null;
        }
        GameModule.resize(width, height, multi, expanded);
    }
    @Override
    public void onActivityResumed(Activity activity) {
        if ("com.uo.sdk.SplashActivity".equals(activity.getClass().getName()))
            observe(activity);
    }
    @Override
    public void onActivityDestroyed(Activity activity) {
        if (current.get() == activity)
            detach(activity);
    }
    @Override
    public void onActivityCreated(Activity a, Bundle b) {}
    @Override
    public void onActivityStarted(Activity a) {}
    @Override
    public void onActivityPaused(Activity a) {}
    @Override
    public void onActivityStopped(Activity a) {}
    @Override
    public void onActivitySaveInstanceState(Activity a, Bundle b) {}
}
