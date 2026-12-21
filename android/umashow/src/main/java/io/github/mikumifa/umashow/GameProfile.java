package io.github.mikumifa.umashow;

import android.app.Application;
import android.content.ContentResolver;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import android.os.Bundle;
import android.util.JsonWriter;
import android.util.Log;
import de.robv.android.xposed.XSharedPreferences;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.*;
import org.json.JSONArray;
import org.json.JSONObject;

// Loaded inside the game. Keep this class independent of the app UI and Capacitor.
final class GameProfile {
    private static final Uri SETTINGS = Uri.parse(ProfileProvider.ADDRESS);
    private final Application app;
    private final ContentResolver resolver;
    private final List<File> roots = new ArrayList<>();
    private final List<String> warnings = new ArrayList<>();
    private long revision = -1;
    final JSONObject config = new JSONObject();
    private final File output;
    private final File cache;

    GameProfile(Application app) {
        this.app = app;
        resolver = app.getContentResolver();
        File external = app.getExternalFilesDir(null);
        for (File media : app.getExternalMediaDirs())
            if (media != null)
                roots.add(media);
        if (external != null) {
            roots.add(external.getParentFile());
            roots.add(external);
        }
        output = new File(external == null ? app.getFilesDir() : external, "UmaShow");
        cache = new File(app.getCacheDir(), "umashow-assets");
    }

    private File local(String value, boolean dir) throws IOException {
        for (File root : roots) {
            File path =
                (value.startsWith("/") ? new File(value) : new File(root, value)).getCanonicalFile();
            if (path.getPath().startsWith(root.getCanonicalPath() + "/") && path.canRead()
                && (dir ? path.isDirectory() : path.isFile()))
                return path;
        }
        throw new FileNotFoundException();
    }

    private File fetch(String path) throws IOException {
        File file = new File(cache, path.substring(7));
        if (!file.getCanonicalPath().startsWith(cache.getCanonicalPath() + "/"))
            throw new IOException();
        if (file.isFile())
            return file;
        File parent = file.getParentFile();
        if (!parent.isDirectory() && !parent.mkdirs())
            throw new IOException();
        Uri uri = SETTINGS.buildUpon().appendQueryParameter("path", path).build();
        File tmp = File.createTempFile("asset-", ".tmp", parent);
        try {
            try (var in = resolver.openInputStream(uri); var out = new FileOutputStream(tmp)) {
                ProfileFiles.copy(in, out, 512L * 1024 * 1024);
            }
            Files.move(tmp.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING);
            return file;
        } finally {
            tmp.delete();
        }
    }

    private String resolve(String value, boolean folder, String label) {
        if (value.isEmpty())
            return "";
        try {
            if (!value.startsWith("@files/"))
                return local(value, folder).getPath();
            if (!folder)
                return fetch(value).getPath();
            String[] names = resolver.call(SETTINGS, "list", value, null).getStringArray("names");
            if (names != null && names.length > 0) {
                File dir = null;
                for (String name : names) dir = fetch(value + "/" + name).getParentFile();
                return dir.getPath();
            }
        } catch (Exception ignored) {
        }
        if (!warnings.contains(label))
            warnings.add(label);
        return "";
    }

