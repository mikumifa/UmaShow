package io.github.mikumifa.umashow;

import android.app.*;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.IBinder;
import android.util.Log;
import com.getcapacitor.JSObject;
import java.io.*;
import java.net.*;
import java.util.ArrayDeque;

public final class ReceiverService extends Service {
    static volatile ReceiverService current;
    private static final ArrayDeque<byte[]> queue = new ArrayDeque<>();
    private static int bytes;
    private volatile boolean running, game;
    private volatile String error = "";
    private volatile ServerSocket local;
    private volatile Socket source;
    private volatile WifiRelay relay;
    private SharedPreferences preferences;

    static synchronized byte[] take() {
        byte[] data = queue.poll();
        if (data != null) bytes -= data.length;
        return data;
    }

    private static synchronized void enqueue(byte[] packet) {
        while (bytes + packet.length > 16 * 1024 * 1024 || queue.size() >= 128) take();
        bytes += packet.length;
        queue.add(packet);
    }

    void describe(JSObject result) {
        result.put("listening", local != null && local.isBound() && !local.isClosed());
        result.put("game", game);
        result.put("error", error);
        WifiRelay active = relay;
        result.put("share", active != null);
        if (active != null) active.describe(result);
    }

    private void receive() {
        while (running) {
            try (ServerSocket listener = new ServerSocket()) {
                local = listener;
                listener.setReuseAddress(true);
                listener.bind(new InetSocketAddress("127.0.0.1", 4639));
                error = "";
                while (running) {
                    try (Socket client = listener.accept()) {
                        source = client;
                        client.setSoTimeout(12000);
                        DataInputStream input = new DataInputStream(client.getInputStream());
                        if (!"UmaShow/1".equals(input.readUTF())) continue;
                        game = true;
                        while (running) {
                            int length = input.readInt();
                            if (length == 0) continue;
                            if (length < 0 || length > 8 * 1024 * 1024) break;
                            byte[] packet = new byte[length];
                            input.readFully(packet);
                            // The loopback listener can also be reached by other apps.
                            // Project again before persisting or sharing anything.
                            try { packet = Telemetry.select(packet); }
                            catch (Exception invalid) { continue; }
                            if (packet == null) continue;
                            enqueue(packet);
                            WifiRelay active = relay;
                            if (active != null) active.publish(packet);
                            if (ProfileProvider.prefs(this).getBoolean("history", false)) {
                                try { PacketHistory.record(new File(getFilesDir(),"packets"),System.currentTimeMillis(),packet); }
                                catch (IOException e) { Log.w("UmaShow","Cannot save display record",e); }
                            }
                        }
                    } catch (IOException closed) {
                        // A restarted game reconnects to the same listener.
                    } finally {
                        game = false;
                        source = null;
                    }
                }
            } catch (IOException e) {
                error = "本机端口 4639 不可用，正在重试";
                android.os.SystemClock.sleep(2000);
            }
        }
    }

    @Override public void onCreate() {
        super.onCreate();
        preferences = getSharedPreferences("relay", MODE_PRIVATE);
        running = true;
        current = this;
        new Thread(this::receive, "UmaShow local").start();
    }

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        boolean share = preferences.getBoolean("share", false);
        if (intent != null && intent.hasExtra("share")) {
            share = intent.getBooleanExtra("share", false);
            preferences.edit().putBoolean("share", share).apply();
            if (intent.getBooleanExtra("forget", false)) {
                preferences.edit().remove("peer").apply();
                stopRelay();
            }
            if (relay != null) relay.accept(intent.getStringExtra("accept"));
        }
        if (!share) stopRelay();
        else if (relay == null) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            manager.createNotificationChannel(new NotificationChannel("relay", "电脑共享", NotificationManager.IMPORTANCE_LOW));
            PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
            PendingIntent stop = PendingIntent.getService(this, 1,
                new Intent(this, ReceiverService.class).putExtra("share", false), PendingIntent.FLAG_IMMUTABLE);
            startForeground(4640, new Notification.Builder(this, "relay")
                .setSmallIcon(R.drawable.umashow).setContentTitle("UmaShow · 电脑共享")
                .setContentText("正在通过 Wi-Fi 共享游戏数据").setContentIntent(open)
                .addAction(new Notification.Action.Builder(null, "停止共享", stop).build()).build());
            relay = new WifiRelay(this, preferences);
            relay.start();
        }
        return START_NOT_STICKY;
    }

    private void stopRelay() {
        WifiRelay active = relay;
        relay = null;
        if (active != null) {
            active.shutdown();
            stopForeground(STOP_FOREGROUND_REMOVE);
        }
    }

    @Override public void onDestroy() {
        current = null;
        running = false;
        stopRelay();
        try {
            Socket client = source;
            if (client != null) client.close();
            ServerSocket listener = local;
            if (listener != null) listener.close();
        } catch (IOException e) { Log.w("UmaShow", "Closing listener", e); }
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
