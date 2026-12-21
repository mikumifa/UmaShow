package io.github.mikumifa.umashow;

import de.robv.android.xposed.IXposedHookLoadPackage;
import de.robv.android.xposed.XposedBridge;
import de.robv.android.xposed.callbacks.XC_LoadPackage;
import android.util.Log;
import android.app.AndroidAppHelper;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;
import java.nio.charset.StandardCharsets;
import java.io.DataOutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;

public final class GameModule implements IXposedHookLoadPackage {
    private static final ArrayBlockingQueue<byte[]> inbox = new ArrayBlockingQueue<>(8);
    private static volatile boolean connected;
    private static native boolean startMonitor(byte[] config);
    private static native String settingsIssues();
    static native void resize(int width, int height, boolean multiWindow, boolean adjusted);

    private static void caption(String text) {
        new Handler(Looper.getMainLooper()).post(() -> {
            var app = AndroidAppHelper.currentApplication();
            if (app != null)
                Toast.makeText(app, text, Toast.LENGTH_SHORT).show();
        });
    }

    @Override
    public void handleLoadPackage(XC_LoadPackage.LoadPackageParam pkg) {
        if (!"com.bilibili.umamusu".equals(pkg.packageName) || !pkg.packageName.equals(pkg.processName))
            return;
        try {
            System.loadLibrary("umashow");
            new Thread(GameModule::start, "UmaShow events").start();
        } catch (LinkageError error) {
            XposedBridge.log(error);
        }
    }

    private static void start() {
        try {
            var app = AndroidAppHelper.currentApplication();
            for (int i = 0; i < 100 && app == null; i++) {
                android.os.SystemClock.sleep(100);
                app = AndroidAppHelper.currentApplication();
            }
            GameProfile profile = null;
            if (app != null) {
                try {
                    profile = new GameProfile(app);
                    profile.load();
                } catch (Exception e) {
                    Log.w("UmaShow", "Unable to read settings", e);
                }
            }
            String json = profile == null ? "{}" : profile.config.toString();
            if (!startMonitor(json.getBytes(StandardCharsets.UTF_8))) {
                Log.w("UmaShow", "Game display API unavailable");
                return;
            }
            Log.i("UmaShow", "Game display monitor ready");
            if (profile != null) {
                boolean adaptive = profile.config.optBoolean("autoFitWindow");
                if (adaptive || profile.config.optBoolean("uiUseSystemResolution")
                    || profile.config.optBoolean("forceLandscape"))
                    new GameWindow(adaptive).start(app);
                String issues = settingsIssues();
                GameProfile loaded = profile;
                new Thread(() -> loaded.report(issues), "UmaShow settings").start();
            }
            publish();
        } catch (LinkageError | RuntimeException error) {
            Log.w("UmaShow", "Unable to start monitor", error);
        }
    }

    // Called on the game's thread. All parsing and network I/O run on the worker.
    private static void offer(byte[] packet) {
        if (!connected)
            return;
        if (!inbox.offer(packet)) {
            inbox.poll();
            inbox.offer(packet);
        }
    }

    private static void publish() {
        byte[] pending = null;
        boolean reported = false;
        while (!Thread.currentThread().isInterrupted()) {
            try (Socket socket = new Socket()) {
                socket.connect(new InetSocketAddress("127.0.0.1", 4639), 1000);
                DataOutputStream out = new DataOutputStream(socket.getOutputStream());
                out.writeUTF("UmaShow/1");
                connected = true;
                while (true) {
                    if (pending == null) {
                        byte[] raw = inbox.poll(4, TimeUnit.SECONDS);
                        if (raw != null) {
                            try {
                                pending = Telemetry.select(raw);
                            } catch (Exception ignored) {
                                continue;
                            }
                        }
                    }
                    out.writeInt(pending == null ? 0 : pending.length);
                    if (pending != null)
                        out.write(pending);
                    out.flush();
                    if (pending != null && !reported) {
                        Log.i("UmaShow", "First display packet sent");
                        reported = true;
                    }
                    pending = null;
                }
            } catch (InterruptedException interrupted) {
                return;
            } catch (Exception unavailable) {
                connected = false;
                inbox.clear();
                android.os.SystemClock.sleep(1500);
            }
        }
    }
}