    // A force-stopped companion may not be visible to the game until its
    // first activity is resumed. LSPosed also exposes this module's own prefs.
    private Bundle read() {
        try {
            Bundle result = resolver.call(SETTINGS, "read", null, null);
            if (result != null)
                return result;
        } catch (RuntimeException unavailable) {
            Log.i("UmaShow", "Reading settings through LSPosed");
        }
        try {
            var prefs = new XSharedPreferences("io.github.mikumifa.umashow", "localify");
            if (prefs.contains("profile")) {
                var result = new Bundle();
                result.putString("profile", prefs.getString("profile", "{}"));
                result.putLong("revision", prefs.getLong("revision", 0));
                return result;
            }
        } catch (RuntimeException | LinkageError ignored) {
        }
        return null;
    }
    void load() {
        try {
            Bundle data = read();
            if (data == null) {
                config.put("autoFitWindow", true);
                Log.w("UmaShow", "Settings unavailable; using defaults");
                return;
            }
            JSONObject source = new JSONObject(data.getString("profile", "{}"));
            revision = data.getLong("revision");
            source.put("autoFitWindow", source.optBoolean("autoFitWindow", true));
            for (Iterator<String> keys = source.keys(); keys.hasNext();) {
                String key = keys.next();
                Object value = source.get(key);
                if (value instanceof Number || value instanceof Boolean)
                    config.put(key, value);
            }
            for (String key : new String[] {"fontAssetName", "tmproFontAssetName"})
                config.put(key, source.optString(key));
            if (source.optBoolean("replaceToCustomFont"))
                config.put("fontAssetBundlePath",
                    resolve(source.optString("fontAssetBundlePath"), false, "字体包"));
            config.put(
                "replaceAssetsPath", resolve(source.optString("replaceAssetsPath"), true, "资源目录"));
            config.put("replaceAssetBundleFilePath",
                resolve(source.optString("replaceAssetBundleFilePath"), false, "替换包"));
            config.put("textIdDict", resolve(source.optString("textIdDict"), false, "TextId 词典"));
            JSONArray input = source.optJSONArray("dicts"), dicts = new JSONArray();
            if (input != null)
                for (int i = 0; i < input.length(); i++) {
                    String path = resolve(input.optString(i), false, "翻译词典");
                    if (!path.isEmpty())
                        dicts.put(path);
                }
            config.put("dicts", dicts);
            config.put(
                "gameVersion", app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionName);
            if (source.optBoolean("enableLogger") && (output.isDirectory() || output.mkdirs()))
                config.put("logDir", output.getPath());
            File[] dirs = cache.listFiles();
            if (dirs != null)
                for (File dir : dirs)
                    if (!source.toString().contains(dir.getName()))
                        ProfileFiles.remove(dir);
        } catch (Exception e) {
            Log.w("UmaShow", "Settings unavailable, keeping game defaults", e);
        }
    }
    void report(String issues) {
        try {
            if (config.has("logDir") && config.optBoolean("dumpDbEntries")) {
                try {
                    dumpDatabase();
                } catch (Exception e) {
                    warnings.add("主数据库文本");
                }
            }
            if (!issues.isEmpty())
                warnings.add(issues);
            Bundle data = new Bundle();
            data.putLong("revision", revision);
            data.putString("report", warnings.isEmpty() ? "" : "未能加载 · " + String.join("、", warnings));
            Log.i("UmaShow", "Game settings loaded #" + revision + " " + data.getString("report"));
            for (int attempt = 0; attempt < 20; attempt++) {
                try {
                    resolver.call(SETTINGS, "loaded", null, data);
                    return;
                } catch (RuntimeException notVisible) {
                    if (attempt == 19)
                        throw notVisible;
                    android.os.SystemClock.sleep(1500);
                }
            }
        } catch (Exception e) {
            Log.w("UmaShow", "Cannot report settings status", e);
        }
    }

    private void dumpDatabase() throws IOException {
        File master = new File(app.getFilesDir(), "master/master.mdb");
        try (var db = SQLiteDatabase.openDatabase(master.getPath(), null, SQLiteDatabase.OPEN_READONLY)) {
            export(db, "text_data", "text", "common");
            export(db, "character_system_text", "text", "chara");
            export(db, "race_jikkyo_comment", "message", "race_comment");
            export(db, "race_jikkyo_message", "message", "race_message");
        }
    }
    private void export(SQLiteDatabase db, String table, String field, String name) throws IOException {
        File tmp = File.createTempFile("text-", ".tmp", output);
        try {
            try (var rows = db.query(true, table, new String[] {field}, null, null, null, null, null, null);
                 var writer = new JsonWriter(
                     new OutputStreamWriter(new FileOutputStream(tmp), StandardCharsets.UTF_8))) {
                writer.beginObject();
                while (rows.moveToNext()) {
                    String text = rows.getString(0);
                    if (text == null || text.isEmpty())
                        continue;
                    long hash = 0xcbf29ce484222325L;
                    for (int i = 0; i < text.length(); i++) {
                        hash = (hash ^ (text.charAt(i) & 255)) * 0x100000001b3L;
                        hash = (hash ^ (text.charAt(i) >>> 8)) * 0x100000001b3L;
                    }
                    writer.name(Long.toUnsignedString(hash)).value(text);
                }
                writer.endObject();
            }
            Files.move(tmp.toPath(), new File(output, name + ".json").toPath(),
                StandardCopyOption.REPLACE_EXISTING);
        } finally {
            tmp.delete();
        }
    }
}
