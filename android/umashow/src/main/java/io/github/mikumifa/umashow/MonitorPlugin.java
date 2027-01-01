package io.github.mikumifa.umashow;

import android.content.Intent;
import android.app.Activity;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.annotation.ActivityCallback;
import java.nio.charset.StandardCharsets;
import android.util.Base64;
import java.io.File;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import org.json.JSONArray;
import org.msgpack.core.MessagePack;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "UmaMonitor")
public final class MonitorPlugin extends Plugin {
    private static final java.util.concurrent.ExecutorService worker = Executors.newSingleThreadExecutor();
    private final AtomicInteger generation = new AtomicInteger();
    private File database;
    private static native String analyzeTurn(String database, String request);
    private static native String analyzeUafTurn(String database, String request);
    private final java.util.concurrent.ExecutorService files = Executors.newSingleThreadExecutor();

    @Override
    protected void handleOnDestroy() {
        files.shutdown();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void localify(PluginCall call) {
        files.execute(() -> {
            try {
                var prefs = ProfileProvider.prefs(getContext());
                JSObject profile = call.getObject("profile");
                String previous = prefs.getString("profile", "{}");
                if (profile != null && !profile.toString().equals(previous)) {
                    String json = profile.toString();
                    if (json.length() > 100000
                        || !prefs.edit()
                                .putString("profile", json)
                                .putBoolean("history", profile.optBoolean("dumpMsgPack"))
                                .putLong("revision", prefs.getLong("revision", 0) + 1)
                                .commit())
                        throw new java.io.IOException();
                    File[] dirs = new File(getContext().getFilesDir(), "resources").listFiles();
                    if (dirs != null)
                        for (File dir : dirs)
                            if (previous.contains(dir.getName()) && !json.contains(dir.getName()))
                                ProfileFiles.remove(dir);
                }
                JSObject result = new JSObject();
                result.put("profile", new JSObject(prefs.getString("profile", "{}")));
                boolean loaded = prefs.getLong("revision", 0) == prefs.getLong("loaded", -1);
                result.put("loaded", loaded);
                result.put("report", loaded ? prefs.getString("report", "") : "");
                JSONArray history = new JSONArray();
                for (File f : PacketHistory.list(new File(getContext().getFilesDir(), "packets")))
                    history.put(new JSObject().put("name", f.getName()).put("size", f.length()));
                result.put("history", history);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("无法读写游戏配置", e);
            }
        });
    }

    @PluginMethod
    public void pickResource(PluginCall call) {
        Intent pick = call.getBoolean("folder", false)
            ? new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
            : new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
        startActivityForResult(call, pick, "onResource");
    }

    @ActivityCallback
    private void onResource(PluginCall call, ActivityResult result) {
        if (call == null)
            return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.resolve();
            return;
        }
        files.execute(() -> {
            try {
                var uri = result.getData().getData();
                JSObject data = new JSObject();
                if (call.getBoolean("config", false))
                    data.put("json", ProfileFiles.config(getContext().getContentResolver(), uri));
                else
                    data.put(
                        "path", ProfileFiles.pick(getContext(), uri, call.getBoolean("folder", false)));
                call.resolve(data);
            } catch (Exception e) {
                call.reject("无法导入 · " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void exportPacket(PluginCall call) {
        String name = call.getString("name", "");
        if (!name.matches("[0-9]+[.]msgpack")) {
            call.reject("记录不存在");
            return;
        }
        boolean json = call.getBoolean("json", false);
        Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE)
                            .setType(json ? "application/json" : "application/octet-stream")
                            .putExtra(Intent.EXTRA_TITLE, json ? name.replace(".msgpack", ".json") : name);
        startActivityForResult(call, create, "writePacket");
    }

    @ActivityCallback
    private void writePacket(PluginCall call, ActivityResult result) {
        if (call == null)
            return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.resolve();
            return;
        }
        files.execute(() -> {
            File packet =
                new File(new File(getContext().getFilesDir(), "packets"), call.getString("name", ""));
            try (var out =
                     getContext().getContentResolver().openOutputStream(result.getData().getData(), "wt");
                 var input = Files.newInputStream(packet.toPath())) {
                if (call.getBoolean("json", false)) {
                    try (var unpacker = MessagePack.newDefaultUnpacker(input)) {
                        out.write(unpacker.unpackValue().toJson().getBytes(StandardCharsets.UTF_8));
                    }
                } else
                    ProfileFiles.copy(input, out, 8 * 1024 * 1024);
                call.resolve();
            } catch (Exception e) {
                call.reject("记录已过期或无法保存", e);
            }
        });
    }

    @PluginMethod
    public void saveJson(PluginCall call) {
        Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE)
                            .setType("application/json")
                            .putExtra(Intent.EXTRA_TITLE, call.getString("name", "race.json"));
        startActivityForResult(call, create, "writeJson");
    }

    @ActivityCallback
    private void writeJson(PluginCall call, ActivityResult result) {
        if (call == null)
            return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.resolve();
            return;
        }
        worker.execute(() -> {
            try (var out = getContext().getContentResolver().openOutputStream(result.getData().getData())) {
                out.write(call.getString("json", "").getBytes(StandardCharsets.UTF_8));
                call.resolve();
            } catch (Exception e) {
                call.reject("无法保存文件", e);
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        generation.incrementAndGet();
        call.resolve();
    }

    @PluginMethod
    public void analyze(PluginCall call) {
        int turn = generation.get();
        worker.execute(() -> {
            try {
                if (turn != generation.get()) {
                    call.reject("已取消");
                    return;
                }
                int scenario = call.getData().getJSONObject("state").getInt("scenarioId");
                if (scenario != 6 && scenario != 7) {
                    call.reject("当前剧本暂不支持推荐");
                    return;
                }
                System.loadLibrary(scenario == 7 ? "uaf" : "larc");
                if (database == null) {
                    File file = new File(getContext().getFilesDir(), "monte_carlo.json");
                    try (var stream = getContext().getAssets().open("public/data/monte_carlo.json")) {
                        Files.copy(stream, file.toPath(), StandardCopyOption.REPLACE_EXISTING);
                    }
                    database = file;
                }
                String request = call.getData().toString();
                String result = scenario == 7
                    ? analyzeUafTurn(database.getPath(), request)
                    : analyzeTurn(database.getPath(), request);
                if (turn == generation.get())
                    call.resolve(new JSObject(result));
                else
                    call.reject("已取消");
            } catch (Exception | LinkageError e) {
                call.reject("推荐计算失败 · " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void fullscreen(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            var window = getActivity().getWindow();
            var bars = WindowCompat.getInsetsController(window, window.getDecorView());
            if (call.getBoolean("enabled", false)) {
                bars.setSystemBarsBehavior(
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                bars.hide(WindowInsetsCompat.Type.systemBars());
            } else {
                bars.show(WindowInsetsCompat.Type.systemBars());
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void configure(PluginCall call) {
        Intent intent = new Intent(getContext(), ReceiverService.class);
        intent.putExtra("share", call.getBoolean("share", false));
        intent.putExtra("accept", call.getString("accept", ""));
        intent.putExtra("forget", call.getBoolean("forget", false));
        getContext().startService(intent);
        call.resolve();
    }

    @PluginMethod
    public void poll(PluginCall call) {
        JSObject result = new JSObject();
        ReceiverService service = ReceiverService.current;
        if (service != null)
            service.describe(result);
        byte[] next = ReceiverService.take();
        if (next != null)
            result.put("packet", Base64.encodeToString(next, Base64.NO_WRAP));
        call.resolve(result);
    }
}
